"""A whole set in one file, to open on another PC: "Friday Night Set.littlesound".

It is a ZIP file. The stems are FLAC already, so nothing is packed any smaller.
    set.json                     what it is, the set itself, and its songs
    songs/<id>/...               the same files as projects/<id>/ (see library.py)

Opening one never changes what is already on this PC. A song that is here with exactly the
same content is used as it is; if it differs, the one from the file is added next to it.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import threading
import time
import uuid
import zipfile
import zlib

from . import __version__
from .library import Library
from .live import MAX_SONGS, LiveStore

EXT = ".littlesound"
FORMAT = 1  # raise it when an older app could no longer read the file
BLOCK = 1 << 20
#: made again when needed, or only of use on the PC they were made on
LEAVE_OUT = ("tempo", "live", "drag.json", "preview")
ID = re.compile(r"[A-Za-z0-9-]{1,64}")
# one folder deep, plain names: nothing in a file from somebody else may point anywhere else
MEMBER = re.compile(r"songs/([A-Za-z0-9-]{1,64})/((?:[A-Za-z0-9_-][A-Za-z0-9 _.-]{0,80}/)?[A-Za-z0-9_-][A-Za-z0-9 _.-]{0,120})")


class Stopped(Exception):
    pass


def _name(s: str) -> str:
    s = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", s).strip(" .")[:80]
    return s or "Set"


def _free_name(folder: str, name: str, ext: str) -> str:
    n = 1
    while os.path.exists(p := os.path.join(folder, name + (f" ({n})" if n > 1 else "") + ext)):
        n += 1
    return p


class SetFiles:
    """One file is written or opened at a time, in the background."""

    def __init__(self, lib: Library, live: LiveStore):
        self.lib, self.live = lib, live
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.now: dict = {"state": "none"}

    def state(self) -> dict:
        return dict(self.now)

    def cancel(self) -> dict:
        self.stop.set()
        return self.state()

    def _start(self, what: str, work, *args) -> dict:
        with self.lock:
            if self.now["state"] == "working":
                raise ValueError("Another set file is still being saved or opened.")
            self.stop.clear()
            self.now = {"state": "working", "what": what, "progress": 0.0}

        def run():
            try:
                self.now = {"state": "done", "what": what, "progress": 1.0, **work(*args)}
            except Stopped:
                self.now = {"state": "none"}
            except Exception as e:  # shown to the user
                self.now = {"state": "error", "what": what, "error": getattr(e, "strerror", None) or str(e) or type(e).__name__}

        threading.Thread(target=run, daemon=True).start()
        return self.state()

    def _copy(self, src, dst, done: list[int], total: int) -> int:
        """Returns the CRC of what was copied."""
        crc = 0
        while chunk := src.read(BLOCK):
            if self.stop.is_set():
                raise Stopped
            dst.write(chunk)
            crc = zlib.crc32(chunk, crc)
            done[0] += len(chunk)
            self.now["progress"] = min(0.99, done[0] / max(1, total))
        return crc

    # ---- saving ------------------------------------------------------------------
    def _files(self, pid: str) -> list[tuple[str, str, int]]:
        """(name inside the song, path, size) of everything that belongs to a song."""
        root = self.lib.path(pid)
        out = []
        for d, dirs, files in os.walk(root):
            if d == root:
                dirs[:] = [x for x in dirs if x not in LEAVE_OUT and not x.endswith("-work")]
            for f in files:
                p = os.path.join(d, f)
                inside = os.path.relpath(p, root).replace(os.sep, "/")
                if inside in LEAVE_OUT or f.endswith(".tmp"):
                    continue
                out.append((inside, p, os.path.getsize(p)))
        return sorted(out)

    def size(self, lid: str) -> dict:
        total = 0
        for pid in {s["pid"] for s in self.live.get(lid)["songs"]}:
            if os.path.isdir(self.lib.path(pid)):
                total += sum(x[2] for x in self._files(pid))
        return {"bytes": total}

    def save(self, lid: str) -> dict:
        doc = self.live.get(lid)
        songs = []
        for s in doc["songs"]:
            if s["pid"] in [x["id"] for x in songs]:
                continue
            try:
                songs.append(self.lib.get(s["pid"]))
            except KeyError:
                continue  # deleted from this PC: the set shows it as missing here as well
        for p in songs:
            if p.get("status") != "done":
                raise ValueError(f"“{p['name']}” is still being split. Save the set when it is ready.")
        if not songs:
            raise ValueError("This set has no songs to save.")
        return self._start("save", self._save, doc, songs)

    def _save(self, doc: dict, songs: list[dict]) -> dict:
        folder = self.lib.settings()["output_dir"]
        os.makedirs(folder, exist_ok=True)
        files = {p["id"]: self._files(p["id"]) for p in songs}
        total = sum(x[2] for f in files.values() for x in f)
        if shutil.disk_usage(folder).free < total * 1.02 + (50 << 20):
            raise ValueError(f"Not enough free space: this set needs {total / 1e9:.1f} GB.")
        path = _free_name(folder, _name(doc["name"]), EXT)
        part = path + ".part"
        about = {"app": "little-sound", "format": FORMAT, "version": __version__, "saved": time.time(), "set": doc,
                 "songs": [{"id": p["id"], "name": p["name"], "bytes": sum(x[2] for x in files[p["id"]])} for p in songs]}
        done = [0]
        try:
            with zipfile.ZipFile(part, "w", zipfile.ZIP_STORED, allowZip64=True) as z:
                z.writestr("set.json", json.dumps(about, ensure_ascii=False, indent=1), zipfile.ZIP_DEFLATED)
                for pid, fs in files.items():
                    for inside, p, _ in fs:
                        with open(p, "rb") as src, z.open(zipfile.ZipInfo(f"songs/{pid}/{inside}", time.localtime()[:6]), "w", force_zip64=True) as dst:
                            self._copy(src, dst, done, total)
            os.replace(part, path)
        finally:
            if os.path.exists(part):
                os.remove(part)
        return {"path": path, "bytes": os.path.getsize(path), "songs": len(songs)}

    # ---- opening -----------------------------------------------------------------
    def open(self, path: str) -> dict:
        if not os.path.isfile(path):
            raise ValueError("The file is not there.")
        return self._start("open", self._open, path)

    @staticmethod
    def _about(z: zipfile.ZipFile) -> dict:
        try:
            if z.getinfo("set.json").file_size > 50 << 20:
                raise ValueError
            about = json.loads(z.read("set.json"))
            if about["app"] != "little-sound" or not isinstance(about["set"]["songs"], list) or not isinstance(about["set"]["name"], str):
                raise ValueError
            form = int(about["format"])
        except (KeyError, ValueError, TypeError):
            raise ValueError("This is not a Little Sound set.") from None
        if form > FORMAT:
            raise ValueError(f"This set was saved with Little Sound {about.get('version', '')}. Update this one first: Settings → Updates.")
        return about

    def _open(self, path: str) -> dict:
        try:
            z = zipfile.ZipFile(path)
        except zipfile.BadZipFile:
            raise ValueError("This file is damaged or not complete. Copy it again.") from None
        with z:
            about = self._about(z)
            doc = about["set"]
            if len(doc["songs"]) > MAX_SONGS or not all(isinstance(s, dict) and isinstance(s.get("pid"), str) for s in doc["songs"]):
                raise ValueError("This is not a Little Sound set.")
            songs: dict[str, list[tuple[str, zipfile.ZipInfo]]] = {}
            for i in z.infolist():
                if i.filename == "set.json":
                    continue
                m = MEMBER.fullmatch(i.filename)
                if not m or i.compress_type != zipfile.ZIP_STORED or i.file_size != i.compress_size:
                    raise ValueError("This is not a Little Sound set.")
                songs.setdefault(m[1], []).append((m[2], i))
            total = sum(i.file_size for fs in songs.values() for _, i in fs)
            done = [0]
            room = os.path.join(self.lib.cache_dir, "set-" + uuid.uuid4().hex[:8])
            ready: list[tuple[str, str]] = []  # (folder, id) of songs to add at the end
            ids: dict[str, str] = {}
            same = 0
            try:
                for pid, fs in songs.items():
                    if self._is_here(z, pid, fs):
                        ids[pid] = pid
                        same += 1
                        done[0] += sum(i.file_size for _, i in fs)
                        continue
                    need = sum(i.file_size for _, i in fs)
                    if shutil.disk_usage(self.lib.root).free < need + (200 << 20):
                        raise ValueError(f"Not enough free space: this set needs {(total - done[0]) / 1e9:.1f} GB more.")
                    clash = os.path.exists(self.lib.path(pid))
                    new = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6] if clash else pid
                    folder = os.path.join(room, new)
                    for inside, i in fs:
                        to = os.path.join(folder, *inside.split("/"))
                        os.makedirs(os.path.dirname(to), exist_ok=True)
                        try:
                            with z.open(i) as src, open(to, "wb") as dst:
                                self._copy(src, dst, done, total)
                        except (zipfile.BadZipFile, EOFError, zlib.error):
                            raise ValueError("This file is damaged or not complete. Copy it again.") from None
                    p = self._song(os.path.join(folder, "project.json"), pid)
                    p["id"] = new
                    if clash:
                        p["name"] = f"{p['name']} ({doc['name'].strip()[:40]})"
                    Library._write_json(os.path.join(folder, "project.json"), p)
                    ids[pid] = new
                    ready.append((folder, new))
                if self.stop.is_set():
                    raise Stopped
                # everything is unpacked and whole: only now does anything appear in the app
                for folder, new in ready:
                    os.rename(folder, self.lib.path(new))
            finally:
                shutil.rmtree(room, ignore_errors=True)
        for s in doc["songs"]:
            s["pid"] = ids.get(s["pid"], s["pid"])
        if doc.get("current"):
            doc["current"] = ids.get(doc["current"], doc["current"])
        lid, added = self._add_set(doc)
        return {"set": lid, "name": self.live.get(lid)["name"], "songs": len(songs), "same": same, "added": added}

    @staticmethod
    def _song(path: str, pid: str) -> dict:
        try:
            with open(path, encoding="utf-8") as f:
                p = json.load(f)
            if p["id"] != pid or p["status"] != "done" or not isinstance(p["name"], str) or not isinstance(p["stems"], list) or not all(ID.fullmatch(s["id"]) for s in p["stems"]):
                raise ValueError
            ext = p.get("source_ext", "")
            if ext and not re.fullmatch(r"\.[A-Za-z0-9]{1,8}", ext):
                raise ValueError
            return p
        except (OSError, KeyError, ValueError, TypeError):
            raise ValueError("A song in this file can't be read.") from None

    def _is_here(self, z: zipfile.ZipFile, pid: str, fs: list) -> bool:
        """Is exactly this song on this PC already? Then nothing has to be copied."""
        try:
            here = {x[0]: x for x in self._files(pid)}
        except KeyError:
            return False
        there = dict(fs)
        # these are worked out from the rest, and a kept original doesn't change the song
        extra = {n for n in here.keys() | there.keys() if n in ("measure.json",) or n.startswith(("peaks", "source."))}
        if not here or here.keys() - extra != there.keys() - extra:
            return False
        for name, i in there.items():
            if name in extra:
                continue
            _, path, size = here[name]
            if name.endswith(".json"):
                try:
                    with open(path, encoding="utf-8") as f:
                        a, b = json.load(f), json.loads(z.read(i))
                except ValueError:
                    return False
                if name == "project.json":
                    for x in (a, b):
                        x.pop("source_removed", None)
                if a != b:
                    return False
                continue
            if size != i.file_size:
                return False
            crc = 0
            with open(path, "rb") as f:
                while chunk := f.read(BLOCK):
                    if self.stop.is_set():
                        raise Stopped
                    crc = zlib.crc32(chunk, crc)
            if crc != i.CRC:
                return False
        return True

    def _add_set(self, doc: dict) -> tuple[str, bool]:
        """The set's id on this PC, and whether it is new here."""
        core = lambda d: {k: v for k, v in d.items() if k not in ("updated", "current")}  # noqa: E731
        lid = str(doc.get("id", ""))
        try:
            old = self.live.get(lid)
        except (KeyError, ValueError):
            old = None
        if old and core(old) == core(doc):
            return lid, False
        if old or not ID.fullmatch(lid):
            names = {x["name"] for x in self.live.list()}
            n, base = 2, doc["name"][:70]
            while doc["name"] in names:
                doc["name"] = f"{base} ({n})"
                n += 1
            lid = time.strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:6]
        now = time.time()
        doc.update(id=lid, updated=now, created=doc["created"] if isinstance(doc.get("created"), (int, float)) else now)
        Library._write_json(os.path.join(self.live.dir, f"{lid}.json"), doc)
        return lid, True
