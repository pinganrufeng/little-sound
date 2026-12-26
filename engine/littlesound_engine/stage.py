"""Share the stage: the live screen on the singer's and the band's tablets.

A second, small web server that other devices on the same Wi-Fi can reach. It only runs
while sharing is on, and it knows nothing about the library: it holds the last picture of
the stage the app window gave it, passes that on, and takes requests from a short list.
Nothing here can play, stop or change a song; the person at the laptop answers requests.
"""
from __future__ import annotations

import asyncio
import json
import os
import secrets
import socket
import sys
import threading
import time
from collections import deque

import uvicorn
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse

PORT = 8750
QUESTION = b"little-sound?"  # what the Android app asks the whole network
MAX_DEVICES = 24
MAX_BODY = 4096
LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"  # none that look alike
ROLES = ("singer", "band")
#: what can be asked, and whether only the singer may
KINDS = {
    "song": True, "again": True, "goto": True, "finish": True, "key": True, "tempo": True,
    "hold": False, "on": False, "wait": False, "level": False,
}
#: waiting: nobody answered. accepted/declined: answered. cancelled: taken back before an answer.
#: unwanted: taken back after it was accepted. expired: the song or part ended first.
OPEN = ("waiting", "accepted")
LEVELS = ("me+", "me-", "music+", "music-", "click+", "click-")


_start = time.time() - time.perf_counter()


def clock_ms() -> float:
    """The clock everybody plays by. Fine enough to click to, and it doesn't jump when
    Windows corrects the time of day."""
    return (_start + time.perf_counter()) * 1000


def web_dir() -> str:
    here = getattr(sys, "_MEIPASS", None)
    return os.path.join(here, "littlesound_engine", "stage_web") if here else os.path.join(os.path.dirname(__file__), "stage_web")


def addresses() -> list[str]:
    """This PC's addresses on its networks, the most likely one first."""
    found: list[str] = []
    try:  # which way packets would leave; connecting UDP sends nothing
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(("10.255.255.255", 9))
            found.append(s.getsockname()[0])
    except OSError:
        pass
    try:
        found += [a[4][0] for a in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET)]
    except OSError:
        pass
    return [a for a in dict.fromkeys(found) if not a.startswith(("127.", "169.254.", "0."))]


class Listener:
    """One open stream. It is told that something changed and then takes the newest, so a
    slow tablet skips old news instead of piling it up."""

    def __init__(self, loop: asyncio.AbstractEventLoop):
        self.loop = loop
        self.wake = asyncio.Event()
        self.seen: dict[str, int] = {}

    def nudge(self) -> None:
        try:
            self.loop.call_soon_threadsafe(self.wake.set)
        except RuntimeError:
            pass  # its loop has stopped


class Hub:
    def __init__(self, root: str):
        self.lock = threading.RLock()
        self.file = os.path.join(root, "stage.json")
        self.code = self._saved_code()
        self.id = self._saved_id()
        self.docs: dict[str, tuple[int, dict]] = {}  # "show" and "time": (number, content)
        self.n = 0
        self.devices: dict[str, dict] = {}
        self.requests: list[dict] = []
        self.listeners: set[Listener] = set()
        self.desks: set[Listener] = set()
        self.server: uvicorn.Server | None = None
        self.thread: threading.Thread | None = None
        self.port: int | None = None
        self.finder: socket.socket | None = None

    # ---- the code in the link ------------------------------------------------
    def _saved_code(self) -> str:
        try:
            with open(self.file, encoding="utf-8") as f:
                code = json.load(f)["code"]
            if isinstance(code, str) and len(code) == 8:
                return code
        except (OSError, ValueError, KeyError, TypeError):
            pass
        return self._new_code()

    def _new_code(self) -> str:
        code = "".join(secrets.choice(LETTERS) for _ in range(8))
        try:
            with open(self.file, "w", encoding="utf-8") as f:
                json.dump({"code": code}, f)
        except OSError:
            pass  # only means a new link next time
        return code

    def _saved_id(self) -> str:
        """How the Android app knows this laptop again when its address has changed. Not a
        secret, and not made from the code."""
        file = os.path.join(os.path.dirname(self.file), "stage-id.txt")
        try:
            with open(file, encoding="utf-8") as f:
                name = f.read().strip()
            if len(name) == 16:
                return name
        except OSError:
            pass
        name = secrets.token_hex(8)
        try:
            with open(file, "w", encoding="utf-8") as f:
                f.write(name)
        except OSError:
            pass
        return name

    def new_code(self) -> dict:
        """Everybody has to scan again."""
        with self.lock:
            self.code = self._new_code()
            self.devices.clear()
            self.requests.clear()
            self._changed()
        return self.state()

    # ---- on and off ------------------------------------------------------------
    def start(self) -> dict:
        with self.lock:
            if self.server:
                return self.state()
            if not os.path.exists(os.path.join(web_dir(), "stage.html")):
                raise ValueError("The page for the tablets is missing from this copy of the app.")
            sock = None
            for port in (PORT, PORT + 1, PORT + 2, 0):
                sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
                try:
                    if sys.platform != "win32":  # on Windows this would share a port in use
                        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                    sock.bind(("0.0.0.0", port))
                    break
                except OSError:
                    sock.close()
                    if port == 0:
                        raise
            sock.listen(64)
            self.port = sock.getsockname()[1]
            self.server = uvicorn.Server(uvicorn.Config(stage_app(self), log_level="error", access_log=False, timeout_graceful_shutdown=1))
            self.thread = threading.Thread(target=self.server.run, kwargs={"sockets": [sock]}, daemon=True)
            self.thread.start()
            self._be_found()
        return self.state()

    def stop(self) -> dict:
        with self.lock:
            server, thread = self.server, self.thread
            self.server = self.thread = self.port = None
            finder, self.finder = self.finder, None
            self.devices.clear()
            self.requests.clear()
            self.docs.clear()
            self._changed()
            for x in list(self.listeners):
                x.nudge()
        if finder:
            finder.close()
        if server:
            server.should_exit = True
            if thread:
                thread.join(3)
        return self.state()

    def _be_found(self) -> None:
        """Answer the Android app when it asks the network who is sharing. The answer has no
        code in it: finding the laptop is not being let in."""
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.bind(("0.0.0.0", PORT))
        except OSError:
            s.close()  # taken: the QR code still works
            return
        self.finder = s
        answer = json.dumps({"app": "little-sound", "id": self.id, "name": socket.gethostname()[:40], "port": self.port}).encode()

        def run() -> None:
            while self.finder is s:
                try:
                    said, who = s.recvfrom(64)
                    if said == QUESTION:
                        s.sendto(answer, who)
                except ConnectionResetError:
                    continue  # Windows: somebody left before our answer came
                except OSError:
                    return  # closed

        threading.Thread(target=run, daemon=True).start()

    # ---- news ------------------------------------------------------------------
    def _changed(self) -> None:
        """Devices or requests changed: everybody looks again."""
        self.n += 1
        self.docs["people"] = (self.n, {})
        for x in [*self.listeners, *self.desks]:
            x.nudge()

    def put(self, what: str, doc: dict) -> None:
        with self.lock:
            self.n += 1
            self.docs[what] = (self.n, doc)
            for x in list(self.listeners):
                x.nudge()

    def state(self) -> dict:
        """What the laptop shows."""
        with self.lock:
            on = self.server is not None
            return {
                "on": on, "code": self.code, "port": self.port,
                "urls": [f"http://{a}:{self.port}/?k={self.code}" for a in addresses()] if on else [],
                "devices": [{k: d[k] for k in ("id", "name", "role", "here", "ears")} for d in self.devices.values()],
                "requests": [dict(r) for r in self.requests],
            }

    def mine(self, dev: str) -> dict:
        """What one tablet shows about requests: its own, and what was agreed for everybody."""
        with self.lock:
            return {"requests": [{k: r[k] for k in ("id", "kind", "arg", "label", "state")} for r in self.requests if r["dev"] == dev]}

    # ---- devices -----------------------------------------------------------------
    def join(self, dev: str, name: str, role: str) -> None:
        with self.lock:
            d = self.devices.get(dev)
            if not d and len(self.devices) >= MAX_DEVICES:
                gone = next((k for k, x in self.devices.items() if not x["here"]), None)
                if gone is None:
                    raise HTTPException(429, "too many devices")
                del self.devices[gone]
            old = d or {"id": dev, "here": 0, "ears": False}
            self.devices[dev] = {**old, "name": name, "role": role, "here": old["here"] + 1}
            self._changed()

    def leave(self, dev: str) -> None:
        with self.lock:
            if dev in self.devices:
                self.devices[dev]["here"] = max(0, self.devices[dev]["here"] - 1)
                self._changed()

    def ears(self, dev: str, on: bool) -> None:
        with self.lock:
            if dev in self.devices and self.devices[dev]["ears"] != on:
                self.devices[dev]["ears"] = on
                self._changed()

    # ---- requests ------------------------------------------------------------------
    def ask(self, dev: str, kind: str, arg) -> dict:
        with self.lock:
            d = self.devices.get(dev)
            if not d:
                raise HTTPException(409, "not connected")
            if kind not in KINDS or (KINDS[kind] and d["role"] != "singer"):
                raise HTTPException(403, "not allowed")
            show = self.docs.get("show", (0, {}))[1]
            label = ""
            if kind == "song":
                hit = next((s for s in show.get("songs", []) if s.get("pid") == arg), None)
                if not hit or arg == show.get("current"):
                    raise HTTPException(400, "no such song")
                label = str(hit.get("name", ""))
            elif kind == "goto":
                parts = show.get("parts", [])
                if type(arg) is not int or not 0 <= arg < len(parts):
                    raise HTTPException(400, "no such part")
                label = str(parts[arg])
            elif kind in ("key", "tempo"):
                if arg not in (1, -1):
                    raise HTTPException(400, "up or down")
                if not show.get("next"):
                    raise HTTPException(400, "no next song")
                label = str(show.get("nextName", ""))
            elif kind == "level":
                if arg not in LEVELS:
                    raise HTTPException(400, "no such level")
            else:
                arg = None
            # asked again, or something else of the same kind: the new one takes its place
            self.requests = [r for r in self.requests if not (r["dev"] == dev and r["kind"] == kind and r["state"] != "accepted")]
            r = {"id": secrets.token_hex(6), "dev": dev, "name": d["name"], "role": d["role"], "kind": kind, "arg": arg,
                 "label": label, "state": "waiting", "at": time.time(),
                 # for a song or a part: gone when that is over; a key or speed: for this song
                 "song": show.get("next") if kind in ("key", "tempo") else show.get("current"), "undo": None}
            self.requests.append(r)
            self._trim()
            self._changed()
            return {"id": r["id"]}

    def _trim(self) -> None:
        # kept: what still needs somebody. An accepted song stays until it starts
        old = [r for r in self.requests if r["state"] not in ("waiting", "cancelled", "unwanted") and not (r["state"] == "accepted" and r["kind"] == "song")]
        for r in old[:-10]:
            self.requests.remove(r)
        self.requests = self.requests[-100:]

    def _find(self, rid: str) -> dict:
        r = next((r for r in self.requests if r["id"] == rid), None)
        if not r:
            raise HTTPException(404, "gone")
        return r

    def cancel(self, dev: str, rid: str) -> None:
        with self.lock:
            r = self._find(rid)
            if r["dev"] != dev or r["state"] not in OPEN:
                raise HTTPException(409, "too late")
            r["state"] = "cancelled" if r["state"] == "waiting" else "unwanted"
            r["at"] = time.time()
            self._changed()

    def answer(self, rid: str, state: str, undo=None) -> dict:
        """The laptop: accepted, declined, or gone (seen, or over). An accept only counts if the
        request is still there: the singer may have cancelled a moment ago."""
        with self.lock:
            r = self._find(rid)
            if state == "gone":
                self.requests.remove(r)
            elif state == "undo":  # what to go back to, if it is taken back later
                r["undo"] = undo
            elif state in ("accepted", "declined"):
                if r["state"] not in ("waiting", "expired") and not (state == "declined" and r["state"] == "accepted"):
                    raise HTTPException(409, "changed")
                if state == "accepted" and r["kind"] == "song":  # one song can be next
                    for x in self.requests:
                        if x["kind"] == "song" and x["state"] == "accepted":
                            x["state"] = "declined"
                r["state"] = state
                r["undo"] = undo
                r["at"] = time.time()
            else:
                raise ValueError("unknown answer")
            self._changed()
        return self.state()

    def expire(self, kinds: list[str]) -> None:
        """The song or the part ended before anybody answered."""
        with self.lock:
            hit = [r for r in self.requests if r["state"] == "waiting" and r["kind"] in kinds]
            for r in hit:
                r["state"] = "expired"
                r["at"] = time.time()
            if hit:
                self._changed()

    # ---- streams ---------------------------------------------------------------------
    async def desk_stream(self):
        me = Listener(asyncio.get_running_loop())
        self.desks.add(me)
        try:
            last = None
            while True:
                me.wake.clear()
                now = json.dumps(self.state(), ensure_ascii=False)
                yield f"data: {now}\n\n" if now != last else ": \n\n"
                last = now
                await _wait(me.wake, 10)
        finally:
            self.desks.discard(me)

    async def stage_stream(self, dev: str, code: str, name: str, role: str):
        me = Listener(asyncio.get_running_loop())
        self.join(dev, name, role)
        self.listeners.add(me)
        try:
            yield "retry: 1000\n\n"
            while self.server is not None and self.code == code:
                me.wake.clear()
                with self.lock:
                    fresh = {k: v for k, v in self.docs.items() if me.seen.get(k) != v[0]}
                for what, (n, doc) in fresh.items():
                    me.seen[what] = n
                    body = self.mine(dev) if what == "people" else doc
                    yield f"event: {what}\ndata: {json.dumps(body, ensure_ascii=False)}\n\n"
                if not fresh:
                    yield "event: beat\ndata: {}\n\n"  # so the tablet knows the laptop is there
                await _wait(me.wake, 3)
            yield "event: bye\ndata: {}\n\n"
        finally:
            self.listeners.discard(me)
            self.leave(dev)


async def _wait(event: asyncio.Event, seconds: float) -> None:
    try:
        await asyncio.wait_for(event.wait(), seconds)
    except asyncio.TimeoutError:
        pass


def _clean(s: object, longest: int) -> str:
    return "".join(c for c in str(s or "") if c.isprintable()).strip()[:longest]


SSE = {"Cache-Control": "no-store", "X-Accel-Buffering": "no"}


def stage_app(hub: Hub) -> FastAPI:
    """The part other devices can reach."""
    app = FastAPI(title="Little Sound stage", docs_url=None, redoc_url=None, openapi_url=None)
    root = web_dir()
    files = {os.path.relpath(os.path.join(d, f), root).replace(os.sep, "/") for d, _, fs in os.walk(root) for f in fs}
    wrong: dict[str, deque] = {}  # wrong codes per address

    def check(request: Request, k: str) -> None:
        who = request.client.host if request.client else "?"
        tries = wrong.setdefault(who, deque(maxlen=20))
        if len(tries) == 20 and time.time() - tries[0] < 60:
            raise HTTPException(429, "wait a minute")
        if not secrets.compare_digest(k.encode(), hub.code.encode()):
            tries.append(time.time())
            raise HTTPException(401, "wrong code")

    @app.middleware("http")
    async def _safe(request: Request, call_next):
        if request.method not in ("GET", "HEAD", "POST"):
            return JSONResponse({"detail": "no"}, 405)
        if request.method == "POST":
            size = request.headers.get("content-length", "")
            if not size.isdigit() or int(size) > MAX_BODY:
                return JSONResponse({"detail": "too big"}, 413)
        r = await call_next(request)
        r.headers["X-Content-Type-Options"] = "nosniff"
        r.headers["Referrer-Policy"] = "no-referrer"
        r.headers["Content-Security-Policy"] = "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data: blob:; frame-ancestors 'none'"
        return r

    @app.get("/api/time")
    async def now():
        return JSONResponse({"t": clock_ms()}, headers={"Cache-Control": "no-store"})

    @app.get("/api/events")
    async def events(request: Request, k: str = "", dev: str = Query("", max_length=40), name: str = Query("", max_length=80), role: str = "band"):
        check(request, k)
        dev = _clean(dev, 40)
        if not dev:
            raise HTTPException(400, "no device")
        role = role if role in ROLES else "band"
        return StreamingResponse(hub.stage_stream(dev, hub.code, _clean(name, 24), role), media_type="text/event-stream", headers=SSE)

    async def body(request: Request) -> dict:
        try:
            d = await request.json()
        except ValueError:
            d = None
        if not isinstance(d, dict):
            raise HTTPException(400, "bad request")
        check(request, str(d.get("k", "")))
        return d

    @app.post("/api/ask")
    async def ask(request: Request):
        d = await body(request)
        return hub.ask(str(d.get("dev", "")), str(d.get("kind", "")), d.get("arg"))

    @app.post("/api/cancel")
    async def cancel(request: Request):
        d = await body(request)
        hub.cancel(str(d.get("dev", "")), str(d.get("id", "")))
        return {"ok": True}

    @app.post("/api/ears")
    async def ears(request: Request):
        d = await body(request)
        hub.ears(str(d.get("dev", "")), bool(d.get("on")))
        return {"ok": True}

    @app.api_route("/{path:path}", methods=["GET", "HEAD"])
    async def page(path: str):
        name = path or "stage.html"
        if name not in files:  # only files that were there when it started: no way out of the folder
            raise HTTPException(404, "not found")
        cache = "no-cache" if name.endswith((".html", ".apk")) else "max-age=86400"
        kind = "application/vnd.android.package-archive" if name.endswith(".apk") else None
        return FileResponse(os.path.join(root, name), media_type=kind, headers={"Cache-Control": cache})

    return app
