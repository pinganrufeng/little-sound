"""What the app hears in a finished song: the notes of one instrument, and the chords.

Everything is worked out once and kept in the song's own folder (`hearing/<what>.json`);
the stems are only read. `heard` is what the model found and is never changed by hand;
`edited` is your corrected version, used instead when it is there."""
from __future__ import annotations

import json
import os
import threading
import time

import numpy as np

from . import audio_io, transcribe
from .library import Library

VERSION = 1  # bump when the result changes, so songs are listened to again (edits are kept)
CHORDS = "chords"
MODEL = os.path.join(os.path.dirname(os.path.abspath(__file__)), transcribe.MODEL_FILE)
# lowest and highest MIDI note looked for, by what the stem's name contains
RANGES = [(("vocal", "voice", "人声", "vox"), (36, 86)), (("bass", "贝斯"), (24, 67)), (("guitar", "吉他"), (38, 88))]
UNPITCHED = ("drum", "鼓", "kick", "snare", "hat", "perc", "click", "metronome", "cymbal")
VOICE = RANGES[0][0]


class Task:
    def __init__(self):
        self.progress = 0.0
        self.error: str | None = None
        self.cancel = threading.Event()


class Hearing:
    def __init__(self, lib: Library, grid):
        self.lib = lib
        self.grid = grid  # pid -> {"bpm", "offset"}
        self.tasks: dict[tuple[str, str, str], Task] = {}  # (song, what, which split)
        self.lock = threading.Lock()  # guards `tasks` and the files
        self.one = threading.Lock()  # one song is listened to at a time

    # ---- what a stem is ----
    @staticmethod
    def _name(project: dict, stem: str) -> str:
        s = next((s for s in project.get("stems", []) if s["id"] == stem), None)
        if s is None:
            raise KeyError(stem)
        return f"{stem} {s.get('label') or ''}".lower()

    def _pitched(self, project: dict, stem: str) -> bool:
        return not any(w in self._name(project, stem) for w in UNPITCHED)

    def _key(self, project: dict, what: str) -> dict:
        """What the result depends on: if this changes, it is worked out again."""
        # rev: your own stems were moved. (Switching between two splits also raises it, but
        # each split keeps its own notes, and the chords belong to the song.)
        key = {"version": VERSION, "rev": project.get("rev", 0) if project.get("kind") == "own" else project.get("edits", 0)}
        if what == CHORDS:
            g = self.grid(project["id"])
            key["bpm"], key["offset"] = g["bpm"], round(float(g["offset"] or 0), 3)
        return key

    def _split(self, project: dict, what: str) -> str:
        return "first" if what == CHORDS else self.lib.split_of(project)

    def _file(self, project: dict, what: str) -> str:
        split = self._split(project, what)
        folder = ["hearing"] if split == "first" else ["hearing", split]
        return self.lib.path(project["id"], *folder, os.path.basename(what) + ".json")

    def _load(self, project: dict, what: str) -> dict:
        try:
            with open(self._file(project, what), encoding="utf-8") as f:
                return json.load(f)
        except (OSError, json.JSONDecodeError):
            return {}

    def _save(self, project: dict, what: str, doc: dict) -> None:
        path = self._file(project, what)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        self.lib._write_json(path, doc)

    # ---- calls ----
    def get(self, pid: str, what: str, start: bool = False) -> dict:
        """{"state": none | working | error | done, ...}; `start` begins listening if needed."""
        project = self.lib.get(pid)
        if project.get("status") != "done":
            raise ValueError("The song is still being split.")
        if what != CHORDS and not self._pitched(project, what):
            raise ValueError("Drums have no notes to show.")
        key = self._key(project, what)
        me = (pid, what, self._split(project, what))
        with self.lock:
            task = self.tasks.get(me)
            if task and task.error is None:
                return {"state": "working", "progress": round(task.progress, 3)}
            doc = self._load(project, what)
            if doc.get("edited") is not None or doc.get("key") == key:
                edited = doc.get("edited") is not None
                return {"state": "done", "items": doc["edited"] if edited else doc["heard"], "edited": edited}
            if task and not start:
                return {"state": "error", "error": task.error}
            if not start:
                return {"state": "none"}
            task = self.tasks[me] = Task()
        threading.Thread(target=self._run, args=(task, project, what, key), daemon=True).start()
        return {"state": "working", "progress": 0.0}

    def cancel(self, pid: str, what: str) -> None:
        task = self.tasks.get((pid, what, self._split(self.lib.get(pid), what)))
        if task:
            task.cancel.set()

    def edit(self, pid: str, what: str, items: list | None) -> dict:
        """Keep your corrected list; None goes back to what was heard."""
        project = self.lib.get(pid)
        with self.lock:
            doc = self._load(project, what)
            if "heard" not in doc:
                raise KeyError(what)
            doc["edited"] = None if items is None else self._clean(what, items)
            self._save(project, what, doc)
        return self.get(pid, what)

    @staticmethod
    def _clean(what: str, items: list) -> list:
        out = []
        for x in items:
            a, b = float(x[0]), float(x[1])
            if not (0 <= a < b < 36000):
                raise ValueError("A note or chord has a wrong time.")
            if what == CHORDS:
                out.append([round(a, 3), round(b, 3), str(x[2]).strip()[:12]])
            else:
                p = int(x[2])
                if not 0 <= p <= 127:
                    raise ValueError("A note is out of range.")
                out.append([round(a, 3), round(b, 3), p, round(min(1.0, max(0.0, float(x[3]))), 2)])
        return sorted(out, key=lambda x: x[:2])

    # ---- the work ----
    def _run(self, task: Task, project: dict, what: str, key: dict) -> None:
        pid = project["id"]
        me = (pid, what, self._split(project, what))
        try:
            while not self.one.acquire(timeout=0.2):
                if task.cancel.is_set():
                    raise transcribe.CancelledError()
            try:
                t0 = time.time()
                heard = self._chords(task, project, key) if what == CHORDS else self._notes(task, project, what)
                print(f"heard {what} of {pid}: {len(heard)} in {time.time() - t0:.1f} s", flush=True)
            finally:
                self.one.release()
            with self.lock:
                if os.path.isdir(self.lib.path(pid)):  # not deleted meanwhile
                    self._save(project, what, {"key": key, "heard": heard, "edited": self._load(project, what).get("edited")})
                self.tasks.pop(me, None)
        except transcribe.CancelledError:
            with self.lock:
                self.tasks.pop(me, None)
        except Exception as e:
            print("hearing failed", pid, what, repr(e), flush=True)
            task.error = str(e) or type(e).__name__

    def _audio(self, project: dict, stem: str) -> np.ndarray:
        return audio_io.decode(self.lib.play_path(project["id"], stem, self.lib.split_of(project)), sr=transcribe.SR, mono=True)[0]

    def _notes(self, task: Task, project: dict, stem: str) -> list:
        name = self._name(project, stem)
        low, high = next((r for words, r in RANGES if any(w in name for w in words)), (21, 108))

        def step(f):
            task.progress = f

        y = _level(self._audio(project, stem))
        return transcribe.transcribe(y, MODEL, step, task.cancel.is_set, low=low, high=high)

    def _chords(self, task: Task, project: dict, key: dict) -> list:
        """From everything but the drums and the voice, with the bass heard by itself."""
        ids = [s["id"] for s in project["stems"] if not s.get("parent")]  # the whole instrumental, not its parts
        is_ = lambda s, words: any(w in self._name(project, s) for w in words)
        bass = [s for s in ids if is_(s, RANGES[1][0])]
        rest = [s for s in ids if s not in bass and self._pitched(project, s) and not is_(s, VOICE)]
        if not rest:  # nothing else to go by (e.g. a song of voice and drums)
            rest = [s for s in ids if s not in bass and self._pitched(project, s)] or bass
        y = self._sum(project, rest)
        share = 0.5 if bass else 1.0

        def first(f):
            task.progress = f * share

        def second(f):
            task.progress = 0.5 + f * 0.5

        notes = transcribe._activations(_level(y), MODEL, first, task.cancel.is_set)[0]
        low = transcribe._activations(_level(self._sum(project, bass)), MODEL, second, task.cancel.is_set)[0] if bass else None
        length = len(y) / transcribe.SR
        bpm = float(key["bpm"] or 0)
        beat = 60 / bpm if bpm else 0.5
        while beat < 0.3:  # very fast grids: decide every other beat
            beat *= 2
        first_beat = float(key["offset"] or 0) % beat
        times = np.concatenate([[0.0], np.arange(first_beat or beat, length, beat), [length]])
        return transcribe.find_chords(notes, times, low)

    def _sum(self, project: dict, stems: list[str]) -> np.ndarray:
        parts = [self._audio(project, s) for s in stems]
        out = np.zeros(max(len(p) for p in parts), np.float32)
        for p in parts:
            out[: len(p)] += p
        return out


def _level(y: np.ndarray) -> np.ndarray:
    """Quiet stems are brought up, so a soft guitar is heard as well as a loud one."""
    peak = float(np.percentile(np.abs(y), 99.9)) if len(y) else 0.0
    return y * min(20.0, 0.7 / peak) if peak > 1e-4 else y

