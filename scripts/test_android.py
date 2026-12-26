"""Try the Android app in an emulator against a laptop that shares a stage (made up here).

Usage: python scripts/test_android.py app-debug.apk pictures_dir
Needs an emulator that has started, adb, and: pip install fastapi uvicorn websocket-client
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import urllib.request

import websocket

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
sys.path.insert(0, os.path.join(ROOT, "engine"))
from littlesound_engine import stage  # noqa: E402

apk, pictures = sys.argv[1:3]
os.makedirs(pictures, exist_ok=True)
APP = "com.littlesound.stage"
DARK = float(os.environ.get("DARK_SECONDS", "400"))  # browsers slow hidden pages down again after 5 minutes
bad = []


def ok(what, good, more=""):
    print("ok  " if good else "FAIL", what, more, flush=True)
    if not good:
        bad.append(what)


def adb(*args, **kw):
    return subprocess.run(["adb", *args], capture_output=True, text=True, timeout=120, **kw).stdout


def picture(name):
    with open(os.path.join(pictures, name + ".png"), "wb") as f:
        f.write(subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60).stdout)


def until(f, seconds=40):
    end = time.time() + seconds
    while time.time() < end:
        try:
            if x := f():
                return x
        except Exception:  # not there yet
            pass
        time.sleep(0.5)
    return None


class Page:
    """The page inside the app, over Chrome's debugging line."""

    def __init__(self):
        self.ws = None

    def open(self):
        pid = adb("shell", "pidof", APP).split()[0]
        adb("forward", "tcp:9333", f"localabstract:webview_devtools_remote_{pid}")
        pages = json.loads(urllib.request.urlopen("http://127.0.0.1:9333/json", timeout=5).read())
        url = next(p["webSocketDebuggerUrl"] for p in pages if p["type"] == "page")
        self.ws = websocket.create_connection(url, timeout=20, suppress_origin=True)
        return True

    def __call__(self, js):
        self.ws.send(json.dumps({"id": 1, "method": "Runtime.evaluate", "params": {"expression": js, "returnByValue": True, "awaitPromise": True, "userGesture": True}}))
        while True:
            m = json.loads(self.ws.recv())
            if m.get("id") == 1:
                r = m["result"]
                if "exceptionDetails" in r:
                    raise RuntimeError(r["exceptionDetails"].get("exception", {}).get("description", r["exceptionDetails"]["text"]))
                return r["result"].get("value")


def why(kind, value, trace):
    """The test itself stopped: say what the phone has to say about it."""
    sys.__excepthook__(kind, value, trace)
    print("app running:", adb("shell", "pidof", APP) or "no")
    print(adb("logcat", "-d", "-b", "crash")[-4000:])
    print("\n".join(x for x in adb("logcat", "-d").splitlines() if re.search(r"littlesound|chromium|Stage|lowmemory|lmkd|am_kill|Killing|ANR|WebView", x))[-9000:])
    picture("stopped-here")


sys.excepthook = why


def link(host, code):
    adb("shell", f"am start -W -a android.intent.action.VIEW -d 'littlesound://stage?h={host}&k={code}' {APP}")


hub = stage.Hub(tempfile.mkdtemp())
state = hub.start()
port, code = state["port"], state["code"]
beat, long = 0.6, 1500.0
begin = stage.clock_ms() + 2000
hub.put("show", {
    "set": "Friday", "songs": [{"pid": "a", "name": "Late Start", "bpm": 100, "key": "Am"}, {"pid": "b", "name": "Slow Rain", "bpm": 80, "key": "C"}],
    "current": "a", "next": "b", "nextName": "Slow Rain", "title": "Late Start", "bpm": 100, "key": "Am", "duration": long, "theme": "violet",
    "parts": ["Verse"], "rows": [{"key": "v", "name": "Verse", "color": "#ffb454", "times": 1}], "arranged": True,
    "blocks": [{"start": 0, "end": long, "name": "Verse"}], "lyrics": [{"text": "Morning on the bridge again", "t": 1}, {"text": "Everybody moving slow", "t": 5000}],
    "chords": [[0, long, "Am"]], "glow": {"drums": "1" * int(long * 2)},
})
hub.put("time", {
    "playing": True, "line": [[begin, 0, long, 0, 0]], "count": [], "pos": 0, "part": -1, "pass": 0, "ratio": 1, "period": beat, "offset": 0, "bar": 4,
    "beat": None, "holding": False, "finishing": False,
})

# a phone that has just started is busy with itself for a while
until(lambda: float(adb("shell", "cat", "/proc/loadavg").split()[0]) < 3, 240)
print("load:", adb("shell", "cat", "/proc/loadavg").strip(), flush=True)
adb("shell", "settings", "put", "global", "hide_error_dialogs", "1")  # about other apps, over ours
adb("logcat", "-c")
print(adb("install", "-r", "-g", apk))
page = Page()

# opened by itself, with nobody known yet
adb("shell", "am", "start", "-W", "-n", f"{APP}/.MainActivity")
ok("opens", bool(until(lambda: page.open() and page("document.querySelectorAll('.laptop').length + document.readyState.length > 0 && !!document.querySelector('#title').textContent"), 90)))
time.sleep(6)
picture("1-looking")
link("8.8.8.8:80", code)
time.sleep(2)
ok("doesn't open an address on the internet", page("location.protocol") == "file:", page("location.href"))

# from the QR code's page
link(f"10.0.2.2:{port}", code)
ok("opens the stage", bool(until(lambda: page.open() and page("location.host") == f"10.0.2.2:{port}" and page("!!document.querySelector('.who .go')"))))
picture("2-who")
page("document.querySelector('.who .go').click()")
ok("shows the song", bool(until(lambda: "Late Start" in page("document.querySelector('.tab').innerText"))))
time.sleep(1)
picture("3-stage")

# the click, and then the screen off
page("""(() => { const start = OscillatorNode.prototype.start; window.__log = [];
  OscillatorNode.prototype.start = function (t) { __log.push([t, __click.zero]); return start.call(this, t); }; })()""")
page("[...document.querySelectorAll('footer button')].at(-1).click()")
time.sleep(0.5)
page("document.querySelector('.sheet .big').click()")
time.sleep(3)
picture("4-ears")
ok("the laptop sees the click is on", any(d["ears"] for d in hub.state()["devices"]))
service = adb("shell", "dumpsys", "activity", "services", APP)
ok("the service holds the phone awake", "isForeground=true" in service, "littlesound:click" in adb("shell", "dumpsys", "power") and "wake lock held" or "no wake lock")
adb("shell", "input", "keyevent", "4")  # closes the sheet
time.sleep(1)
adb("shell", "input", "keyevent", "4")
time.sleep(1)
ok("the back button doesn't leave while the click plays", page("!!document.querySelector('.tab') && __click.on"))

adb("shell", "dumpsys", "battery", "unplug")
adb("shell", "input", "keyevent", "223")
time.sleep(2)
ok("the screen is off", "mWakefulness=Awake" not in adb("shell", "dumpsys", "power"))
print("deep sleep asked for:", adb("shell", "dumpsys", "deviceidle", "force-idle").strip())
sound = "[__click.ctx.currentTime, performance.now() / 1000, __click.ctx.state, document.visibilityState]"
a = page(sound)
print(f"dark for {DARK:.0f} s", a, flush=True)
time.sleep(DARK)
b = page(sound)
ran, passed = b[0] - a[0], b[1] - a[1]
ok("the sound never stopped", abs(ran - passed) < 0.1, f"{ran:.2f} s of sound in {passed:.2f} s {b[2]} {b[3]}")
# every beat of the dark minutes: was a click planned for it, at the right moment?
off = page("__link.now() - performance.now()")
log = page("__log")
starts = sorted({round((t - zero) * 1000 + off, 2) for t, zero in log})
first, last = a[1] * 1000 + off, b[1] * 1000 + off
wanted = [begin + i * beat * 1000 for i in range(int(long / beat)) if first + 1000 < begin + i * beat * 1000 < last]
errors = [min((abs(s - w) for s in starts), default=1e9) for w in wanted]
missed = sum(e > 15 for e in errors)
ok("every click came", missed == 0, f"{len(wanted)} beats, {missed} missed, the worst {max(errors):.1f} ms off")
ok("still connected to the laptop", any(d["here"] for d in hub.state()["devices"]))

adb("shell", "dumpsys", "deviceidle", "unforce")
adb("shell", "input", "keyevent", "224")
adb("shell", "wm", "dismiss-keyguard")
time.sleep(3)
picture("5-awake-again")
adb("shell", "cmd", "statusbar", "expand-notifications")
time.sleep(2)
picture("6-notification")
adb("shell", "cmd", "statusbar", "collapse")

# "Turn off" in the notification
adb("shell", f"am start-foreground-service -a stop -n {APP}/.ClickService")
page("window.stageClickOff()")
time.sleep(2)
ok("turned off", not page("__click.on") and not any(d["ears"] for d in hub.state()["devices"]) and "isForeground=true" not in adb("shell", "dumpsys", "activity", "services", APP))

# the next day: opened from the home screen, it finds the same laptop
adb("shell", "am", "force-stop", APP)
adb("shell", "am", "start", "-W", "-n", f"{APP}/.MainActivity")
ok("finds the laptop again by itself", bool(until(lambda: page.open() and page("location.host") == f"10.0.2.2:{port}")))
crash = [x for x in adb("logcat", "-d", "-b", "crash").splitlines() if APP in x]
ok("no crash", not crash, "\n".join(crash[:30]))
hub.stop()
print("all ok" if not bad else f"{len(bad)} FAILED: {bad}")
sys.exit(bool(bad))
