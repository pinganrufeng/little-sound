"""Make a synthetic 4-part test song (drums, bass, chords, a sung-vowel melody).

Writes the mix and the true parts, so separation quality can be measured
without any copyrighted music. Usage:
    python make_test_song.py OUT_DIR [seconds]
"""
import os
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, lfilter, sosfilt

SR = 44100
BPM = 102.0
rng = np.random.default_rng(7)


def env(n, a=0.005, d=0.3):
    t = np.arange(n) / SR
    return np.minimum(t / a, 1.0) * np.exp(-t / d)


def place(buf, sig, start):
    end = min(len(buf), start + len(sig))
    if start < len(buf):
        buf[start:end] += sig[: end - start]


def kick():
    n = int(0.4 * SR)
    t = np.arange(n) / SR
    f = 45 + 90 * np.exp(-t * 30)
    return np.sin(2 * np.pi * np.cumsum(f) / SR) * env(n, 0.001, 0.15)


def snare():
    n = int(0.25 * SR)
    t = np.arange(n) / SR
    noise = sosfilt(butter(2, [1500, 9000], "band", fs=SR, output="sos"), rng.standard_normal(n))
    return 0.6 * noise * env(n, 0.001, 0.08) + 0.4 * np.sin(2 * np.pi * 185 * t) * env(n, 0.001, 0.05)


def hat():
    n = int(0.06 * SR)
    return 0.25 * sosfilt(butter(4, 8000, "high", fs=SR, output="sos"), rng.standard_normal(n)) * env(n, 0.0005, 0.02)


def midi(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def saw(freq, n, detune=0.0):
    t = np.arange(n) / SR
    f = freq * (1 + detune)
    return 2 * ((t * f) % 1.0) - 1


def formant_voice(freqs, n):
    """A glottal-pulse source through vowel formants, with vibrato."""
    t = np.arange(n) / SR
    vib = 1 + 0.012 * np.sin(2 * np.pi * 5.5 * t)
    phase = np.cumsum(freqs * vib) / SR
    src = (2 * (phase % 1.0) - 1) ** 3
    vowels = [(730, 1090, 2440), (270, 2290, 3010), (300, 870, 2240), (570, 840, 2410)]
    out = np.zeros(n)
    seg = n // 4 or 1
    for i, (f1, f2, f3) in enumerate(vowels):
        part = src[i * seg : (i + 1) * seg] if i < 3 else src[3 * seg :]
        y = np.zeros_like(part)
        for f, bw, g in ((f1, 80, 1.0), (f2, 100, 0.6), (f3, 120, 0.3)):
            r = np.exp(-np.pi * bw / SR)
            b, a = [1 - r], [1, -2 * r * np.cos(2 * np.pi * f / SR), r * r]
            y += g * lfilter(b, a, part)
        out[i * seg : i * seg + len(y)] = y
    return out


def build(seconds=30.0):
    n = int(seconds * SR)
    beat = 60.0 / BPM
    drums, bass, other, vocals = (np.zeros(n) for _ in range(4))
    k, s, h = kick(), snare(), hat()
    nbeats = int(seconds / beat)
    for b in range(nbeats):
        st = int(b * beat * SR)
        if b % 4 in (0, 2) or (b % 8 == 7):
            place(drums, k, st)
        if b % 4 in (1, 3):
            place(drums, s, st)
        for e in range(2):
            place(drums, h, st + int(e * beat / 2 * SR))
    chords = [(57, 60, 64), (53, 57, 60), (48, 52, 55), (55, 59, 62)]  # Am F C G
    bar = 4 * beat
    lp = butter(2, 900, "low", fs=SR, output="sos")
    for i in range(int(seconds / bar) + 1):
        root, *_ = chords[i % 4]
        st = int(i * bar * SR)
        ln = int(bar * SR)
        pad = sum(saw(midi(m), ln, d) for m in chords[i % 4] for d in (-0.004, 0.004))
        place(other, 0.08 * sosfilt(lp, pad) * np.minimum(np.arange(ln) / (0.2 * SR), 1), st)
        for q in range(8):
            ln8 = int(beat / 2 * SR)
            note = saw(midi(root - 24), ln8)
            note = sosfilt(butter(2, 400, "low", fs=SR, output="sos"), note) * env(ln8, 0.003, 0.25)
            place(bass, 0.5 * note, st + q * ln8)
        melody = [69, 72, 71, 67] if i % 2 == 0 else [72, 74, 72, 69]
        for q, m in enumerate(melody):
            ln4 = int(beat * SR)
            v = formant_voice(np.full(ln4, midi(m)), ln4) * np.minimum(np.arange(ln4) / (0.03 * SR), 1)
            v *= np.minimum((ln4 - np.arange(ln4)) / (0.05 * SR), 1)
            place(vocals, 0.25 * v / (np.abs(v).max() + 1e-9), st + q * ln4)
    parts = {"drums": drums, "bass": bass, "other": other, "vocals": vocals}
    stereo = {}
    for name, x in parts.items():
        pan = {"drums": 0.0, "bass": 0.0, "other": 0.3, "vocals": 0.0}[name]
        stereo[name] = np.stack([x * (1 - pan / 2), x * (1 + pan / 2)]).astype(np.float32)
    mix = sum(stereo.values())
    peak = np.abs(mix).max()
    scale = 0.89 / peak
    return mix * scale, {k: v * scale for k, v in stereo.items()}


if __name__ == "__main__":
    out = sys.argv[1]
    secs = float(sys.argv[2]) if len(sys.argv) > 2 else 30.0
    os.makedirs(out, exist_ok=True)
    mix, parts = build(secs)
    sf.write(os.path.join(out, "mix.wav"), mix.T, SR, subtype="PCM_24")
    for k, v in parts.items():
        sf.write(os.path.join(out, f"true_{k}.wav"), v.T, SR, subtype="FLOAT")
    print("wrote", out)
