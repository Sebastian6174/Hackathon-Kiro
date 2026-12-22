"""Utilidades ligeras de gestión y recorte de memoria del proceso backend en Windows."""
from __future__ import annotations

import ctypes
import gc
import sys


def recortar_memoria_proceso() -> bool:
    """Ejecuta recolección de basura y devuelve páginas inactivas al sistema operativo (Windows)."""
    gc.collect()
    if sys.platform != "win32":
        return False
    try:
        kernel32 = ctypes.windll.kernel32
        handle = kernel32.GetCurrentProcess()
        # (-1, -1) solicita a Windows recortar el working set actual sin limitar el crecimiento futuro.
        return bool(kernel32.SetProcessWorkingSetSize(handle, ctypes.c_size_t(-1), ctypes.c_size_t(-1)))
    except Exception:  # noqa: BLE001
        return False
