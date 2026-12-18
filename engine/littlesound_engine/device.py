"""Pick the fastest processor: CUDA or DirectML when present, else the CPU."""
from __future__ import annotations


def onnx_providers(preference: str = "auto") -> list[str]:
    import onnxruntime as ort

    available = ort.get_available_providers()
    if preference == "cpu":
        return ["CPUExecutionProvider"]
    order = ["CUDAExecutionProvider", "DmlExecutionProvider", "CoreMLExecutionProvider"]
    chosen = [p for p in order if p in available]
    return chosen + ["CPUExecutionProvider"]


def describe(preference: str = "auto") -> dict:
    try:
        provs = onnx_providers(preference)
    except Exception:  # onnxruntime missing
        provs = ["CPUExecutionProvider"]
    gpu = provs[0] != "CPUExecutionProvider"
    names = {
        "CUDAExecutionProvider": "NVIDIA GPU (CUDA)",
        "DmlExecutionProvider": "GPU (DirectML)",
        "CoreMLExecutionProvider": "Apple Neural Engine",
        "CPUExecutionProvider": "CPU",
    }
    return {"gpu": gpu, "provider": provs[0], "label": names.get(provs[0], provs[0])}
