"""Updates of the app itself, only when the user presses the button.

Apart from the tutorial videos (tutorials.py), nothing else in the app uses the internet. It reads a small file (latest.json) on the
public downloads page, and if there is a newer version, downloads its installer:
- the small one (app and engine) if this PC already has the models it needs,
- the full one otherwise.
Nothing about the user or the songs is sent. A broken download carries on where it stopped,
and an installer is only offered once its SHA-256 matches the one on the page."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import threading
import time
import urllib.error
import urllib.request

from . import __version__

PAGE = "https://github.com/pinganrufeng/little-sound-downloads/releases/latest/download/latest.json"
AGENT = {"User-Agent": "LittleSound"}
TRIES = 5  # a connection that drops, before giving up (pressing the button again carries on)


def number(version: str) -> tuple[int, ...]:
    return tuple(int(x) for x in version.split("."))


def _open(url: str, start: int = 0):
    if not url.startswith("https://") and not url.startswith("http://127.0.0.1:"):
        raise ValueError("not a safe address")
    head = {**AGENT, "Range": f"bytes={start}-"} if start else AGENT
    return urllib.request.urlopen(urllib.request.Request(url, headers=head), timeout=30)


def fetch(f: dict, name: str, stop: threading.Event, progress) -> str:
    """Download f (url, size, sha256) to `name`, going on from what is already there.
    Returns ready | stopped | damaged | offline; the file only gets its name when it is right."""
    part = name + ".part"
    for n in range(TRIES):
        try:
            have = os.path.getsize(part) if os.path.exists(part) else 0
            if have < f["size"]:
                with _open(f["url"], have) as r, open(part, "ab" if r.status == 206 else "wb") as out:
                    done = out.tell()
                    while block := r.read(1 << 18):
                        if stop.is_set():
                            return "stopped"
                        out.write(block)
                        done += len(block)
                        progress(done)
            if os.path.getsize(part) < f["size"]:
                raise OSError("cut off")
            h = hashlib.sha256()
            with open(part, "rb") as r:
                while block := r.read(1 << 20):
                    h.update(block)
            if h.hexdigest() != f["sha256"]:
                os.remove(part)  # damaged: from the start next time
                return "damaged"
            os.replace(part, name)
            return "ready"
        except OSError:
            if stop.wait(min(2 ** n, 10)):
                return "stopped"
    return "offline"


class Updates:
    def __init__(self, data_dir: str, models_dir: str, page: str | None = None):
        self.dir = os.path.join(data_dir, "updates")
        self.models_dir = models_dir
        self.page = page or os.environ.get("LITTLESOUND_UPDATES") or PAGE
        self.lock = threading.Lock()
        self.found: dict | None = None
        self.state = {"state": "idle"}  # idle | latest | found | downloading | ready | error
        self.stop = threading.Event()
        self._tidy()

    def _tidy(self):
        """After an update its installer isn't needed any more."""
        for f in os.listdir(self.dir) if os.path.isdir(self.dir) else []:
            try:
                if number(f.split("_")[1]) <= number(__version__):
                    os.remove(os.path.join(self.dir, f))
            except (IndexError, ValueError, OSError):
                pass

    def pack(self) -> str:
        """Which set of models is installed next to the app."""
        try:
            with open(os.path.join(self.models_dir, "pack.txt"), encoding="utf-8") as f:
                return f.read().strip()
        except OSError:
            return ""

    def check(self) -> dict:
        with self.lock:
            if self.state["state"] in ("downloading", "ready"):
                return self.state
            try:
                with _open(self.page) as r:
                    page = json.loads(r.read(1_000_000))
                version = page["version"]
                newer = number(version) > number(__version__)
            except urllib.error.HTTPError as e:
                # 404: there is no downloads page yet
                self.state = {"state": "error", "error": "none" if e.code == 404 else "page"}
                return self.state
            except (OSError, ValueError, KeyError, TypeError):
                self.state = {"state": "error", "error": "offline"}
                return self.state
            if not newer:
                self.state = {"state": "latest", "version": version}
                return self.state
            small = page.get("small")
            pack = self.pack()
            pick = small if small and pack and small.get("pack") == pack else page["full"]
            self.found = {"version": version, **{k: pick[k] for k in ("url", "size", "sha256")}}
            self.state = {"state": "found", "version": version, "size": pick["size"], "small": pick is small, "notes": page.get("notes") or {}}
            return self.state

    def download(self) -> dict:
        with self.lock:
            if self.state["state"] == "downloading" or not self.found:
                return self.state
            f = self.found
            if shutil.disk_usage(os.path.dirname(self.dir)).free < f["size"] * 3:  # the file, then what it unpacks
                self.state = {**self.state, "state": "error", "error": "space"}
                return self.state
            os.makedirs(self.dir, exist_ok=True)
            self.stop.clear()
            self.state = {**self.state, "state": "downloading", "done": 0, "size": f["size"], "error": None}
            threading.Thread(target=self._run, args=(f,), daemon=True).start()
            return self.state

    def _run(self, f: dict):
        name = os.path.join(self.dir, f"LittleSound_{f['version']}_{f['sha256'][:8]}.exe")
        end = fetch(f, name, self.stop, lambda done: self.state.update(done=done))
        if end == "ready":
            self.state = {**self.state, "state": "ready", "path": name}
        elif end == "stopped":
            self.state = {**self.state, "state": "found"}  # the part stays, to carry on later
        else:
            self.state = {**self.state, "state": "error", "error": end}

    def cancel(self) -> dict:
        self.stop.set()
        for _ in range(50):
            if self.state["state"] != "downloading":
                break
            time.sleep(0.1)
        return self.state
