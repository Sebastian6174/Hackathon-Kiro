# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 3. embed(secuencia) -> 128 números con norma 1. Lo usa el playground; la firma no cambia.
"""Codificador de señas.

- Plan B (`planb-v1`): promedio de 3 tramos de la secuencia normalizada (492) proyectado a 128 con una
  matriz gaussiana fija (semilla 42).
- GRU NumPy (`gru-<sha8>`): inferencia exacta de `CodificadorGRU` desde `.npz` en NumPy puro (~2 MB RAM,
  sin importar PyTorch en tiempo de ejecución).
- GRU PyTorch (`gru-<sha8>`): respaldo opcional si solo existe un archivo `.pt` sin su `.npz` y PyTorch
  está instalado en el entorno de desarrollo.

Usa `version_codificador()` para leer la versión vigente: cambia si `cargar_codificador()` carga la GRU.
"""
from __future__ import annotations

import hashlib
import logging
import os
import tempfile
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


def _sigmoide(x: np.ndarray) -> np.ndarray:
    x_clip = np.clip(x, -60.0, 60.0)
    return 1.0 / (1.0 + np.exp(-x_clip))


def _paso_gru_unidireccional(
    x: np.ndarray,
    w_ih_t: np.ndarray,
    w_hh_t: np.ndarray,
    b_ih: np.ndarray,
    b_hh: np.ndarray,
    inverso: bool,
) -> np.ndarray:
    """Ejecuta una capa GRU compatible bit-a-bit con `torch.nn.GRU` en NumPy puro."""
    t_pasos = x.shape[0]
    h_dim = w_hh_t.shape[0]
    salida = np.empty((t_pasos, h_dim), dtype=np.float32)
    h = np.zeros((h_dim,), dtype=np.float32)
    # Proyección de entrada vectorizada para todos los pasos temporales en una sola multiplicación BLAS.
    x_proj = x @ w_ih_t + b_ih
    indices = range(t_pasos - 1, -1, -1) if inverso else range(t_pasos)
    for t in indices:
        gi = x_proj[t]
        gh = h @ w_hh_t + b_hh
        i_r, i_z, i_n = gi[:h_dim], gi[h_dim : 2 * h_dim], gi[2 * h_dim :]
        h_r, h_z, h_n = gh[:h_dim], gh[h_dim : 2 * h_dim], gh[2 * h_dim :]
        r = _sigmoide(i_r + h_r)
        z = _sigmoide(i_z + h_z)
        n = np.tanh(i_n + r * h_n)
        h = (1.0 - z) * n + z * h
        salida[t] = h
    return salida


def _validar_ruta_modelo(ruta: Path, extensiones: tuple[str, ...]) -> Path:
    """Valida canónicamente la ruta de un archivo de modelo antes de leerlo del disco."""
    texto = os.fspath(ruta)
    if not texto or "\x00" in texto:
        raise ValueError("Ruta de modelo inválida")
    resuelta = Path(os.path.realpath(texto))
    if resuelta.suffix.lower() not in extensiones:
        raise ValueError(f"Extensión de modelo no permitida: {resuelta.suffix}")

    raiz_repo = Path(os.path.realpath(os.fspath(Path(__file__).resolve().parents[2])))
    dir_config = Path(os.path.realpath(os.fspath(obtener_config().encoder_path.resolve().parent)))
    raices_permitidas = (
        raiz_repo,
        dir_config,
        Path(os.path.realpath(os.getcwd())),
        Path(os.path.realpath(tempfile.gettempdir())),
    )
    if not any(resuelta.is_relative_to(raiz) for raiz in raices_permitidas):
        raise ValueError("Ruta de modelo fuera de directorios permitidos")
    return resuelta


def _cargar_gru_numpy(ruta_npz: Path) -> tuple[Callable[[np.ndarray], np.ndarray], str]:
    """Carga los pesos de `CodificadorGRU` en NumPy puro sin importar PyTorch (ahorra ~166 MB de RAM)."""
    ruta_segura = _validar_ruta_modelo(ruta_npz, (".npz",))
    with np.load(ruta_segura, allow_pickle=False) as datos:
        capas: list[dict[str, np.ndarray]] = []
        capa = 0
        while f"gru.weight_ih_l{capa}" in datos:
            capas.append(
                {
                    "w_ih_f": np.ascontiguousarray(datos[f"gru.weight_ih_l{capa}"].astype(np.float32).T),
                    "w_hh_f": np.ascontiguousarray(datos[f"gru.weight_hh_l{capa}"].astype(np.float32).T),
                    "b_ih_f": datos[f"gru.bias_ih_l{capa}"].astype(np.float32),
                    "b_hh_f": datos[f"gru.bias_hh_l{capa}"].astype(np.float32),
                    "w_ih_b": np.ascontiguousarray(datos[f"gru.weight_ih_l{capa}_reverse"].astype(np.float32).T),
                    "w_hh_b": np.ascontiguousarray(datos[f"gru.weight_hh_l{capa}_reverse"].astype(np.float32).T),
                    "b_ih_b": datos[f"gru.bias_ih_l{capa}_reverse"].astype(np.float32),
                    "b_hh_b": datos[f"gru.bias_hh_l{capa}_reverse"].astype(np.float32),
                }
            )
            capa += 1
        if not capas:
            raise ValueError("El archivo NPZ del codificador no contiene capas GRU válidas")
        proy_w_t = np.ascontiguousarray(datos["proyeccion.weight"].astype(np.float32).T)
        proy_b = datos["proyeccion.bias"].astype(np.float32)
        if "__version__" in datos:
            version = str(datos["__version__"].item())
        else:
            version = f"gru-{hashlib.sha256(ruta_segura.read_bytes()).hexdigest()[:8]}"

    def inferir(normalizada: np.ndarray) -> np.ndarray:
        h = np.asarray(normalizada, dtype=np.float32)
        for p in capas:
            fwd = _paso_gru_unidireccional(h, p["w_ih_f"], p["w_hh_f"], p["b_ih_f"], p["b_hh_f"], inverso=False)
            bwd = _paso_gru_unidireccional(h, p["w_ih_b"], p["w_hh_b"], p["b_ih_b"], p["b_hh_b"], inverso=True)
            h = np.concatenate((fwd, bwd), axis=1)
        media = h.mean(axis=0)
        return _unitario(media @ proy_w_t + proy_b)

    return inferir, version


def _cargar_gru(ruta: Path) -> tuple[Callable[[np.ndarray], np.ndarray], str]:
    import torch  # solo respaldo si no existe `.npz`

    from ml.modelo import CodificadorGRU

    ruta_segura = _validar_ruta_modelo(ruta, (".pt", ".pth"))
    # Para inferencia de una sola secuencia (1, 32, 164), 1 hilo evita sobrecarga de sincronización OpenMP en Windows.
    torch.set_num_threads(1)
    red = CodificadorGRU()
    red.load_state_dict(torch.load(ruta_segura, map_location="cpu", weights_only=True))
    red.eval()

    def inferir(normalizada: np.ndarray) -> np.ndarray:
        with torch.inference_mode():
            salida = red(torch.from_numpy(normalizada).unsqueeze(0))
        return _unitario(salida[0].numpy())

    sha = hashlib.sha256(ruta_segura.read_bytes()).hexdigest()[:8]
    return inferir, f"gru-{sha}"


def cargar_codificador(ruta: Path | None = None) -> str:
    """Carga la GRU (priorizando NumPy `.npz` sin PyTorch) si existe; si no, deja el plan B. Idempotente."""
    global _modelo, _cargado, VERSION_CODIFICADOR
    with _candado:
        ruta = ruta or obtener_config().encoder_path
        _modelo, VERSION_CODIFICADOR = None, VERSION_PLAN_B
        candidato_npz = ruta if ruta.suffix.lower() == ".npz" else ruta.with_suffix(".npz")
        if candidato_npz.is_file():
            try:
                _modelo, VERSION_CODIFICADOR = _cargar_gru_numpy(candidato_npz)
                log.info("Codificador GRU (NumPy ligero) cargado: %s", VERSION_CODIFICADOR)
            except Exception as exc:  # noqa: BLE001
                log.warning("No se pudo cargar el codificador NPZ (%s); intentando respaldo", type(exc).__name__)
        if _modelo is None and ruta.is_file() and ruta.suffix.lower() != ".npz":
            try:
                _modelo, VERSION_CODIFICADOR = _cargar_gru(ruta)
                log.info("Codificador GRU (PyTorch) cargado: %s", VERSION_CODIFICADOR)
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
