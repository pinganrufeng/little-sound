"""The tutorial videos. The overview comes with the app; the others are downloaded from the public
downloads page the first time you want to see one, and then stay on this PC until you delete them.

videos.json lists them (made by scripts/tutorial_list.py). A video that is made again gets a new
file name, because older versions of the app still expect the old file."""
from __future__ import annotations

import json
import os
import shutil
import threading

from ..updates import fetch

HERE = os.path.dirname(os.path.abspath(__file__))
PAGE = "https://github.com/pinganrufeng/little-sound-downloads/releases/download/tutorials"


class Tutorials:
    def __init__(self, data_dir: str, page: str | None = None):
        self.dir = os.path.join(data_dir, "tutorials")
        self.page = page or os.environ.get("LITTLESOUND_TUTORIALS") or PAGE
        with open(os.path.join(HERE, "videos.json"), encoding="utf-8") as f:
            self.videos = {v["id"]: v for v in json.load(f)}
        self.lock = threading.Lock()
        self.busy: dict[str, dict] = {}  # id: {"done", "stop"}
        self.errors: dict[str, str] = {}

    def path(self, vid: str) -> str | None:
        """Where the video is on this PC, if it is."""
        v = self.videos[vid]
        for folder in (HERE, self.dir):
            p = os.path.join(folder, v["file"])
            if os.path.isfile(p) and os.path.getsize(p) == v["size"]:
                return p
        return None

    def list(self) -> list[dict]:
        out = []
        for vid, v in self.videos.items():
            p = self.path(vid)
            busy = self.busy.get(vid)
            out.append({
                **{k: v[k] for k in ("id", "title", "series", "seconds", "size")},
                "state": "downloading" if busy else "ready" if p else "none",
                "done": busy["done"] if busy else 0,
                "builtin": bool(p) and os.path.dirname(p) == HERE,
                "error": self.errors.get(vid),
            })
        return out

    def download(self, vid: str) -> list[dict]:
        v = self.videos[vid]
        with self.lock:
            if vid not in self.busy and not self.path(vid):
                self.errors.pop(vid, None)
                os.makedirs(self.dir, exist_ok=True)
                if shutil.disk_usage(self.dir).free < v["size"] * 2:
                    self.errors[vid] = "space"
                else:
                    self.busy[vid] = {"done": 0, "stop": threading.Event()}
                    threading.Thread(target=self._run, args=(v, self.busy[vid]), daemon=True).start()
        return self.list()

    def _run(self, v: dict, busy: dict):
        end = "offline"
        try:
            end = fetch({**v, "url": f"{self.page}/{v['file']}"}, os.path.join(self.dir, v["file"]), busy["stop"], lambda done: busy.update(done=done))
        finally:
            if end not in ("ready", "stopped"):
                self.errors[v["id"]] = end
            self.busy.pop(v["id"], None)

    def cancel(self, vid: str) -> list[dict]:
        if busy := self.busy.get(vid):
            busy["stop"].set()
        return self.list()

    def delete(self, vid: str) -> list[dict]:
        """Only what was downloaded: the overview belongs to the app."""
        p = os.path.join(self.dir, self.videos[vid]["file"])
        if os.path.isfile(p):
            try:
                os.remove(p)
            except PermissionError as e:
                raise ValueError("The video is still open. Try again in a moment.") from e
        return self.list()
