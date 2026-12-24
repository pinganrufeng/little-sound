"""Projects, settings and storage, all kept on this computer.

Layout of the data folder:
    settings.json
    incoming/                 files dropped in, before a split
    projects/<id>/project.json
    projects/<id>/source.<ext>      copy of the original (removed by "keep stems only")
    projects/<id>/stems/<stem>.flac FLAC (16 or 24 bit, setting "stem_bits"), full length, starts at
                                    0:00; played in the app and used for exports. project.json
                                    "stem_gain" holds the gain for a stem stored turned down.
    projects/<id>/stems-clean/, peaks-clean.json
                                    the cleaner split, kept next to the first one. project.json "split"
                                    says which of the two is in use ("stems" and "stem_gain" are that
                                    one's); "sets" holds both lists.
    projects/<id>/arrange.json      the song page's sections, arrangements, tempo and levels
    projects/<id>/*-work/           finished steps of a split that is running or paused
    projects/<id>/drag.json         files already made for dragging into another program
    projects/<id>/stems_orig/       stems as they came, once they were moved, trimmed or swapped
    projects/<id>/tempo/            a tempo/key-changed copy for playback (one at a time)
    Songs split before 1.3 have stems/<stem>.wav (32-bit float) and preview/<stem>.wav (16-bit);
    compact() turns those into FLAC.
    live/<id>.json            Project mode: a set of songs with their loops and settings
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
    "controls": {},  # Project mode: pedal / MIDI key per action, e.g. {"play": "midi:cc:64"}
    "stem_bits": 16,  # FLAC bit depth for stored stems: 16 (compact) or 24 (studio)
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
        self.live_dir = os.path.join(self.root, "live")
        for d in (self.projects_dir, self.incoming_dir, self.cache_dir, self.live_dir):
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

    # what project.json says about the split in use; "sets" keeps the same for the other one
    SPLIT_KEYS = {"stems": [], "stem_gain": {}, "stem_shift": {}, "stem_trim": {}, "stem_swap": {}, "orig_gain": {}}

    # ---- two splits of one song: "first" and "clean" ------------------------
    @staticmethod
    def split_of(project: dict) -> str:
        return project.get("split", "first")

    def stems_dir(self, pid: str, split: str) -> str:
        return self.path(pid, "stems" if split == "first" else f"stems-{split}")

    def peaks_path(self, pid: str, split: str) -> str:
        return self.path(pid, "peaks.json" if split == "first" else f"peaks-{split}.json")

    def add_split(self, pid: str, split: str, stems: list[dict], gains: dict) -> dict:
        """Remember a second split of this song. The one in use stays in use."""
        p = self.get(pid)
        sets = p.setdefault("sets", {})
        sets.setdefault(self.split_of(p), {"stems": p["stems"], "stem_gain": p.get("stem_gain", {})})
        sets[split] = {"stems": stems, "stem_gain": gains}
        self.save(p)
        return p

    def use_split(self, pid: str, split: str) -> dict:
        p = self.get(pid)
        sets, now = p.get("sets", {}), self.split_of(p)
        if split not in sets:
            raise KeyError(split)
        if split != now:
            sets[now] = {k: p.get(k, empty) for k, empty in self.SPLIT_KEYS.items()}
            p.update({k: sets[split].get(k, empty) for k, empty in self.SPLIT_KEYS.items()}, split=split, rev=int(p.get("rev", 0)) + 1)  # new audio: players fetch it again
            self.save(p)
        return p

    def delete_split(self, pid: str, split: str) -> dict:
        p = self.get(pid)
        if split not in p.get("sets", {}):
            raise KeyError(split)
        if split == self.split_of(p):
            raise ValueError("This version is in use. Switch to the other one first.")
        del p["sets"][split]
        self.save(p)
        shutil.rmtree(self.stems_dir(pid, split), ignore_errors=True)
        shutil.rmtree(self.path(pid, "stems_orig" if split == "first" else f"stems_orig-{split}"), ignore_errors=True)
        if os.path.exists(self.peaks_path(pid, split)):
            os.remove(self.peaks_path(pid, split))
        return p

    def join_parts(self, pid: str, stem: str) -> dict:
        """Put a stem that was split further back together: its parts are deleted."""
        p = self.get(pid)
        split = self.split_of(p)
        parts = [s["id"] for s in p.get("stems", []) if s.get("parent") == stem]
        whole = os.path.join(self.stems_dir(pid, split), f"{stem}.flac")
        if not parts:
            raise KeyError(stem)
        if not os.path.exists(whole):
            raise ValueError("The whole stem is no longer there.")
        p["stems"] = [s for s in p["stems"] if s["id"] not in parts]
        for key in self.SPLIT_KEYS:
            if key != "stems" and key in p:
                p[key] = {s: v for s, v in p[key].items() if s not in parts}
        p["rev"] = int(p.get("rev", 0)) + 1
        self.save(p)
        try:
            with open(self.peaks_path(pid, split), encoding="utf-8") as f:
                peaks = json.load(f)
            self._write_json(self.peaks_path(pid, split), {s: v for s, v in peaks.items() if s not in parts})
        except (OSError, ValueError):
            pass
        orig = self.path(pid, "stems_orig" if split == "first" else f"stems_orig-{split}")
        for s in parts:
            for f in (os.path.join(self.stems_dir(pid, split), f"{s}.flac"), os.path.join(orig, f"{s}.flac"), os.path.join(orig, f"{s}.swap.flac")):
                if os.path.exists(f):
                    os.remove(f)
        shutil.rmtree(self.path(pid, "tempo"), ignore_errors=True)
        return p

    def together(self, pid: str, stem: str, split: str | None = None):
        """For tempo and key changes: this stem as one of the stems that make up the song."""
        from . import audio_io

        p = self.get(pid)
        split = split or self.split_of(p)
        kids = {s["parent"] for s in p["stems"] if s.get("parent")}
        me = next((s for s in p["stems"] if s["id"] == stem), {"id": stem})
        name = f"{stem} {me.get('label') or ''}".lower()
        # the smallest parts (guitar, piano…) instead of the instrumental they came from
        paths = [self.play_path(pid, s["id"], split) for s in p["stems"] if s["id"] not in kids]
        return audio_io.Together(paths, hits=any(w in name for w in ("drum", "kick", "snare", "hat", "perc", "cymbal", "鼓")))

    # ---- the song page's sections and arrangement ----------------------------
    def arrangement(self, pid: str) -> dict | None:
        self.get(pid)
        p = self.path(pid, "arrange.json")
        if not os.path.exists(p):
            return None
        with open(p, encoding="utf-8") as f:
            return json.load(f)

    def save_arrangement(self, pid: str, song: dict) -> dict:
        self.get(pid)
        song = {**song, "pid": pid}
        with self._lock:
            self._write_json(self.path(pid, "arrange.json"), song)
        return song

    def stem_path(self, pid: str, stem: str) -> str:
        """The stored stem: FLAC, or the 32-bit WAV of a song split before 1.3."""
        stem = os.path.basename(stem)
        d = self.stems_dir(pid, self.split_of(self.get(pid)))
        for p in (os.path.join(d, f"{stem}.flac"), os.path.join(d, f"{stem}.wav")):
            if os.path.exists(p):
                return p
        raise KeyError(stem)

    def play_path(self, pid: str, stem: str, split: str | None = None) -> str:
        """What the app plays: the FLAC stem, or the 16-bit preview of an older song."""
        stem = os.path.basename(stem)
        split = split or self.split_of(self.get(pid))
        for p in (os.path.join(self.stems_dir(pid, split), f"{stem}.flac"), self.path(pid, "preview", f"{stem}.wav")):
            if os.path.exists(p):
                return p
        raise KeyError(stem)

    def compact(self, pid: str) -> int:
        """Turn an older song's float WAV stems into FLAC and drop its previews.
        Returns the bytes saved."""
        import numpy as np
        import soundfile as sf

        from . import audio_io

        with self._lock:
            p = self.get(pid)
            if p.get("status") != "done" or self.split_of(p) != "first":
                return 0
            bits = int(self.settings().get("stem_bits", 16))
            before = _dir_size(self.path(pid))
            gains = dict(p.get("stem_gain", {}))
            for st in [s["id"] for s in p.get("stems", [])]:
                wav = self.path(pid, "stems", f"{st}.wav")
                if not os.path.exists(wav):
                    continue
                audio, _ = sf.read(wav, dtype="float32", always_2d=True)
                g = audio_io.write_stem(self.path(pid, "stems", f"{st}.flac.tmp"), audio.T.astype(np.float32), bits)
                os.replace(self.path(pid, "stems", f"{st}.flac.tmp"), self.path(pid, "stems", f"{st}.flac"))
                if g > 1.0:
                    gains[st] = g
                os.remove(wav)
            p["stem_gain"] = gains
            shutil.rmtree(self.path(pid, "preview"), ignore_errors=True)
            self.save(p)
            return max(0, before - _dir_size(self.path(pid)))

    def needs_compact(self, pid: str) -> bool:
        return os.path.isdir(self.path(pid, "preview")) or any(
            f.endswith(".wav") for f in (os.listdir(self.path(pid, "stems")) if os.path.isdir(self.path(pid, "stems")) else []))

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
            if p.get("status") != "done":
                continue  # its split still needs the original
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
