"""The separation queue: one song at a time, with real progress, ETA and cancel."""
from __future__ import annotations

import os
import queue
import sys
import threading
import time
import traceback
import uuid

import numpy as np

from . import analysis, audio_io
from .device import total_ram_bytes
from .library import Library
from .separators.base import CancelledError

# First-run guesses, in seconds of work per second of audio. Replaced by real
# measurements after the first split on this computer.
DEFAULT_SPEED = {"mdx-onnx:cpu": 0.8, "mdx-onnx:gpu": 0.12, "htdemucs:cpu": 1.2, "htdemucs:gpu": 0.12}


def default_models_dir() -> str:
    if os.environ.get("LITTLESOUND_MODELS"):
        return os.environ["LITTLESOUND_MODELS"]
    here = os.path.dirname(sys.executable if getattr(sys, "frozen", False) else os.path.abspath(__file__))
    for cand in (os.path.join(here, "models"), os.path.join(here, "..", "models"), os.path.join(here, "..", "..", "models")):
        if os.path.isdir(cand):
            return os.path.abspath(cand)
    return os.path.abspath(os.path.join(here, "models"))


def build_separator(settings: dict):
    from .separators.demucs_torch import DemucsSeparator
    from .separators.hq import HqSeparator
    from .separators.mdx_onnx import MdxOnnxSeparator

    mdir = settings.get("models_dir") or default_models_dir()
    device = settings.get("device", "auto")
    choice = settings.get("model", "auto")
    demucs_dir = os.path.join(mdir, "htdemucs")
    hq_dir = os.path.join(mdir, "demucs")
    mdx_dir = os.path.join(mdir, "mdx")
    # Low-memory mode is always on: peak use drops from ~13 GB to ~1.6 GB for a
    # 4-minute song, at a cost of under 10% in speed.
    # PCs with less than 6 GB of RAM run the high-quality chain one model at a
    # time (peak ~1.6 GB instead of ~2.6 GB); it is slower to give the first sound.
    low_ram = (total_ram_bytes() or 8 * 2**30) < 6 * 2**30
    if choice in ("auto", "hq") and HqSeparator.available(mdx_dir, hq_dir):
        return HqSeparator(mdx_dir, hq_dir, device=device, low_memory=True, low_ram=low_ram)
    if choice in ("auto", "htdemucs") and DemucsSeparator.available(demucs_dir):
        return DemucsSeparator(demucs_dir, device=device)
    if MdxOnnxSeparator.available(mdx_dir):
        return MdxOnnxSeparator(mdx_dir, device=device, low_memory=True)
    raise RuntimeError(f"No separation models were found in {mdir}. Reinstall 小音 Little Sound or pick the models folder in Settings.")


def models_status(settings: dict) -> dict:
    from .separators.demucs_torch import DemucsSeparator
    from .separators.hq import HqSeparator
    from .separators.mdx_onnx import MdxOnnxSeparator

    mdir = settings.get("models_dir") or default_models_dir()
    from .separators.instrument_split import InstrumentSplitter

    return {
        "dir": mdir,
        "hq": HqSeparator.available(os.path.join(mdir, "mdx"), os.path.join(mdir, "demucs")),
        "instruments": InstrumentSplitter.available(os.path.join(mdir, "demucs")),
        "htdemucs": DemucsSeparator.available(os.path.join(mdir, "htdemucs")),
        "mdx": MdxOnnxSeparator.available(os.path.join(mdir, "mdx")),
    }


class Job:
    def __init__(self, project_id: str, name: str, source: str, duration: float, kind: str = "split"):
        self.id = uuid.uuid4().hex[:10]
        self.kind = kind  # split: a new song | instruments: split its instrumental further
        self.project_id = project_id
        self.name = name
        self.source = source
        self.duration = duration
        self.state = "queued"  # queued, decoding, separating, saving, done, error, cancelled
        self.progress = 0.0
        self.eta = None
        self.started = None
        self.error = None
        self.notice = None
        self.block_seconds = None  # length of each early-listening block
        self.blocks_ready = 0
        self.backend = None
        self.cancel_event = threading.Event()
        self._expected = None

    def to_dict(self) -> dict:
        return {
            "id": self.id, "kind": self.kind, "project_id": self.project_id, "name": self.name, "state": self.state,
            "progress": round(self.progress, 4), "eta": None if self.eta is None else round(self.eta),
            "error": self.error, "notice": self.notice,
            "block_seconds": self.block_seconds, "blocks_ready": self.blocks_ready, "backend": self.backend, "duration": self.duration,
        }


class JobManager:
    def __init__(self, library: Library):
        self.lib = library
        self.jobs: dict[str, Job] = {}
        self.q: "queue.Queue[Job]" = queue.Queue()
        self._separator = None
        self._sep_key = None
        threading.Thread(target=self._worker, daemon=True).start()

    def submit(self, project_id: str, name: str, source: str, duration: float, kind: str = "split") -> Job:
        job = Job(project_id, name, source, duration, kind)
        self.jobs[job.id] = job
        self.q.put(job)
        return job

    def cancel(self, job_id: str) -> Job:
        job = self.jobs[job_id]
        job.cancel_event.set()
        if job.state == "queued":
            job.state = "cancelled"
            if job.kind == "split":
                self.lib.delete(job.project_id)
        return job

    def list(self) -> list[dict]:
        return [j.to_dict() for j in self.jobs.values()]

    # ---------------------------------------------------------------------
    def _get_separator(self):
        s = self.lib.settings()
        key = (s.get("model"), s.get("device"), s.get("models_dir"))
        if self._separator is None or key != self._sep_key:
            self._separator = build_separator(s)
            self._sep_key = key
        return self._separator

    def _speed_key(self, sep) -> str:
        from .device import describe

        gpu = describe(self.lib.settings().get("device", "auto"))["gpu"]
        return f"{sep.name}:{'gpu' if gpu else 'cpu'}"

    def _worker(self):
        while True:
            job = self.q.get()
            if job.cancel_event.is_set():
                continue
            try:
                if job.kind == "instruments":
                    self._run_instruments(job)
                else:
                    self._run(job)
            except CancelledError:
                job.state = "cancelled"
                if job.kind == "split":
                    self.lib.delete(job.project_id)
            except Exception as e:  # report, keep the queue going
                traceback.print_exc()
                job.state = "error"
                job.error = str(e)
                if job.kind != "split":
                    continue
                try:
                    p = self.lib.get(job.project_id)
                    p["status"] = "error"
                    p["error"] = str(e)
                    self.lib.save(p)
                except KeyError:
                    pass

    def _run(self, job: Job):
        job.started = time.time()
        job.state = "decoding"
        sep = self._get_separator()
        job.backend = sep.name
        skey = self._speed_key(sep)
        speed = self.lib.settings().get("speed", {}).get(skey, DEFAULT_SPEED.get(skey, 1.0))
        job._expected = max(job.duration * speed, 5)
        job.eta = job._expected
        mix = audio_io.decode(job.source)
        if job.cancel_event.is_set():
            raise CancelledError()

        job.state = "separating"
        t0 = time.time()

        def on_progress(frac: float):
            job.progress = 0.02 + 0.93 * frac
            elapsed = time.time() - t0
            if frac > 0.03:
                measured = elapsed / frac * (1 - frac)
                prior = job._expected * (1 - frac)
                w = min(frac * 3, 1.0)  # trust the measurement more as work goes on
                job.eta = w * measured + (1 - w) * prior + 2
            else:
                job.eta = max(job._expected - elapsed, 1)

        import shutil

        live_dir = self.lib.path(job.project_id, "live")
        shutil.rmtree(live_dir, ignore_errors=True)  # leftovers from a failed attempt
        os.makedirs(live_dir)
        shutil.rmtree(self.lib.path(job.project_id, "tempo"), ignore_errors=True)  # tempo copies of old stems

        def on_block(s0: int, s1: int, part: dict):
            # save each finished block so the app can play the start of the song early
            idx = job.blocks_ready
            for name, audio in part.items():
                audio_io.write_wav_preview(os.path.join(live_dir, f"{name}_{idx}.wav"), audio)
            if job.block_seconds is None:
                job.block_seconds = (s1 - s0) / audio_io.SR
            job.blocks_ready = idx + 1

        stems = sep.separate(mix, on_progress=on_progress, is_cancelled=job.cancel_event.is_set, on_block=on_block)
        sep_time = time.time() - t0
        if getattr(sep, "fell_back_to_cpu", None):
            # remember: this computer's GPU can't run the models, use the CPU from now on
            print("GPU failed, switched to CPU:", sep.fell_back_to_cpu, flush=True)
            self.lib.update_settings({"device": "cpu"})
            job.notice = "gpu_fallback"
            skey = self._speed_key(sep)

        job.state = "saving"
        n = mix.shape[1]
        project = self.lib.get(job.project_id)
        order = ["vocals", "drums", "bass", "instrumental"]
        peaks = {}
        bits = int(self.lib.settings().get("stem_bits", 16))
        gains = {}
        for name in order:
            audio = stems[name][:, :n]
            if audio.shape[1] < n:  # every stem: same length, starting at 0:00
                audio = np.pad(audio, ((0, 0), (0, n - audio.shape[1])))
            g = audio_io.write_stem(self.lib.path(job.project_id, "stems", f"{name}.flac"), audio, bits)
            if g > 1.0:
                gains[name] = g
            peaks[name] = analysis.peaks(audio, 6000)
            if job.cancel_event.is_set():
                raise CancelledError()
        project["stems"] = [{"id": s, "parent": None} for s in order]
        project["stem_gain"] = gains
        project["status"] = "done"
        project["backend"] = sep.name
        project["thumbnail"] = analysis.peaks(mix, 120)
        project["length_samples"] = int(n)
        self.lib.save(project)
        self.lib._write_json(self.lib.path(job.project_id, "peaks.json"), peaks)

        # remember how fast this computer is, for honest estimates next time
        if job.duration > 10:
            s = self.lib.settings()
            measured = sep_time / job.duration
            old = s.get("speed", {}).get(skey)
            s_speed = dict(s.get("speed", {}))
            s_speed[skey] = measured if old is None else 0.5 * old + 0.5 * measured
            self.lib.update_settings({"speed": s_speed})
        job.progress = 1.0
        job.eta = 0
        job.state = "done"
        shutil.rmtree(live_dir, ignore_errors=True)

    # ---- split the instrumental further: guitar, piano, other --------------------

    def submit_instruments(self, project_id: str) -> Job:
        p = self.lib.get(project_id)
        if p.get("status") != "done":
            raise ValueError("Split the song first.")
        if any(s.get("parent") == "instrumental" for s in p.get("stems", [])):
            raise ValueError("The instrumental is already split.")
        for j in self.jobs.values():
            if j.project_id == project_id and j.kind == "instruments" and j.state in ("queued", "decoding", "separating", "saving"):
                return j
        return self.submit(project_id, p["name"], "", float(p["info"]["duration"]), kind="instruments")

    def _run_instruments(self, job: Job):
        import soundfile as sf

        from .separators.instrument_split import PARTS, InstrumentSplitter

        job.started = time.time()
        job.state = "decoding"
        s = self.lib.settings()
        mdir = s.get("models_dir") or default_models_dir()
        splitter = InstrumentSplitter(os.path.join(mdir, "demucs"), s.get("device", "auto"))
        if not InstrumentSplitter.available(os.path.join(mdir, "demucs")):
            raise RuntimeError("The instrument model is not installed.")
        job.backend = splitter.name
        pid = job.project_id
        src = self.lib.stem_path(pid, "instrumental")
        audio, _ = sf.read(src, dtype="float32", always_2d=True)
        instr = audio.T.copy()
        g = float(self.lib.get(pid).get("stem_gain", {}).get("instrumental", 1.0))
        instr *= g
        skey = "instruments:cpu"
        speed = s.get("speed", {}).get(skey, 1.2)
        expected = max(job.duration * speed, 5)
        job.eta = expected
        job.state = "separating"
        t0 = time.time()

        def on_progress(frac: float):
            job.progress = 0.02 + 0.93 * frac
            el = time.time() - t0
            job.eta = (el / frac * (1 - frac)) if frac > 0.05 else max(expected - el, 1)

        parts = splitter.separate(instr, on_progress, job.cancel_event.is_set)
        took = time.time() - t0
        job.state = "saving"
        bits = int(s.get("stem_bits", 16))
        p = self.lib.get(pid)
        gains = dict(p.get("stem_gain", {}))
        peaks_path = self.lib.path(pid, "peaks.json")
        import json

        peaks = json.load(open(peaks_path)) if os.path.exists(peaks_path) else {}
        for name in PARTS:
            sid = f"instrumental-{name}"
            gg = audio_io.write_stem(self.lib.path(pid, "stems", f"{sid}.flac"), parts[name], bits)
            if gg > 1.0:
                gains[sid] = gg
            peaks[sid] = analysis.peaks(parts[name], 6000)
        p = self.lib.get(pid)
        p["stems"] = [x for x in p["stems"] if x.get("parent") != "instrumental"] + [
            {"id": f"instrumental-{n}", "parent": "instrumental"} for n in PARTS]
        p["stem_gain"] = gains
        self.lib.save(p)
        self.lib._write_json(peaks_path, peaks)
        if job.duration > 10:
            sp = dict(self.lib.settings().get("speed", {}))
            sp[skey] = took / job.duration if skey not in sp else 0.5 * sp[skey] + 0.5 * took / job.duration
            self.lib.update_settings({"speed": sp})
        job.progress = 1.0
        job.eta = 0
        job.state = "done"
