"""The Reference workspace: numbers that say how two songs differ, as a whole and stem by stem.

Loudness follows ITU-R BS.1770 (LUFS: K-weighting, 400 ms blocks, -70 and -10 dB gates).
"""
from __future__ import annotations

import json
import os

import numpy as np

from . import audio_io

SR = audio_io.SR
VERSION = 1
# third-octave centres from 25 Hz to 16 kHz
CENTRES = [round(1000 * 2 ** (k / 3), 1) for k in range(-16, 13)]


def _biquad(f: np.ndarray, b: tuple, a: tuple) -> np.ndarray:
    z = np.exp(-2j * np.pi * f / SR)
    return (b[0] + b[1] * z + b[2] * z * z) / (1 + a[0] * z + a[1] * z * z)


def _k_weight(f: np.ndarray) -> np.ndarray:
    """BS.1770's two filters, worked out for 44.1 kHz from their analogue form."""
    g, q, fc = 3.999843853973347, 0.7071752369554196, 1681.974450955533
    k = np.tan(np.pi * fc / SR)
    vh, vb = 10 ** (g / 20), (10 ** (g / 20)) ** 0.4996667741545416
    d = 1 + k / q + k * k
    shelf = _biquad(f, ((vh + vb * k / q + k * k) / d, 2 * (k * k - vh) / d, (vh - vb * k / q + k * k) / d), (2 * (k * k - 1) / d, (1 - k / q + k * k) / d))
    q, fc = 0.5003270373238773, 38.13547087602444
    k = np.tan(np.pi * fc / SR)
    d = 1 + k / q + k * k
    return shelf * _biquad(f, (1.0, -2.0, 1.0), (2 * (k * k - 1) / d, (1 - k / q + k * k) / d))


def loudness_blocks(x: np.ndarray) -> np.ndarray:
    """Mean square after K-weighting of every 400 ms, one every 100 ms, both channels added."""
    hop = SR // 10
    size, over = 60 * SR, SR  # a minute at a time, with a second of run-in for the filters
    sums = []
    for a in range(0, x.shape[1], size):
        lo = max(0, a - over)
        y = x[:, lo : a + size].astype(np.float64)
        n = y.shape[1] + over
        f = np.fft.rfftfreq(n, 1 / SR)
        y = np.fft.irfft(np.fft.rfft(y, n) * _k_weight(f), n)[:, a - lo : y.shape[1]]
        m = y.shape[1] // hop
        sums.append((y[:, : m * hop].reshape(2, m, hop) ** 2).mean(axis=2).sum(axis=0))
    p = np.concatenate(sums) if sums else np.zeros(0)
    return np.convolve(p, np.ones(4) / 4, mode="valid") if len(p) >= 4 else p


def lufs(p: np.ndarray) -> float:
    db = lambda v: -0.691 + 10 * np.log10(np.maximum(v, 1e-12))  # noqa: E731
    p = p[db(p) > -70]
    if not len(p):
        return -70.0
    p = p[db(p) > db(p.mean()) - 10]
    return round(float(db(p.mean())), 2)


def measure(x: np.ndarray) -> dict:
    """x: [2, N] at 44.1 kHz."""
    peak = float(np.abs(x).max()) if x.size else 0.0
    blocks = loudness_blocks(x)
    loud = lufs(blocks)
    # how the sound is spread over the frequencies, and how wide each part is
    n = 8192
    mid, side = (x[0] + x[1]) / 2, (x[0] - x[1]) / 2
    win = np.hanning(n).astype(np.float32)
    pm = np.zeros(n // 2 + 1)
    ps = np.zeros(n // 2 + 1)
    step = max(n, x.shape[1] // 1200)  # at most 1200 looks, spread over the song
    for a in range(0, max(1, x.shape[1] - n), step):
        pm += np.abs(np.fft.rfft(mid[a : a + n] * win, n)) ** 2 if len(mid[a : a + n]) == n else 0
        ps += np.abs(np.fft.rfft(side[a : a + n] * win, n)) ** 2 if len(mid[a : a + n]) == n else 0
    f = np.fft.rfftfreq(n, 1 / SR)
    total = pm + ps
    df = f[1]
    bands = []
    for c in CENTRES:
        lo, hi = c / 2 ** (1 / 6), c * 2 ** (1 / 6)
        # a narrow band can sit between two lines of the spectrum: weigh them by their overlap
        w = np.clip(np.minimum(hi, f + df / 2) - np.maximum(lo, f - df / 2), 0, df) / df
        bands.append(float((total * w).sum()))
    b = np.array(bands)
    b = 10 * np.log10(b / (b.sum() + 1e-20) + 1e-7)
    short = blocks[blocks > 10 ** ((loud - 20 + 0.691) / 10)]
    spread = 10 * np.log10(np.percentile(short, 95) / np.percentile(short, 10)) if len(short) > 10 else 0.0
    return {
        "lufs": loud,
        "peak": round(float(20 * np.log10(peak + 1e-9)), 2),
        "punch": round(float(20 * np.log10(peak + 1e-9)) - loud, 2),  # peak to loudness
        "range": round(float(spread), 2),
        "width": round(float(ps.sum() / (total.sum() + 1e-20)), 4),  # the share that is not the same on both sides
        "bands": [round(float(v), 2) for v in b],
    }


def whole(lib, pid: str) -> np.ndarray:
    """The song as it came in, or all its stems together when that file is gone."""
    p = lib.get(pid)
    src = lib.source_path(pid)
    if src and p.get("kind") != "own":
        return audio_io.decode(src)
    gains, parents = p.get("stem_gain", {}), {s.get("parent") for s in p["stems"]}
    parts = [audio_io.decode(lib.play_path(pid, s["id"])) * np.float32(gains.get(s["id"], 1.0)) for s in p["stems"] if s["id"] not in parents]
    out = np.zeros((2, max(x.shape[1] for x in parts)), np.float32)
    for x in parts:
        out[:, : x.shape[1]] += x
    return out


def song(lib, pid: str) -> dict:
    """The whole mix and each stem that is playing now, measured once and remembered."""
    p = lib.get(pid)
    if p.get("status") != "done":
        raise ValueError("The song is still being split.")
    ids = [s["id"] for s in p["stems"]]  # the wholes too: "drums" can be compared when one song has its parts
    key = [VERSION, p.get("rev", 0), p.get("edits", 0), lib.split_of(p), ids]
    path = lib.path(pid, "measure.json")
    try:
        with open(path, encoding="utf-8") as f:
            kept = json.load(f)
        if kept["key"] == key:
            return kept["data"]
    except (OSError, ValueError, KeyError):
        pass
    gains = p.get("stem_gain", {})
    out = {"mix": measure(whole(lib, pid))}
    for sid in ids:
        out[sid] = measure(audio_io.decode(lib.play_path(pid, sid)) * np.float32(gains.get(sid, 1.0)))
    data = {"centres": CENTRES, "parts": out}
    lib._write_json(path, {"key": key, "data": data})
    return data
