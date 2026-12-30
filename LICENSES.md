# Licences to check before a commercial release

The code written for 小音 is under the MIT licence, see [LICENSE](LICENSE). It does not cover the parts below, which other people made.

| Part | Where it comes from | Code licence | Notes |
|---|---|---|---|
| MDX-Net models (`kuielab_a_vocals/drums/bass.onnx`) | KUIELab, Music Demixing Challenge 2021. ONNX files from the UVR model repository (`TRvlvr/model_repo` releases) | `kuielab/mdx-net-submission` and `kuielab/mdx-net` are MIT | The weights were trained on MUSDB18-HQ, a dataset licensed for research. Ask KUIELab in writing whether the weights may ship in a paid product. |
| Kim Vocal 2 (`Kim_Vocal_2.onnx`, high-quality chain) | Kimberley Jensen, distributed with Ultimate Vocal Remover (`TRvlvr/model_repo` releases) | UVR is MIT; the model has no separate written licence | Trained on undisclosed data. Ask the author before selling. |
| htdemucs_ft drums and bass (high-quality chain, converted to ONNX at build time) | Meta, `facebookresearch/demucs` | MIT | Same training-data question as htdemucs below. |
| htdemucs, the quick split (converted to ONNX at build time) | Meta, `facebookresearch/demucs` | MIT | Same training-data question as below. |
| DrumSep v2 (`drumsep_v2.onnx`, drums into parts) | inagoy / gridshiftstudio, ONNX file from `b33zy/drumsep-v2-onnx` | MIT | What it was trained on is not verified. |
| UVR MDX-Net KARA 2 (`UVR_MDXNET_KARA_2.onnx`, lead and backing vocals) | Ultimate Vocal Remover (`TRvlvr/model_repo` releases) | UVR is MIT and asks for credit; the model has no separate written licence | Like Kim Vocal 2: ask the authors before selling. |
| htdemucs_6s guitar and piano outputs ("split the instrumental", converted to ONNX at build time) | Meta, `facebookresearch/demucs` | MIT | Same training-data question as htdemucs below. |
| htdemucs (optional "Studio" build) | Meta, `facebookresearch/demucs` | MIT | Same training-data question (MUSDB18-HQ plus Meta's internal tracks). The repository is archived; get legal advice before selling. |
| BS-RoFormer SW (the optional "cleaner split"; **not shipped**) | Unknown author; the best-known upload (jarredou) is gone, mirrors remain | None stated anywhere (checked 2026-12-23) | The app only opens a file the user downloads. Do not bundle it, host it or link it from the app, and settle this before selling anything that relies on it. |
| Basic Pitch (`basic_pitch.onnx`, the notes and chords the app shows) | Spotify, `spotify/basic-pitch` 0.4.0 | Apache-2.0, weights included | Its licence and notice ship next to the model. |
| FFmpeg | BtbN LGPL Windows build | LGPL 2.1+ | Ship `LICENSE-ffmpeg.txt` (the build script copies it), keep it as separate .exe files, and say in About that FFmpeg is used. Do not switch to a GPL build for a closed-source release. |
| ONNX Runtime, DirectML | Microsoft | MIT | |
| ONNX (Python package, prepares the add-on model) | ONNX project | Apache-2.0 | |
| tauri-plugin-drag (stems dragged out of the window) | CrabNebula, `crabnebula-dev/drag-rs` | MIT / Apache-2.0 | |
| Tauri, React, FastAPI, Uvicorn, NumPy, soundfile | | MIT / Apache-2.0 / BSD | |
| Tutorial videos: music | Josh Woodward: "Already There", "Let It In", "I Will Not Let You Let Me Down" (CC BY 3.0), "Release", "As I Am" (CC BY 4.0) | | Changed: split into stems and mixed anew. The credit is at the end of each video; keep it there. |
| Tutorial videos: voice | Kokoro-82M, voice af_heart | Apache-2.0 | Only the recordings are used; the model is not in the app. |
| Inter, Noto Sans SC fonts | Fontsource packages | SIL Open Font License 1.1 | Bundled, so the app needs no internet for fonts. |

The 小音 logo and app icon in `assets/` are original artwork made for this project.
