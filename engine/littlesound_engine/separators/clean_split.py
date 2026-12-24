"""The cleaner splitter: an add-on model you download and load yourself.

BS-RoFormer SW separates the whole song into six stems. Nobody has published a licence
for its weights, so 小音 never ships them: you pick the ONNX file in Settings and the
app keeps a converted copy in its own data folder.

The converted copy gives the same output with far less memory (10.4 -> 2.8 GB): the
attention over time runs one frequency band at a time, and ONNX Runtime's reuse planner,
which holds on to big buffers for the whole run, is switched off.
"""
from __future__ import annotations

import gc
import os
import threading
import time
from typing import Callable

import numpy as np

from .base import CancelledError
from .steps import Steps

FILE = "clean-splitter.onnx"
N_FFT, HOP, FRAMES, BINS = 2048, 512, 1151, 1025
BLOCK = (FRAMES - 1) * HOP  # 588 800 samples, 13.35 s
NAMES = ["bass", "drums", "other", "vocals", "guitar", "piano"]  # the model's order
FADE = BLOCK // 10  # blocks overlap by at least this much
MIN_RAM = 6 * 2**30
INPUT, OUTPUT = [BINS * 4, FRAMES], [BINS * 4, len(NAMES), FRAMES]


# ---- loading your model file ---------------------------------------------------

def _dims(v) -> list[int]:
    return [d.dim_value for d in v.type.tensor_type.shape.dim]


def convert(src: str, dest: str) -> None:
    """Check that `src` is the six-stem model, and write the low-memory version to `dest`."""
    import onnx
    from onnx import TensorProto, helper, shape_inference

    wrong = ValueError("This is not the 6-stem BS-RoFormer SW model (ONNX) the cleaner split needs.")
    try:
        model = onnx.load(src, load_external_data=False)
    except Exception:
        raise wrong from None
    g = model.graph
    if len(g.input) != 1 or len(g.output) != 1 or _dims(g.input[0]) != INPUT or _dims(g.output[0]) != OUTPUT:
        raise wrong
    if any(i.data_location == TensorProto.EXTERNAL for i in g.initializer):
        raise ValueError("This model is stored in several files. Pick the version that is one single .onnx file.")

    # shapes from a copy without the weights, so this step stays small
    light = onnx.ModelProto()
    light.ir_version = model.ir_version
    light.opset_import.extend(model.opset_import)
    light.graph.name = g.name
    light.graph.node.extend(g.node)
    light.graph.input.extend(g.input)
    light.graph.output.extend(g.output)
    for i in g.initializer:
        if i.ByteSize() < 4096:
            light.graph.initializer.append(i)
        else:
            light.graph.value_info.append(helper.make_tensor_value_info(i.name, i.data_type, list(i.dims)))
    shapes = {v.name: _dims(v) for v in shape_inference.infer_shapes(light, data_prop=True).graph.value_info}
    del light

    made_by = {o: i for i, n in enumerate(g.node) for o in n.output}
    used_by: dict[str, list[int]] = {}
    for i, n in enumerate(g.node):
        for x in n.input:
            used_by.setdefault(x, []).append(i)
    drop: set[int] = set()
    new = {}
    for i, n in enumerate(g.node):
        shape = shapes.get(n.output[0], []) if n.op_type == "Softmax" else []
        if len(shape) != 4 or shape[2:] != [FRAMES, FRAMES]:
            continue
        # scores = q @ k, softmax, @ v  ->  the same three steps inside a loop over the bands
        a, users = made_by.get(n.input[0]), used_by.get(n.output[0], [])
        if a is None or g.node[a].op_type != "MatMul" or len(used_by[n.input[0]]) != 1 or len(users) != 1:
            continue
        b = users[0]
        if g.node[b].op_type != "MatMul" or g.node[b].input[0] != n.output[0]:
            continue
        q, k = g.node[a].input
        v, heads, tag = g.node[b].input[1], shape[1], n.output[0]
        width = shapes.get(q, [0])[-1]
        if not width:
            continue
        tensor = lambda name, dims: helper.make_tensor_value_info(name, TensorProto.FLOAT, dims)
        body = helper.make_graph(
            [helper.make_node("MatMul", ["q", "k"], ["w"]),
             helper.make_node("Softmax", ["w"], ["p"], axis=-1),
             helper.make_node("MatMul", ["p", "v"], ["o"])],
            f"band_{tag}",
            [tensor("q", [heads, FRAMES, width]), tensor("k", [heads, width, FRAMES]), tensor("v", [heads, FRAMES, width])],
            [tensor("o", [heads, FRAMES, width])])
        new[b] = helper.make_node("Scan", [q, k, v], [g.node[b].output[0]], body=body, num_scan_inputs=3)
        drop |= {a, i, b}
    if not new:
        raise wrong
    nodes = [new.get(i, n) for i, n in enumerate(g.node) if i in new or i not in drop]
    del g.node[:]
    g.node.extend(nodes)
    onnx.save(model, dest)


def open_session(path: str):
    import onnxruntime as ort

    o = ort.SessionOptions()
    o.enable_mem_reuse = False  # see the note at the top
    o.enable_mem_pattern = False
    return ort.InferenceSession(path, o, providers=["CPUExecutionProvider"])


class CleanModel:
    """Your model file: loading it (in the background) and where it is kept."""

    def __init__(self, root: str):
        self.path = os.path.join(root, "addons", FILE)
        self.busy = False
        self.error: str | None = None
        self._lock = threading.Lock()

    def status(self) -> dict:
        state = "loading" if self.busy else "ready" if os.path.exists(self.path) else "none"
        return {"state": state, "error": self.error, "size": os.path.getsize(self.path) if state == "ready" else 0}

    def install(self, src: str) -> dict:
        import shutil

        from ..device import total_ram_bytes

        if not os.path.isfile(src):
            raise ValueError("File not found.")
        if (total_ram_bytes() or 8 * 2**30) < MIN_RAM:
            raise ValueError("The cleaner splitter needs a computer with 8 GB of memory.")
        with self._lock:
            if self.busy:
                raise ValueError("The model is already being loaded.")
            os.makedirs(os.path.dirname(self.path), exist_ok=True)
            if shutil.disk_usage(os.path.dirname(self.path)).free < os.path.getsize(src) + 200 * 2**20:
                raise ValueError("Not enough free disk space for the model.")
            self.busy, self.error = True, None
        threading.Thread(target=self._install, args=(src,), daemon=True).start()
        return self.status()

    def _install(self, src: str) -> None:
        tmp = self.path + ".tmp"
        try:
            convert(src, tmp)
            gc.collect()
            open_session(tmp)  # it must really load on this computer
            gc.collect()
            os.replace(tmp, self.path)
        except Exception as e:
            print("clean splitter not loaded:", repr(e), flush=True)
            self.error = str(e) or type(e).__name__
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)
            self.busy = False

    def remove(self) -> None:
        if self.busy:
            raise ValueError("The model is still being loaded.")
        self.error = None
        if os.path.exists(self.path):
            os.remove(self.path)


# ---- splitting -------------------------------------------------------------------

_WINDOW = (0.5 - 0.5 * np.cos(2 * np.pi * np.arange(N_FFT) / N_FFT)).astype(np.float32)


def _overlap_add(frames: np.ndarray) -> np.ndarray:
    """[..., FRAMES, N_FFT] -> [..., BLOCK + N_FFT]"""
    out = np.zeros(frames.shape[:-2] + (BLOCK + N_FFT,), np.float32)
    every = N_FFT // HOP
    for r in range(every):  # every 4th frame: these don't overlap each other
        part = frames[..., r::every, :]
        flat = part.reshape(part.shape[:-2] + (-1,))
        out[..., r * HOP: r * HOP + flat.shape[-1]] += flat
    return out


_NORM = np.maximum(_overlap_add(np.broadcast_to(_WINDOW**2, (FRAMES, N_FFT))), 1e-8)


def block_starts(n: int) -> list[int]:
    """Blocks spread evenly over the song, overlapping by at least FADE."""
    if n <= BLOCK:
        return [0]
    k = int(np.ceil((n - FADE) / (BLOCK - FADE)))
    return [round(i * (n - BLOCK) / (k - 1)) for i in range(k)]


class CleanSplitter:
    name = "clean"

    def __init__(self, path: str):
        self.path = path

    def _block(self, session, run_options, x: np.ndarray) -> np.ndarray:
        """[2, BLOCK] -> [stems, 2, BLOCK]"""
        p = np.pad(x, ((0, 0), (N_FFT // 2, N_FFT // 2)), mode="reflect")
        idx = np.arange(FRAMES)[:, None] * HOP + np.arange(N_FFT)[None]
        z = np.fft.rfft(p[:, idx] * _WINDOW, axis=-1).astype(np.complex64).transpose(0, 2, 1)  # 2, BINS, FRAMES
        rows = np.stack([z[0].real, z[0].imag, z[1].real, z[1].imag], 1).reshape(INPUT)
        m = session.run(None, {session.get_inputs()[0].name: rows}, run_options)[0].reshape(BINS, 4, len(NAMES), FRAMES)
        out = np.empty((len(NAMES), 2, BLOCK), np.float32)
        for s in range(len(NAMES)):
            for c in range(2):
                y = (m[:, 2 * c, s] + 1j * m[:, 2 * c + 1, s]) * z[c]
                y[0] = 0
                f = np.fft.irfft(y.T, n=N_FFT, axis=-1).astype(np.float32) * _WINDOW
                out[s, c] = (_overlap_add(f) / _NORM)[N_FFT // 2: N_FFT // 2 + BLOCK]
        return out

    def separate(self, mix: np.ndarray, steps: Steps, on_progress: Callable[[float], None] = lambda f: None,
                 is_cancelled: Callable[[], bool] = lambda: False) -> dict[str, np.ndarray]:
        """The six stems, as arrays kept in a file next to the steps (six stems of a long song
        don't fit in memory next to the model). Blocks that `steps` already has are not run again."""
        import onnxruntime as ort

        n = mix.shape[1]
        starts = block_starts(n)
        names = [f"block-{off}" for off in starts]
        opts = ort.RunOptions()
        done, began, each = 0, 0.0, 0.0  # blocks finished, start of this one, seconds per block
        finished = threading.Event()

        def watch():
            # a block takes a while: stop in the middle of it on cancel, and keep the bar moving
            while not finished.wait(0.3):
                if is_cancelled():
                    opts.terminate = True
                elif each:
                    on_progress((done + min(0.95, (time.time() - began) / each)) / len(starts))

        done = sum(steps.has(x) for x in names)
        if done:
            on_progress(done / len(starts))
        if done < len(starts):
            session = open_session(self.path)
            began = time.time()
            threading.Thread(target=watch, daemon=True).start()
            try:
                for off, name in zip(starts, names):
                    if is_cancelled():
                        raise CancelledError()
                    if steps.has(name):
                        continue
                    piece = mix[:, off: off + BLOCK]
                    piece = np.pad(piece, ((0, 0), (0, BLOCK - piece.shape[1])))
                    began = time.time()
                    steps.run(name, lambda: self._block(session, opts, piece))
                    each = time.time() - began
                    done, began = done + 1, time.time()
                    on_progress(done / len(starts))
            except Exception:
                if is_cancelled():
                    raise CancelledError() from None
                raise
            finally:
                finished.set()
                del session
                gc.collect()
        # put the blocks together; each one's file goes as it is used, to save space
        acc = np.lib.format.open_memmap(os.path.join(steps.dir, "stems.tmp"), mode="w+", dtype=np.float32, shape=(len(NAMES), 2, n))
        for i, (off, name) in enumerate(zip(starts, names)):
            if is_cancelled():
                raise CancelledError()
            y = np.load(steps.path(name))
            size = min(BLOCK, n - off)
            if i:  # cross-fade into the block before
                k = starts[i - 1] + BLOCK - off
                y[:, :, :k] *= np.linspace(0, 1, k, dtype=np.float32)
            if i < len(starts) - 1:
                k = off + BLOCK - starts[i + 1]
                y[:, :, BLOCK - k:] *= np.linspace(1, 0, k, dtype=np.float32)
            acc[:, :, off: off + size] += y[:, :, :size]
            os.remove(steps.path(name))
        return {name: acc[i] for i, name in enumerate(NAMES)}
