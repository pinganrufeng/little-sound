"""Splitting one stem further: the drums into their pieces, the vocals into lead and backing.

Drums: DrumSep v2 (Hybrid Demucs, MIT) gives kick, snare, cymbals and toms. Hi-hats and
cymbals come out together: no properly licensed model takes them apart.
Vocals: UVR's karaoke model (MDX-Net) hears the backing vocals in the vocals; the lead is
what is left.
In both cases the parts add back up to the stem exactly: for the drums, the little the model
leaves out goes with the toms.
"""
from __future__ import annotations

import gc
import os
from typing import Callable

import numpy as np

from . import demucs_onnx as dm
from .base import CancelledError
from .mdx_onnx import MdxModelSpec, MdxOnnxSeparator, _Stft
from .steps import NoSteps

DRUMSEP_FILE = "drumsep_v2.onnx"
DRUMSEP_WINDOW = 441000  # 10 s
KARAOKE = MdxModelSpec("backing", "UVR_MDXNET_KARA_2.onnx", n_fft=5120, dim_f=2048, dim_t=256, compensate=1.065)


class DrumSplitter:
    name = "drumsep"
    parts = ["kick", "snare", "cymbals", "toms"]

    def __init__(self, models_dir: str, device: str = "cpu"):
        self.path = os.path.join(models_dir, "demucs", DRUMSEP_FILE)
        self.device = device

    @staticmethod
    def available(models_dir: str) -> bool:
        return os.path.exists(os.path.join(models_dir, "demucs", DRUMSEP_FILE))

    def separate(self, drums: np.ndarray, on_progress: Callable[[float], None] = lambda f: None,
                 is_cancelled: Callable[[], bool] = lambda: False, steps=NoSteps()) -> dict[str, np.ndarray]:
        model = dm.DemucsOnnx(self.path, "cpu" if self.device == "auto" else self.device, low_memory=True)
        n, win = drums.shape[1], DRUMSEP_WINDOW
        stride = int(win * 0.75)
        weight = dm.segment_weight(win)
        acc = np.zeros((4, 2, n), dtype=np.float32)
        wsum = np.zeros(n, dtype=np.float32)

        def work(piece):
            x = np.zeros((2, win), dtype=np.float32)
            x[:, : piece.shape[1]] = piece
            if not np.any(x):  # silence stays silence
                return np.zeros((4, *piece.shape), dtype=np.float32)
            freq, wave = model.session.run(None, {"mix": x[None], "mag": dm.to_channels(dm.spec(x))})
            ys = [dm.ispec(dm.from_channels(freq[0, i]), win) + wave[0, i] for i in range(4)]
            return np.stack(ys)[:, :, : piece.shape[1]].astype(np.float32)

        try:
            starts = sorted({*range(0, max(1, n - win), stride), max(0, n - win)})
            for i, a in enumerate(starts):
                if is_cancelled():
                    raise CancelledError()
                b = min(n, a + win)
                acc[:, :, a:b] += steps.run(f"part-{a}", lambda: work(drums[:, a:b])) * weight[: b - a]
                wsum[a:b] += weight[: b - a]
                on_progress((i + 1) / len(starts))
            acc /= np.maximum(wsum, 1e-8)
            out = dict(zip(self.parts, acc))
            out["toms"] = drums - out["kick"] - out["snare"] - out["cymbals"]
            return out
        finally:
            del model
            gc.collect()


class VoiceSplitter:
    name = "karaoke"
    parts = ["lead", "backing"]

    def __init__(self, models_dir: str, device: str = "cpu"):
        self.model = MdxOnnxSeparator(os.path.join(models_dir, "mdx"), device="cpu" if device == "auto" else device, specs=[KARAOKE])

    @staticmethod
    def available(models_dir: str) -> bool:
        return os.path.exists(os.path.join(models_dir, "mdx", KARAOKE.filename))

    def separate(self, vocals: np.ndarray, on_progress: Callable[[float], None] = lambda f: None,
                 is_cancelled: Callable[[], bool] = lambda: False, steps=NoSteps()) -> dict[str, np.ndarray]:
        n = vocals.shape[1]
        block = self.model.block_samples()
        stft = _Stft(KARAOKE.n_fft, KARAOKE.hop, KARAOKE.dim_f, KARAOKE.dim_t)
        backing = np.zeros((2, n), dtype=np.float32)
        try:
            for a in range(0, n, block):
                if is_cancelled():
                    raise CancelledError()
                b = min(n, a + block)
                backing[:, a:b] = steps.run(f"part-{a}", lambda: self.model.run_stem(KARAOKE, vocals, a, b, stft))
                on_progress(b / n)
            return {"lead": vocals - backing, "backing": backing}
        finally:
            self.model._sessions.clear()
            gc.collect()
