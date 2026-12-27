"""Bring the app's list of tutorial videos up to date: sizes, lengths and checksums.

    python scripts/tutorial_list.py <folder with the videos>

The titles are kept in engine/littlesound_engine/tutorials/videos.json, and this fills in the rest.
Needs ffprobe. Never change a published video under the same name: give the new one a new "file",
because older versions of the app check for the old one.
"""
import hashlib
import json
import os
import subprocess
import sys

LIST = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "engine", "littlesound_engine", "tutorials", "videos.json")

with open(LIST, encoding="utf-8") as f:
    videos = json.load(f)
for v in videos:
    path = os.path.join(sys.argv[1], v["file"])
    with open(path, "rb") as f:
        v["sha256"] = hashlib.sha256(f.read()).hexdigest()
    v["size"] = os.path.getsize(path)
    v["seconds"] = round(float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path])))
    print(v["file"], v["seconds"], v["size"])
with open(LIST, "w", encoding="utf-8") as f:
    json.dump(videos, f, ensure_ascii=False, indent=1)
    f.write("\n")
