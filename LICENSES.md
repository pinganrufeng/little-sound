# Licences to check before a commercial release

| Part | Where it comes from | Code licence | Notes |
|---|---|---|---|
| MDX-Net models (`kuielab_a_vocals/drums/bass.onnx`) | KUIELab, Music Demixing Challenge 2021. ONNX files from the UVR model repository (`TRvlvr/model_repo` releases) | `kuielab/mdx-net-submission` and `kuielab/mdx-net` are MIT | The weights were trained on MUSDB18-HQ, a dataset licensed for research. Ask KUIELab in writing whether the weights may ship in a paid product. |
| htdemucs (optional "Studio" build) | Meta, `facebookresearch/demucs` | MIT | Same training-data question (MUSDB18-HQ plus Meta's internal tracks). The repository is archived; get legal advice before selling. |
| FFmpeg | BtbN LGPL Windows build | LGPL 2.1+ | Ship `LICENSE-ffmpeg.txt` (the build script copies it), keep it as separate .exe files, and say in About that FFmpeg is used. Do not switch to a GPL build for a closed-source release. |
| ONNX Runtime, DirectML | Microsoft | MIT | |
| Tauri, React, FastAPI, Uvicorn, NumPy, soundfile | | MIT / Apache-2.0 / BSD | |
| Inter, Noto Sans SC fonts | Fontsource packages | SIL Open Font License 1.1 | Bundled, so the app needs no internet for fonts. |

The 小音 logo and app icon in `assets/` are original artwork made for this project.
