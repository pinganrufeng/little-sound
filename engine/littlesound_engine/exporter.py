"""Single-stem downloads and "Download all" (folder or ZIP)."""
from __future__ import annotations

import os
import shutil
import tempfile
import zipfile

from . import audio_io, naming
from .audio_io import ExportFormat
from .library import Library


def _song_folder_name(project: dict) -> str:
    parts = [naming.clean(project["name"])]
    if project.get("bpm"):
        parts.append(f"{round(float(project['bpm']))}BPM")
    if project.get("key"):
        parts.append(project["key"])
    return " – ".join(parts)


def export(lib: Library, project_id: str, items: list[dict], mode: str, lang: str, dest_root: str | None = None,
           on_progress=lambda done, total: None) -> dict:
    """items: [{stem, format, bit_depth, bitrate, sample_rate}]; mode: folder | zip.

    Returns {"paths": [...], "folder": str}.
    """
    project = lib.get(project_id)
    known = {s["id"] for s in project.get("stems", [])}
    dest_root = dest_root or lib.settings()["output_dir"]
    os.makedirs(dest_root, exist_ok=True)

    if mode == "zip":
        work = tempfile.mkdtemp(dir=lib.cache_dir)
    else:
        work = os.path.join(dest_root, _song_folder_name(project))
        os.makedirs(work, exist_ok=True)

    written = []
    for i, item in enumerate(items):
        stem = item["stem"]
        if stem not in known:
            raise ValueError(f"Unknown stem {stem}")
        fmt = ExportFormat.from_dict(item)
        name = naming.stem_filename(project["name"], stem, project.get("bpm"), project.get("key"), fmt.ext, lang)
        name = naming.unique(lambda n: os.path.exists(os.path.join(work, n)), name)
        dest = os.path.join(work, name)
        audio_io.export(lib.path(project_id, "stems", f"{stem}.wav"), dest, fmt)
        written.append(dest)
        on_progress(i + 1, len(items))

    if mode == "zip":
        zname = naming.unique(lambda n: os.path.exists(os.path.join(dest_root, n)), _song_folder_name(project) + ".zip")
        zpath = os.path.join(dest_root, zname)
        with zipfile.ZipFile(zpath, "w", compression=zipfile.ZIP_STORED) as z:  # audio barely compresses
            for p in written:
                z.write(p, os.path.basename(p))
        shutil.rmtree(work, ignore_errors=True)
        return {"paths": [zpath], "folder": dest_root}
    return {"paths": written, "folder": work}
