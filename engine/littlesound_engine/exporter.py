"""Single-stem downloads and "Download all" (folder or ZIP)."""
from __future__ import annotations

import json
import os
import shutil
import tempfile
import zipfile

from . import audio_io, midi, naming, timestretch
from .audio_io import ExportFormat
from .library import Library


NOTES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
FLATS = {"Db": "C#", "Eb": "D#", "Gb": "F#", "Ab": "G#", "Bb": "A#"}


def transpose_key(key, semitones: float):
    """'Am' up 2 -> 'Bm'. Keys that can't be read, or non-whole shifts, come back as they are."""
    if not key or abs(semitones) < 1e-3 or abs(semitones - round(semitones)) > 1e-3:
        return key
    if "/" in key:  # a chord over another bass note
        return "/".join(transpose_key(part, semitones) for part in key.split("/"))
    root = key[:2] if len(key) > 1 and key[1] in "#b" else key[:1]
    rest = key[len(root):]
    root = FLATS.get(root, root)
    if root not in NOTES:
        return key
    return NOTES[(NOTES.index(root) + int(round(semitones))) % 12] + rest


def _song_folder_name(project: dict, bpm=None, key=None) -> str:
    parts = [naming.clean(project["name"])]
    bpm = bpm or project.get("bpm")
    if bpm:
        parts.append(f"{round(float(bpm))}BPM")
    key = key or project.get("key")
    if key:
        parts.append(key)
    return " – ".join(parts)


def save_arrangement(lib: Library, project_id: str, wav: str, name: str, fmt: ExportFormat, gain: float = 1.0,
                     bpm: float | None = None, semitones: float = 0.0) -> dict:
    """Save an arrangement the app rendered (`wav`, already at its tempo and key) as one file
    in the output folder. Never writes over an earlier one."""
    project = lib.get(project_id)
    dest_root = lib.settings()["output_dir"]
    os.makedirs(dest_root, exist_ok=True)
    fname = naming.stem_filename(project["name"], name, bpm or project.get("bpm"), transpose_key(project.get("key"), semitones), fmt.ext, label=name)
    dest = os.path.join(dest_root, naming.unique(lambda n: os.path.exists(os.path.join(dest_root, n)), fname))
    try:
        audio_io.export(wav, dest, fmt, gain=min(1.0, max(0.0, gain)))
    except Exception:
        if os.path.exists(dest):
            os.remove(dest)  # half-written
        raise
    return {"paths": [dest], "folder": dest_root}


def export(lib: Library, project_id: str, items: list[dict], mode: str, lang: str, dest_root: str | None = None,
           on_progress=lambda done, total: None, bpm: float | None = None, semitones: float = 0.0,
           part: tuple[float, float] | None = None, part_name: str = "") -> dict:
    """items: [{stem, format, bit_depth, bitrate, sample_rate}]; mode: folder | zip.

    bpm: export at this tempo instead of the song's own (pitch stays the same).
    semitones: export in another key (tempo stays the same).
    part: only from … to … (seconds at the song's own tempo), named `part_name` ("Bars 5-12").

    Returns {"paths": [...], "folder": str}.
    """
    project = lib.get(project_id)
    ratio = 1.0
    if bpm:
        if not project.get("bpm"):
            raise ValueError("This song has no detected tempo to change from.")
        if not 20 <= float(bpm) <= 400:
            raise ValueError("Tempo must be between 20 and 400 BPM.")
        ratio = float(bpm) / float(project["bpm"])
    out_bpm = round(float(bpm), 1) if bpm else project.get("bpm")
    semitones = float(semitones or 0)
    if abs(semitones) > 12:
        raise ValueError("Key change must be within 12 semitones.")
    out_key = transpose_key(project.get("key"), semitones)
    if part:
        part = (float(part[0]), float(part[1]))
        if not 0 <= part[0] < part[1] or part[0] >= float(project["info"]["duration"]):
            raise ValueError("Those bars are outside the song.")
    gains = project.get("stem_gain", {})
    known = {s["id"] for s in project.get("stems", [])}
    dest_root = dest_root or lib.settings()["output_dir"]
    os.makedirs(dest_root, exist_ok=True)

    if mode == "zip":
        work = tempfile.mkdtemp(dir=lib.cache_dir)
    else:
        work = os.path.join(dest_root, _song_folder_name(project, out_bpm, out_key))
        os.makedirs(work, exist_ok=True)

    written = []
    for i, item in enumerate(items):
        stem = item["stem"]
        if stem not in known:
            raise ValueError(f"Unknown stem {stem}")
        fmt = ExportFormat.from_dict(item)
        label = next((x.get("label") for x in project.get("stems", []) if x["id"] == stem), None)  # your own stems
        name = naming.stem_filename(project["name"], stem, out_bpm, out_key, fmt.ext, lang, label, part_name if part else "")
        name = naming.unique(lambda n: os.path.exists(os.path.join(work, n)), name)
        dest = os.path.join(work, name)
        audio_io.export(lib.stem_path(project_id, stem), dest, fmt, ratio, semitones, float(gains.get(stem, 1.0)), part,
                        together=lib.together(project_id, stem) if ratio != 1 or semitones else None)
        written.append(dest)
        on_progress(i + 1, len(items))

    if mode == "zip":
        zname = naming.unique(lambda n: os.path.exists(os.path.join(dest_root, n)), _song_folder_name(project, out_bpm, out_key) + ".zip")
        zpath = os.path.join(dest_root, zname)
        with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_STORED) as z:  # audio barely compresses
            for p in written:
                z.write(p, os.path.basename(p))
        shutil.rmtree(work, ignore_errors=True)
        return {"paths": [zpath], "folder": dest_root}
    return {"paths": written, "folder": work}


def for_drag(lib: Library, project_id: str, stems: list[str], lang: str = "en", bpm: float | None = None, semitones: float = 0.0) -> dict:
    """Stems as files another program can keep using, so they go in the output folder and
    not in a cache. A stem that was already made this way is used again, not made twice."""
    project = lib.get(project_id)
    fmt = dict(lib.settings()["export"])
    if fmt.get("format") not in ("wav", "aiff", "flac"):
        fmt.update(format="wav", bit_depth=24)  # MP3 and AAC add a little silence at the start: never in time
    if bpm and project.get("bpm") and abs(float(bpm) - float(project["bpm"])) < 1e-6:
        bpm = None
    index = lib.path(project_id, "drag.json")
    made = {}
    if os.path.exists(index):
        with open(index, encoding="utf-8") as f:
            made = json.load(f)
    dest_root = lib.settings()["output_dir"]

    def key(stem: str) -> str:
        st = os.stat(lib.stem_path(project_id, stem))
        return json.dumps([stem, lib.split_of(project), st.st_size, st.st_mtime_ns, project["name"], project.get("bpm"), project.get("key"), bpm,
                           semitones, timestretch.VERSION, fmt["format"], fmt.get("bit_depth"), fmt.get("sample_rate"), lang, dest_root], ensure_ascii=False)

    def ready(stem: str) -> str | None:
        path, size, mtime = made.get(key(stem)) or (None, 0, 0)
        if not path or not os.path.exists(path):
            return None
        st = os.stat(path)
        return path if (st.st_size, st.st_mtime_ns) == (size, mtime) else None  # changed since: leave that file alone

    known = {s["id"] for s in project.get("stems", [])}
    for s in stems:
        if s not in known:
            raise ValueError(f"Unknown stem {s}")
    missing = [s for s in stems if not ready(s)]
    if missing:
        out = export(lib, project_id, [{**fmt, "stem": s} for s in missing], "folder", lang, bpm=bpm, semitones=semitones)
        for s, path in zip(missing, out["paths"]):
            st = os.stat(path)
            made[key(s)] = [path, st.st_size, st.st_mtime_ns]
        lib._write_json(index, made)
    paths = [ready(s) for s in stems]
    return {"paths": paths, "folder": os.path.dirname(paths[0])}


def save_notes(lib: Library, project_id: str, what: str, kind: str, label: str, items: list | None, text: str = "",
               bpm: float | None = None, semitones: float = 0.0) -> dict:
    """The notes of a stem or the chords (`items`, song time and key) as MIDI, or `text` as a
    chord chart, in the output folder at the tempo and key you hear."""
    project = lib.get(project_id)
    root = lib.settings()["output_dir"]
    os.makedirs(root, exist_ok=True)
    own = float(project.get("bpm") or 120)
    out_bpm = float(bpm or own)
    if not 20 <= out_bpm <= 400:
        raise ValueError("Tempo must be between 20 and 400 BPM.")
    st = int(round(semitones))
    if kind not in ("midi", "text"):
        raise ValueError("kind must be midi or text")
    name = naming.stem_filename(project["name"], what, out_bpm if project.get("bpm") else None, transpose_key(project.get("key"), st),
                                "mid" if kind == "midi" else "txt", label=label)
    dest = os.path.join(root, naming.unique(lambda n: os.path.exists(os.path.join(root, n)), name))
    if kind == "text":
        with open(dest, "w", encoding="utf-8-sig", newline="\r\n") as f:  # opens right in Notepad, 中文 too
            f.write(text)
    elif what == "chords":
        notes = [(a, b, p + st, 0.6) for a, b, n in items for p in midi.chord_notes(n)]
        midi.write(dest, label, notes, own, out_bpm, [(a, transpose_key(n, st)) for a, _, n in items if n])
    else:
        midi.write(dest, label, [(a, b, p + st, v) for a, b, p, v in items], own, out_bpm)
    return {"paths": [dest], "folder": root}
