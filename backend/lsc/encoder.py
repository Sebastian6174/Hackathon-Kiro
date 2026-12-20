# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 3. embed(secuencia) -> 128 números con norma 1. Lo usa el playground; la firma no cambia.
"""Codificador de señas.

- Plan B (`planb-v1`): promedio de 3 tramos de la secuencia normalizada (492) proyectado a 128 con una
  matriz gaussiana fija (semilla 42).
- GRU (`gru-<sha8>`): si existe ENCODER_PATH y PyTorch está instalado, se carga `ml/modelo.CodificadorGRU`.

Usa `version_codificador()` para leer la versión vigente: cambia si `cargar_codificador()` carga la GRU.
"""
from __future__ import annotations

import hashlib
import logging
import threading
from collections.abc import Callable
from pathlib import Path

import numpy as np

from backend.core.config import obtener_config
from backend.lsc.normalizer import DIM_CUADRO, T_FIJO, SecuenciaLike, normalizar

log = logging.getLogger(__name__)

DIMENSION = 128
VERSION_PLAN_B = "planb-v1"
TRAMOS = 3

_proyeccion = np.random.default_rng(42).standard_normal((TRAMOS * DIM_CUADRO, DIMENSION)).astype(np.float32)
_proyeccion /= np.sqrt(DIMENSION)

VERSION_CODIFICADOR: str = VERSION_PLAN_B
_modelo: Callable[[np.ndarray], np.ndarray] | None = None
_cargado = False
_candado = threading.Lock()


def _unitario(vector: np.ndarray) -> np.ndarray:
    norma = float(np.linalg.norm(vector))
    if norma < 1e-12:
        raise ValueError("No se pudo calcular el vector de la seña")
    return (vector / norma).astype(np.float32)


def embed_plan_b(normalizada: np.ndarray) -> np.ndarray:
    tramos = np.array_split(normalizada, TRAMOS, axis=0)
    resumen = np.concatenate([tramo.mean(axis=0) for tramo in tramos])
    return _unitario(resumen @ _proyeccion)


def _cargar_gru(ruta: Path) -> tuple[Callable[[np.ndarray], np.ndarray], str]:
    import torch  # solo si hay modelo entrenado

    from ml.modelo import CodificadorGRU

    # Para inferencia de una sola secuencia (1, 32, 164), 1 hilo evita sobrecarga de sincronización OpenMP en Windows.
    torch.set_num_threads(1)
    red = CodificadorGRU()
    red.load_state_dict(torch.load(ruta, map_location="cpu", weights_only=True))
    red.eval()

    def inferir(normalizada: np.ndarray) -> np.ndarray:
        with torch.inference_mode():
            salida = red(torch.from_numpy(normalizada).unsqueeze(0))
        return _unitario(salida[0].numpy())

    sha = hashlib.sha256(ruta.read_bytes()).hexdigest()[:8]
    return inferir, f"gru-{sha}"


def cargar_codificador(ruta: Path | None = None) -> str:
    """Carga la GRU si existe; si no, deja el plan B. Devuelve la versión vigente. Idempotente."""
    global _modelo, _cargado, VERSION_CODIFICADOR
    with _candado:
        ruta = ruta or obtener_config().encoder_path
        _modelo, VERSION_CODIFICADOR = None, VERSION_PLAN_B
        if ruta.is_file():
            try:
                _modelo, VERSION_CODIFICADOR = _cargar_gru(ruta)
                log.info("Codificador GRU cargado: %s", VERSION_CODIFICADOR)
            except Exception as exc:  # noqa: BLE001 - sin torch o archivo incompatible → plan B
                log.warning("No se pudo cargar el codificador (%s); se usa el plan B", type(exc).__name__)
        _cargado = True
        return VERSION_CODIFICADOR


def version_codificador() -> str:
    if not _cargado:
        cargar_codificador()
    return VERSION_CODIFICADOR


def embed_normalizado(normalizada: np.ndarray) -> np.ndarray:
    """Vector unitario de 128 a partir de una matriz (T_FIJO, 164) ya normalizada."""
    if normalizada.shape != (T_FIJO, DIM_CUADRO):
        raise ValueError(f"Se esperaba una matriz ({T_FIJO}, {DIM_CUADRO})")
    if not _cargado:
        cargar_codificador()
    return _modelo(normalizada) if _modelo is not None else embed_plan_b(normalizada)


def embed(secuencia: SecuenciaLike) -> list[float]:
    """128 floats con norma L2 = 1. Lanza `SecuenciaInvalida` si no hay cuadros con pose."""
    return embed_normalizado(normalizar(secuencia)).tolist()
