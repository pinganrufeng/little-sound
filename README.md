# 小音 Little Sound

An offline AI stem separator for music producers, by **Pinganrufeng Studios**.
Drop in a song, get **Vocals, Drums, Bass and Instrumental**, solo and mix them, and
download them with clear names such as `Afrobeat – Drums – 102BPM – Am.wav`.
After installation everything runs on the computer: no account, no uploads, no network calls.

This is **Version 1** from the product brief: splash and language choice, upload and batch
queue, the main split, stem cards, downloads, Download all, history and settings. BPM and key
detection (planned for v2) is already in, as an estimate.

## How it is built

```
app/            React + TypeScript interface (Vite), and the Tauri desktop shell in app/src-tauri
engine/         Python separation engine: FastAPI on 127.0.0.1 with a per-launch token
  littlesound_engine/
    separators/mdx_onnx.py      MDX-Net through ONNX Runtime (default; CUDA / DirectML / CPU)
    separators/demucs_torch.py  htdemucs through PyTorch (optional "Studio" build)
    audio_io.py   FFmpeg decode/encode (all input formats, WAV/AIFF/FLAC/MP3/AAC/OGG out)
    analysis.py   BPM, key, waveform peaks (NumPy only)
    jobs.py       one-at-a-time queue with real progress, time left and cancel
    library.py    history, settings and storage on disk
    exporter.py   single downloads, Download all as folder or ZIP
scripts/        model download, Windows build, dev runner, synthetic test song
assets/         logo and app icon (SVG + 1024 px PNG)
```

When the app opens, the Tauri shell starts the bundled engine and passes its port and
token to the window. The engine only listens on 127.0.0.1 and refuses requests without
the token, so web pages in a browser cannot reach it. It quits when the app closes.

**How the split works.** Three MDX-Net models extract vocals, drums and bass. The song is
cut into ~12-second overlapping chunks, so memory stays flat for long files.
Instrumental is the original minus those three, so the four stems always add back up to
the song, all start at 0:00 and have the same length. Stems are kept as 32-bit float WAV
and converted when you download.

## Build the Windows installer

On a Windows 10/11 PC with Python 3.11 or 3.12, Node.js 20+, Rust (rustup, MSVC) and
Visual Studio Build Tools ("Desktop development with C++"):

```powershell
.\scripts\build_windows.ps1            # standard build
.\scripts\build_windows.ps1 -Studio    # also bundles htdemucs + PyTorch (bigger, cleaner split)
```

The script downloads the models and FFmpeg once, packages the engine with PyInstaller,
and runs `tauri build`. The installer lands in `app\src-tauri\target\release\bundle\nsis\`.
It includes the WebView2 runtime, models and FFmpeg, so it installs and runs with no internet.

## Run it for development

```bash
python scripts/fetch_models.py                    # once, into build/models
pip install -r engine/requirements.txt
cd app && npm install
npx tauri dev                                     # desktop window, starts the engine itself
# or, in a normal browser:  ../scripts/dev.sh  then open http://localhost:5173/?engine=8765&token=dev
```

`python scripts/make_test_song.py out/` writes a synthetic 4-part song with its true parts,
for measuring separation without copyrighted music.

## What was tested (Linux build machine, CPU only)

* Engine end to end: import (WAV, MP3, MP4 video), BPM/key, split, progress and time left,
  cancel mid-split, export to WAV 24-bit, AIFF 32-bit float, FLAC 24-bit at 48 kHz, MP3 320,
  ZIP with Chinese file names, storage meter. Also as the packaged PyInstaller engine.
* On the synthetic song: drums came out at 10.4 dB SDR and bass at 9.7 dB, BPM 102 and
  key Am were detected correctly. The synthetic "voice" is not a real singer, so vocals
  could not be measured; that needs a real song.
* Interface in Chrome and in the real Tauri window: splash, 中文 morph into 小音, language
  toggle, upload, queue, mixer with solo/mute/volume/pan/zoom, both download dialogs,
  history, settings.
* Speed here: about 0.7 s of work per second of audio on 4 CPU cores. A GPU through
  DirectML should be several times faster; this has not been measured yet.

## Not done yet

* No Windows installer has been built or run on Windows yet.
* Vocal quality on real songs has not been listened to.
* The model update check is a switch that stays off; there is no network code.
* Split further, drag to DAW and the Studio mode are v2; Sample and Reference workspaces are v3.
