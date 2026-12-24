"""High-quality chain: vocals first, then drums, bass and the other instruments.

1. Kim Vocal 2 (MDX-Net) takes the vocals out of the mix.
2. The htdemucs_ft drums, bass and other models (ONNX) run on the mix without
   vocals, so singing cannot leak into them.
3. Instrumental is the "other" model's own estimate, not "the mix minus the
   rest": whatever the other models miss is left out instead of leaking into
   it. So the four stems add up to the song only approximately.

Published scores (UVR / Demucs benchmarks, SDR, higher is cleaner):
drums 7.0 -> 10.0 dB, bass 10.4 -> 12.0 dB, vocals 9.6 -> 10.2 dB, against the
fast chain (KUIELab MDX-Net).

Normal mode keeps every model loaded and hands out finished blocks from the
start (on_block), so playback can begin while the rest is still being split.
Low-RAM mode (for 4 GB PCs) runs one model at a time over the whole song and
frees it before loading the next; blocks then arrive during the last pass.
"""
from __future__ import annotations

import gc
import os
from typing import Callable

import numpy as np

from . import demucs_onnx as dm
from .base import CancelledError, OnBlock, Separator, StemResult
from .mdx_onnx import HQ_VOCALS, MdxOnnxSeparator, _Stft
from .steps import NoSteps

DEMUCS_STEMS = ["drums", "bass", "other"]


class HqSeparator(Separator):
    name = "hq"
    stems = ["vocals", "drums", "bass", "instrumental"]

    def __init__(self, mdx_dir: str, demucs_dir: str, device: str = "auto", low_memory: bool = True, low_ram: bool = False):
        self.mdx_dir, self.demucs_dir = mdx_dir, demucs_dir
        self.device = device
        self.low_memory = low_memory
        self.low_ram = low_ram
        self.fell_back_to_cpu: str | None = None
        self.steps = NoSteps()  # set by the caller to keep each finished step on disk
        self._vocals: MdxOnnxSeparator | None = None
        self._models: dict[str, dm.DemucsOnnx] = {}

    @classmethod
    def available(cls, mdx_dir: str, demucs_dir: str) -> bool:
        return os.path.exists(os.path.join(mdx_dir, HQ_VOCALS.filename)) and dm.available(demucs_dir)

    def block_samples(self) -> int:
        return int(dm.SEGMENT * 0.75)  # Demucs' stride: each segment finishes one block

    def _vocal_model(self) -> MdxOnnxSeparator:
        if self._vocals is None:
            self._vocals = MdxOnnxSeparator(self.mdx_dir, device=self.device, specs=[HQ_VOCALS], low_memory=self.low_memory)
        return self._vocals

    def _model(self, stem: str) -> dm.DemucsOnnx:
        if stem not in self._models:
            self._models[stem] = dm.DemucsOnnx(os.path.join(self.demucs_dir, dm.FILES[stem]), self.device, self.low_memory)
        return self._models[stem]

    def _free(self):
        self._vocals = None
        self._models.clear()
        gc.collect()

    def separate(
        self,
        mix: np.ndarray,
        on_progress: Callable[[float], None] = lambda f: None,
        is_cancelled: Callable[[], bool] = lambda: False,
        on_block: OnBlock | None = None,
    ) -> StemResult:
        run = self._separate_low_ram if self.low_ram else self._separate
        try:
            return run(mix, on_progress, is_cancelled, on_block)
        except CancelledError:
            raise
        except Exception as e:
            if self.device == "cpu" or not self._vocal_model()._uses_gpu():
                raise
            # old or unsupported graphics chips often fail: start again on the CPU
            self.fell_back_to_cpu = str(e).strip().splitlines()[-1][:300] if str(e).strip() else repr(e)
            self.device = "cpu"
            self._free()
            on_progress(0.0)
            return run(mix, on_progress, is_cancelled, on_block)
        finally:
            self._free()

    # ---- shared pieces -------------------------------------------------------

    def _plan(self, n: int):
        seg, stride = dm.SEGMENT, self.block_samples()
        return seg, stride, list(range(0, n, stride)), dm.segment_weight(seg)

    def _run_vocals(self, mix, vocals, v0, v1, vstft):
        vocals[:, v0:v1] = self.steps.run(f"vocals-{v0}", lambda: self._vocal_model().run_stem(HQ_VOCALS, mix, v0, v1, vstft))

    def _demucs_segment(self, stem, mix, vocals, acc, off, end, weight):
        seg = dm.SEGMENT
        # the mix without vocals, with real audio around a short last piece
        lo = max(0, end - seg)

        def work():
            rest = mix[:, lo:end] - vocals[:, lo:end]
            return self._model(stem).segment(rest, off - lo, end - off)

        acc[:, off:end] += self.steps.run(f"{stem}-{off}", work) * weight[: end - off]

    @staticmethod
    def _part(vocals, acc, wsum, f0, f1):
        part = {"vocals": vocals[:, f0:f1]}
        for stem in DEMUCS_STEMS:
            acc[stem][:, f0:f1] /= wsum[f0:f1]
        part["drums"], part["bass"] = acc["drums"][:, f0:f1], acc["bass"][:, f0:f1]
        part["instrumental"] = acc["other"][:, f0:f1]
        return part

    @staticmethod
    def _result(vocals, acc) -> StemResult:
        return {"vocals": vocals, "drums": acc["drums"], "bass": acc["bass"], "instrumental": acc["other"]}

    # ---- normal mode: everything loaded, blocks from the start -----------------

    def _separate(self, mix, on_progress, is_cancelled, on_block) -> StemResult:
        n = mix.shape[1]
        seg, stride, offsets, weight = self._plan(n)
        vblock = self._vocal_model().block_samples()
        vstft = _Stft(HQ_VOCALS.n_fft, HQ_VOCALS.hop, HQ_VOCALS.dim_f, HQ_VOCALS.dim_t)

        vocals = np.zeros((2, n), dtype=np.float32)
        acc = {s: np.zeros((2, n), dtype=np.float32) for s in DEMUCS_STEMS}
        wsum = np.zeros(n, dtype=np.float32)
        vdone = 0  # vocals are final up to here
        # rough cost of each step, for the progress bar
        vcost, dcost = 1.0, 1.3 * len(DEMUCS_STEMS) * vblock / stride
        total = -(-n // vblock) * vcost + len(offsets) * dcost
        spent = 0.0

        for k, off in enumerate(offsets):
            end = min(n, off + seg)
            while vdone < end:  # the Demucs models need the vocals out first
                if is_cancelled():
                    raise CancelledError()
                v1 = min(n, vdone + vblock)
                self._run_vocals(mix, vocals, vdone, v1, vstft)
                vdone = v1
                spent += vcost
                on_progress(min(0.999, spent / total))
            for stem in DEMUCS_STEMS:
                if is_cancelled():
                    raise CancelledError()
                self._demucs_segment(stem, mix, vocals, acc[stem], off, end, weight)
            wsum[off:end] += weight[: end - off]
            spent += dcost
            on_progress(min(0.999, spent / total))

            # everything before the next segment starts is now final
            f0, f1 = off, (min(n, off + stride) if k + 1 < len(offsets) else n)
            part = self._part(vocals, acc, wsum, f0, f1)
            if on_block:
                on_block(f0, f1, part)

        on_progress(1.0)
        return self._result(vocals, acc)

    # ---- low-RAM mode: one model in memory at a time ---------------------------

    def _separate_low_ram(self, mix, on_progress, is_cancelled, on_block) -> StemResult:
        n = mix.shape[1]
        seg, stride, offsets, weight = self._plan(n)
        vblock = self._vocal_model().block_samples()
        vstft = _Stft(HQ_VOCALS.n_fft, HQ_VOCALS.hop, HQ_VOCALS.dim_f, HQ_VOCALS.dim_t)
        vblocks = list(range(0, n, vblock))
        dcost = 1.3 * vblock / stride
        total = len(vblocks) + len(DEMUCS_STEMS) * len(offsets) * dcost
        spent = 0.0

        vocals = np.zeros((2, n), dtype=np.float32)
        for v0 in vblocks:
            if is_cancelled():
                raise CancelledError()
            self._run_vocals(mix, vocals, v0, min(n, v0 + vblock), vstft)
            spent += 1
            on_progress(min(0.999, spent / total))
        self._free()

        acc = {s: np.zeros((2, n), dtype=np.float32) for s in DEMUCS_STEMS}
        wsum = np.zeros(n, dtype=np.float32)
        for off in offsets:
            end = min(n, off + seg)
            wsum[off:end] += weight[: end - off]
        for i, stem in enumerate(DEMUCS_STEMS):
            last = i == len(DEMUCS_STEMS) - 1
            for k, off in enumerate(offsets):
                if is_cancelled():
                    raise CancelledError()
                end = min(n, off + seg)
                self._demucs_segment(stem, mix, vocals, acc[stem], off, end, weight)
                spent += dcost
                on_progress(min(0.999, spent / total))
                if last:  # the earlier stems are complete, so this block is final
                    f0, f1 = off, (min(n, off + stride) if k + 1 < len(offsets) else n)
                    part = self._part(vocals, acc, wsum, f0, f1)
                    if on_block:
                        on_block(f0, f1, part)
            self._free()

        on_progress(1.0)
        return self._result(vocals, acc)
