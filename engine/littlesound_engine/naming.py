"""File names like `Afrobeat – Kick – 102BPM – Am.wav`."""
from __future__ import annotations

import re

STEM_LABELS = {
    "en": {"vocals": "Vocals", "drums": "Drums", "bass": "Bass", "instrumental": "Instrumental",
           "instrumental-guitar": "Guitar", "instrumental-piano": "Piano", "instrumental-other": "Keys & Other",
           "drums-kick": "Kick", "drums-snare": "Snare", "drums-cymbals": "Hats & Cymbals", "drums-toms": "Toms",
           "vocals-lead": "Lead Vocal", "vocals-backing": "Backing Vocals"},
    "zh": {"vocals": "人声", "drums": "鼓", "bass": "贝斯", "instrumental": "伴奏",
           "instrumental-guitar": "吉他", "instrumental-piano": "钢琴", "instrumental-other": "其他乐器",
           "drums-kick": "底鼓", "drums-snare": "军鼓", "drums-cymbals": "踩镲和镲片", "drums-toms": "嗵鼓",
           "vocals-lead": "主唱", "vocals-backing": "和声"},
}
_ILLEGAL = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}


def clean(part: str) -> str:
    s = _ILLEGAL.sub("", part).strip().rstrip(".")
    if s.upper() in _RESERVED:
        s = "_" + s
    return s[:80] or "Untitled"


def stem_label(stem: str, lang: str = "en") -> str:
    return STEM_LABELS.get(lang, STEM_LABELS["en"]).get(stem, stem.title())


def stem_filename(song: str, stem: str, bpm, key, ext: str, lang: str = "en", label: str | None = None, part: str = "") -> str:
    parts = [clean(song), clean(label or stem_label(stem, lang))]
    if part:
        parts.append(clean(part))
    if bpm:
        parts.append(f"{round(float(bpm))}BPM")
    if key:
        parts.append(clean(key))
    return " – ".join(parts) + "." + ext


def unique(path_exists, name: str) -> str:
    """Add (2), (3)… before the extension when a name is taken."""
    if not path_exists(name):
        return name
    base, dot, ext = name.rpartition(".")
    i = 2
    while path_exists(f"{base} ({i}).{ext}"):
        i += 1
    return f"{base} ({i}).{ext}"
