"""Export Demucs models to ONNX, for the build machine.

    python scripts/export_demucs_onnx.py --weights DIR --out build/models/demucs

DIR holds the htdemucs_ft weights (f7e0c4bc-ba3fe64a.th for drums,
d12395a8-e57c48e6.th for bass, 92cfc3b6-ef3bcb9c.th for other) and the
htdemucs weights (955717e8-8726e21a.th, all three at once for the quick split) and the
htdemucs_6s weights (5c90dfd2-34c22ccb.th, used for its guitar and piano
outputs: "split the instrumental"), fetched by fetch_models.py --hq. Needs torch,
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
# output file -> (weights, sources it returns)
MODELS = {
    "htdemucs_ft_drums": ("f7e0c4bc-ba3fe64a.th", ["drums"]),
    "htdemucs_ft_bass": ("d12395a8-e57c48e6.th", ["bass"]),
    "htdemucs_ft_other": ("92cfc3b6-ef3bcb9c.th", ["other"]),
    # the quick split: one model for all three instead of one each
    "htdemucs_quick": ("955717e8-8726e21a.th", ["drums", "bass", "other"]),
    # one pass gives both; the app takes "the rest" as instrumental - guitar - piano
    "htdemucs_6s_gp": ("5c90dfd2-34c22ccb.th", ["guitar", "piano"]),
}
SIX = ["drums", "bass", "other", "vocals", "guitar", "piano"]


class ChunkedMHA(nn.MultiheadAttention):
    """Same maths as nn.MultiheadAttention (batch_first), one head at a time.

    Exported as one big batch, the attention matrices of the 2688-token frequency
    branch take 220 MB each and several are alive at once, which a 4 GB PC can't
    spare. Head by head, each is 27 MB and is freed before the next.
    """

    def forward(self, query, key, value, key_padding_mask=None, need_weights=False, attn_mask=None, average_attn_weights=True, is_causal=False):
        assert attn_mask is None and key_padding_mask is None and self.batch_first and self._qkv_same_embed_dim
        E, h = self.embed_dim, self.num_heads
        d = E // h
        W, b = self.in_proj_weight, self.in_proj_bias
        q = torch.nn.functional.linear(query, W[:E], b[:E])
        k = torch.nn.functional.linear(key, W[E : 2 * E], b[E : 2 * E])
        v = torch.nn.functional.linear(value, W[2 * E :], b[2 * E :])
        scale = d**-0.5
        outs = []
        for i in range(h):
            qi, ki, vi = q[..., i * d : (i + 1) * d], k[..., i * d : (i + 1) * d], v[..., i * d : (i + 1) * d]
            a = torch.softmax(torch.matmul(qi * scale, ki.transpose(-1, -2)), dim=-1)
            outs.append(torch.matmul(a, vi))
        return self.out_proj(torch.cat(outs, dim=-1)), None


def chunk_attention(model: nn.Module) -> int:
    n = 0
    for mod in model.modules():
        if type(mod) is nn.MultiheadAttention:
            mod.__class__ = ChunkedMHA
            n += 1
    return n


class Core(nn.Module):
    """HTDemucs.forward from the spectrogram on, for some sources, without the iSTFT.

    One source: outputs [1, 4, F, T] and [1, 2, L]. Several: [1, k, 4, F, T] and [1, k, 2, L].
    """

    def __init__(self, m, sources: list[int]):
        super().__init__()
        self.m = m
        self.sources = sources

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
        if len(self.sources) == 1:
            return x[:, self.sources[0]], xt[:, self.sources[0]]
        idx = torch.tensor(self.sources)
        return x[:, idx], xt[:, idx]


def load(weights_dir: str, filename: str, random: bool, six: bool = False):
    from demucs.htdemucs import HTDemucs

    if random:
        sources = SIX if six else ["drums", "bass", "other", "vocals"]
        return HTDemucs(sources=sources, segment=7.8, bottom_channels=512).eval()
    from demucs.states import load_model

    pkg = torch.load(os.path.join(weights_dir, filename), map_location="cpu", weights_only=False)
    return load_model(pkg).eval()


def halve(model) -> tuple[int, int]:
    """Meta published these weights as 16-bit floats, so storing them that way loses nothing
    and halves the file. Each is turned back into a 32-bit one as the model loads. Only
    numbers that come back exactly the same are touched. Returns (stored as 16-bit, all) bytes."""
    import numpy as np
    from onnx import TensorProto, helper, numpy_helper

    small = total = 0
    casts = []
    for t in model.graph.initializer:
        if t.data_type != TensorProto.FLOAT:
            continue
        x = numpy_helper.to_array(t)
        total += x.nbytes
        with np.errstate(over="ignore"):
            half = x.astype(np.float16)
        if x.nbytes < 1024 or not np.array_equal(half.astype(np.float32), x):
            continue
        name = t.name
        t.CopyFrom(numpy_helper.from_array(half, name + "_half"))
        casts.append(helper.make_node("Cast", [name + "_half"], [name], to=TensorProto.FLOAT))
        small += x.nbytes
    nodes = casts + list(model.graph.node)
    del model.graph.node[:]
    model.graph.node.extend(nodes)
    return small, total


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--weights", default=None)
    ap.add_argument("--out", required=True)
    ap.add_argument("--random", action="store_true")
    ap.add_argument("--only", default=None, help="comma-separated output names, e.g. htdemucs_6s_gp")
    a = ap.parse_args()
    if not a.random and not a.weights:
        sys.exit("--weights is required")
    os.makedirs(a.out, exist_ok=True)
    torch.backends.mha.set_fastpath_enabled(False)  # the fused attention kernel has no ONNX export
    only = set(a.only.split(",")) if a.only else None
    for out_name, (filename, wanted) in MODELS.items():
        if only and out_name not in only:
            continue
        if a.weights and not a.random and not os.path.exists(os.path.join(a.weights, filename)):
            sys.exit(f"missing weights {filename}")
        m = load(a.weights, filename, a.random, six="6s" in out_name)
        sources = [m.sources.index(w) for w in wanted]
        assert m.cac and m.nfft == 4096 and m.hop_length == 1024, "unexpected model layout"
        assert int(float(m.segment) * 44100) == SEGMENT, m.segment
        print(f"{out_name}: attention layers done head by head: {chunk_attention(m)}")
        core = Core(m, sources).eval()
        mix = torch.zeros(1, 2, SEGMENT)
        mag = torch.zeros(1, 4, BINS, FRAMES)
        dest = os.path.join(a.out, f"{out_name}.onnx")
        with torch.no_grad():
            torch.onnx.export(
                core, (mix, mag), dest, input_names=["mix", "spec"], output_names=["spec_out", "wave_out"],
                opset_version=17, dynamo=False,
            )
        # weights in a side file, which ONNX Runtime maps instead of copying
        import onnx

        model = onnx.load(dest)
        small, total = halve(model)
        print(f"  stored as 16-bit: {small / 1e6:.0f} of {total / 1e6:.0f} MB")
        data = os.path.basename(dest) + ".data"
        if os.path.exists(os.path.join(a.out, data)):
            os.remove(os.path.join(a.out, data))
        onnx.save_model(model, dest, save_as_external_data=True, all_tensors_to_one_file=True, location=data, size_threshold=1024)
        del model
        print("exported", dest, (os.path.getsize(dest) + os.path.getsize(os.path.join(a.out, data))) // 1_000_000, "MB")
        check(m, sources, dest)


def check(m, sources: list[int], path: str):
    """The exported file plus the app's NumPy STFT must give what Demucs gives."""
    import numpy as np

    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "engine"))
    from littlesound_engine.separators.demucs_onnx import DemucsOnnx

    x = (np.random.default_rng(0).standard_normal((2, SEGMENT)) * 0.1).astype(np.float32)
    for mod in m.modules():  # compare against Demucs' own attention, not the head-by-head copy
        if type(mod) is ChunkedMHA:
            mod.__class__ = nn.MultiheadAttention
    with torch.no_grad():
        ref = m(torch.from_numpy(x)[None])[0, sources].numpy()
    got = DemucsOnnx(path, "cpu").segment_all(x, 0, SEGMENT)
    err = float(np.abs(got - ref).max())
    print(f"  check: max difference {err:.2e} (signal peak {float(np.abs(ref).max()):.2f})")
    if err > 1e-3:
        sys.exit(f"{path} does not match Demucs")


if __name__ == "__main__":
    main()
