"""Reading and writing audio with FFmpeg (bundled with the app, never downloaded)."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from dataclasses import dataclass

import numpy as np

from . import timestretch

SR = 44100
INPUT_EXTENSIONS = {
    ".mp3", ".wav", ".flac", ".aif", ".aiff", ".aac", ".m4a", ".ogg", ".oga", ".opus",
    ".wma", ".alac", ".caf", ".mp4", ".mov", ".mkv", ".webm",
}

_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0  # CREATE_NO_WINDOW


def _tool(name: str) -> str:
    """FFmpeg next to the engine (installed build), then LITTLESOUND_FFMPEG_DIR, then PATH."""
    exe = name + (".exe" if sys.platform == "win32" else "")
    here = os.path.dirname(sys.executable if getattr(sys, "frozen", False) else os.path.abspath(__file__))
    for d in (os.environ.get("LITTLESOUND_FFMPEG_DIR"), here, os.path.join(here, "ffmpeg")):
        if d and os.path.exists(os.path.join(d, exe)):
            return os.path.join(d, exe)
    found = shutil.which(name)
    if not found:
        raise RuntimeError(f"{name} was not found. It ships with the installer; reinstall 小音 Little Sound.")
    return found


def _run(args: list[str], **kw) -> subprocess.CompletedProcess:
    return subprocess.run(args, capture_output=True, creationflags=_NO_WINDOW, **kw)


@dataclass
class AudioInfo:
    duration: float
    sample_rate: int
    bit_depth: int | None
    channels: int
    codec: str
    container: str
    has_video: bool

    def to_dict(self) -> dict:
        return self.__dict__.copy()


def probe(path: str) -> AudioInfo:
    r = _run([_tool("ffprobe"), "-v", "error", "-print_format", "json", "-show_streams", "-show_format", path])
    if r.returncode != 0:
        raise ValueError("This file could not be read as audio.")
    data = json.loads(r.stdout or b"{}")
    streams = data.get("streams", [])
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if audio is None:
        raise ValueError("This file has no audio track.")
    bits = audio.get("bits_per_raw_sample") or audio.get("bits_per_sample") or 0
    bits = int(bits) or {"s16": 16, "s16p": 16, "s32": 32, "s32p": 32, "flt": 32, "fltp": 32, "dbl": 64}.get(
        audio.get("sample_fmt", ""), 0
    )
    lossy = audio.get("codec_name") in {"mp3", "aac", "vorbis", "opus", "wmav2", "wmav1", "wmapro"}
    duration = float(audio.get("duration") or data.get("format", {}).get("duration") or 0)
    return AudioInfo(
        duration=duration,
        sample_rate=int(audio.get("sample_rate", 0)),
        bit_depth=None if lossy or not bits else bits,
        channels=int(audio.get("channels", 2)),
        codec=audio.get("codec_name", "?"),
        container=data.get("format", {}).get("format_name", "?"),
        has_video=any(s.get("codec_type") == "video" and s.get("disposition", {}).get("attached_pic") != 1 for s in streams),
    )


def decode(path: str, sr: int = SR, mono: bool = False, max_seconds: float | None = None, offset: float = 0) -> np.ndarray:
    """Decode the first audio track to float32 [channels, N]."""
    ch = 1 if mono else 2
    args = [_tool("ffmpeg"), "-v", "error", "-nostdin"]
    if offset:
        args += ["-ss", str(offset)]
    args += ["-i", path, "-map", "0:a:0", "-vn"]
    if max_seconds:
        args += ["-t", str(max_seconds)]
    args += ["-ac", str(ch), "-ar", str(sr), "-f", "f32le", "-"]
    r = _run(args)
    if r.returncode != 0:
        raise ValueError("Could not decode audio: " + r.stderr.decode(errors="ignore")[-300:])
    x = np.frombuffer(r.stdout, dtype=np.float32)
    return x.reshape(-1, ch).T.copy()


def write_wav_float(path: str, audio: np.ndarray, sr: int = SR) -> None:
    import soundfile as sf

    sf.write(path, audio.T, sr, subtype="FLOAT")


def write_stem(path: str, audio: np.ndarray, bits: int = 16, sr: int = SR) -> float:
    """Save a stem as FLAC (lossless; 16 or 24 bit). Returns the gain to apply when
    reading it back: a stem louder than full scale is turned down to fit, not clipped."""
    import soundfile as sf

    peak = float(np.abs(audio).max()) if audio.size else 0.0
    gain = max(1.0, peak / 0.999)
    data = audio / gain if gain > 1.0 else audio
    if bits == 16:  # triangular dither, as for 16-bit exports
        rng = np.random.default_rng(0)
        lsb = 1.0 / 32768
        data = data + (rng.random(data.shape, dtype=np.float32) - rng.random(data.shape, dtype=np.float32)) * lsb
    sf.write(path, np.clip(data, -1, 1).T, sr, subtype="PCM_16" if bits == 16 else "PCM_24", format="FLAC")
    return gain


def write_wav_preview(path: str, audio: np.ndarray, sr: int = SR) -> None:
    import soundfile as sf

    sf.write(path, np.clip(audio, -1, 1).T, sr, subtype="PCM_16")


# ---------- export -----------------------------------------------------------

FORMATS = {
    "wav": {"ext": "wav", "bits": [16, 24, 32]},
    "aiff": {"ext": "aiff", "bits": [16, 24, 32]},
    "flac": {"ext": "flac", "bits": [16, 24]},
    "mp3": {"ext": "mp3", "bitrates": [128, 192, 320]},
    "aac": {"ext": "m4a", "bitrates": [128, 192, 256, 320]},
    "ogg": {"ext": "ogg", "bitrates": [128, 192, 320]},
}
SAMPLE_RATES = [44100, 48000, 96000]


@dataclass
class ExportFormat:
    format: str = "wav"
    bit_depth: int = 24
    bitrate: int = 320
    sample_rate: int = 44100

    @classmethod
    def from_dict(cls, d: dict) -> "ExportFormat":
        f = cls(**{k: d[k] for k in ("format", "bit_depth", "bitrate", "sample_rate") if k in d})
        if f.format not in FORMATS:
            raise ValueError(f"Unknown format {f.format}")
        if f.sample_rate not in SAMPLE_RATES:
            raise ValueError(f"Unsupported sample rate {f.sample_rate}")
        return f

    @property
    def ext(self) -> str:
        return FORMATS[self.format]["ext"]

    def ffmpeg_args(self) -> list[str]:
        f, b = self.format, self.bit_depth
        if f == "wav":
            codec = {16: "pcm_s16le", 24: "pcm_s24le", 32: "pcm_f32le"}[b]
            return ["-c:a", codec]
        if f == "aiff":
            codec = {16: "pcm_s16be", 24: "pcm_s24be", 32: "pcm_f32be"}[b]
            return ["-c:a", codec, "-write_id3v2", "0"]
        if f == "flac":
            return ["-c:a", "flac", "-sample_fmt", "s16" if b == 16 else "s32", "-bits_per_raw_sample", str(b)]
        if f == "mp3":
            return ["-c:a", "libmp3lame", "-b:a", f"{self.bitrate}k"]
        if f == "aac":
            return ["-c:a", "aac", "-b:a", f"{min(self.bitrate, 320)}k"]
        if f == "ogg":
            return ["-c:a", "libvorbis", "-b:a", f"{self.bitrate}k"]
        raise ValueError(f)


@dataclass
class Together:
    """The stems of the song a stem belongs to: they decide together where a tempo change cuts
    and joins the sound, so all of them stay in time with each other."""

    paths: list[str]
    hits: bool = False  # drums: never moved away from the common places

    def key(self) -> tuple:
        return tuple((p, os.stat(p).st_mtime_ns, os.stat(p).st_size) for p in self.paths)

    def mono(self) -> np.ndarray:
        parts = [decode(p, mono=True)[0] for p in self.paths]
        out = np.zeros(max(len(p) for p in parts), np.float32)
        for p in parts:
            out[: len(p)] += p
        return out


def _length(path: str) -> int:
    import soundfile as sf

    try:
        return sf.info(path).frames
    except sf.LibsndfileError:
        return decode(path).shape[1]


def _changed(src: str, ratio: float, semitones: float, together: Together | None, tmp: str) -> tuple[str, list[str]]:
    """`src` at a new tempo and key: a file to read, and the filters it still needs.

    Key: the sound is stretched (or squeezed) without changing its pitch, then played faster
    (or slower) so that the length comes out right and only the pitch has moved.
    """
    n = _length(src)
    rate = round(SR * 2 ** (semitones / 12)) if abs(semitones) >= 1e-3 else SR
    factor = ratio * SR / rate
    if abs(factor - 1) > 1e-4:
        import soundfile as sf

        t = together or Together([src])
        places = timestretch.places_for(t.key(), factor, t.mono)
        y = timestretch.stretch(decode(src), factor, places, fine=not t.hits)
        sf.write(tmp, y.T, SR, format="WAV", subtype="FLOAT")
        src = tmp
    filters = [f"asetrate={rate}", f"aresample={SR}"] if rate != SR else []
    if filters:
        filters += ["apad", f"atrim=end_sample={round(n / ratio)}"]  # every stem exactly as long as the others
    return src, filters


def stretch(src: str, dest: str, ratio: float, pcm16: bool = True, semitones: float = 0.0, gain: float = 1.0, together: Together | None = None) -> None:
    """A tempo- and/or key-changed copy of a stem, for playback in the app.
    WAV or FLAC by the destination's extension (FLAC is 16-bit)."""
    if dest.lower().endswith(".flac"):
        codec = ["-c:a", "flac", "-sample_fmt", "s16"]
    else:
        codec = ["-c:a", "pcm_s16le" if pcm16 else "pcm_f32le"]
    tmp = dest + ".tmp.wav"
    try:
        file, change = _changed(src, ratio, semitones, together, tmp)
        filters = ([f"volume={gain:.6f}"] if abs(gain - 1) > 1e-6 else []) + change
        r = _run([_tool("ffmpeg"), "-v", "error", "-nostdin", "-y", "-i", file, "-af", ",".join(filters or ["anull"])] + codec + [dest])
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)
    if r.returncode != 0:
        raise RuntimeError("Tempo change failed: " + r.stderr.decode(errors="ignore")[-300:])


def export(src_float_wav: str, dest: str, fmt: ExportFormat, tempo_ratio: float = 1.0, semitones: float = 0.0, gain: float = 1.0,
           part: tuple[float, float] | None = None, together: Together | None = None) -> None:
    """Convert a stored stem (32-bit float WAV or FLAC) to the chosen format, at a
    new tempo and key if asked.

    Same start as the source; the length changes with the tempo. `part`: only these seconds
    of the song (at its own tempo), cut to the sample so a loop of whole bars stays in time.
    """
    tmp = dest + ".tmp.wav"
    try:
        file, change = _changed(src_float_wav, tempo_ratio, semitones, together, tmp)
        _export(file, dest, fmt, ([f"volume={gain:.6f}"] if abs(gain - 1) > 1e-6 else []) + change, tempo_ratio, part)
    finally:
        if os.path.exists(tmp):
            os.remove(tmp)


def _export(file: str, dest: str, fmt: ExportFormat, filters: list[str], tempo_ratio: float, part: tuple[float, float] | None) -> None:
    if part:
        a, b = (round(x / tempo_ratio * SR) for x in part)
        # apad: the last bar keeps its full length when the song ends inside it
        filters += ["apad", f"atrim=start_sample={a}:end_sample={b}", "asetpts=PTS-STARTPTS"]
    if fmt.sample_rate != SR:
        filters.append(f"aresample={fmt.sample_rate}:resampler=soxr:precision=28")
    if fmt.format in ("wav", "aiff", "flac") and fmt.bit_depth == 16:
        filters.append("aresample=dither_method=triangular_hp")
    args = [_tool("ffmpeg"), "-v", "error", "-nostdin", "-y", "-i", file]
    if filters:
        args += ["-af", ",".join(filters)]
    args += ["-ar", str(fmt.sample_rate), "-map_metadata", "-1"] + fmt.ffmpeg_args() + [dest]
    r = _run(args)
    if r.returncode != 0 and "soxr" in " ".join(args):
        # FFmpeg builds without soxr: fall back to the built-in resampler
        args = [a.replace(":resampler=soxr:precision=28", "") for a in args]
        r = _run(args)
    if r.returncode != 0:
        raise RuntimeError("Export failed: " + r.stderr.decode(errors="ignore")[-300:])
