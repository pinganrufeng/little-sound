"""Tempo (BPM) and key estimates, in plain NumPy so the engine stays small."""
from __future__ import annotations

import numpy as np

AN_SR = 22050
HOP = 512
NOTES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
# Krumhansl-Kessler key profiles
MAJOR = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
MINOR = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])


def _stft_mag(y: np.ndarray, n_fft: int, hop: int) -> np.ndarray:
    if len(y) < n_fft:
        y = np.pad(y, (0, n_fft - len(y)))
    n = 1 + (len(y) - n_fft) // hop
    win = np.hanning(n_fft).astype(np.float32)
    idx = np.arange(n_fft)[None, :] + hop * np.arange(n)[:, None]
    mags = np.empty((n, n_fft // 2 + 1), dtype=np.float32)
    for i in range(0, n, 512):  # in blocks to keep memory low
        mags[i : i + 512] = np.abs(np.fft.rfft(y[idx[i : i + 512]] * win, axis=1))
    return mags


BPM_VERSION = 2  # bump when the estimate changes, so older songs get re-measured


def estimate_bpm(y: np.ndarray, sr: int = AN_SR) -> float | None:
    """Spectral-flux onset envelope, then the tempo whose beat comb (1 to 4 beats
    apart) best matches its autocorrelation, with a mild prior around 115 BPM.

    The comb keeps syncopated songs from locking onto 2/3 or 3/2 of the tempo
    (version 1 read Clean Bandit's "Rather Be", 121 BPM, as 80.7).
    """
    if len(y) < sr * 5:
        return None
    mag = np.log1p(100 * _stft_mag(y, 2048, HOP))
    flux = np.maximum(np.diff(mag, axis=0), 0).sum(axis=1)
    flux = np.maximum(flux - np.convolve(flux, np.ones(16) / 16, mode="same"), 0)
    if flux.std() == 0:
        return None
    flux = (flux - flux.mean()) / flux.std()
    fps = sr / HOP
    n = len(flux)
    f = np.fft.rfft(flux, 2 * n)
    ac = np.fft.irfft(f * np.conj(f))[:n]
    if ac[0] <= 0:
        return None
    ac = ac / ac[0]
    bpms = np.arange(60.0, 200.05, 0.1)
    lags = 60 * fps / bpms
    comb = np.mean([np.interp(k * lags, np.arange(n), ac, right=0.0) for k in (1, 2, 3, 4)], axis=0)
    prior = np.exp(-0.5 * (np.log2(bpms / 115) / 0.9) ** 2)
    score = comb * prior
    best = int(np.argmax(score))
    if score[best] <= 0:
        return None
    return round(float(bpms[best]), 1)


def beat_offset(y: np.ndarray, bpm: float, sr: int = AN_SR) -> float:
    """Seconds from the start to the first beat of the grid that best fits the onsets.

    Works best on the drums stem. Used to line the metronome up with the song.
    """
    mag = np.log1p(100 * _stft_mag(y, 2048, HOP))
    flux = np.maximum(np.diff(mag, axis=0), 0).sum(axis=1)
    flux = np.maximum(flux - np.convolve(flux, np.ones(16) / 16, mode="same"), 0)
    fps = sr / HOP
    period = 60 * fps / bpm
    # score each phase (in 1/4-frame steps) by the onset strength on its beats
    t = np.arange(len(flux))
    best, best_score = 0.0, -1.0
    for phase in np.arange(0, period, 0.25):
        beats = np.round(np.arange(phase, len(flux) - 1, period)).astype(int)
        score = float(flux[beats].sum())
        if score > best_score:
            best, best_score = phase, score
    # flux[i] compares frames i and i+1; an onset peaks there when it sits in the
    # middle of frame i+1, which starts at (i+1)*HOP
    t0 = best / fps + (HOP + 2048 / 2) / sr
    return round(float(t0 % (60 / bpm)), 4)


def estimate_key(y: np.ndarray, sr: int = AN_SR) -> str | None:
    """Chroma averaged over the song, matched to the 24 major and minor key profiles."""
    if len(y) < sr * 5:
        return None
    n_fft = 8192
    mag = _stft_mag(y, n_fft, 4096)
    freqs = np.fft.rfftfreq(n_fft, 1 / sr)
    band = (freqs > 55) & (freqs < 2000)
    pitch = np.round(12 * np.log2(freqs[band] / 440) + 69).astype(int) % 12
    energy = mag[:, band] ** 2
    chroma = np.zeros(12)
    for pc in range(12):
        chroma[pc] = np.sqrt(energy[:, pitch == pc].sum(axis=1)).sum()
    if chroma.sum() == 0:
        return None
    best, name = -2.0, None
    for tonic in range(12):
        for profile, suffix in ((MAJOR, ""), (MINOR, "m")):
            r = np.corrcoef(chroma, np.roll(profile, tonic))[0, 1]
            if r > best:
                best, name = r, NOTES[tonic] + suffix
    return name


def analyse(y_mono: np.ndarray, sr: int = AN_SR) -> dict:
    return {"bpm": estimate_bpm(y_mono, sr), "key": estimate_key(y_mono, sr)}


def peaks(audio: np.ndarray, points: int = 4000) -> list[float]:
    """Waveform overview: max absolute value of each of `points` slices, 3 decimals."""
    mono = np.abs(audio).max(axis=0) if audio.ndim == 2 else np.abs(audio)
    n = len(mono)
    if n == 0:
        return []
    points = min(points, n)
    edges = np.linspace(0, n, points + 1).astype(int)
    out = np.maximum.reduceat(mono, edges[:-1])
    return [round(float(v), 3) for v in out]
