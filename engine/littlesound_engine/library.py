"""Projects, settings and storage, all kept on this computer.

Layout of the data folder:
    settings.json
    incoming/                 files dropped in, before a split
    projects/<id>/project.json
    projects/<id>/source.<ext>      copy of the original (removed by "keep stems only")
    projects/<id>/stems/<stem>.wav  32-bit float, full length, starts at 0:00
    projects/<id>/preview/<stem>.wav 16-bit copies for playback in the app
    cache/                    exports staged for download, ZIP files
"""
from __future__ import annotations

import json
import os
import shutil
import sys
import threading
import time
import uuid

DEFAULT_SETTINGS = {
    "language": None,  # None until chosen on the splash screen
    "theme": "dark",
    "export": {"format": "wav", "bit_depth": 24, "bitrate": 320, "sample_rate": 44100},
    "output_dir": None,
    "device": "auto",  # auto | gpu | cpu
    "model": "auto",  # auto | hq | htdemucs | mdx
    "models_dir": None,
    "update_check": False,  # the only network feature; off by default and not used in v1
    "speed": {},  # measured seconds of processing per second of audio, per backend+device
}


def default_data_dir() -> str:
    if os.environ.get("LITTLESOUND_DATA"):
        return os.environ["LITTLESOUND_DATA"]
    if sys.platform == "win32":
        base = os.environ.get("APPDATA", os.path.expanduser("~"))
        return os.path.join(base, "PinganrufengStudios", "LittleSound")
    if sys.platform == "darwin":
        return os.path.expanduser("~/Library/Application Support/LittleSound")
    return os.path.expanduser("~/.local/share/littlesound")


def default_output_dir() -> str:
    music = os.path.join(os.path.expanduser("~"), "Music")
    return os.path.join(music if os.path.isdir(music) else os.path.expanduser("~"), "Little Sound")


def _dir_size(path: str) -> int:
    total = 0
    for root, _, files in os.walk(path):
        for f in files:
            try:
                total += os.path.getsize(os.path.join(root, f))
            except OSError:
                pass
    return total


class Library:
    def __init__(self, data_dir: str | None = None):
        self.root = data_dir or default_data_dir()
        self.projects_dir = os.path.join(self.root, "projects")
        self.incoming_dir = os.path.join(self.root, "incoming")
        self.cache_dir = os.path.join(self.root, "cache")
        for d in (self.projects_dir, self.incoming_dir, self.cache_dir):
            os.makedirs(d, exist_ok=True)
        self._lock = threading.Lock()

    # ---- settings ---------------------------------------------------------
    @property
    def settings_path(self) -> str:
        return os.path.join(self.root, "settings.json")

    def settings(self) -> dict:
        s = json.loads(json.dumps(DEFAULT_SETTINGS))
        if os.path.exists(self.settings_path):
            with open(self.settings_path, encoding="utf-8") as f:
                stored = json.load(f)
            for k, v in stored.items():
                if isinstance(v, dict) and isinstance(s.get(k), dict):
                    s[k].update(v)
                else:
                    s[k] = v
        s["output_dir"] = s["output_dir"] or default_output_dir()
        return s

    def update_settings(self, patch: dict) -> dict:
        with self._lock:
            s = self.settings()
            for k, v in patch.items():
                if k not in DEFAULT_SETTINGS:
                    continue
                if isinstance(v, dict) and isinstance(s.get(k), dict):
                    s[k].update(v)
                else:
                    s[k] = v
            self._write_json(self.settings_path, s)
            return s

    # ---- projects ---------------------------------------------------------
    def new_project(self, name: str, source_path: str, info: dict, analysis: dict, original_name: str | None = None) -> dict:
        pid = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
        pdir = os.path.join(self.projects_dir, pid)
        os.makedirs(os.path.join(pdir, "stems"))
        os.makedirs(os.path.join(pdir, "preview"))
        ext = os.path.splitext(source_path)[1].lower() or ".audio"
        shutil.copy2(source_path, os.path.join(pdir, "source" + ext))
        project = {
            "id": pid,
            "name": name,
            "created": time.time(),
            "source_file": original_name or os.path.basename(source_path),
            "source_ext": ext,
            "info": info,
            "bpm": analysis.get("bpm"),
            "bpm_version": analysis.get("bpm_version", 1),
            "key": analysis.get("key"),
            "stems": [],
            "status": "processing",
            "backend": None,
            "thumbnail": [],
        }
        self.save(project)
        return project

    def path(self, pid: str, *parts: str) -> str:
        if not pid or "/" in pid or "\\" in pid or ".." in pid:
            raise KeyError(pid)
        return os.path.join(self.projects_dir, pid, *parts)

    def get(self, pid: str) -> dict:
        p = self.path(pid, "project.json")
        if not os.path.exists(p):
            raise KeyError(pid)
        with open(p, encoding="utf-8") as f:
            return json.load(f)

    def save(self, project: dict) -> None:
        self._write_json(self.path(project["id"], "project.json"), project)

    def list(self, query: str = "") -> list[dict]:
        out = []
        q = query.strip().lower()
        for pid in os.listdir(self.projects_dir):
            try:
                p = self.get(pid)
            except (KeyError, json.JSONDecodeError):
                continue
            if q and q not in p["name"].lower() and q not in (p.get("key") or "").lower() and q not in str(p.get("bpm") or ""):
                continue
            p.pop("peaks", None)
            out.append(p)
        out.sort(key=lambda p: p["created"], reverse=True)
        return out

    def rename(self, pid: str, name: str) -> dict:
        p = self.get(pid)
        p["name"] = name.strip() or p["name"]
        self.save(p)
        return p

    def delete(self, pid: str) -> None:
        shutil.rmtree(self.path(pid), ignore_errors=True)

    def source_path(self, pid: str) -> str | None:
        p = self.get(pid)
        sp = self.path(pid, "source" + p.get("source_ext", ""))
        return sp if os.path.exists(sp) else None

    # ---- storage ----------------------------------------------------------
    def storage(self) -> dict:
        sources = stems = 0
        for pid in os.listdir(self.projects_dir):
            pdir = os.path.join(self.projects_dir, pid)
            for f in os.listdir(pdir) if os.path.isdir(pdir) else []:
                fp = os.path.join(pdir, f)
                if f.startswith("source"):
                    sources += os.path.getsize(fp)
                elif os.path.isdir(fp):
                    stems += _dir_size(fp)
        cache = _dir_size(self.cache_dir) + _dir_size(self.incoming_dir)
        try:
            free = shutil.disk_usage(self.root).free
        except OSError:
            free = None
        return {"stems": stems, "sources": sources, "cache": cache, "total": stems + sources + cache, "free": free}

    def clear_cache(self, keep: set[str] = frozenset()) -> None:
        for d in (self.cache_dir, self.incoming_dir):
            for f in os.listdir(d):
                fp = os.path.join(d, f)
                if fp in keep:
                    continue
                shutil.rmtree(fp, ignore_errors=True) if os.path.isdir(fp) else os.remove(fp)

    def keep_stems_only(self) -> None:
        """Delete the original song copies and the cache; keep the stems and their previews."""
        self.clear_cache()
        for pid in os.listdir(self.projects_dir):
            try:
                p = self.get(pid)
            except (KeyError, json.JSONDecodeError):
                continue
            sp = self.source_path(pid)
            if sp:
                os.remove(sp)
            p["source_removed"] = True
            self.save(p)

    @staticmethod
    def _write_json(path: str, data) -> None:
        tmp = path + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        os.replace(tmp, path)
