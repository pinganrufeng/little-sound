"""Notes and chords as a standard MIDI file, written by hand (the format is small).

Time 0 of the file is 0:00 of the song and the file carries the tempo, so it lines up with
the exported stems when both start at the beginning of a DAW project.
"""
from __future__ import annotations

import re
import struct

PPQ = 480
_ROOT = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}
_KINDS = [  # the first match wins
    (r"^(maj7|M7|△7?)", (0, 4, 7, 11)), (r"^(m7b5|ø7?)", (0, 3, 6, 10)), (r"^(dim7|°7)", (0, 3, 6, 9)), (r"^(dim|°)", (0, 3, 6)),
    (r"^(aug|\+)", (0, 4, 8)), (r"^mM7", (0, 3, 7, 11)), (r"^m(in)?9", (0, 3, 7, 10, 14)), (r"^m(in)?7", (0, 3, 7, 10)),
    (r"^m(in)?6", (0, 3, 7, 9)), (r"^m(?!aj)", (0, 3, 7)), (r"^maj9", (0, 4, 7, 11, 14)), (r"^9", (0, 4, 7, 10, 14)),
    (r"^7sus4?", (0, 5, 7, 10)), (r"^7", (0, 4, 7, 10)), (r"^6", (0, 4, 7, 9)), (r"^sus2", (0, 2, 7)), (r"^sus4?", (0, 5, 7)),
    (r"^add9", (0, 4, 7, 14)), (r"^5", (0, 7)),
]


def _pitch(name: str) -> int:
    return (_ROOT[name[0]] + (name[1:] == "#") - (name[1:] == "b")) % 12


def chord_notes(name: str) -> list[int]:
    """"Bm7/D" -> MIDI notes around middle C, with the bass an octave or two below. Unknown: []."""
    m = re.match(r"^([A-G][#b]?)([^/]*)(?:/([A-G][#b]?))?$", name.strip())
    if not m:
        return []
    root, kind, bass = _pitch(m[1]), m[2], _pitch(m[3] or m[1])
    steps = next((x for rx, x in _KINDS if re.match(rx, kind)), (0, 4, 7))
    base = 60 + root if root < 7 else 48 + root  # G3 to F#4
    return [36 + bass] + [base + k for k in steps]


def _var(n: int) -> bytes:
    out = [n & 0x7F]
    while n := n >> 7:
        out.append(0x80 | (n & 0x7F))
    return bytes(reversed(out))


def _track(events: list[tuple[int, int, bytes]]) -> bytes:
    """events: (tick, order, message)."""
    data, now = b"", 0
    for tick, _, msg in sorted(events, key=lambda e: e[:2]):
        data += _var(tick - now) + msg
        now = tick
    data += b"\x00\xff\x2f\x00"
    return b"MTrk" + struct.pack(">I", len(data)) + data


def _text(kind: int, text: str) -> bytes:
    b = text.encode("utf-8")
    return bytes([0xFF, kind]) + _var(len(b)) + b


def write(path: str, name: str, notes: list[tuple[float, float, int, float]], song_bpm: float, bpm: float, words: list[tuple[float, str]] = ()) -> None:
    """notes: (start s, end s, MIDI number, loudness 0…1) in song time at `song_bpm`; the file plays at `bpm`."""
    tick = lambda s: max(0, round(s * song_bpm / 60 * PPQ))  # noqa: E731
    events = [(0, 0, _text(3, name))] + [(tick(s), 1, _text(1, w)) for s, w in words]
    by_pitch: dict[int, list] = {}
    for a, b, p, v in notes:
        if 0 <= p <= 127:
            by_pitch.setdefault(p, []).append([tick(a), max(tick(a) + 1, tick(b)), v])
    for p, row in by_pitch.items():
        row.sort()
        for k, (a, b, v) in enumerate(row):
            if k + 1 < len(row):
                b = max(a + 1, min(b, row[k + 1][0]))  # the same key can't be held twice
            events.append((a, 3, bytes([0x90, p, max(1, min(127, round(30 + 97 * v)))])))
            events.append((b, 2, bytes([0x80, p, 0])))
    tempo = [(0, 0, _text(3, name)), (0, 1, b"\xff\x51\x03" + round(60e6 / bpm).to_bytes(3, "big")), (0, 1, b"\xff\x58\x04\x04\x02\x18\x08")]
    with open(path, "wb") as f:
        f.write(b"MThd" + struct.pack(">IHHH", 6, 1, 2, PPQ) + _track(tempo) + _track(events))
