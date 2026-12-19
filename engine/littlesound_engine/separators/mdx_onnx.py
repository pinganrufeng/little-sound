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

from .base import CancelledError, Separator, StemResult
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
        # Low-memory mode: one chunk at a time, no memory arenas, and each model is
        # unloaded before the next one starts.
        self.low_memory = low_memory
        self.batch_size = 1 if low_memory else batch_size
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

    def _chunks(self, spec, n_samples: int) -> int:
        st = _Stft(spec.n_fft, spec.hop, spec.dim_f, spec.dim_t)
        return -(-n_samples // (st.chunk - 2 * (spec.n_fft // 2)))

    def separate(
        self,
        mix: np.ndarray,
        on_progress: Callable[[float], None] = lambda f: None,
        is_cancelled: Callable[[], bool] = lambda: False,
    ) -> StemResult:
        """mix: float32 [2, N] at 44.1 kHz. Returns {stem: [2, N]}.

        If the GPU fails (old or unsupported graphics chips often do under DirectML),
        the split restarts on the CPU instead of failing.
        """
        try:
            return self._separate(mix, on_progress, is_cancelled)
        except CancelledError:
            raise
        except Exception as e:
            if self.device == "cpu" or not self._uses_gpu():
                raise
            self.fell_back_to_cpu = str(e).strip().splitlines()[-1][:300] if str(e).strip() else repr(e)
            self.device = "cpu"
            self._sessions.clear()
            on_progress(0.0)
            return self._separate(mix, on_progress, is_cancelled)

    def _uses_gpu(self) -> bool:
        return onnx_providers(self.device)[0] != "CPUExecutionProvider"

    def _separate(self, mix, on_progress, is_cancelled) -> StemResult:
        total = sum(self._chunks(s, mix.shape[1]) for s in self.specs)
        done = [0]

        def step(k: int):
            done[0] += k
            on_progress(done[0] / total)

        out: StemResult = {}
        for spec in self.specs:
            out[spec.stem] = self._run_model(spec, mix, step, is_cancelled)
            if self.low_memory:
                self._sessions.pop(spec.stem, None)  # free this model before loading the next
        out["instrumental"] = mix - out["vocals"] - out["drums"] - out["bass"]
        return out

    def _run_model(self, spec, mix, on_progress, is_cancelled) -> np.ndarray:
        st = _Stft(spec.n_fft, spec.hop, spec.dim_f, spec.dim_t)
        trim = spec.n_fft // 2
        gen = st.chunk - 2 * trim
        n = mix.shape[1]
        pad_end = gen - n % gen if n % gen else 0
        mixp = np.concatenate(
            [np.zeros((2, trim), np.float32), mix, np.zeros((2, pad_end + trim), np.float32)], axis=1
        )
        starts = list(range(0, n + pad_end, gen))
        sess = self._session(spec)
        result = np.zeros((2, n + pad_end), dtype=np.float32)
        for i in range(0, len(starts), self.batch_size):
            if is_cancelled():
                raise CancelledError()
            group = starts[i : i + self.batch_size]
            batch = np.stack([mixp[:, s : s + st.chunk] for s in group])
            spec_in = st.forward(batch)
            spec_out = sess.run(None, {"input": spec_in})[0]
            wav = st.inverse(spec_out)[:, :, trim:-trim]
            for k, s in enumerate(group):
                result[:, s : s + gen] = wav[k]
            on_progress(len(group))
        return result[:, :n] * spec.compensate
