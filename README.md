<p align="center"><img src="assets/app-icon.png" width="96" alt="小音 Little Sound"></p>

<h1 align="center">小音 Little Sound</h1>
<p align="center"><i>Music is sound, woven into delight. 「音乐，是悦耳之声的交织。」</i></p>
<p align="center">An offline AI stem separator for music producers, by <b>Pinganrufeng Studios</b>.</p>

---

Drop in a song and get **Vocals, Drums, Bass and Instrumental**. Solo them, mix them, and
download them with names your DAW will thank you for, like `Afrobeat – Drums – 102BPM – Am.wav`.

Everything runs on your own computer. No account, no uploads, no internet needed after install.
English and 中文 throughout.

![The mixer view](docs/mixer.jpg)

## Download (Windows)

Open the newest version under **Releases**, download `LittleSound_x.y.z_setup.exe` and run it. You
need about 2 GB free on C: for the install. (The `_update` file is only for the app's own updates.)
After that, **Settings → Updates** finds new versions when you press the button.

## What's in it

| | |
|---|---|
| **Upload** | Drag and drop or browse, several files at once. MP3, WAV, FLAC, AIFF, AAC/M4A, OGG, OPUS, WMA, ALAC, and the audio of MP4/MOV/MKV. Shows length, sample rate, bit depth, BPM and key. |
| **Split** | Vocals, Drums, Bass, Instrumental. Quick, normal or cleaner. Real progress with time left, pause and continue (also after closing the app), cancel any time, Try again if something fails. |
| **Mixer** | A colour-coded waveform per stem with zoom, plus play, solo, mute, volume and pan. |
| **Download** | WAV/AIFF (16, 24, 32-bit float), FLAC, MP3, AAC, OGG at 44.1/48/96 kHz. Download all as a folder or ZIP, one format or one per stem. Every stem starts at 0:00 and has the same length. |
| **Project mode** | Sets of up to 50 songs for playing live. Each song keeps its own tempo, key, loops and mix. Numbered loops in colour that chain (plays × N, until cue, fade-out), snap grid, undo/redo, keyboard control and a stage view. |
| **Split further** | The instrumental into guitar, piano and keys & other; the drums into kick, snare, cymbals and toms; the vocals into lead and backing. Parts can be put back together. |
| **Sample** | Finds the single hits and the different loops in a stem. Listen, pick, save as a kit. |
| **Reference** | Your song against another at the same loudness, whole or stem by stem, with loudness, tone and width compared. |
| **Sections & arrangement** | In Project mode and on the song page: mark and name the parts of a song, line them up in any order (a chorus twice, a body again…), and draw each stem's volume, filter and pan per part. Export the result as one file (WAV, FLAC, MP3…). Repeat or hold a part until you press Enter, and keep several versions (Full, Short) of one song. |
| **Foot pedal & MIDI** | Project mode: teach the app a USB foot pedal or a key of a MIDI keyboard for play/pause, go on, next song and more. Works with pedals that type keys and pedals that send MIDI. |
| **Click in the earphones** | Project mode: click, count-in and guide stems only for the band: on one side of a splitter cable, on outputs 3/4 of an audio interface, or on a second output. |
| **Cleaner split (add-on)** | A second split with far less piano in the guitar and guitar in the piano. Needs a model file you download yourself (its makers published no licence, so it is not included) and 8 GB of memory. Both splits are kept: switch between them while the song plays. |
| **Notes & chords** | Click ♪ on an instrument to see the notes it plays, and turn on Chords to see them move with the song. Wrong ones can be corrected by hand. Save them as MIDI or as a chord chart. |
| **Into your DAW** | Drag a stem, or all of them, out of the window at the tempo and key you hear. Export only the bars you pick. |
| **Trim & swap** | Trim any stem or replace it with your own recording. The original stays. |
| **Import my stems** | Already have the stems? Make a song from them (any number, a whole folder at once), names and colours guessed from the file names. Move a stem that is out of place earlier or later, by beat, by ms or with auto-align. |
| **History** | Every split saved on your machine. Search, rename, re-export, delete, and a storage meter. |
| **Hardware** | Uses the GPU (DirectML or CUDA) when it can, and switches to the CPU by itself when the GPU can't cope. |

<p align="center"><img src="docs/splash-zh.jpg" width="640" alt="Opening animation in Chinese"></p>

## Changelog

Every version, why it was made and what changed: see [CHANGELOG.md](CHANGELOG.md).
每个版本的来龙去脉都记录在 [CHANGELOG.md](CHANGELOG.md)。

## Roadmap

1. ✅ **v1**: splash, language switch, upload, main split, stem cards, downloads, history
2. ✅ **v2**: Project mode, arrangement, pedals, notes and chords, the cleaner split
3. ✅ **v3**: further splits, Sample and Reference workspaces, drag to DAW, updates in the app
4. Later: Studio quality mode, macOS, mobile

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
and runs `tauri build`. Two installers land in `build\release\`: the full
one, with models and FFmpeg, and a small update without them, plus `latest.json`, which tells the app
about the version (`scripts/release_files.py`; what's new comes from `scripts/whats_new.json`). Only a
PC without WebView2 (Windows 11 has it) needs internet to install.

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

## What was tested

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

* Windows: the installer is built and the packaged engine is smoke-tested on every push
  (GitHub Actions, windows-latest). It has been installed on a real Windows 11 laptop, where
  DirectML failed on Intel HD graphics; the engine now falls back to the CPU on its own.

## Not done yet

* Vocal quality on real songs has not been rated yet.
* Not tried yet: dragging into a real DAW, a real audio interface, the update button on a real PC.
