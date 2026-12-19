"""Hybrid Transformer Demucs (htdemucs) through PyTorch.

Used when the htdemucs weights and PyTorch are installed; it is the cleanest
main split. The weights are read only from the local models folder, never
downloaded here.
"""
from __future__ import annotations

import os
from pathlib import Path
from typing import Callable

import numpy as np

from .base import CancelledError, Separator, StemResult

WEIGHTS = "955717e8-8726d21a.th"
NAME = "htdemucs"


class DemucsSeparator(Separator):
    name = "htdemucs"
    stems = ["vocals", "drums", "bass", "instrumental"]

    def __init__(self, model_dir: str, device: str = "auto", shifts: int = 0, model=None):
        self.model_dir = model_dir
        self.device_pref = device
        self.shifts = shifts
        self._model = model

    @classmethod
    def available(cls, model_dir: str) -> bool:
        if not os.path.exists(os.path.join(model_dir, WEIGHTS)):
            return False
        try:
            import demucs  # noqa: F401
            import torch  # noqa: F401
        except ImportError:
            return False
        return True

    def _device(self):
        import torch

        if self.device_pref != "cpu" and torch.cuda.is_available():
            return "cuda"
        if self.device_pref != "cpu":
            try:
                import torch_directml  # type: ignore

                return torch_directml.device()
            except ImportError:
                pass
        return "cpu"

    def _load(self):
        if self._model is None:
            from demucs.pretrained import get_model

            self._model = get_model(NAME, repo=Path(self.model_dir))
            self._model.eval()
        return self._model

    def separate(
        self,
        mix: np.ndarray,
        on_progress: Callable[[float], None] = lambda f: None,
        is_cancelled: Callable[[], bool] = lambda: False,
        on_block=None,  # htdemucs works on the whole song; no early listening
    ) -> StemResult:
        import torch
        from demucs.apply import apply_model

        model = self._load()
        shifts = max(self.shifts, 1)
        n = mix.shape[1]
        segment = int(float(getattr(model, "segment", 7.8)) * 44100)

        def callback(d: dict):
            if is_cancelled():
                raise CancelledError()
            if d.get("state") != "end":
                return
            models = d.get("models", 1) or 1
            frac_in = min((d.get("segment_offset", 0) + segment) / n, 1.0)
            frac = (d.get("model_idx_in_bag", 0) + (d.get("shift_idx", 0) + frac_in) / shifts) / models
            on_progress(min(frac, 1.0))

        x = torch.from_numpy(np.ascontiguousarray(mix))
        ref = x.mean(0)
        mean, std = ref.mean(), ref.std() + 1e-8
        with torch.no_grad():
            est = apply_model(
                model, ((x - mean) / std)[None], shifts=self.shifts, split=True, overlap=0.25,
                device=self._device(), callback=callback,
            )[0]
        est = est * std + mean
        out = {name: est[i].cpu().numpy().astype(np.float32) for i, name in enumerate(model.sources)}
        # every non-vocal, non-drum, non-bass part becomes Instrumental
        out["instrumental"] = mix - out["vocals"] - out["drums"] - out["bass"]
        out.pop("other", None)
        return out
