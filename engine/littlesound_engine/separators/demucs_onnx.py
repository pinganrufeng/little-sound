"""Hybrid Transformer Demucs (htdemucs_ft) drums and bass models through ONNX Runtime.

The fine-tuned htdemucs_ft bag has one model per stem. We use the drums, bass
and other models, exported to ONNX by scripts/export_demucs_onnx.py so the app needs
no PyTorch. The spectrogram and its inverse are done here in NumPy, because
ONNX has no inverse STFT; the network itself is the exported part.

Each exported file takes a fixed 7.8-second segment:
    mix  float32 [1, 2, 343980]
    spec float32 [1, 4, 2048, 336]   (left re, left im, right re, right im)
and returns
    spec_out float32 [1, 4, 2048, 336]  (the stem's spectrogram, same layout)
    wave_out float32 [1, 2, 343980]     (the stem from the time branch)
The stem is ispec(spec_out) + wave_out, as in Demucs.
"""
from __future__ import annotations

import math
import os

import numpy as np

from ..device import onnx_providers

SR = 44100
SEGMENT = 343980  # 7.8 s, the length the models were trained on
NFFT = 4096
HOP = 1024
FILES = {"drums": "htdemucs_ft_drums.onnx", "bass": "htdemucs_ft_bass.onnx", "other": "htdemucs_ft_other.onnx"}
# plain htdemucs with all three in one file: a third of the work, a little less clean
QUICK_FILE = "htdemucs_quick.onnx"
# htdemucs_6s, guitar and piano outputs in one file ("split the instrumental")
SIX_FILE = "htdemucs_6s_gp.onnx"
SIX_STEMS = ["guitar", "piano"]

_WINDOW = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(NFFT) / NFFT)).astype(np.float32)  # periodic Hann


def _reflect_pad(x: np.ndarray, left: int, right: int) -> np.ndarray:
    """Reflect padding that, like Demucs' pad1d, also works when the signal is shorter than the pad."""
    n = x.shape[-1]
    if n <= max(left, right):
        extra = max(left, right) - n + 1
        x = np.pad(x, [(0, 0)] * (x.ndim - 1) + [(0, extra)])
        out = np.pad(x, [(0, 0)] * (x.ndim - 1) + [(left, right)], mode="reflect")
        return out[..., : left + n + right]
    return np.pad(x, [(0, 0)] * (x.ndim - 1) + [(left, right)], mode="reflect")


def spec(x: np.ndarray) -> np.ndarray:
    """x [C, L] -> complex [C, 2048, ceil(L/1024)], matching HTDemucs._spec."""
    length = x.shape[-1]
    le = int(math.ceil(length / HOP))
    pad = HOP // 2 * 3
    x = _reflect_pad(x, pad, pad + le * HOP - length)
    x = np.pad(x, [(0, 0), (NFFT // 2, NFFT // 2)], mode="reflect")  # torch.stft(center=True)
    nframes = 1 + (x.shape[-1] - NFFT) // HOP
    idx = np.arange(nframes)[:, None] * HOP + np.arange(NFFT)[None, :]
    frames = x[:, idx] * _WINDOW
    z = np.fft.rfft(frames, axis=-1).transpose(0, 2, 1) / np.sqrt(NFFT)  # normalized=True
    return z[:, :-1, 2 : 2 + le]


def ispec(z: np.ndarray, length: int) -> np.ndarray:
    """complex [C, 2048, T] -> [C, length], matching HTDemucs._ispec."""
    c = z.shape[0]
    z = np.pad(z, [(0, 0), (0, 1), (2, 2)])
    pad = HOP // 2 * 3
    le = HOP * int(math.ceil(length / HOP)) + 2 * pad
    frames = np.fft.irfft(z.transpose(0, 2, 1) * np.sqrt(NFFT), n=NFFT, axis=-1) * _WINDOW
    nframes = frames.shape[1]
    total = NFFT + HOP * (nframes - 1)
    out = np.zeros((c, total), dtype=np.float32)
    norm = np.zeros(total, dtype=np.float32)
    w2 = _WINDOW**2
    for t in range(nframes):
        out[:, t * HOP : t * HOP + NFFT] += frames[:, t]
        norm[t * HOP : t * HOP + NFFT] += w2
    out /= np.where(norm > 1e-11, norm, 1.0)
    out = out[:, NFFT // 2 : NFFT // 2 + le]  # torch.istft(center=True, length=le)
    return out[:, pad : pad + length]


def to_channels(z: np.ndarray) -> np.ndarray:
    """complex [2, F, T] -> float [1, 4, F, T]"""
    return np.stack([z[0].real, z[0].imag, z[1].real, z[1].imag])[None].astype(np.float32)


def from_channels(m: np.ndarray) -> np.ndarray:
    """float [4, F, T] -> complex [2, F, T]"""
    return np.stack([m[0] + 1j * m[1], m[2] + 1j * m[3]])


class DemucsOnnx:
    """Runs one htdemucs_ft stem model over a whole signal with Demucs' overlap-add."""

    def __init__(self, path: str, device: str = "cpu", low_memory: bool = True):
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
        if low_memory:
            opts.enable_cpu_mem_arena = False
            opts.enable_mem_pattern = False
        # Pre-packed weights are a second copy of the model in memory, for no
        # measurable speed-up here.
        opts.add_session_config_entry("session.disable_prepacking", "1")
        self.session = ort.InferenceSession(path, opts, providers=onnx_providers(device))

    def segment(self, signal: np.ndarray, start: int, length: int) -> np.ndarray:
        """The stem for signal[:, start:start+length] (length <= SEGMENT) -> [2, length]."""
        return self.segment_all(signal, start, length)[0]

    def segment_all(self, signal: np.ndarray, start: int, length: int) -> np.ndarray:
        """Every source the file returns, for signal[:, start:start+length] -> [k, 2, length].

        A short piece is centred in a full segment with the real audio around it
        (zeros past either end of the song), as Demucs does.
        """
        delta = SEGMENT - length
        a = start - delta // 2
        x = np.zeros((2, SEGMENT), dtype=np.float32)
        lo, hi = max(a, 0), min(a + SEGMENT, signal.shape[1])
        if hi > lo:
            x[:, lo - a : hi - a] = signal[:, lo:hi]
        spec_out, wave_out = self.session.run(None, {"mix": x[None], "spec": to_channels(spec(x))})
        if spec_out.ndim == 4:  # one source
            spec_out, wave_out = spec_out[:, None], wave_out[:, None]
        ys = [ispec(from_channels(spec_out[0, i]), SEGMENT) + wave_out[0, i] for i in range(spec_out.shape[1])]
        return np.stack(ys)[:, :, delta // 2 : delta // 2 + length].astype(np.float32)


def segment_weight(n: int) -> np.ndarray:
    """Demucs' triangular overlap-add weight (transition_power 1)."""
    w = np.concatenate([np.arange(1, n // 2 + 1), np.arange(n - n // 2, 0, -1)]).astype(np.float32)
    return w / w.max()


def available(model_dir: str, quick: bool = False) -> bool:
    return all(os.path.exists(os.path.join(model_dir, f)) for f in ([QUICK_FILE] if quick else FILES.values()))
