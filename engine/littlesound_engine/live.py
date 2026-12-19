"""Project mode: sets of songs for live playing, saved as live/<id>.json.

A set holds, for each song (a split project), its own tempo, key, beats per bar,
loops and stem levels. The app owns the layout of each song entry; the engine
checks the basics and keeps the file safe (atomic writes, one writer at a time).
"""
from __future__ import annotations

import json
import os
import threading
import time
import uuid

from .library import Library

MAX_SONGS = 50


class LiveStore:
    def __init__(self, lib: Library):
        self.lib = lib
        self.dir = lib.live_dir
        self._lock = threading.Lock()

    def _path(self, lid: str) -> str:
        if not lid or not all(c.isalnum() or c == "-" for c in lid):
            raise KeyError(lid)
        return os.path.join(self.dir, f"{lid}.json")

    def list(self) -> list[dict]:
        out = []
        for f in os.listdir(self.dir):
            if not f.endswith(".json"):
                continue
            try:
                d = self.get(f[:-5])
            except (KeyError, ValueError):
                continue
            out.append({"id": d["id"], "name": d["name"], "created": d["created"], "updated": d.get("updated", d["created"]),
                        "songs": len(d.get("songs", []))})
        out.sort(key=lambda d: d["updated"], reverse=True)
        return out

    def create(self, name: str) -> dict:
        lid = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
        now = time.time()
        doc = {"id": lid, "name": (name or "").strip()[:80] or "Live set", "created": now, "updated": now, "songs": [], "current": None}
        with self._lock:
            Library._write_json(self._path(lid), doc)
        return doc

    def get(self, lid: str) -> dict:
        p = self._path(lid)
        if not os.path.exists(p):
            raise KeyError(lid)
        with open(p, encoding="utf-8") as f:
            return json.load(f)

    def save(self, lid: str, doc: dict) -> dict:
        old = self.get(lid)
        songs = doc.get("songs", [])
        if not isinstance(songs, list):
            raise ValueError("songs must be a list")
        if len(songs) > MAX_SONGS:
            raise ValueError(f"A project can hold up to {MAX_SONGS} songs.")
        for s in songs:
            if not isinstance(s, dict) or not isinstance(s.get("pid"), str):
                raise ValueError("each song needs a pid")
        doc = dict(doc)
        doc["id"] = lid
        doc["created"] = old["created"]
        doc["name"] = (doc.get("name") or old["name"]).strip()[:80] or old["name"]
        doc["updated"] = time.time()
        with self._lock:
            Library._write_json(self._path(lid), doc)
        return doc

    def delete(self, lid: str) -> None:
        p = self._path(lid)
        if os.path.exists(p):
            os.remove(p)
