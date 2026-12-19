"""MDX-Net separation with ONNX Runtime.

Each stem has its own spectrogram model (input/output shape [B, 4, dim_f, dim_t]:
real and imaginary parts of the left and right channels). The song is cut into
overlapping chunks so memory use stays flat however long the file is.
"""
from __future__ import annotations

import os
from dataclasses import dataclass
from typing import Callable

import numpy as np

from .base import CancelledError, OnBlock, Separator, StemResult
from ..device import onnx_providers


@dataclass
class MdxModelSpec:
    stem: str
    filename: str
    n_fft: int
    dim_f: int = 2048
    dim_t: int = 512
    hop: int = 1024
    compensate: float = 1.0


# The KUIELab MDX-Net models (Music Demixing Challenge 2021, leaderboard A).
# FFT sizes follow the KUIELab-MDX-Net paper; drums and bass were confirmed by
# measuring separation quality on a synthetic song (scripts/make_test_song.py).
# "Instrumental" is not a model: it is the mix minus vocals, drums and bass, so
# the four stems always add back up to the original song.
# Vocals for the high-quality chain: Kim Vocal 2 (UVR, MDX-Net architecture,
# 10.2 dB vocals SDR vs 9.6 for kuielab_a_vocals on the UVR benchmark).
HQ_VOCALS = MdxModelSpec("vocals", "Kim_Vocal_2.onnx", n_fft=7680, dim_f=3072, dim_t=256, compensate=1.009)

DEFAULT_SPECS = [
    MdxModelSpec("vocals", "kuielab_a_vocals.onnx", n_fft=6144),
    MdxModelSpec("drums", "kuielab_a_drums.onnx", n_fft=4096),
    MdxModelSpec("bass", "kuielab_a_bass.onnx", n_fft=16384),
]


class _Stft:
    def __init__(self, n_fft: int, hop: int, dim_f: int, dim_t: int):
        self.n_fft, self.hop, self.dim_f, self.dim_t = n_fft, hop, dim_f, dim_t
        self.n_bins = n_fft // 2 + 1
        self.chunk = hop * (dim_t - 1)
        # periodic Hann window, as torch.hann_window uses
        self.window = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(n_fft) / n_fft)).astype(np.float32)
        self._norm = None

    def forward(self, x: np.ndarray) -> np.ndarray:
        """x: [B, 2, chunk] -> [B, 4, dim_f, dim_t]"""
        b = x.shape[0]
        pad = self.n_fft // 2
        xp = np.pad(x.reshape(b * 2, -1), ((0, 0), (pad, pad)), mode="reflect")
        idx = np.arange(self.dim_t)[:, None] * self.hop + np.arange(self.n_fft)[None, :]
        frames = xp[:, idx] * self.window  # [B*2, T, n_fft]
        spec = np.fft.rfft(frames, axis=-1)  # [B*2, T, n_bins]
        spec = spec.transpose(0, 2, 1)[:, : self.dim_f]  # [B*2, F, T]
        out = np.stack([spec.real, spec.imag], axis=1)  # [B*2, 2, F, T]
        return out.reshape(b, 4, self.dim_f, self.dim_t).astype(np.float32)

    def inverse(self, s: np.ndarray) -> np.ndarray:
        """s: [B, 4, dim_f, dim_t] -> [B, 2, chunk]"""
        b = s.shape[0]
        s = s.reshape(b * 2, 2, self.dim_f, self.dim_t)
        full = np.zeros((b * 2, self.n_bins, self.dim_t), dtype=np.complex64)
        full[:, : self.dim_f] = s[:, 0] + 1j * s[:, 1]
        frames = np.fft.irfft(full.transpose(0, 2, 1), n=self.n_fft, axis=-1) * self.window
        total = self.n_fft + self.hop * (self.dim_t - 1)
        out = np.zeros((b * 2, total), dtype=np.float32)
        for t in range(self.dim_t):
            out[:, t * self.hop : t * self.hop + self.n_fft] += frames[:, t]
        if self._norm is None:
            norm = np.zeros(total, dtype=np.float32)
            w2 = self.window**2
            for t in range(self.dim_t):
                norm[t * self.hop : t * self.hop + self.n_fft] += w2
            self._norm = np.maximum(norm, 1e-8)
        out /= self._norm
        pad = self.n_fft // 2
        return out[:, pad : pad + self.chunk].reshape(b, 2, self.chunk)


class MdxOnnxSeparator(Separator):
    name = "mdx-onnx"
    stems = ["vocals", "drums", "bass", "instrumental"]

    def __init__(self, model_dir: str, device: str = "auto", specs=None, batch_size: int = 2, low_memory: bool = True):
        self.model_dir = model_dir
        self.device = device
        self.specs = specs or DEFAULT_SPECS
        # Low-memory mode: no ONNX Runtime memory arenas (they grew to many GB).
        self.low_memory = low_memory
        self.batch_size = batch_size  # kept for compatibility; blocks run one at a time
        self._sessions: dict[str, object] = {}
        self.fell_back_to_cpu: str | None = None  # the GPU error, if the GPU failed and the CPU took over

    @classmethod
    def available(cls, model_dir: str) -> bool:
        return all(os.path.exists(os.path.join(model_dir, s.filename)) for s in DEFAULT_SPECS)

    def _session(self, spec: MdxModelSpec):
        if spec.stem not in self._sessions:
            import onnxruntime as ort

            opts = ort.SessionOptions()
            opts.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL
            if self.low_memory:
                opts.enable_cpu_mem_arena = False
                opts.enable_mem_pattern = False
            self._sessions[spec.stem] = ort.InferenceSession(
                os.path.join(self.model_dir, spec.filename), opts, providers=onnx_providers(self.device)
            )
        return self._sessions[spec.stem]

    def separate(
        self,
        mix: np.ndarray,
        on_progress: Callable[[float], None] = lambda f: None,
        is_cancelled: Callable[[], bool] = lambda: False,
        on_block: OnBlock | None = None,
    ) -> StemResult:
        """mix: float32 [2, N] at 44.1 kHz. Returns {stem: [2, N]}.

        The song is split from the start in blocks of about 11.5 seconds, all stems
        together, and on_block(start, end, stems) is called after each block, so the
        beginning can be played while the rest is still being split.

        If the GPU fails (old or unsupported graphics chips often do under DirectML),
        the split restarts on the CPU instead of failing.
        """
        try:
            return self._separate(mix, on_progress, is_cancelled, on_block)
        except CancelledError:
            raise
        except Exception as e:
            if self.device == "cpu" or not self._uses_gpu():
                raise
            self.fell_back_to_cpu = str(e).strip().splitlines()[-1][:300] if str(e).strip() else repr(e)
            self.device = "cpu"
            self._sessions.clear()
            on_progress(0.0)
            return self._separate(mix, on_progress, is_cancelled, on_block)

    def _uses_gpu(self) -> bool:
        return onnx_providers(self.device)[0] != "CPUExecutionProvider"

    def block_samples(self) -> int:
        """Largest block every model covers with one inference run."""
        return min(_Stft(sp.n_fft, sp.hop, sp.dim_f, sp.dim_t).chunk - 2 * (sp.n_fft // 2) for sp in self.specs)

    def run_stem(self, sp: MdxModelSpec, mix: np.ndarray, s0: int, s1: int, st: "_Stft | None" = None) -> np.ndarray:
        """One model over mix[:, s0:s1] (at most block_samples() long) -> [2, s1 - s0]."""
        st = st or _Stft(sp.n_fft, sp.hop, sp.dim_f, sp.dim_t)
        trim = sp.n_fft // 2
        # the model sees `trim` samples of real audio either side of the block
        seg = _window(mix, s0 - trim, st.chunk)
        spec_out = self._session(sp).run(None, {"input": st.forward(seg[None])})[0]
        return st.inverse(spec_out)[0, :, trim : trim + (s1 - s0)] * sp.compensate

    def _separate(self, mix, on_progress, is_cancelled, on_block) -> StemResult:
        n = mix.shape[1]
        block = self.block_samples()
        nblocks = -(-n // block)
        stfts = {sp.stem: _Stft(sp.n_fft, sp.hop, sp.dim_f, sp.dim_t) for sp in self.specs}
        out: StemResult = {sp.stem: np.zeros((2, n), dtype=np.float32) for sp in self.specs}
        for b in range(nblocks):
            s0, s1 = b * block, min(n, (b + 1) * block)
            for sp in self.specs:
                if is_cancelled():
                    raise CancelledError()
                out[sp.stem][:, s0:s1] = self.run_stem(sp, mix, s0, s1, stfts[sp.stem])
            on_progress((b + 1) / nblocks)
            if on_block:
                part = {k: v[:, s0:s1] for k, v in out.items()}
                part["instrumental"] = mix[:, s0:s1] - sum(part.values())
                on_block(s0, s1, part)
        out["instrumental"] = mix - sum(out.values())
        return out


def _window(x: np.ndarray, start: int, length: int) -> np.ndarray:
    """x[:, start:start+length], with zeros where it runs past either end."""
    n = x.shape[1]
    out = np.zeros((x.shape[0], length), dtype=np.float32)
    a, b = max(start, 0), min(start + length, n)
    if b > a:
        out[:, a - start : b - start] = x[:, a:b]
    return out
