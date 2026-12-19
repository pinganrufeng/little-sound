"""Single-stem downloads and "Download all" (folder or ZIP)."""
from __future__ import annotations

import os
import shutil
import tempfile
import zipfile

from . import audio_io, naming
from .audio_io import ExportFormat
from .library import Library


def _song_folder_name(project: dict, bpm=None) -> str:
    parts = [naming.clean(project["name"])]
    bpm = bpm or project.get("bpm")
    if bpm:
        parts.append(f"{round(float(bpm))}BPM")
    if project.get("key"):
        parts.append(project["key"])
    return " – ".join(parts)


def export(lib: Library, project_id: str, items: list[dict], mode: str, lang: str, dest_root: str | None = None,
           on_progress=lambda done, total: None, bpm: float | None = None) -> dict:
    """items: [{stem, format, bit_depth, bitrate, sample_rate}]; mode: folder | zip.

    bpm: export at this tempo instead of the song's own (pitch stays the same).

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
    known = {s["id"] for s in project.get("stems", [])}
    dest_root = dest_root or lib.settings()["output_dir"]
    os.makedirs(dest_root, exist_ok=True)

    if mode == "zip":
        work = tempfile.mkdtemp(dir=lib.cache_dir)
    else:
        work = os.path.join(dest_root, _song_folder_name(project, out_bpm))
        os.makedirs(work, exist_ok=True)

    written = []
    for i, item in enumerate(items):
        stem = item["stem"]
        if stem not in known:
            raise ValueError(f"Unknown stem {stem}")
        fmt = ExportFormat.from_dict(item)
        name = naming.stem_filename(project["name"], stem, out_bpm, project.get("key"), fmt.ext, lang)
        name = naming.unique(lambda n: os.path.exists(os.path.join(work, n)), name)
        dest = os.path.join(work, name)
        audio_io.export(lib.path(project_id, "stems", f"{stem}.wav"), dest, fmt, ratio)
        written.append(dest)
        on_progress(i + 1, len(items))

    if mode == "zip":
        zname = naming.unique(lambda n: os.path.exists(os.path.join(dest_root, n)), _song_folder_name(project, out_bpm) + ".zip")
        zpath = os.path.join(dest_root, zname)
        with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_STORED) as z:  # audio barely compresses
            for p in written:
                z.write(p, os.path.basename(p))
        shutil.rmtree(work, ignore_errors=True)
        return {"paths": [zpath], "folder": dest_root}
    return {"paths": written, "folder": work}
