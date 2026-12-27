"""Local HTTP API for the app window. Listens on 127.0.0.1 only and needs a
per-launch token, so web pages in a browser cannot talk to it."""
from __future__ import annotations

import io
import json
import os
import shutil
import subprocess
import sys
import threading
import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from pydantic import BaseModel

from . import __version__, analysis, audio_io, compare, device, exporter, feedback, own_stems, samples, stage, timestretch
from .hearing import Hearing
from .jobs import JobManager, default_models_dir, models_status
from .library import Library
from .live import LiveStore
from .setfile import SetFiles
from .stage import SSE, Hub
from .tutorials import Tutorials
from .updates import Updates

ALLOWED_ORIGINS = [
    "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",
    "http://localhost:5173", "http://127.0.0.1:5173",
]


class PathIn(BaseModel):
    path: str


class JobIn(BaseModel):
    import_id: str
    name: str | None = None
    split: str = "first"  # first | quick | clean (straight to the cleaner split)


class RenameIn(BaseModel):
    name: str


class ExportIn(BaseModel):
    items: list[dict]
    mode: str = "folder"  # folder | zip
    lang: str = "en"
    dest: str | None = None
    bpm: float | None = None  # export at this tempo (pitch kept)
    semitones: float = 0.0  # export in another key (tempo kept)
    part: tuple[float, float] | None = None  # only these seconds of the song
    part_name: str = ""


class TempoIn(BaseModel):
    bpm: float | None = None  # None: the song's own tempo
    semitones: float = 0.0


class LiveIn(BaseModel):
    name: str


class KitIn(BaseModel):
    items: list[dict]  # {"stem", "type": "hit" | "loop", "start", "end", "name"}
    level: bool = True  # hits all peak at -1 dB
    folder: str = "Kit"


class RevealIn(BaseModel):
    path: str


class OwnStemIn(BaseModel):
    id: str
    label: str
    color: str | None = None


class OwnSongIn(BaseModel):
    name: str
    stems: list[OwnStemIn]


class ShiftIn(BaseModel):
    seconds: float


class TrimIn(BaseModel):
    part: list[float]  # [from, to] in song seconds; [] for the whole stem


class NotesFileIn(BaseModel):
    what: str  # a stem, or "chords"
    kind: str = "midi"  # midi | text (a chord chart written by the app)
    label: str
    text: str = ""
    bpm: float | None = None  # the tempo you hear
    semitones: float = 0.0


class IdIn(BaseModel):
    id: str


class SplitIn(BaseModel):
    use: str  # first | clean


class ArrangeIn(BaseModel):
    song: dict


class DragIn(BaseModel):
    stems: list[str]
    bpm: float | None = None
    semitones: float = 0.0
    lang: str = "en"


class HeardIn(BaseModel):
    items: list[list] | None = None  # None: back to what was heard


class GridFixIn(BaseModel):
    bpm: float
    offset: float | None = None  # where a beat falls (song seconds); None: keep it


def create_app(token: str, data_dir: str | None = None) -> FastAPI:
    lib = Library(data_dir)
    jobs = JobManager(lib)
    live = LiveStore(lib)
    setfiles = SetFiles(lib, live)
    updates = Updates(lib.root, default_models_dir())
    videos = Tutorials(lib.root)
    hub = Hub(lib.root)
    imports: dict[str, dict] = {}
    stem_files: dict[str, dict] = {}  # your own stems, waiting to become a song

    def _compact_all():
        # songs split before 1.3: 32-bit WAV + preview -> one FLAC per stem (about 4x smaller)
        for p in lib.list():
            try:
                if lib.needs_compact(p["id"]):
                    saved = lib.compact(p["id"])
                    print(f"compacted {p['id']}: {saved // 1_000_000} MB freed", flush=True)
            except Exception as e:  # keep the old files; try again next launch
                print("compact failed", p.get("id"), e, flush=True)

    threading.Thread(target=_compact_all, daemon=True).start()
    app = FastAPI(title="Little Sound engine", version=__version__)
    app.add_middleware(
        CORSMiddleware, allow_origins=ALLOWED_ORIGINS, allow_methods=["*"], allow_headers=["*"],
        expose_headers=["Content-Disposition"],
    )

    def auth(x_ls_token: str | None = Header(default=None), t: str | None = Query(default=None)):
        if token and token not in (x_ls_token, t):
            raise HTTPException(401, "bad token")

    api = Depends(auth)

    @app.exception_handler(KeyError)
    async def _nf(_: Request, e: KeyError):
        return JSONResponse({"detail": f"Not found: {e}"}, status_code=404)

    @app.exception_handler(ValueError)
    async def _bad(_: Request, e: ValueError):
        return JSONResponse({"detail": str(e)}, status_code=400)

    # ---- updates of the app (only when asked) ----------------------------
    @app.get("/api/update", dependencies=[api])
    def update_state():
        return updates.state

    @app.post("/api/update/check", dependencies=[api])
    def update_check():
        return updates.check()

    @app.post("/api/update/download", dependencies=[api])
    def update_download():
        return updates.download()

    @app.post("/api/update/cancel", dependencies=[api])
    def update_cancel():
        return updates.cancel()

    # ---- help: the tutorial videos and the feedback email ------------------
    @app.get("/api/tutorials", dependencies=[api])
    def tutorials():
        return videos.list()

    @app.post("/api/tutorials/{vid}/download", dependencies=[api])
    def tutorial_download(vid: str):
        return videos.download(vid)

    @app.post("/api/tutorials/{vid}/cancel", dependencies=[api])
    def tutorial_cancel(vid: str):
        return videos.cancel(vid)

    @app.delete("/api/tutorials/{vid}", dependencies=[api])
    def tutorial_delete(vid: str):
        return videos.delete(vid)

    @app.get("/api/tutorials/{vid}/video", dependencies=[api])
    def tutorial_video(vid: str):
        if not (p := videos.path(vid)):
            raise HTTPException(404, "not downloaded")
        return FileResponse(p, media_type="video/mp4")  # answers Range, so you can jump in it

    @app.get("/api/feedback", dependencies=[api])
    def feedback_details():
        return feedback.details([j.to_dict() for j in jobs.jobs.values()], lib.list())

    # ---- the stage on other devices (see stage.py) -------------------------
    @app.get("/api/stage", dependencies=[api])
    def stage_state():
        return hub.state()

    @app.get("/api/stage/time", dependencies=[api])
    async def stage_time():
        return {"t": stage.clock_ms()}

    @app.get("/api/stage/events", dependencies=[api])
    async def stage_events():
        return StreamingResponse(hub.desk_stream(), media_type="text/event-stream", headers=SSE)

    @app.post("/api/stage/{what}", dependencies=[api])
    def stage_do(what: str, body: dict):
        if what == "start":
            return hub.start()
        if what == "stop":
            return hub.stop()
        if what == "code":
            return hub.new_code()
        if what == "answer":
            return hub.answer(str(body.get("id")), str(body.get("state")), body.get("undo"))
        if what == "expire":
            hub.expire([str(k) for k in body.get("kinds", [])])
        elif what in ("show", "time"):
            hub.put(what, body)
        else:
            raise KeyError(what)
        return {"ok": True}

    # ---- status & settings ----------------------------------------------
    @app.get("/api/health", dependencies=[api])
    def health():
        s = lib.settings()
        return {"version": __version__, "device": device.describe(s.get("device", "auto")),
                "models": {**models_status(s), "clean": jobs.clean_status()}, "data_dir": lib.root}

    @app.get("/api/settings", dependencies=[api])
    def get_settings():
        return lib.settings()

    @app.put("/api/settings", dependencies=[api])
    def put_settings(patch: dict):
        return lib.update_settings(patch)

    # ---- import ----------------------------------------------------------
    def _register(path: str, original_name: str) -> dict:
        ext = os.path.splitext(original_name)[1].lower()
        if ext not in audio_io.INPUT_EXTENSIONS:
            raise ValueError(f"{ext or 'This file type'} is not supported.")
        info = audio_io.probe(path)
        if info.duration <= 0.5:
            raise ValueError("This file is too short.")
        # analyse up to 4 minutes from the start, which is plenty for tempo and key
        y = audio_io.decode(path, sr=analysis.AN_SR, mono=True, max_seconds=240)[0]
        result = analysis.analyse(y)
        bpm = result["bpm"]
        item = {
            "id": uuid.uuid4().hex[:10], "path": path, "file": original_name,
            "name": os.path.splitext(original_name)[0], "info": info.to_dict(),
            "bpm": None if bpm is None else round(float(bpm)), "key": result["key"], "bpm_version": analysis.BPM_VERSION,
            "thumbnail": analysis.peaks(audio_io.decode(path, sr=8000, mono=True)[0], 120),
        }
        imports[item["id"]] = item
        return {k: v for k, v in item.items() if k != "path"}

    @app.post("/api/import/upload", dependencies=[api])
    def import_upload(file: UploadFile = File(...)):
        name = os.path.basename(file.filename or "audio")
        dest = os.path.join(lib.incoming_dir, uuid.uuid4().hex[:8] + "_" + name)
        with open(dest, "wb") as out:
            shutil.copyfileobj(file.file, out, 1024 * 1024)
        try:
            return _register(dest, name)
        except Exception:
            os.remove(dest)
            raise

    @app.post("/api/import/path", dependencies=[api])
    def import_path(body: PathIn):
        if not os.path.isfile(body.path):
            raise ValueError("File not found.")
        return _register(body.path, os.path.basename(body.path))

    # ---- jobs ------------------------------------------------------------
    @app.post("/api/jobs", dependencies=[api])
    def start_job(body: JobIn):
        split = jobs.check_split(body.split)
        item = imports.pop(body.import_id)
        name = (body.name or item["name"]).strip() or item["name"]
        project = lib.new_project(name, item["path"], item["info"], {"bpm": item["bpm"], "key": item["key"], "bpm_version": item.get("bpm_version", 1)}, item["file"])
        if item["path"].startswith(lib.incoming_dir):
            os.remove(item["path"])
        project["thumbnail"] = item["thumbnail"]
        project["split"] = "first" if split == "quick" else split
        if split == "quick":
            project["quick"] = True
        lib.save(project)
        src = lib.source_path(project["id"])
        return jobs.submit(project["id"], name, src, item["info"]["duration"], split=split).to_dict()

    @app.post("/api/projects/{pid}/retry", dependencies=[api])
    def retry_project(pid: str):
        """Run a failed split again from the saved copy of the song."""
        project = lib.get(pid)
        if project["status"] == "done":
            raise ValueError("This song is already split.")
        if any(j.project_id == pid and j.state in ("queued", "decoding", "separating", "saving") for j in jobs.jobs.values()):
            raise ValueError("This song is already being split.")
        src = lib.source_path(pid)
        if not src:
            raise ValueError("The original song is no longer saved. Add it again.")
        split = jobs.check_split(jobs.splitter_of(project))
        for jid in [j.id for j in jobs.jobs.values() if j.project_id == pid]:
            jobs.jobs.pop(jid)
        project["status"] = "processing"
        project.pop("error", None)
        lib.save(project)
        return jobs.submit(pid, project["name"], src, project["info"]["duration"], split=split).to_dict()

    @app.get("/api/jobs", dependencies=[api])
    def list_jobs():
        return jobs.list()

    @app.delete("/api/jobs/{job_id}", dependencies=[api])
    def cancel_job(job_id: str):
        return jobs.cancel(job_id).to_dict()

    @app.post("/api/jobs/{job_id}/pause", dependencies=[api])
    def pause_job(job_id: str):
        return jobs.pause(job_id).to_dict()

    @app.post("/api/jobs/{job_id}/resume", dependencies=[api])
    def resume_job(job_id: str):
        return jobs.resume(job_id).to_dict()

    # ---- projects (history) ---------------------------------------------
    @app.get("/api/projects", dependencies=[api])
    def list_projects(q: str = ""):
        return lib.list(q)

    @app.get("/api/projects/{pid}", dependencies=[api])
    def get_project(pid: str):
        return lib.get(pid)

    @app.get("/api/projects/{pid}/peaks", dependencies=[api])
    def get_peaks(pid: str):
        return FileResponse(lib.peaks_path(pid, lib.split_of(lib.get(pid))), media_type="application/json")

    def _tag(bpm: float | None, st: float, split: str) -> str:
        return f"{0 if bpm is None else round(float(bpm), 3):g}_{round(float(st), 3):g}" + ("" if split == "first" else f"_{split}")

    @app.get("/api/projects/{pid}/audio/{stem}", dependencies=[api])
    def get_audio(pid: str, stem: str, bpm: float | None = None, st: float = 0.0):
        stem = os.path.basename(stem)
        if bpm is not None or abs(st) > 1e-6:
            # a tempo/key-changed copy made by POST /tempo
            split = lib.split_of(lib.get(pid))
            for ext in ("flac", "wav"):
                p = lib.path(pid, "tempo", _tag(bpm, st, split), f"{stem}.{ext}")
                if os.path.exists(p):
                    return FileResponse(p, media_type=f"audio/{ext}")
            raise KeyError(f"{stem} at {bpm} BPM, {st:+g} st")
        p = lib.play_path(pid, stem)
        return FileResponse(p, media_type="audio/flac" if p.endswith(".flac") else "audio/wav")

    tempo_lock = threading.Lock()
    KEEP_RENDERS = 3  # tempo/key versions kept per song (e.g. the live setting and a try-out)

    @app.post("/api/projects/{pid}/tempo", dependencies=[api])
    def set_tempo(pid: str, body: TempoIn):
        """Make tempo- and/or key-changed copies of every stem for playback."""
        project = lib.get(pid)
        if body.bpm is not None and not project.get("bpm"):
            raise ValueError("This song has no detected tempo to change from.")
        if body.bpm is not None and not 20 <= body.bpm <= 400:
            raise ValueError("Tempo must be between 20 and 400 BPM.")
        if abs(body.semitones) > 12:
            raise ValueError("Key change must be within 12 semitones.")
        ratio = body.bpm / float(project["bpm"]) if body.bpm is not None else 1.0
        stems = [s["id"] for s in project.get("stems", [])]
        root = lib.path(pid, "tempo")
        split = lib.split_of(project)
        folder = os.path.join(root, _tag(body.bpm, body.semitones, split))
        meta = os.path.join(folder, "tempo.json")
        with tempo_lock:
            try:
                kept = json.load(open(meta))
                if kept.get("stems") == stems and kept.get("method") == timestretch.VERSION:
                    os.utime(folder)  # recently used
                    return {"bpm": body.bpm, "semitones": body.semitones, "ratio": ratio}
            except (OSError, ValueError):
                pass
            # old single-copy layout, or too many versions: make room
            if os.path.isdir(root):
                for f in os.listdir(root):
                    if not os.path.isdir(os.path.join(root, f)):
                        os.remove(os.path.join(root, f))
                subs = sorted((d for d in os.listdir(root) if os.path.isdir(os.path.join(root, d)) and os.path.join(root, d) != folder),
                              key=lambda d: os.path.getmtime(os.path.join(root, d)))
                for d in subs[: max(0, len(subs) - (KEEP_RENDERS - 1))]:
                    shutil.rmtree(os.path.join(root, d), ignore_errors=True)
            shutil.rmtree(folder, ignore_errors=True)
            os.makedirs(folder)

            def one(st):
                audio_io.stretch(lib.play_path(pid, st, split), os.path.join(folder, f"{st}.flac"), ratio, semitones=body.semitones, together=lib.together(pid, st, split))

            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(one, stems))
            with open(meta, "w") as f:
                json.dump({"bpm": body.bpm, "semitones": body.semitones, "ratio": ratio, "stems": stems, "method": timestretch.VERSION}, f)
        return {"bpm": body.bpm, "semitones": body.semitones, "ratio": ratio}

    @app.get("/api/projects/{pid}/grid", dependencies=[api])
    def get_grid(pid: str):
        """Tempo and first-beat time, to line the metronome up with the song."""
        project = lib.get(pid)
        bpm = project.get("bpm")
        if not bpm:
            return {"bpm": None, "offset": 0.0}
        if not project.get("bpm_fixed") and (project.get("beat_offset") is None or project.get("bpm_version", 1) < analysis.BPM_VERSION):
            try:
                src = own_stems.original(lib, pid, "drums", lib.split_of(lib.get(pid)))[0]
            except KeyError:
                src = lib.source_path(pid)
            y = audio_io.decode(src, sr=analysis.AN_SR, mono=True)[0] if src else None
            found = {"beat_offset": 0.0, "bpm_version": analysis.BPM_VERSION}
            if y is not None and len(y):
                if project.get("bpm_version", 1) < analysis.BPM_VERSION:
                    # songs split before the better tempo estimate: measure again
                    bpm = found["bpm"] = analysis.estimate_bpm(y) or bpm
                found["beat_offset"] = analysis.beat_offset(y, float(bpm))
            project = lib.get(pid)  # listening took a while: the song may have changed, or be gone
            if not project.get("bpm_fixed"):
                project.update(found)
                lib.save(project)
            shutil.rmtree(lib.path(pid, "tempo"), ignore_errors=True)
        return {"bpm": project["bpm"], "offset": project["beat_offset"]}

    @app.put("/api/projects/{pid}/grid", dependencies=[api])
    def fix_grid(pid: str, body: GridFixIn):
        """Correct the detected tempo (e.g. a ballad heard at double speed) without
        changing the music: only the beat grid, count-in and metronome follow."""
        if not 20 <= body.bpm <= 400:
            raise ValueError("Tempo must be between 20 and 400 BPM.")
        project = lib.get(pid)
        period = 60.0 / body.bpm
        if body.offset is not None:
            off = float(body.offset) % period
        else:
            # at half speed only every other old beat is a beat: find the grid that fits
            try:
                src = own_stems.original(lib, pid, "drums", lib.split_of(lib.get(pid)))[0]
            except KeyError:
                src = lib.source_path(pid)
            y = audio_io.decode(src, sr=analysis.AN_SR, mono=True)[0] if src else None
            off = analysis.beat_offset(y, float(body.bpm)) if y is not None and len(y) else float(project.get("beat_offset") or 0.0) % period
        with tempo_lock:
            project = lib.get(pid)  # as it is now: listening took a while
            project["bpm"] = round(float(body.bpm), 3)
            project["beat_offset"] = off
            project["bpm_version"] = analysis.BPM_VERSION
            project["bpm_fixed"] = True  # set by hand: never measured over again
            lib.save(project)
            shutil.rmtree(lib.path(pid, "tempo"), ignore_errors=True)  # tempo copies were made from the old figure
        return {"bpm": project["bpm"], "offset": off}

    # ---- what the app hears: notes of a stem, or "chords" --------------------
    hearing = Hearing(lib, get_grid)

    @app.get("/api/projects/{pid}/hear/{what}", dependencies=[api])
    def heard(pid: str, what: str):
        return hearing.get(pid, what)

    @app.post("/api/projects/{pid}/hear/{what}", dependencies=[api])
    def hear(pid: str, what: str):
        return hearing.get(pid, what, start=True)

    @app.delete("/api/projects/{pid}/hear/{what}", dependencies=[api])
    def stop_hearing(pid: str, what: str):
        hearing.cancel(pid, what)
        return {"ok": True}

    @app.put("/api/projects/{pid}/hear/{what}", dependencies=[api])
    def edit_heard(pid: str, what: str, body: HeardIn):
        return hearing.edit(pid, what, body.items)

    # ---- Sample workspace -----------------------------------------------------
    @app.get("/api/projects/{pid}/samples/{stem}", dependencies=[api])
    def find_samples(pid: str, stem: str, bars: int = 0, start: float = 0.0, bar: float = 0.0):
        """Single hits of a stem, or (bars = 1, 2, 4) its different loops."""
        stem = os.path.basename(stem)
        x = samples.stem_audio(lib, pid, stem)
        return samples.loops(stem, x, start, bar, bars) if bars else samples.hits(stem, x)

    @app.get("/api/projects/{pid}/sample/{stem}", dependencies=[api])
    def hear_sample(pid: str, stem: str, a: float, b: float, loop: bool = False, level: bool = True):
        import soundfile as sf

        y = samples.piece(lib, pid, os.path.basename(stem), a, b, loop, level and not loop)
        out = io.BytesIO()
        sf.write(out, y.T, audio_io.SR, format="WAV", subtype="FLOAT")
        return Response(out.getvalue(), media_type="audio/wav")

    @app.post("/api/projects/{pid}/save-kit", dependencies=[api])
    def save_kit(pid: str, body: KitIn):
        return samples.save(lib, pid, body.items, body.level, body.folder)

    # ---- Reference workspace --------------------------------------------------
    @app.get("/api/projects/{pid}/measure", dependencies=[api])
    def measure_song(pid: str):
        return compare.song(lib, pid)

    @app.get("/api/projects/{pid}/mix", dependencies=[api])
    def whole_mix(pid: str):
        """The song as it came in (or all its stems together), whatever its file type was."""
        import soundfile as sf

        out = io.BytesIO()
        sf.write(out, compare.whole(lib, pid).T, audio_io.SR, format="WAV", subtype="FLOAT")
        return Response(out.getvalue(), media_type="audio/wav")

    @app.post("/api/projects/{pid}/save-notes", dependencies=[api])
    def save_notes(pid: str, body: NotesFileIn):
        """The notes of a stem or the chords as a MIDI file, or a chord chart as text."""
        items = None
        if body.kind == "midi":
            h = hearing.get(pid, body.what)
            if h["state"] != "done" or not h["items"]:
                raise ValueError("There are no notes to save yet.")
            items = h["items"]
        return exporter.save_notes(lib, pid, body.what, body.kind, body.label, items, body.text, body.bpm, body.semitones)

    @app.get("/api/projects/{pid}/live/{stem}/{idx}", dependencies=[api])
    def get_live_block(pid: str, stem: str, idx: int):
        """One finished block of a stem, while the rest of the song is still splitting."""
        p = lib.path(pid, "live", f"{os.path.basename(stem)}_{int(idx)}.wav")
        if not os.path.exists(p):
            raise KeyError(f"{stem} block {idx}")
        return FileResponse(p, media_type="audio/wav")

    # ---- the song page's own sections and arrangement (sets in Project mode have theirs) ----
    @app.get("/api/projects/{pid}/arrange", dependencies=[api])
    def get_arrange(pid: str):
        return {"song": lib.arrangement(pid)}

    @app.put("/api/projects/{pid}/arrange", dependencies=[api])
    def put_arrange(pid: str, body: ArrangeIn):
        return {"song": lib.save_arrangement(pid, body.song)}

    @app.patch("/api/projects/{pid}", dependencies=[api])
    def rename_project(pid: str, body: RenameIn):
        return lib.rename(pid, body.name)

    @app.delete("/api/projects/{pid}", dependencies=[api])
    def delete_project(pid: str):
        for j in jobs.jobs.values():
            if j.project_id == pid and j.state not in ("done", "error", "cancelled"):
                jobs.cancel(j.id)
        lib.delete(pid)
        return {"ok": True}

    # ---- export ----------------------------------------------------------
    @app.post("/api/projects/{pid}/export", dependencies=[api])
    def export(pid: str, body: ExportIn):
        if not body.items:
            raise ValueError("Pick at least one stem.")
        if body.mode not in ("folder", "zip"):
            raise ValueError("mode must be folder or zip")
        return exporter.export(lib, pid, body.items, body.mode, body.lang, body.dest, bpm=body.bpm, semitones=body.semitones, part=body.part, part_name=body.part_name)

    drag_lock = threading.Lock()

    @app.post("/api/projects/{pid}/drag", dependencies=[api])
    def drag_files(pid: str, body: DragIn):
        """Stems as files, ready to be dragged into another program."""
        if not body.stems:
            raise ValueError("Pick at least one stem.")
        with drag_lock:  # a second press waits for the first one's files instead of making them twice
            return exporter.for_drag(lib, pid, body.stems, body.lang, body.bpm, body.semitones)

    @app.post("/api/projects/{pid}/export-arrangement", dependencies=[api])
    def export_arrangement(pid: str, file: UploadFile = File(...), options: str = Form("{}")):
        o = json.loads(options)
        fmt = audio_io.ExportFormat.from_dict(o.get("format") or {})
        tmp = os.path.join(lib.incoming_dir, uuid.uuid4().hex[:8] + "_arrangement.wav")
        try:
            with open(tmp, "wb") as out:
                shutil.copyfileobj(file.file, out, 1024 * 1024)
            return exporter.save_arrangement(lib, pid, tmp, str(o.get("name") or "Arrangement"), fmt, float(o.get("gain") or 1), o.get("bpm"), float(o.get("semitones") or 0))
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)

    # ---- your own stems ---------------------------------------------------
    def _stem_file(path: str, original_name: str, temp: bool) -> dict:
        ext = os.path.splitext(original_name)[1].lower()
        if ext not in audio_io.INPUT_EXTENSIONS:
            raise ValueError(f"{original_name}: {ext or 'this file type'} is not supported.")
        info = audio_io.probe(path)
        if info.duration <= 0.1:
            raise ValueError(f"{original_name} is too short.")
        item = {"id": uuid.uuid4().hex[:10], "path": path, "file": original_name, "duration": info.duration, "temp": temp}
        stem_files[item["id"]] = item
        return {k: item[k] for k in ("id", "file", "duration")}

    @app.post("/api/own-stems/upload", dependencies=[api])
    def own_stem_upload(file: UploadFile = File(...)):
        name = os.path.basename(file.filename or "audio")
        dest = os.path.join(lib.incoming_dir, uuid.uuid4().hex[:8] + "_" + name)
        with open(dest, "wb") as out:
            shutil.copyfileobj(file.file, out, 1024 * 1024)
        try:
            return _stem_file(dest, name, True)
        except Exception:
            os.remove(dest)
            raise

    @app.post("/api/own-stems/path", dependencies=[api])
    def own_stem_path(body: PathIn):
        if os.path.isdir(body.path):  # a whole folder: every audio file in it
            names = sorted(f for f in os.listdir(body.path) if os.path.splitext(f)[1].lower() in audio_io.INPUT_EXTENSIONS)
            if not names:
                raise ValueError("No audio files in this folder.")
            return [_stem_file(os.path.join(body.path, f), f, False) for f in names[: own_stems.MAX_STEMS]]
        if not os.path.isfile(body.path):
            raise ValueError("File not found.")
        return [_stem_file(body.path, os.path.basename(body.path), False)]

    @app.post("/api/own-stems/song", dependencies=[api])
    def own_stem_song(body: OwnSongIn):
        items = []
        for s in body.stems:
            it = stem_files.get(s.id)
            if not it:
                raise KeyError(f"stem file {s.id}")
            items.append({"path": it["path"], "file": it["file"], "label": s.label.strip() or it["file"], "color": s.color})
        project = own_stems.create(lib, body.name, items)
        for s in body.stems:
            it = stem_files.pop(s.id, None)
            if it and it["temp"] and os.path.exists(it["path"]):
                os.remove(it["path"])
        return project

    @app.post("/api/projects/{pid}/stems/{stem}/shift", dependencies=[api])
    def shift_stem(pid: str, stem: str, body: ShiftIn):
        return own_stems.change(lib, pid, os.path.basename(stem), shift=body.seconds)

    @app.post("/api/projects/{pid}/stems/{stem}/trim", dependencies=[api])
    def trim_stem(pid: str, stem: str, body: TrimIn):
        if len(body.part) not in (0, 2):
            raise ValueError("part must be [from, to]")
        return own_stems.change(lib, pid, os.path.basename(stem), trim=body.part)

    @app.post("/api/projects/{pid}/stems/{stem}/swap", dependencies=[api])
    def swap_stem(pid: str, stem: str, body: IdIn):
        """Your own recording in place of a stem (its file comes from /api/own-stems/…)."""
        it = stem_files.get(body.id)
        if not it:
            raise KeyError(f"stem file {body.id}")
        p = own_stems.change(lib, pid, os.path.basename(stem), swap=it["path"], swap_name=it["file"])
        stem_files.pop(body.id, None)
        if it["temp"] and os.path.exists(it["path"]):
            os.remove(it["path"])
        return p

    @app.delete("/api/projects/{pid}/stems/{stem}/swap", dependencies=[api])
    def unswap_stem(pid: str, stem: str):
        return own_stems.change(lib, pid, os.path.basename(stem), swap="")

    @app.get("/api/projects/{pid}/stems/{stem}/align", dependencies=[api])
    def align_stem(pid: str, stem: str, ref: str | None = None):
        return own_stems.suggest_shift(lib, pid, os.path.basename(stem), os.path.basename(ref) if ref else None)

    @app.post("/api/projects/{pid}/split-instrumental", dependencies=[api])
    def split_instrumental(pid: str):
        """Split the instrumental further into guitar, piano and keys & other."""
        return jobs.submit_further(pid, "instruments").to_dict()

    @app.post("/api/projects/{pid}/split-further/{kind}", dependencies=[api])
    def split_further(pid: str, kind: str):
        """Split one stem further: instruments, drums (kick, snare, cymbals, toms) or vocals (lead, backing)."""
        return jobs.submit_further(pid, kind).to_dict()

    @app.delete("/api/projects/{pid}/parts/{stem}", dependencies=[api])
    def join_parts(pid: str, stem: str):
        return jobs.join(pid, stem)

    # ---- the cleaner splitter (a model file you load yourself) --------------
    @app.post("/api/clean-model", dependencies=[api])
    def load_clean_model(body: PathIn):
        return jobs.clean.install(body.path)

    @app.delete("/api/clean-model", dependencies=[api])
    def remove_clean_model():
        if any("clean" in (j.kind, j.split) and j.state in ("queued", "decoding", "separating", "saving") for j in jobs.jobs.values()):
            raise ValueError("Wait for the current split to finish first.")
        jobs.clean.remove()
        return jobs.clean_status()

    @app.post("/api/projects/{pid}/split-clean", dependencies=[api])
    def split_clean(pid: str):
        return jobs.submit_clean(pid).to_dict()

    @app.post("/api/projects/{pid}/split", dependencies=[api])
    def use_split(pid: str, body: SplitIn):
        """Play, export and show the first or the cleaner split. Both stay on disk."""
        if any(jobs.busy(pid, kind) for kind in ("instruments", "drums", "vocals")):
            raise ValueError("Wait for the current split to finish first.")
        return lib.use_split(pid, body.use)

    @app.delete("/api/projects/{pid}/split/{name}", dependencies=[api])
    def delete_split(pid: str, name: str):
        return lib.delete_split(pid, name)

    # ---- Project mode (live sets) ------------------------------------------
    @app.get("/api/live", dependencies=[api])
    def live_list():
        return live.list()

    @app.post("/api/live", dependencies=[api])
    def live_create(body: LiveIn):
        return live.create(body.name)

    @app.get("/api/live/{lid}", dependencies=[api])
    def live_get(lid: str):
        return live.get(lid)

    @app.put("/api/live/{lid}", dependencies=[api])
    def live_put(lid: str, doc: dict):
        return live.save(lid, doc)

    # a whole set in one file (see setfile.py)
    @app.get("/api/setfile", dependencies=[api])
    def setfile_state():
        return setfiles.state()

    @app.get("/api/setfile/size/{lid}", dependencies=[api])
    def setfile_size(lid: str):
        return setfiles.size(lid)

    @app.post("/api/setfile/{what}", dependencies=[api])
    def setfile_do(what: str, body: dict):
        if what == "save":
            return setfiles.save(str(body.get("id", "")))
        if what == "open":
            return setfiles.open(str(body.get("path", "")))
        if what == "cancel":
            return setfiles.cancel()
        raise KeyError(what)

    @app.delete("/api/live/{lid}", dependencies=[api])
    def live_delete(lid: str):
        live.delete(lid)
        return {"ok": True}

    @app.get("/api/file", dependencies=[api])
    def get_file(path: str):
        """Serve an exported file (used when the app runs in a normal browser for testing)."""
        real = os.path.realpath(path)
        roots = [os.path.realpath(lib.settings()["output_dir"]), os.path.realpath(lib.cache_dir)]
        if not any(real.startswith(r + os.sep) for r in roots) or not os.path.isfile(real):
            raise HTTPException(403, "not an export")
        return FileResponse(real, filename=os.path.basename(real))

    @app.post("/api/reveal", dependencies=[api])
    def reveal(body: RevealIn):
        p = body.path if os.path.isdir(body.path) else os.path.dirname(body.path)
        if not os.path.isdir(p):
            raise ValueError("Folder not found.")
        if sys.platform == "win32":
            os.startfile(p)  # type: ignore[attr-defined]
        elif sys.platform == "darwin":
            subprocess.Popen(["open", p])
        else:
            subprocess.Popen(["xdg-open", p])
        return {"ok": True}

    # ---- storage ---------------------------------------------------------
    @app.get("/api/storage", dependencies=[api])
    def storage():
        return lib.storage()

    @app.post("/api/storage/clear-cache", dependencies=[api])
    def clear_cache():
        pending = {i["path"] for i in imports.values()}
        lib.clear_cache(keep=pending)
        return lib.storage()

    @app.post("/api/storage/keep-stems-only", dependencies=[api])
    def keep_stems_only():
        if any(j.state in ("queued", "decoding", "separating", "saving") for j in jobs.jobs.values()):
            raise ValueError("Wait for the current split to finish first.")
        imports.clear()
        lib.keep_stems_only()
        return lib.storage()

    app.state.lib = lib
    app.state.jobs = jobs
    return app


def watch_parent():
    """Exit when the app window closes (our stdin is the app's pipe)."""
    def run():
        try:
            while sys.stdin.read(1024):
                pass
        except Exception:
            pass
        os._exit(0)

    threading.Thread(target=run, daemon=True).start()
