"""Smoke test for the packaged engine: split a synthetic song and time it.

Usage: python scripts/ci_test_engine.py build/engine/littlesound-engine(.exe)
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
exe = sys.argv[1]
work = tempfile.mkdtemp()
subprocess.check_call([sys.executable, os.path.join(ROOT, "scripts", "make_test_song.py"), work, "60"])
env = dict(os.environ, LITTLESOUND_MODELS=os.path.join(ROOT, "build", "models"),
           LITTLESOUND_FFMPEG_DIR=os.path.join(ROOT, "build", "ffmpeg"))
proc = subprocess.Popen([exe, "--port", "0", "--token", "ci", "--data-dir", os.path.join(work, "data")],
                        stdout=subprocess.PIPE, text=True, env=env)
line = proc.stdout.readline()
assert line.startswith("LITTLESOUND_READY"), line
port = json.loads(line.split(" ", 1)[1])["port"]
base = f"http://127.0.0.1:{port}"


def call(method, path, body=None, raw=None, ctype="application/json"):
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    req = urllib.request.Request(base + path, data=data, method=method, headers={"X-LS-Token": "ci", "Content-Type": ctype})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


try:
    print("health:", call("GET", "/api/health"))
    item = call("POST", "/api/import/path", {"path": os.path.join(work, "mix.wav")})
    print("import:", {k: item[k] for k in ("bpm", "key")}, item["info"])
    t0 = time.time()
    job = call("POST", "/api/jobs", {"import_id": item["id"]})
    while True:
        j = next(x for x in call("GET", "/api/jobs") if x["id"] == job["id"])
        if j["state"] in ("done", "error", "cancelled"):
            break
        time.sleep(1)
    took = time.time() - t0
    assert j["state"] == "done", j
    out = call("POST", f"/api/projects/{j['project_id']}/export",
               {"items": [{"stem": s, "format": "wav", "bit_depth": 24} for s in ("vocals", "drums", "bass", "instrumental")], "mode": "zip", "lang": "zh", "semitones": -1,
                "dest": os.path.join(work, "exports")})
    print("export:", out["paths"])
    pid = j["project_id"]
    proj = call("GET", f"/api/projects/{pid}")
    stems_dir = os.path.join(work, "data", "projects", pid, "stems")
    assert all(f.endswith(".flac") for f in os.listdir(stems_dir)), os.listdir(stems_dir)
    # tempo and key change for playback
    r = call("POST", f"/api/projects/{pid}/tempo", {"bpm": None, "semitones": 2})
    print("key change:", r)
    # split the instrumental further
    t1 = time.time()
    ij = call("POST", f"/api/projects/{pid}/split-instrumental")
    while True:
        k = next(x for x in call("GET", "/api/jobs") if x["id"] == ij["id"])
        if k["state"] in ("done", "error", "cancelled"):
            break
        time.sleep(1)
    assert k["state"] == "done", k
    proj = call("GET", f"/api/projects/{pid}")
    kids = [s["id"] for s in proj["stems"] if s["parent"] == "instrumental"]
    assert kids == ["instrumental-guitar", "instrumental-piano", "instrumental-other"], proj["stems"]
    print(f"instrumental split in {time.time() - t1:.1f} s:", kids)
    # Project mode
    live = call("POST", "/api/live", {"name": "CI set"})
    live["songs"] = [{"pid": pid, "loops": [{"id": "a", "start": 1, "end": 3, "repeats": 2, "fade": 0, "color": "#fff"}]}]
    assert call("PUT", f"/api/live/{live['id']}", live)["songs"][0]["pid"] == pid
    assert call("GET", "/api/live")[0]["songs"] == 1
    expect = os.environ.get("EXPECT_BACKEND")
    assert not expect or j["backend"] == expect, f"ran {j['backend']}, expected {expect}"
    print(f"RESULT: 60 s of audio split in {took:.1f} s ({took / 60:.2f} s per second of audio), backend {j['backend']}")
finally:
    proc.kill()
