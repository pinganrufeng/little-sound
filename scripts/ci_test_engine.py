"""Smoke test for the packaged engine: split a synthetic song and time it.

Usage: python scripts/ci_test_engine.py build/engine/littlesound-engine(.exe)
"""
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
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


def finish(job):
    """Wait for a job; it must end well."""
    while (k := next(x for x in call("GET", "/api/jobs") if x["id"] == job["id"]))["state"] not in ("done", "error", "cancelled", "paused"):
        time.sleep(0.5)
    assert k["state"] == "done", k
    return k


try:
    print("health:", call("GET", "/api/health"))
    # the overview comes with the app and can be played from any place in it
    tutorials = call("GET", "/api/tutorials")
    assert [v["id"] for v in tutorials if v["builtin"]] == ["1"] and len(tutorials) == 14, tutorials
    with urllib.request.urlopen(urllib.request.Request(base + "/api/tutorials/1/video?t=ci", headers={"Range": "bytes=1000-1999"})) as r:
        assert r.status == 206 and len(r.read()) == 1000
    print("feedback:", call("GET", "/api/feedback"))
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
    # the drums and the vocals further, then the drums' parts put back together
    for kind, stem, names in (("drums", "drums", ["kick", "snare", "cymbals", "toms"]), ("vocals", "vocals", ["lead", "backing"])):
        t1 = time.time()
        finish(call("POST", f"/api/projects/{pid}/split-further/{kind}"))
        kids = [s["id"] for s in call("GET", f"/api/projects/{pid}")["stems"] if s["parent"] == stem]
        assert kids == [f"{stem}-{n}" for n in names], kids
        print(f"{kind} split further in {time.time() - t1:.1f} s:", kids)
    out = call("POST", f"/api/projects/{pid}/export", {"items": [{"stem": "drums-kick", "format": "wav", "bit_depth": 24}], "mode": "folder", "lang": "en", "dest": os.path.join(work, "exports"), "part": [2.0, 6.0], "part_name": "Bars 2-3"})
    assert "Bars 2-3" in os.path.basename(out["paths"][0]), out
    # Sample and Reference
    hits = call("GET", f"/api/projects/{pid}/samples/drums-kick")
    assert hits, "no kicks found"
    kit = call("POST", f"/api/projects/{pid}/save-kit", {"items": [{"stem": "drums-kick", "type": "hit", "start": hits[0]["start"], "end": hits[0]["end"], "name": "Kick 1"}], "folder": "CI kit"})
    print(f"samples: {len(hits)} kicks, kit saved:", kit)
    print("measured:", str(call("GET", f"/api/projects/{pid}/measure"))[:200])
    call("DELETE", f"/api/projects/{pid}/parts/drums")
    assert not [s for s in call("GET", f"/api/projects/{pid}")["stems"] if s["parent"] == "drums"]
    # the quick split, paused and continued on the way
    qj = call("POST", "/api/jobs", {"import_id": call("POST", "/api/import/path", {"path": os.path.join(work, "mix.wav")})["id"], "name": "CI quick", "split": "quick"})
    t1 = time.time()
    while next(x for x in call("GET", "/api/jobs") if x["id"] == qj["id"])["progress"] < 0.2:
        time.sleep(0.2)
    call("POST", f"/api/jobs/{qj['id']}/pause")
    while (k := next(x for x in call("GET", "/api/jobs") if x["id"] == qj["id"]))["state"] not in ("paused", "done", "error"):
        time.sleep(0.2)
    assert k["state"] == "paused", k
    call("POST", f"/api/jobs/{qj['id']}/resume")
    finish(qj)
    print(f"quick split, paused once, in {time.time() - t1:.1f} s")
    proj = call("GET", f"/api/projects/{pid}")
    # the cleaner splitter, with a tiny stand-in for the model (the real one is never shipped)
    fake = os.path.join(work, "clean-test.onnx")
    subprocess.check_call([sys.executable, os.path.join(ROOT, "scripts", "make_test_clean_model.py"), fake])
    call("POST", "/api/clean-model", {"path": fake})
    while (cm := call("GET", "/api/health")["models"]["clean"])["state"] == "loading":
        time.sleep(0.5)
    assert cm["state"] == "ready" and not cm["error"], cm
    cj = call("POST", f"/api/projects/{pid}/split-clean")
    while (k := next(x for x in call("GET", "/api/jobs") if x["id"] == cj["id"]))["state"] not in ("done", "error", "cancelled"):
        time.sleep(0.5)
    assert k["state"] == "done", k
    p2 = call("POST", f"/api/projects/{pid}/split", {"use": "clean"})
    assert p2["split"] == "clean" and len(p2["stems"]) == 7, p2
    assert not os.path.exists(os.path.join(work, "data", "projects", pid, "clean-work")), "work files left behind"
    p2 = call("POST", f"/api/projects/{pid}/split", {"use": "first"})
    assert p2["stems"] == proj["stems"], p2["stems"]
    print("cleaner splitter: loaded, split, switched and switched back:", cm)
    # what it hears: notes of a stem and the chords
    for what in ("bass", "chords"):
        t2 = time.time()
        h = call("POST", f"/api/projects/{pid}/hear/{what}")
        while h["state"] == "working":
            time.sleep(0.5)
            h = call("GET", f"/api/projects/{pid}/hear/{what}")
        assert h["state"] == "done" and h["items"], h
        print(f"heard {what} in {time.time() - t2:.1f} s:", h["items"][:4])
    notes = call("POST", f"/api/projects/{pid}/save-notes", {"what": "bass", "kind": "midi", "label": "Bass"})
    print("notes saved:", notes)
    # Project mode
    live = call("POST", "/api/live", {"name": "CI set"})
    live["songs"] = [{"pid": pid, "loops": [{"id": "a", "start": 1, "end": 3, "repeats": 2, "fade": 0, "color": "#fff"}]}]
    assert call("PUT", f"/api/live/{live['id']}", live)["songs"][0]["pid"] == pid
    assert call("GET", "/api/live")[0]["songs"] == 1
    # the set as one file: deleted here, then opened again from the file
    call("PUT", "/api/settings", {"output_dir": os.path.join(work, "sets")})
    want = call("GET", f"/api/live/{live['id']}")["songs"]

    def setfile(what, body):
        s = call("POST", f"/api/setfile/{what}", body)
        while s["state"] == "working":
            time.sleep(0.2)
            s = call("GET", "/api/setfile")
        assert s["state"] == "done", s
        return s

    saved = setfile("save", {"id": live["id"]})
    call("DELETE", f"/api/live/{live['id']}")
    back = setfile("open", {"path": saved["path"]})
    assert back["added"] and back["same"] == 1 and call("GET", f"/api/live/{back['set']}")["songs"] == want, back
    print("set file:", saved, back)
    # the stage on a tablet: the page is in the package, and only opens with the code
    desk = call("POST", "/api/stage/start", {})
    assert desk["on"] and desk["urls"], desk
    call("POST", "/api/stage/show", {"song": "CI song"})
    tablet = f"http://127.0.0.1:{desk['port']}"
    page = urllib.request.urlopen(f"{tablet}/?k={desk['code']}").read().decode()
    assets = [x.split('"')[0] for x in page.split('assets/')[1:]]
    assert len(assets) >= 2 and all(urllib.request.urlopen(f"{tablet}/assets/{x}").read() for x in assets), page
    assert urllib.request.urlopen(f"{tablet}/app.apk").read(2) == b"PK", "the Android app is missing"
    with urllib.request.urlopen(f"{tablet}/api/events?k={desk['code']}&dev=ci&name=CI&role=singer") as r:
        said = b"".join(r.readline() for _ in range(9))
    assert b"CI song" in said, said
    try:
        urllib.request.urlopen(f"{tablet}/api/events?k=wrong&dev=ci&name=CI&role=singer")
        raise AssertionError("a wrong code was let in")
    except urllib.error.HTTPError as e:
        assert e.code == 401, e
    assert not call("POST", "/api/stage/stop", {})["on"]
    print("stage on a tablet:", desk["urls"], len(assets), "files")
    # your own stems: the true parts of the test song, the drums exported 0.25 s late
    import numpy as np
    import soundfile as sf

    own_dir = os.path.join(work, "own")
    os.makedirs(own_dir)
    for f in sorted(os.listdir(work)):
        if f.startswith("true_") and f.endswith(".wav"):
            a, sr = sf.read(os.path.join(work, f), dtype="float32", always_2d=True)
            if "drums" in f:
                a = np.concatenate([np.zeros((int(0.25 * sr), a.shape[1]), np.float32), a])[: len(a)]
            sf.write(os.path.join(own_dir, f"CI song – {f[5:-4].title()} – 120BPM.wav"), a, sr, subtype="PCM_24")
    files = call("POST", "/api/own-stems/path", {"path": own_dir})
    assert len(files) >= 3, files
    own = call("POST", "/api/own-stems/song", {"name": "CI own", "stems": [{"id": x["id"], "label": x["file"].split(" – ")[1]} for x in files]})
    assert own["kind"] == "own" and own["status"] == "done", own
    drums = next(s["id"] for s in own["stems"] if s["label"] == "Drums")
    hint = call("GET", f"/api/projects/{own['id']}/stems/{drums}/align")
    print("own stems:", [s["id"] for s in own["stems"]], "align drums:", hint)
    # a steady loop repeats every 8th note, so the suggestion may be unsure here; it
    # must stay within half a beat and say how sure it is
    assert abs(hint["move"]) <= 0.45 * 60 / own["bpm"] + 0.01 and 0 <= hint["confidence"] <= 1, hint
    own = call("POST", f"/api/projects/{own['id']}/stems/{drums}/shift", {"seconds": -0.25})
    assert abs(own["stem_shift"][drums] + 0.25) < 1e-3 and own["rev"] == 1, own.get("stem_shift")
    own = call("POST", f"/api/projects/{own['id']}/stems/{drums}/shift", {"seconds": 0})
    assert not own["stem_shift"], own["stem_shift"]
    out = call("POST", f"/api/projects/{own['id']}/export", {"items": [{"stem": drums, "format": "wav", "bit_depth": 16}], "mode": "folder", "lang": "en", "dest": os.path.join(work, "exports")})
    assert "Drums" in os.path.basename(out["paths"][0]), out
    expect = os.environ.get("EXPECT_BACKEND")
    assert not expect or j["backend"] == expect, f"ran {j['backend']}, expected {expect}"
    print(f"RESULT: 60 s of audio split in {took:.1f} s ({took / 60:.2f} s per second of audio), backend {j['backend']}")
finally:
    proc.kill()
