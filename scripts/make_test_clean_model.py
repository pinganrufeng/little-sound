"""A tiny stand-in for the cleaner splitter's model, to test the app without the real one.

Same input, output and attention-over-time pattern as BS-RoFormer SW, but it simply
gives every stem an equal share of the song. Usage: python make_test_clean_model.py OUT.onnx
"""
import sys

import numpy as np
from onnx import TensorProto, helper, numpy_helper, save


def main(out: str) -> None:
    i64 = lambda name, v: numpy_helper.from_array(np.array(v, np.int64), name)
    f32 = lambda name, v: numpy_helper.from_array(np.array(v, np.float32), name)
    share = np.zeros((4100, 6, 1151), np.float32)
    share.reshape(1025, 4, 6, 1151)[:, 0::2] = 1 / 6  # real parts; the imaginary parts stay 0
    nodes = [
        helper.make_node("Slice", ["stft_chunk", "zero", "size", "axis"], ["part"]),
        helper.make_node("Reshape", ["part", "split"], ["split_heads"]),  # bands, heads, width, frames
        helper.make_node("Transpose", ["split_heads"], ["q"], perm=[0, 1, 3, 2]),
        helper.make_node("MatMul", ["q", "split_heads"], ["scores"]),
        helper.make_node("Softmax", ["scores"], ["weights"], axis=-1),
        helper.make_node("MatMul", ["weights", "q"], ["attended"]),
        helper.make_node("ReduceMean", ["attended", "all"], ["mean"], keepdims=0),
        helper.make_node("Mul", ["mean", "nothing"], ["no_change"]),
        helper.make_node("Add", ["share", "no_change"], ["masks"]),
    ]
    graph = helper.make_graph(
        nodes, "clean-test",
        [helper.make_tensor_value_info("stft_chunk", TensorProto.FLOAT, [4100, 1151])],
        [helper.make_tensor_value_info("masks", TensorProto.FLOAT, [4100, 6, 1151])],
        [i64("zero", [0]), i64("size", [2 * 2 * 8]), i64("axis", [0]), i64("split", [2, 2, 8, 1151]),
         i64("all", [0, 1, 2, 3]), f32("nothing", 0.0), numpy_helper.from_array(share, "share")])
    save(helper.make_model(graph, opset_imports=[helper.make_opsetid("", 18)], ir_version=9), out)


if __name__ == "__main__":
    main(sys.argv[1])
