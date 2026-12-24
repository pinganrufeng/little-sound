"""The files of a release, and latest.json, which tells the app about it.

    python scripts/release_files.py pack            writes build/models/pack.txt
    python scripts/release_files.py latest <dir>    writes <dir>/latest.json for the two installers in it

pack.txt names the set of models (and FFmpeg) an installer carries. A PC that already has the
same set gets the small update. The name changes by itself when a model file is added or
removed; raise PACK when a file changes but keeps its name.
"""
import glob
import hashlib
import json
import os
import sys

PACK = 1
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
MODELS = os.path.join(ROOT, "build", "models")
PAGE = "https://github.com/pinganrufeng/little-sound-downloads/releases/download"


def pack_name() -> str:
    names = sorted(os.path.relpath(os.path.join(d, f), MODELS).replace("\\", "/") for d, _, fs in os.walk(MODELS) for f in fs if f != "pack.txt")
    return f"{PACK}-{hashlib.sha256(chr(10).join(names).encode()).hexdigest()[:10]}"


def entry(path: str, version: str) -> dict:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while block := f.read(1 << 20):
            h.update(block)
    return {"url": f"{PAGE}/v{version}/{os.path.basename(path)}", "size": os.path.getsize(path), "sha256": h.hexdigest()}


def main():
    if sys.argv[1] == "pack":
        with open(os.path.join(MODELS, "pack.txt"), "w", encoding="utf-8") as f:
            f.write(pack_name())
        return print("models:", pack_name())
    out = sys.argv[2]
    with open(os.path.join(ROOT, "app", "src-tauri", "tauri.conf.json"), encoding="utf-8") as f:
        version = json.load(f)["version"]
    with open(os.path.join(ROOT, "scripts", "whats_new.json"), encoding="utf-8") as f:
        notes = json.load(f)
    small = glob.glob(os.path.join(out, "*update*.exe"))[0]
    full = next(p for p in glob.glob(os.path.join(out, "*.exe")) if p != small)
    with open(os.path.join(MODELS, "pack.txt"), encoding="utf-8") as f:
        pack = f.read().strip()
    latest = {"version": version, "notes": notes, "full": entry(full, version), "small": {**entry(small, version), "pack": pack}}
    with open(os.path.join(out, "latest.json"), "w", encoding="utf-8") as f:
        json.dump(latest, f, ensure_ascii=False, indent=1)
    print(json.dumps(latest, indent=1))  # plain ASCII: a Windows console may not know 中文


main()
