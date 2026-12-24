"""Download the separation models once, on the build machine, into build/models.

The installer ships them, so users never download anything. Usage:
    python scripts/fetch_models.py            # MDX-Net (default engine, ~90 MB)
    python scripts/fetch_models.py --hq       # also the high-quality chain: Kim Vocal 2 and the
                                              # htdemucs_ft drums/bass weights (then run
                                              # export_demucs_onnx.py to make the ONNX files)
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
HQ_VOCALS = {"Kim_Vocal_2.onnx": "ce74ef3b6a6024ce44211a07be9cf8bc6d87728cc852a68ab34eb8e58cde9c8b"}
DEMUCS = "https://dl.fbaipublicfiles.com/demucs/hybrid_transformer/"
# htdemucs_ft: one fine-tuned model per stem; we use drums, bass and other. Demucs names
# each file after the start of its SHA-256.
HTDEMUCS_FT = {"f7e0c4bc-ba3fe64a.th": "ba3fe64a", "d12395a8-e57c48e6.th": "e57c48e6", "92cfc3b6-ef3bcb9c.th": "ef3bcb9c"}
# the quick split: plain htdemucs, one model for drums, bass and the rest
HTDEMUCS_QUICK = {"955717e8-8726e21a.th": "8726e21a"}
# lead and backing vocals (UVR's karaoke model, from the same place as Kim Vocal 2)
KARAOKE = {"UVR_MDXNET_KARA_2.onnx": "bf32e15105a09c0f7dddd2b67346146334d6f3ecb399ed7638eba2ab07cbf5f4"}
# drums into kick, snare, cymbals and toms (DrumSep, MIT), as an ONNX file with 10 s pieces
DRUMSEP_URL = "https://huggingface.co/b33zy/drumsep-v2-onnx/resolve/main/drumsep_v2_w10_f16w.onnx"
DRUMSEP = {"drumsep_v2.onnx": "b05779ea756870f3fe359c63ac501dd12caf3b24d66237b1404bb4dd5b32839a"}
HTDEMUCS = {"955717e8-8726e21a.th": "8726e21a", "htdemucs.yaml": None}
# htdemucs_6s: its guitar and piano outputs split the instrumental further
HTDEMUCS_6S = {"5c90dfd2-34c22ccb.th": "34c22ccb"}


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
    ap.add_argument("--hq", action="store_true", help="also fetch the high-quality chain")
    ap.add_argument("--weights", default=os.path.join(ROOT, "build", "weights"), help="where --hq puts the Demucs weights")
    ap.add_argument("--out", default=os.path.join(ROOT, "build", "models"))
    a = ap.parse_args()
    mdx_dir = os.path.join(a.out, "mdx")
    os.makedirs(mdx_dir, exist_ok=True)
    for name, digest in MDX.items():
        fetch(UVR + name, os.path.join(mdx_dir, name), expect=digest)
    if a.hq:
        for name, digest in {**HQ_VOCALS, **KARAOKE}.items():
            fetch(UVR + name, os.path.join(mdx_dir, name), expect=digest)
        os.makedirs(os.path.join(a.out, "demucs"), exist_ok=True)
        for name, digest in DRUMSEP.items():
            fetch(DRUMSEP_URL, os.path.join(a.out, "demucs", name), expect=digest)
        os.makedirs(a.weights, exist_ok=True)
        for name, prefix in {**HTDEMUCS_FT, **HTDEMUCS_QUICK, **HTDEMUCS_6S}.items():
            fetch(DEMUCS + name, os.path.join(a.weights, name), prefix=prefix)
    if a.studio:
        d = os.path.join(a.out, "htdemucs")
        os.makedirs(d, exist_ok=True)
        fetch(DEMUCS + "955717e8-8726e21a.th", os.path.join(d, "955717e8-8726e21a.th"), prefix="8726e21a")
        with open(os.path.join(d, "htdemucs.yaml"), "w") as f:
            f.write("models: ['955717e8']\n")
    print("models ready in", a.out)


if __name__ == "__main__":
    main()
