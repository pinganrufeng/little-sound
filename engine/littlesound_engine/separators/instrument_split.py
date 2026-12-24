"""Split an instrumental stem further into guitar, piano and the rest.

Uses the guitar and piano outputs of htdemucs_6s (exported to ONNX as
htdemucs_6s_gp.onnx). "Keys & other" is the instrumental minus guitar and piano,
so the three parts add back up to the instrumental exactly. Strings, pads and
synths stay in that part: no open model separates them well yet.
"""
from __future__ import annotations

import gc
import os
from typing import Callable

import numpy as np

from . import demucs_onnx as dm
from .base import CancelledError
from .steps import NoSteps

PARTS = ["guitar", "piano", "other"]


class InstrumentSplitter:
    name = "htdemucs_6s"
    parts = PARTS

    def __init__(self, models_dir: str, device: str = "cpu"):
        self.path = os.path.join(models_dir, "demucs", dm.SIX_FILE)
        self.device = device

    @staticmethod
    def available(models_dir: str) -> bool:
        return os.path.exists(os.path.join(models_dir, "demucs", dm.SIX_FILE))

    def separate(self, instrumental: np.ndarray, on_progress: Callable[[float], None] = lambda f: None,
                 is_cancelled: Callable[[], bool] = lambda: False, steps=NoSteps()) -> dict[str, np.ndarray]:
        model = dm.DemucsOnnx(self.path, self.device if self.device != "auto" else "cpu", low_memory=True)
        try:
            n = instrumental.shape[1]
            seg = dm.SEGMENT
            stride = int(seg * 0.75)
            weight = dm.segment_weight(seg)
            offsets = list(range(0, n, stride))
            k = len(dm.SIX_STEMS)
            acc = np.zeros((k, 2, n), dtype=np.float32)
            wsum = np.zeros(n, dtype=np.float32)
            for i, off in enumerate(offsets):
                if is_cancelled():
                    raise CancelledError()
                end = min(n, off + seg)
                lo = max(0, end - seg)  # real audio around a short last piece
                piece = instrumental[:, lo:end]
                acc[:, :, off:end] += steps.run(f"part-{off}", lambda: model.segment_all(piece, off - lo, end - off)) * weight[: end - off]
                wsum[off:end] += weight[: end - off]
                on_progress((i + 1) / len(offsets))
            acc /= np.maximum(wsum, 1e-8)
            out = {name: acc[j] for j, name in enumerate(dm.SIX_STEMS)}
            out["other"] = instrumental - acc.sum(axis=0)
            return out
        finally:
            del model
            gc.collect()
