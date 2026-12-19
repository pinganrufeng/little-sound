"""Export the htdemucs_ft drums and bass models to ONNX, for the build machine.

    python scripts/export_demucs_onnx.py --weights DIR --out build/models/demucs

DIR holds the htdemucs_ft weights (f7e0c4bc-ba3fe64a.th for drums,
d12395a8-e57c48e6.th for bass), fetched by fetch_models.py --hq. Needs torch,
demucs and onnx; the app itself needs none of them. The STFT and its inverse
stay outside the graph (see engine/littlesound_engine/separators/demucs_onnx.py).
--random exports untrained models with the same shape, to test the export.
"""
import argparse
import os
import sys

import torch
from torch import nn

SEGMENT = 343980
BINS, FRAMES = 2048, 336
MODELS = {"drums": ("f7e0c4bc-ba3fe64a.th", 0), "bass": ("d12395a8-e57c48e6.th", 1)}


class Core(nn.Module):
    """HTDemucs.forward from the spectrogram on, for one source, without the iSTFT."""

    def __init__(self, m, source: int):
        super().__init__()
        self.m = m
        self.source = source

    def forward(self, mix, mag):
        m = self.m
        x = mag
        B, C, Fq, T = x.shape
        mean = x.mean(dim=(1, 2, 3), keepdim=True)
        std = x.std(dim=(1, 2, 3), keepdim=True)
        x = (x - mean) / (1e-5 + std)
        xt = mix
        meant = xt.mean(dim=(1, 2), keepdim=True)
        stdt = xt.std(dim=(1, 2), keepdim=True)
        xt = (xt - meant) / (1e-5 + stdt)

        saved, saved_t, lengths, lengths_t = [], [], [], []
        for idx, encode in enumerate(m.encoder):
            lengths.append(x.shape[-1])
            inject = None
            if idx < len(m.tencoder):
                lengths_t.append(xt.shape[-1])
                tenc = m.tencoder[idx]
                xt = tenc(xt)
                if not tenc.empty:
                    saved_t.append(xt)
                else:
                    inject = xt
            x = encode(x, inject)
            if idx == 0 and m.freq_emb is not None:
                frs = torch.arange(x.shape[-2], device=x.device)
                emb = m.freq_emb(frs).t()[None, :, :, None].expand_as(x)
                x = x + m.freq_emb_scale * emb
            saved.append(x)
        if m.crosstransformer:
            if m.bottom_channels:
                b, c, f, t = x.shape
                x = x.reshape(b, c, f * t)
                x = m.channel_upsampler(x)
                x = x.reshape(b, -1, f, t)
                xt = m.channel_upsampler_t(xt)
            x, xt = m.crosstransformer(x, xt)
            if m.bottom_channels:
                b, c, f, t = x.shape
                x = x.reshape(b, c, f * t)
                x = m.channel_downsampler(x)
                x = x.reshape(b, -1, f, t)
                xt = m.channel_downsampler_t(xt)
        for idx, decode in enumerate(m.decoder):
            skip = saved.pop(-1)
            x, pre = decode(x, skip, lengths.pop(-1))
            offset = m.depth - len(m.tdecoder)
            if idx >= offset:
                tdec = m.tdecoder[idx - offset]
                length_t = lengths_t.pop(-1)
                if tdec.empty:
                    pre = pre[:, :, 0]
                    xt, _ = tdec(pre, None, length_t)
                else:
                    skip = saved_t.pop(-1)
                    xt, _ = tdec(xt, skip, length_t)
        S = len(m.sources)
        x = x.view(B, S, -1, Fq, T)
        x = x * std[:, None] + mean[:, None]
        xt = xt.view(B, S, -1, SEGMENT)
        xt = xt * stdt[:, None] + meant[:, None]
        return x[:, self.source], xt[:, self.source]


def load(weights_dir: str, filename: str, random: bool):
    from demucs.htdemucs import HTDemucs

    if random:
        return HTDemucs(sources=["drums", "bass", "other", "vocals"], segment=7.8).eval()
    from demucs.states import load_model

    pkg = torch.load(os.path.join(weights_dir, filename), map_location="cpu", weights_only=False)
    return load_model(pkg).eval()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", default=None)
    ap.add_argument("--out", required=True)
    ap.add_argument("--random", action="store_true")
    a = ap.parse_args()
    if not a.random and not a.weights:
        sys.exit("--weights is required")
    os.makedirs(a.out, exist_ok=True)
    torch.backends.mha.set_fastpath_enabled(False)  # the fused attention kernel has no ONNX export
    for stem, (filename, source) in MODELS.items():
        m = load(a.weights, filename, a.random)
        assert m.sources[source] == stem, (m.sources, stem)
        assert m.cac and m.nfft == 4096 and m.hop_length == 1024, "unexpected model layout"
        assert int(float(m.segment) * 44100) == SEGMENT, m.segment
        core = Core(m, source).eval()
        mix = torch.zeros(1, 2, SEGMENT)
        mag = torch.zeros(1, 4, BINS, FRAMES)
        dest = os.path.join(a.out, f"htdemucs_ft_{stem}.onnx")
        with torch.no_grad():
            torch.onnx.export(
                core, (mix, mag), dest, input_names=["mix", "spec"], output_names=["spec_out", "wave_out"],
                opset_version=17, dynamo=False,
            )
        print("exported", dest, os.path.getsize(dest) // 1_000_000, "MB")
        check(m, source, dest)


def check(m, source: int, path: str):
    """The exported file plus the app's NumPy STFT must give what Demucs gives."""
    import numpy as np

    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "engine"))
    from littlesound_engine.separators.demucs_onnx import DemucsOnnx

    x = (np.random.default_rng(0).standard_normal((2, SEGMENT)) * 0.1).astype(np.float32)
    with torch.no_grad():
        ref = m(torch.from_numpy(x)[None])[0, source].numpy()
    got = DemucsOnnx(path, "cpu").segment(x, 0, SEGMENT)
    err = float(np.abs(got - ref).max())
    print(f"  check: max difference {err:.2e} (signal peak {float(np.abs(ref).max()):.2f})")
    if err > 1e-3:
        sys.exit(f"{path} does not match Demucs")


if __name__ == "__main__":
    main()
