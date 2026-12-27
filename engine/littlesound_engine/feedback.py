"""What goes into a feedback email besides the user's own words: the versions and the last error.

Nothing is sent from here. The window shows these lines and puts them into an email that the user
sends. An error can hold the name of a song or a folder, so those are taken out first."""
from __future__ import annotations

import os
import platform
import re
import sys

from . import __version__
from .device import total_ram_bytes

LONGEST = 300  # an email link can't hold much
# Windows, network and Unix paths, up to a quote, a colon or the end of the line: folder names have spaces
PATHS = re.compile(r"""(?:[A-Za-z]:[\\/]|\\\\|(?<![\w/])/(?=[\w.]+/))[^"'\n:*?<>|]*""")


def system() -> str:
    if sys.platform == "win32":
        build = sys.getwindowsversion().build  # platform.release() can call Windows 11 "10"
        return f"Windows {11 if build >= 22000 else platform.release()} (build {build})"
    return platform.platform()


def clean(error: str, names: list[str]) -> str:
    """An error without paths and song names, short enough for an email."""
    text = PATHS.sub("[file]", error)
    for name in sorted({n for n in names if n and len(n) > 1}, key=len, reverse=True):
        text = re.sub(re.escape(name), "[song]", text, flags=re.IGNORECASE)
    text = " ".join(text.split())
    return text if len(text) <= LONGEST else text[:LONGEST] + "…"


def details(jobs: list[dict], projects: list[dict]) -> dict:
    """jobs: this session's, oldest first; projects: every song, for the names and older errors."""
    names = [j.get("name") or "" for j in jobs]
    for p in projects:
        names += [p.get("name") or "", os.path.splitext(os.path.basename(p.get("source_file") or ""))[0]]
    last = next((j["error"] for j in reversed(jobs) if j.get("error")), None)
    if not last:
        broken = [p for p in projects if p.get("error")]
        last = max(broken, key=lambda p: p.get("created") or 0)["error"] if broken else None
    ram = total_ram_bytes()
    return {"version": __version__, "system": system(), "memory_gb": round(ram / 2**30) if ram else None, "error": clean(last, names) if last else None}
