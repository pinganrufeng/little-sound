"""Download the separation models once, on the build machine, into build/models.

The installer ships them, so users never download anything. Usage:
    python scripts/fetch_models.py            # MDX-Net (default engine, ~90 MB)
    python scripts/fetch_models.py --studio   # also htdemucs (~80 MB, needs PyTorch in the engine)
Check each model's licence before a commercial release (see LICENSES.md).
"""
import argparse
import hashlib
import os
import sys
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
UVR = "https://github.com/TRvlvr/model_repo/releases/download/all_public_uvr_models/"
MDX = {
    "kuielab_a_vocals.onnx": "daba83c2ee1afee9139766ad64c9b6808d6b6f092fff04bed3338be50baac721",
    "kuielab_a_drums.onnx": "40f586b7091934dd6f5563f0cba8f14bad57ce88440da1098bf388ea716c2901",
    "kuielab_a_bass.onnx": "0c3e77b9963185b1ea6bb46a4b8924137d9370fc1ccdefec7b1b416ef550dcaa",
}
DEMUCS = "https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/"
HTDEMUCS = {"955717e8-8726d21a.th": "8726d21a", "htdemucs.yaml": None}


def sha256(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fetch(url, dest, expect=None, prefix=None):
    if os.path.exists(dest) and (expect is None or sha256(dest) == expect):
        print("ok      ", os.path.basename(dest))
        return
    print("download", url)
    tmp = dest + ".part"
    urllib.request.urlretrieve(url, tmp)
    digest = sha256(tmp)
    if (expect and digest != expect) or (prefix and not digest.startswith(prefix)):
        os.remove(tmp)
        sys.exit(f"checksum mismatch for {os.path.basename(dest)}")
    os.replace(tmp, dest)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--studio", action="store_true", help="also fetch htdemucs")
    ap.add_argument("--out", default=os.path.join(ROOT, "build", "models"))
    a = ap.parse_args()
    mdx_dir = os.path.join(a.out, "mdx")
    os.makedirs(mdx_dir, exist_ok=True)
    for name, digest in MDX.items():
        fetch(UVR + name, os.path.join(mdx_dir, name), expect=digest)
    if a.studio:
        d = os.path.join(a.out, "htdemucs")
        os.makedirs(d, exist_ok=True)
        fetch(DEMUCS + "955717e8-8726d21a.th", os.path.join(d, "955717e8-8726d21a.th"), prefix="8726d21a")
        with open(os.path.join(d, "htdemucs.yaml"), "w") as f:
            f.write("models: ['955717e8']\n")
    print("models ready in", a.out)


if __name__ == "__main__":
    main()
