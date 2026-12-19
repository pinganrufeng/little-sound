from __future__ import annotations

from typing import Callable, Dict

import numpy as np

StemResult = Dict[str, np.ndarray]
OnBlock = Callable[[int, int, StemResult], None]


class CancelledError(Exception):
    """Raised when the user cancels a separation."""


class Separator:
    name = "base"
    stems: list[str] = []

    def separate(
        self,
        mix: np.ndarray,
        on_progress: Callable[[float], None] = lambda f: None,
        is_cancelled: Callable[[], bool] = lambda: False,
        on_block: "OnBlock | None" = None,
    ) -> StemResult:
        """mix: float32 [2, N] at 44.1 kHz. on_progress gets 0..1. Returns {stem: [2, N]}."""
        raise NotImplementedError
