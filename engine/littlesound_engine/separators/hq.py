"""High-quality chain: vocals first, then drums and bass from what is left.

1. Kim Vocal 2 (MDX-Net) takes the vocals out of the mix.
2. The htdemucs_ft drums and bass models (ONNX) run on the mix without vocals,
   so singing cannot leak into them and they only have to tell drums and bass
   apart from the other instruments.
3. Instrumental is everything else, so the four stems add back up to the song.

Published scores (UVR / Demucs benchmarks, SDR, higher is cleaner):
drums 7.0 -> 10.0 dB, bass 10.4 -> 12.0 dB, vocals 9.6 -> 10.2 dB, against the
fast chain (KUIELab MDX-Net).

The song is processed from the start and handed out in equal blocks
(on_block), so playback can begin while the rest is still being split.
"""
from __future__ import annotations

import os
from typing import Callable

import numpy as np

from . import demucs_onnx as dm
from .base import CancelledError, OnBlock, Separator, StemResult
from .mdx_onnx import HQ_VOCALS, MdxOnnxSeparator, _Stft


class HqSeparator(Separator):
    name = "hq"
    stems = ["vocals", "drums", "bass", "instrumental"]

    def __init__(self, mdx_dir: str, demucs_dir: str, device: str = "auto", low_memory: bool = True):
        self.mdx_dir, self.demucs_dir = mdx_dir, demucs_dir
        self.device = device
        self.low_memory = low_memory
        self.fell_back_to_cpu: str | None = None
        self._vocals = MdxOnnxSeparator(mdx_dir, device=device, specs=[HQ_VOCALS], low_memory=low_memory)
        self._models: dict[str, dm.DemucsOnnx] = {}

    @classmethod
    def available(cls, mdx_dir: str, demucs_dir: str) -> bool:
        return os.path.exists(os.path.join(mdx_dir, HQ_VOCALS.filename)) and dm.available(demucs_dir)

    def block_samples(self) -> int:
        return int(dm.SEGMENT * 0.75)  # Demucs' stride: each segment finishes one block

    def _model(self, stem: str) -> dm.DemucsOnnx:
        if stem not in self._models:
            self._models[stem] = dm.DemucsOnnx(os.path.join(self.demucs_dir, dm.FILES[stem]), self.device, self.low_memory)
        return self._models[stem]

    def separate(
        self,
        mix: np.ndarray,
        on_progress: Callable[[float], None] = lambda f: None,
        is_cancelled: Callable[[], bool] = lambda: False,
        on_block: OnBlock | None = None,
    ) -> StemResult:
        try:
            return self._separate(mix, on_progress, is_cancelled, on_block)
        except CancelledError:
            raise
        except Exception as e:
            if self.device == "cpu" or not self._vocals._uses_gpu():
                raise
            # old or unsupported graphics chips often fail: start again on the CPU
            self.fell_back_to_cpu = str(e).strip().splitlines()[-1][:300] if str(e).strip() else repr(e)
            self.device = "cpu"
            self._vocals = MdxOnnxSeparator(self.mdx_dir, device="cpu", specs=[HQ_VOCALS], low_memory=self.low_memory)
            self._models.clear()
            on_progress(0.0)
            return self._separate(mix, on_progress, is_cancelled, on_block)

    def _separate(self, mix, on_progress, is_cancelled, on_block) -> StemResult:
        n = mix.shape[1]
        seg, stride = dm.SEGMENT, self.block_samples()
        offsets = list(range(0, n, stride))
        vblock = self._vocals.block_samples()
        vstft = _Stft(HQ_VOCALS.n_fft, HQ_VOCALS.hop, HQ_VOCALS.dim_f, HQ_VOCALS.dim_t)

        vocals = np.zeros((2, n), dtype=np.float32)
        acc = {s: np.zeros((2, n), dtype=np.float32) for s in dm.FILES}
        wsum = np.zeros(n, dtype=np.float32)
        weight = dm.segment_weight(seg)
        vdone = 0  # vocals are final up to here
        # rough cost of each step, for the progress bar
        vcost, dcost = 1.0, 2.6 * vblock / stride
        total = -(-n // vblock) * vcost + len(offsets) * dcost
        spent = 0.0

        for k, off in enumerate(offsets):
            end = min(n, off + seg)
            while vdone < end:  # the drum and bass models need the vocals out first
                if is_cancelled():
                    raise CancelledError()
                v1 = min(n, vdone + vblock)
                vocals[:, vdone:v1] = self._vocals.run_stem(HQ_VOCALS, mix, vdone, v1, vstft)
                vdone = v1
                spent += vcost
                on_progress(min(0.999, spent / total))
            # the mix without vocals, with real audio around a short last piece
            lo = max(0, end - seg)
            rest = mix[:, lo:end] - vocals[:, lo:end]
            w = weight[: end - off]
            for stem in dm.FILES:
                if is_cancelled():
                    raise CancelledError()
                acc[stem][:, off:end] += self._model(stem).segment(rest, off - lo, end - off) * w
            wsum[off:end] += w
            spent += dcost
            on_progress(min(0.999, spent / total))

            # everything before the next segment starts is now final
            f0, f1 = off, (min(n, off + stride) if k + 1 < len(offsets) else n)
            part = {"vocals": vocals[:, f0:f1]}
            for stem in dm.FILES:
                acc[stem][:, f0:f1] /= wsum[f0:f1]
                part[stem] = acc[stem][:, f0:f1]
            part["instrumental"] = mix[:, f0:f1] - part["vocals"] - part["drums"] - part["bass"]
            if on_block:
                on_block(f0, f1, part)

        out: StemResult = {"vocals": vocals, "drums": acc["drums"], "bass": acc["bass"]}
        out["instrumental"] = mix - vocals - out["drums"] - out["bass"]
        on_progress(1.0)
        return out
