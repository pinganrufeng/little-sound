"""The finished steps of a long split, kept on disk so it can go on after a stop.

A split is a row of model runs. Each result is written to its own file as soon as it is
ready; when the same split starts again, those steps are read back instead of run again,
and the result is the same to the last bit. The folder is deleted when the split is done.
"""
from __future__ import annotations

import json
import os
import shutil
from typing import Callable

import numpy as np


class Steps:
    def __init__(self, folder: str, key: dict):
        """`key`: what the results depend on (song, model…). Steps made from anything else are thrown away."""
        self.dir = folder
        self.fresh = 0  # steps really run this time
        self.reused = 0
        note = read_note(folder)
        if note.get("key") != key:
            shutil.rmtree(folder, ignore_errors=True)
            note = {}
        os.makedirs(folder, exist_ok=True)
        self.note = {"key": key, "progress": note.get("progress", 0.0)}
        self._write_note()

    def _write_note(self) -> None:
        tmp = os.path.join(self.dir, "note.json.tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(self.note, f)
        os.replace(tmp, os.path.join(self.dir, "note.json"))

    def path(self, name: str) -> str:
        return os.path.join(self.dir, f"{name}.npy")

    def has(self, name: str) -> bool:
        return os.path.exists(self.path(name))

    def run(self, name: str, work: Callable[[], np.ndarray]) -> np.ndarray:
        if self.has(name):
            self.reused += 1
            return np.load(self.path(name))
        out = work()
        tmp = self.path(name) + ".tmp"
        with open(tmp, "wb") as f:
            np.save(f, out)
        os.replace(tmp, self.path(name))  # there whole, or not at all
        self.fresh += 1
        return out

    def progress(self, frac: float) -> None:
        if frac - self.note["progress"] >= 0.01:
            self.note["progress"] = round(frac, 3)
            self._write_note()


def read_note(folder: str) -> dict:
    try:
        with open(os.path.join(folder, "note.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


class NoSteps:
    """For callers that don't keep anything (tests, one-off use)."""

    fresh, reused = 1, 0

    def has(self, name: str) -> bool:
        return False

    def run(self, name: str, work: Callable[[], np.ndarray]) -> np.ndarray:
        return work()

    def progress(self, frac: float) -> None:
        pass
