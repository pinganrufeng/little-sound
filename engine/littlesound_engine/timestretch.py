"""Tempo changes that keep a song's stems locked together.

Changing the speed without the pitch means cutting the sound into short overlapping pieces
and laying them down closer together or further apart, moving each piece a few milliseconds
so its waves meet those of the piece before (WSOLA). When every stem is done by itself (as
FFmpeg's atempo does), every stem moves its pieces differently, and drums and bass that hit
together end up as much as 20 ms apart. Here the pieces' places are found once, from all the
stems together, and every stem uses the same ones. A stem may still move a piece by up to
2 ms from there, to keep its own tone smooth; drums never do.
"""
from __future__ import annotations

import threading
from collections import OrderedDict

import numpy as np

VERSION = 2  # raise it when the result changes, so copies made earlier are made again
WIN = 2048
HOP = WIN // 2
SEARCH = 480  # ±11 ms: one whole period down to 46 Hz
FINE = 88  # ±2 ms
NEAR = 0.15  # how strongly a piece is held near its right time
_FFT = 2048
_WINDOW = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(WIN) / WIN)).astype(np.float32)
_PAD = WIN + SEARCH + FINE


def _best(x: np.ndarray, cum: np.ndarray, at: int, want: np.ndarray, reach: int) -> int:
    """Where, within `reach` of `at`, x looks most like `want` (HOP samples)."""
    lo = at - reach
    if float(np.dot(want, want)) < 1e-9:
        return at
    area = x[lo: at + reach + HOP]
    c = np.fft.irfft(np.fft.rfft(area, _FFT) * np.conj(np.fft.rfft(want, _FFT)), _FFT)[: 2 * reach + 1]
    e = cum[lo + HOP: at + reach + HOP + 1] - cum[lo: at + reach + 1]
    fit = c / np.sqrt(np.maximum(e, 1e-9) * float(np.dot(want, want)))  # -1 … 1
    # between places that fit about as well, the one nearest to the right time wins
    return lo + int(np.argmax(fit - NEAR * (np.arange(-reach, reach + 1) / reach) ** 2))


def _plan(n: int, factor: float) -> tuple[int, np.ndarray]:
    """The length of the result, and where each piece would start if nothing had to match."""
    out = int(round(n / factor))
    starts = np.arange(-HOP, out, HOP)
    return out, np.round((starts + HOP) * factor - HOP).astype(np.int64)


def _padded(x: np.ndarray) -> np.ndarray:
    return np.pad(x, [(0, 0)] * (x.ndim - 1) + [(_PAD, _PAD + WIN)])


def _places(mono: np.ndarray, spots: np.ndarray, reach: int) -> np.ndarray:
    x = _padded(mono)
    cum = np.concatenate([[0.0], np.cumsum(x.astype(np.float64) ** 2)])
    last = x.shape[0] - WIN - reach - 1
    out = np.empty(len(spots), np.int64)
    prev = None
    for k, s in enumerate(spots):
        at = min(max(int(s) + _PAD, reach), last)
        if prev is not None and reach:
            at = _best(x, cum, at, x[prev + HOP: prev + WIN], reach)
        out[k] = prev = at
    return out - _PAD


def common_places(mono: np.ndarray, factor: float) -> np.ndarray:
    """The pieces' places for a whole song. `mono`: all its stems added up."""
    return _places(mono, _plan(mono.shape[0], factor)[1], SEARCH)


def stretch(x: np.ndarray, factor: float, places: np.ndarray, fine: bool = True) -> np.ndarray:
    """[channels, N] -> [channels, N / factor]; factor > 1 is faster."""
    n = x.shape[1]
    length, spots = _plan(n, factor)
    # the song's places can be for a slightly longer or shorter sum of stems
    places = places[: len(spots)] if len(places) >= len(spots) else np.concatenate([places, spots[len(places):]])
    if fine:
        places = _places(x.mean(axis=0), places, FINE)
    src = _padded(x)
    top = src.shape[1] - WIN
    out = np.zeros((x.shape[0], length + 2 * WIN), np.float32)
    for k, p in enumerate(places):
        a = min(max(int(p) + _PAD, 0), top)
        out[:, k * HOP: k * HOP + WIN] += src[:, a: a + WIN] * _WINDOW
    return out[:, HOP: HOP + length]


# ---- places are kept for a while: a song's stems ask for the same ones, one by one ----
_kept: "OrderedDict[tuple, np.ndarray]" = OrderedDict()
_lock = threading.Lock()


def places_for(key: tuple, factor: float, load_mono) -> np.ndarray:
    key = (*key, round(factor, 9))
    with _lock:  # the second stem waits for the first one's result
        if key not in _kept:
            _kept[key] = common_places(load_mono(), factor)
            while len(_kept) > 8:
                _kept.popitem(last=False)
        _kept.move_to_end(key)
        return _kept[key]
