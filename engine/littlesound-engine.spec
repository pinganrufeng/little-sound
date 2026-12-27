# PyInstaller spec: builds a folder (not one file) so the engine starts fast.
# Run from the engine/ folder:  pyinstaller littlesound-engine.spec --noconfirm
from PyInstaller.utils.hooks import collect_submodules, collect_dynamic_libs

hidden = collect_submodules("uvicorn") + ["littlesound_engine.separators.mdx_onnx", "littlesound_engine.separators.demucs_torch"]
binaries = collect_dynamic_libs("onnxruntime")
try:  # Studio build: htdemucs through PyTorch
    import demucs  # noqa: F401
    hidden += collect_submodules("demucs")
except ImportError:
    pass

a = Analysis(["run_engine.py"], pathex=["."], binaries=binaries,
             datas=[("littlesound_engine/basic_pitch.onnx", "littlesound_engine"), ("littlesound_engine/basic_pitch-LICENSE.txt", "littlesound_engine"),
                    ("littlesound_engine/stage_web", "littlesound_engine/stage_web"),  # the tablets' page: `npm run build:stage` in app/
                    ("littlesound_engine/tutorials/videos.json", "littlesound_engine/tutorials"), ("littlesound_engine/tutorials/*.mp4", "littlesound_engine/tutorials")],
             hiddenimports=hidden,
             excludes=["tkinter", "matplotlib", "IPython"], noarchive=False)
pyz = PYZ(a.pure)
exe = EXE(pyz, a.scripts, [], exclude_binaries=True, name="littlesound-engine", console=False,
          icon="../app/src-tauri/icons/icon.ico")
coll = COLLECT(exe, a.binaries, a.datas, name="engine")
