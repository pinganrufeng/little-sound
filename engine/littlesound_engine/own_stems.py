"""Songs made from your own stems (no separation), and lining a stem up in time.

A song made here looks like any split song to the rest of the app:
    projects/<id>/source.flac        the mixdown of all the stems (for tempo, key, grid)
    projects/<id>/stems/<stem>.flac  every stem, all the same length, starting at 0:00
    project.json "stems": [{"id", "parent": None, "label", "color"}], "kind": "own"

Changing a stem never loses audio, and works on split songs too: the first change keeps the
stem as it came in stems_orig/<stem>.flac (stems_orig-clean/ for the cleaner split), and every
change is made from that copy, or from stems_orig/<stem>.swap.flac, a recording put in its
place. project.json holds "stem_shift" (seconds, + = later), "stem_trim" ([from, to]) and
"stem_swap" (the file's name).
"""
from __future__ import annotations

import os
import re
import shutil
import tempfile

import numpy as np

from . import analysis, audio_io
from .library import Library

MAX_STEMS = 32


def stem_id(label: str, taken: set[str]) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", label.lower()).strip("-")[:32] or "stem"
    sid, i = base, 2
    while sid in taken:
        sid = f"{base}-{i}"
        i += 1
    taken.add(sid)
    return sid


def _decode_own(path: str) -> np.ndarray:
    """[2, N] at 44.1 kHz. A mono file sounds as loud as in any player: ffmpeg alone would
    turn it down by 3 dB when it makes two channels of it."""
    a = audio_io.decode(path)
    return a * np.float32(2 ** 0.5) if audio_io.probe(path).channels == 1 else a


def create(lib: Library, name: str, stems: list[dict], progress=None) -> dict:
    """stems: [{"path", "file", "label", "color"}]. Returns the new project."""
    if not stems:
        raise ValueError("Add at least one stem.")
    if len(stems) > MAX_STEMS:
        raise ValueError(f"At most {MAX_STEMS} stems per song.")
    infos = [audio_io.probe(s["path"]) for s in stems]
    n = int(round(max(i.duration for i in infos) * audio_io.SR))
    if n < audio_io.SR // 2:
        raise ValueError("These files are too short.")
    bits = int(lib.settings().get("stem_bits", 16))
    tmp = tempfile.mkdtemp(prefix="ls-own-")
    try:
        mix = np.zeros((2, n), np.float32)
        decoded = []
        taken: set[str] = set()
        for k, s in enumerate(stems):
            a = _decode_own(s["path"])
            a = a[:, :n]
            if a.shape[1] < n:
                a = np.pad(a, ((0, 0), (0, n - a.shape[1])))
            sid = stem_id(s.get("label") or os.path.splitext(s["file"])[0], taken)
            g = audio_io.write_stem(os.path.join(tmp, f"{sid}.flac"), a, bits)
            mix += a
            decoded.append((sid, s, g, analysis.peaks(a, 6000)))
            del a
            if progress:
                progress((k + 1) / (len(stems) + 1))
        # the mixdown stands in for the original song
        mix_peak = float(np.abs(mix).max()) or 1.0
        src = os.path.join(tmp, "mixdown.flac")
        audio_io.write_stem(src, mix / max(1.0, mix_peak / 0.999), 16)
        y = audio_io.decode(src, sr=analysis.AN_SR, mono=True, max_seconds=240)[0]
        an = analysis.analyse(y)
        info = audio_io.probe(src).to_dict()
        project = lib.new_project(name.strip() or "My stems", src, info,
                                  {"bpm": None if an["bpm"] is None else round(float(an["bpm"])), "key": an["key"],
                                   "bpm_version": analysis.BPM_VERSION}, original_name=f"{name.strip() or 'My stems'} (own stems)")
        pid = project["id"]
        peaks, gains = {}, {}
        for sid, s, g, pk in decoded:
            shutil.move(os.path.join(tmp, f"{sid}.flac"), lib.path(pid, "stems", f"{sid}.flac"))
            peaks[sid] = pk
            if g > 1.0:
                gains[sid] = g
        project.update({
            "kind": "own",
            "stems": [{"id": sid, "parent": None, "label": (s.get("label") or sid)[:40], "color": s.get("color"),
                       "file": s.get("file")} for sid, s, _, _ in decoded],
            "stem_gain": gains,
            "status": "done",
            "backend": "own",
            "thumbnail": analysis.peaks(mix, 120),
            "length_samples": n,
        })
        lib.save(project)
        lib._write_json(lib.path(pid, "peaks.json"), peaks)
        return project
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def _read(path: str) -> np.ndarray:
    import soundfile as sf

    a, _ = sf.read(path, dtype="float32", always_2d=True)
    return a.T.copy()


def _orig_dir(lib: Library, pid: str, split: str) -> str:
    return lib.path(pid, "stems_orig" if split == "first" else f"stems_orig-{split}")


def change(lib: Library, pid: str, stem: str, shift: float | None = None, trim: list | None = None, swap: str | None = None,
           swap_name: str = "") -> dict:
    """Move, trim or swap one stem of the split in use. What is None stays as it is.

    shift: seconds later (negative: earlier) than it came. trim: [from, to] in song seconds,
    silent outside; [] is the whole stem. swap: a sound file to use instead; "" goes back to
    the song's own. The stem as it came is kept, and every change is made from it.
    """
    import json

    project = lib.get(pid)
    if stem not in [s["id"] for s in project.get("stems", [])]:
        raise KeyError(stem)
    if project.get("status") != "done":
        raise ValueError("The song is still being split.")
    if shift is not None and abs(shift) > 60:
        raise ValueError("A stem can move at most 60 seconds.")
    split = lib.split_of(project)
    cur = os.path.join(lib.stems_dir(pid, split), f"{stem}.flac")
    if not os.path.exists(cur):
        raise ValueError("Only FLAC stems can be changed. Open the song once so it is converted.")
    folder = _orig_dir(lib, pid, split)
    orig = os.path.join(folder, f"{stem}.flac")
    mine = os.path.join(folder, f"{stem}.swap.flac")
    os.makedirs(folder, exist_ok=True)
    gains = dict(project.get("stem_gain", {}))
    kept_gain = dict(project.get("orig_gain", {}))  # the original's own gain, while something else is in its place
    if not os.path.exists(orig):
        shutil.copy2(cur, orig + ".tmp")
        os.replace(orig + ".tmp", orig)
    n = _read(orig).shape[1] if swap else None
    names = dict(project.get("stem_swap", {}))
    bits = int(lib.settings().get("stem_bits", 16))
    if swap:
        a = _decode_own(swap)[:, :n]
        a = np.pad(a, ((0, 0), (0, n - a.shape[1])))
        g = audio_io.write_stem(mine + ".tmp.flac", a, bits)
        os.replace(mine + ".tmp.flac", mine)
        if stem not in names:
            kept_gain[stem] = float(gains.get(stem, 1.0))
        gains[stem] = g
        names[stem] = swap_name or os.path.basename(swap)
    elif swap == "" and stem in names:
        names.pop(stem)
        gains[stem] = kept_gain.pop(stem, 1.0)
        os.remove(mine)
    if gains.get(stem, 1.0) <= 1.0:
        gains.pop(stem, None)
    shifts = dict(project.get("stem_shift", {}))
    trims = dict(project.get("stem_trim", {}))
    if swap is not None:  # another recording starts with a clean slate
        shifts.pop(stem, None)
        trims.pop(stem, None)

    a = _read(mine if stem in names else orig)
    n = a.shape[1]
    if shift is not None:
        shifts[stem] = int(round(shift * audio_io.SR)) / audio_io.SR
    if trim is not None:
        if trim and not 0 <= trim[0] < trim[1]:
            raise ValueError("The end must come after the start.")
        trims[stem] = [round(float(trim[0]), 4), round(float(trim[1]), 4)] if trim else None
    k = int(round(shifts.get(stem, 0) * audio_io.SR))
    out = np.zeros_like(a)
    if 0 <= k < n:
        out[:, k:] = a[:, : n - k]
    elif -n < k < 0:
        out[:, : n + k] = a[:, -k:]
    if trims.get(stem):
        x, y = (min(n, int(round(t * audio_io.SR))) for t in trims[stem])
        fade = min(220, (y - x) // 2)  # 5 ms, so the cut doesn't click
        ramp = np.linspace(0, 1, fade, dtype=np.float32)
        if x > 0:
            out[:, :x] = 0
            out[:, x: x + fade] *= ramp
        if y < n:
            out[:, y:] = 0
            out[:, y - fade: y] *= ramp[::-1]
    tmp = cur + ".tmp.flac"
    audio_io.write_stem(tmp, out, bits)  # already within full scale: the stored gain still applies
    os.replace(tmp, cur)
    project = lib.get(pid)  # it may have been renamed meanwhile
    project["stem_shift"] = {s: v for s, v in shifts.items() if v}
    project["stem_trim"] = {s: v for s, v in trims.items() if v}
    project["stem_swap"] = names
    project["orig_gain"] = kept_gain
    project["stem_gain"] = gains
    project["rev"] = int(project.get("rev", 0)) + 1  # new audio: players fetch it again
    project["edits"] = int(project.get("edits", 0)) + 1  # and its notes are listened to again
    lib.save(project)
    pk_path = lib.peaks_path(pid, split)
    peaks = {}
    if os.path.exists(pk_path):
        with open(pk_path, encoding="utf-8") as f:
            peaks = json.load(f)
    peaks[stem] = analysis.peaks(out, 6000)
    lib._write_json(pk_path, peaks)
    shutil.rmtree(lib.path(pid, "tempo"), ignore_errors=True)  # tempo/key copies are out of date
    return project


def original(lib: Library, pid: str, stem: str, split: str = "first") -> tuple[str, float]:
    """The stem as it was split, whatever was done to it since, and its gain."""
    p = lib.get(pid)
    doc = p if lib.split_of(p) == split else p.get("sets", {}).get(split, {})
    gain = doc.get("orig_gain", {}).get(stem) or doc.get("stem_gain", {}).get(stem, 1.0)
    path = os.path.join(_orig_dir(lib, pid, split), f"{stem}.flac")
    return (path if os.path.exists(path) else lib.play_path(pid, stem, split)), float(gain)


# ---- auto-align ------------------------------------------------------------------
ENV_SR = 8000
HOP = 40  # 5 ms


def _onsets(y: np.ndarray) -> np.ndarray:
    """Where the sound starts getting louder, every 5 ms."""
    m = len(y) // HOP
    fr = y[: m * HOP].reshape(m, HOP)
    e = np.log1p(100 * np.sqrt((fr ** 2).mean(axis=1)))
    d = np.diff(e, prepend=e[:1])
    d = np.maximum(d, 0)
    return d - d.mean()


def _xcorr(a: np.ndarray, b: np.ndarray, max_lag: int) -> tuple[np.ndarray, np.ndarray]:
    """corr[l] = sum a[t] * b[t + l] for l in -max_lag..max_lag, with the FFT."""
    n = len(a) + len(b)
    size = 1 << (n - 1).bit_length()
    c = np.fft.irfft(np.conj(np.fft.rfft(a, size)) * np.fft.rfft(b, size), size)
    lags = np.arange(-max_lag, max_lag + 1)
    return lags, c[lags % size]


def suggest_shift(lib: Library, pid: str, stem: str, ref: str | None = None, max_seconds: float = 3.0) -> dict:
    """How far to move `stem` so it lines up with the other stems (or with one
    stem, `ref`). Returns the new total shift (seconds, as for shift()) and how
    sure we are (0–1). Music repeats every beat, so this is a suggestion to listen
    to, not a fact: lining up with one clear stem (drums, a click) works best."""
    project = lib.get(pid)
    ids = [s["id"] for s in project.get("stems", []) if not any(c.get("parent") == s["id"] for c in project["stems"])]
    if stem not in ids or len(ids) < 2:
        raise ValueError("Auto-align needs at least two stems.")
    if ref:
        if ref not in ids or ref == stem:
            raise ValueError("Pick another stem to line up with.")
        ids = [stem, ref]
    ys = {s: audio_io.decode(lib.play_path(pid, s), sr=ENV_SR, mono=True)[0] for s in ids}
    n = min(len(y) for y in ys.values())
    me = ys.pop(stem)[:n]
    rest = sum(y[:n] for y in ys.values())
    a, b = _onsets(rest), _onsets(me)
    if not np.any(a) or not np.any(b):
        return {"shift": project.get("stem_shift", {}).get(stem, 0.0), "move": 0.0, "confidence": 0.0}
    # music repeats every beat, so a stem one beat off matches almost as well as one
    # in place: search within half a beat (small offsets, like an export delay) and
    # leave whole beats to the beat buttons and your ears
    if project.get("bpm"):
        max_seconds = min(max_seconds, 0.45 * 60.0 / float(project["bpm"]))
    max_lag = int(max_seconds * ENV_SR / HOP)
    lags, c = _xcorr(b, a, max_lag)  # c[l] large when me[t] lines up with rest[t + l]
    i = int(np.argmax(c))
    lag = int(lags[i])
    # music repeats every beat, so a stem that is already in place can also match
    # one beat off: keep it where it is unless another position is clearly better
    c0 = float(c[max_lag])
    if c0 >= 0.8 * float(c[i]):
        i, lag = max_lag, 0
    # confidence: how far the best match stands out from the rest
    others = np.delete(c, slice(max(0, i - 10), i + 11))  # ±50 ms
    spread = float(others.std()) or 1e-9
    z = (float(c[i]) - float(others.mean())) / spread
    conf = float(np.clip((z - 3) / 5, 0, 1))
    # a second, almost-as-good position (one beat away, say) means we can't tell
    second = float(others.max()) if others.size else 0.0
    best = float(c[i])
    if best > 0:
        conf = min(conf, float(np.clip((best - second) / (0.25 * best), 0, 1)))
    # between two 5 ms steps: fit a parabola through the peak and its neighbours
    frac = 0.0
    if 0 < i < len(c) - 1:
        y0, y1, y2 = float(c[i - 1]), float(c[i]), float(c[i + 1])
        den = y0 - 2 * y1 + y2
        if den < 0:
            frac = float(np.clip(0.5 * (y0 - y2) / den, -0.5, 0.5))
    move = (lag + frac) * HOP / ENV_SR  # the rest is `move` s later than this stem: move it later by that much
    cur = float(project.get("stem_shift", {}).get(stem, 0.0))
    return {"shift": round(cur + move, 4), "move": round(move, 4), "confidence": round(conf, 2)}
