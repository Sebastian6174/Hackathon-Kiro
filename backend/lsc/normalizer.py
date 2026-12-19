# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 2. Único lugar de la normalización de puntos clave; ml/ lo importa para entrenar igual que se infiere.
"""Normalización de secuencias de MediaPipe.

Vector por cuadro (DIM_CUADRO = 164):
    [0:36)    pose 11–22 (hombros, codos, muñecas, dedos), centrada en el punto medio de los hombros
              y escalada por el ancho de hombros.
    [36:99)   mano izquierda relativa a su muñeca, escalada por muñeca → base del dedo medio (punto 9).
    [99:162)  mano derecha, igual.
    [162:164) presencia de mano izquierda y derecha (1 o 0).
"""
from __future__ import annotations

from collections.abc import Sequence
from typing import Protocol

import numpy as np

T_FIJO = 32
INDICES_POSE = tuple(range(11, 23))
HOMBRO_IZQ, HOMBRO_DER = 11, 12
MUNECA_MANO, BASE_MEDIO = 0, 9
PUNTOS_MANO = 21
DIM_POSE = len(INDICES_POSE) * 3
DIM_MANO = PUNTOS_MANO * 3
DIM_CUADRO = DIM_POSE + 2 * DIM_MANO + 2

SL_POSE = slice(0, DIM_POSE)
SL_MANO_IZQ = slice(DIM_POSE, DIM_POSE + DIM_MANO)
SL_MANO_DER = slice(DIM_POSE + DIM_MANO, DIM_POSE + 2 * DIM_MANO)
SL_MANOS = slice(DIM_POSE, DIM_POSE + 2 * DIM_MANO)
SL_PRESENCIA = slice(DIM_POSE + 2 * DIM_MANO, DIM_CUADRO)
# Posición (en el vector de pose) de las muñecas 15 y 16, para el diagnóstico de Practicar.
IDX_MUNECAS_POSE = (INDICES_POSE.index(15), INDICES_POSE.index(16))

_EPS = 1e-6


class PuntoLike(Protocol):
    x: float
    y: float
    z: float


class CuadroLike(Protocol):
    pose: Sequence[PuntoLike] | None
    mano_izquierda: Sequence[PuntoLike] | None
    mano_derecha: Sequence[PuntoLike] | None


class SecuenciaLike(Protocol):
    cuadros: Sequence[CuadroLike]


class SecuenciaInvalida(ValueError):
    """La secuencia no tiene ningún cuadro con pose utilizable."""


def _a_array(puntos: Sequence[PuntoLike]) -> np.ndarray:
    return np.array([[p.x, p.y, p.z] for p in puntos], dtype=np.float32)


def _mano_relativa(mano: np.ndarray) -> np.ndarray | None:
    relativa = mano - mano[MUNECA_MANO]
    escala = float(np.linalg.norm(relativa[BASE_MEDIO]))
    if escala < _EPS:
        return None
    return (relativa / escala).reshape(-1)


def normalizar_mano(mano: Sequence[PuntoLike], espejo: bool = False) -> np.ndarray:
    """Mano sola (63 valores) para deletreo. `espejo` invierte x (mano izquierda → derecha)."""
    arr = _a_array(mano)
    if arr.shape != (PUNTOS_MANO, 3):
        raise ValueError("La mano debe tener 21 puntos")
    if espejo:
        arr[:, 0] = -arr[:, 0]
    vector = _mano_relativa(arr)
    if vector is None:
        raise ValueError("La mano no tiene tamaño medible")
    return vector.astype(np.float32)


def cuadro_a_vector(cuadro: CuadroLike) -> np.ndarray | None:
    """Vector de 164 valores, o None si el cuadro no tiene pose o los hombros coinciden."""
    if cuadro.pose is None:
        return None
    pose = _a_array(cuadro.pose)
    centro = (pose[HOMBRO_IZQ] + pose[HOMBRO_DER]) / 2
    ancho = float(np.linalg.norm(pose[HOMBRO_IZQ] - pose[HOMBRO_DER]))
    if ancho < _EPS:
        return None
    vector = np.zeros(DIM_CUADRO, dtype=np.float32)
    vector[SL_POSE] = ((pose[list(INDICES_POSE)] - centro) / ancho).reshape(-1)
    for i, (mano, rebanada) in enumerate(
        ((cuadro.mano_izquierda, SL_MANO_IZQ), (cuadro.mano_derecha, SL_MANO_DER))
    ):
        if mano is None:
            continue
        relativa = _mano_relativa(_a_array(mano))
        if relativa is not None:
            vector[rebanada] = relativa
            vector[SL_PRESENCIA.start + i] = 1.0
    return vector


def remuestrear(matriz: np.ndarray, posiciones: np.ndarray, t: int) -> np.ndarray:
    """Interpola linealmente cada columna de `matriz` (n, d), medida en `posiciones`, a `t` cuadros."""
    if len(matriz) == 1:
        return np.repeat(matriz, t, axis=0)
    destino = np.linspace(posiciones[0], posiciones[-1], t)
    columnas = [np.interp(destino, posiciones, matriz[:, j]) for j in range(matriz.shape[1])]
    return np.stack(columnas, axis=1).astype(np.float32)


def normalizar(secuencia: SecuenciaLike, t: int = T_FIJO) -> np.ndarray:
    """Matriz (t, 164). Descarta cuadros sin pose e interpola los huecos al remuestrear."""
    vectores: list[np.ndarray] = []
    posiciones: list[int] = []
    for i, cuadro in enumerate(secuencia.cuadros):
        vector = cuadro_a_vector(cuadro)
        if vector is not None:
            vectores.append(vector)
            posiciones.append(i)
    if not vectores:
        raise SecuenciaInvalida("La secuencia no tiene cuadros con pose")
    return remuestrear(np.stack(vectores), np.array(posiciones, dtype=np.float64), t)


def cuadros_con_manos(secuencia: SecuenciaLike) -> int:
    return sum(
        1 for c in secuencia.cuadros if c.mano_izquierda is not None or c.mano_derecha is not None
    )
