"""Pick the processor for the AI models.

auto: an NVIDIA GPU (CUDA) when there is one, otherwise the CPU. DirectML is not
      used automatically: on built-in Intel/AMD graphics it was many times slower
      than the CPU in testing, and it ran out of memory on 4 GB machines.
gpu:  any GPU, including DirectML (the user asked for it).
cpu:  CPU only.
"""
from __future__ import annotations


def onnx_providers(preference: str = "auto") -> list[str]:
    import onnxruntime as ort

    available = ort.get_available_providers()
    if preference == "cpu":
        return ["CPUExecutionProvider"]
    if preference == "auto":
        order = ["CUDAExecutionProvider"]
    else:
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
    ram = total_ram_bytes()
    return {"gpu": gpu, "provider": provs[0], "label": names.get(provs[0], provs[0]),
            "ram_gb": None if ram is None else round(ram / 2**30, 1)}


def total_ram_bytes() -> int | None:
    """Physical memory, without extra packages."""
    import sys

    try:
        if sys.platform == "win32":
            import ctypes

            class MS(ctypes.Structure):
                _fields_ = [("dwLength", ctypes.c_ulong), ("dwMemoryLoad", ctypes.c_ulong),
                            ("ullTotalPhys", ctypes.c_ulonglong), ("ullAvailPhys", ctypes.c_ulonglong),
                            ("ullTotalPageFile", ctypes.c_ulonglong), ("ullAvailPageFile", ctypes.c_ulonglong),
                            ("ullTotalVirtual", ctypes.c_ulonglong), ("ullAvailVirtual", ctypes.c_ulonglong),
                            ("ullAvailExtendedVirtual", ctypes.c_ulonglong)]

            m = MS()
            m.dwLength = ctypes.sizeof(MS)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
            return int(m.ullTotalPhys)
        import os

        return os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
    except Exception:
        return None
