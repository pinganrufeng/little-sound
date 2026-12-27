# How 小音 Little Sound is built

This page is for working on the code. To use the app, start with the [README](../README.md).

## The two halves

The app is a window and an engine. The window (`app/`) is what you see: React and TypeScript inside a
Tauri desktop shell. The engine (`engine/`) is a Python program that does the heavy work.

When the app opens, it starts the engine and gets a port and a secret token from it. The engine only
listens on 127.0.0.1 and refuses any request without the token, so a web page in a browser can't reach
it. It quits when the app closes.

## Where things are

| Folder or file | What it holds |
|---|---|
| `app/src/screens/` | One file per screen: Home, song page (`Project.tsx`), Project mode (`Live.tsx`), Sample, Reference, History, Settings |
| `app/src/components/` | Parts the screens share, such as the waveform, the arrangement rack and the dialogs |
| `app/src/audio/` | Playback: `Mixer.ts` for the song page, `LivePlayer.ts` for Project mode |
| `app/src/i18n.ts` | Every word in the app, in English and 中文 |
| `app/src-tauri/` | The desktop shell and the installer settings |
| `engine/littlesound_engine/separators/` | The models that split songs |
| `engine/littlesound_engine/` | Everything else the engine does: reading and writing audio, tempo and key, the queue, exports, notes, samples, updates, tutorials, feedback |
| `scripts/` | Building, testing and downloading models |
| `docs/releases/` | The text of each release page |
| `.github/workflows/` | The installer build, and the copy to the public downloads page |

## How a song is split

**Normal** uses four models, one after the other. Kim Vocal 2 takes out the vocals. Three models from
Meta's htdemucs_ft then find the drums, the bass and everything else in what is left.

**Quick** uses a single htdemucs model in place of those three. It takes about half the time.

**Cleaner** uses a model you load yourself in Settings and gives six stems. Nobody has published a
licence for that model, so the app doesn't include it, host it or link to it. Please keep it that way.

The song is cut into short blocks that overlap, so a long song needs no more memory for the models
than a short one. Finished blocks are kept on disk, which is how a paused split can continue. Stems are
stored as FLAC and converted when you download them.

All models run through ONNX Runtime, on an NVIDIA card when there is one and otherwise on the CPU.

## Run it while you work on it

```bash
python scripts/fetch_models.py                    # once, into build/models
pip install -r engine/requirements.txt
cd app && npm install
npm run build:stage                               # the page tablets open, after every change to app/src/stage
npx tauri dev                                     # desktop window, starts the engine itself
# or, in a normal browser:  ../scripts/dev.sh  then open http://localhost:5173/?engine=8765&token=dev
```

`python scripts/make_test_song.py out/` writes a made-up song along with its true stems, so you can measure
a split without using anyone's music.

## The Android app

`android/` is a small app around the same page the tablets open. Push to the branch `android` and GitHub builds it
and tries it on an emulated phone, with its screen off for some minutes (`scripts/test_android.py`). The results go to
the branch `android-build`. Then sign the unsigned version with `scripts/sign_android.sh` and commit
`app/public-stage/app.apk`: the installer takes it along, and the laptop gives it to the tablets. The key is
never in this repository. The app only has to be built again when something in `android/` changes.

## The tutorial videos

The app lists them from `engine/littlesound_engine/tutorials/videos.json`. The overview is in that folder and comes with
the installer. The others are on the public page, in the release `tutorials`, which the branch `tutorial-videos` fills by
itself on every push. To redo a video, give it a new file name, commit it to that branch, put the name in `videos.json` and
run `python scripts/tutorial_list.py <folder with all the videos>`. Older versions of the app keep looking for the old file, so don't delete it.

## Dragging inside the window

Don't use HTML's `draggable`. It works in a browser, but in the installed app Windows gives those drags to the window, because
the window accepts dropped files. Use `startDrag` from `app/src/components/dragList.ts`.

## Build the installer

GitHub does this. Every push to `main` that touches the code builds the installer on a Windows machine,
tests it and publishes it. That takes about 45 minutes. Changes to `.md` files or `docs/` don't start a build.

To build it yourself: on a Windows 10/11 PC with Python 3.11 or 3.12, Node.js 20+, Rust (rustup, MSVC) and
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


## Make a new version

1. Raise the version number in `app/package.json` and `app/package-lock.json`, `app/src-tauri/tauri.conf.json`, `app/src-tauri/Cargo.toml` and the engine's `__init__.py`.
2. Add an entry at the top of [CHANGELOG.md](../CHANGELOG.md), and a row in its table.
3. Write `docs/releases/<version>.md`, the text people see on the downloads page. Use the last one as a model: say what they can do now, one thing per line.
4. Put one or two sentences in `scripts/whats_new.json`. The app shows them when it offers the update.
5. If a model file changed but kept its name, raise `PACK` in `scripts/release_files.py`.
6. Push to `main`. When the build is done, the new version is copied to [little-sound-downloads](https://github.com/pinganrufeng/little-sound-downloads) by itself.
