# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 5. Validación de secuencias compartida por reconocer, enseñar y practicar.
from __future__ import annotations

import numpy as np

from backend.core.errors import ErrorApi
from backend.core.schemas import Secuencia
from backend.lsc import encoder
from backend.lsc.normalizer import SecuenciaInvalida, cuadros_con_manos, normalizar

MIN_CUADROS_CON_MANOS = 8
MENSAJE_CORTA = "La seña es muy corta o no se ven las manos"


def normalizada_valida(secuencia: Secuencia, codigo: str = "secuencia_corta", mensaje: str = MENSAJE_CORTA) -> np.ndarray:
    """Matriz normalizada (32, 164) o ErrorApi 422 si hay menos de 8 cuadros con manos o no hay pose."""
    if cuadros_con_manos(secuencia) < MIN_CUADROS_CON_MANOS:
        raise ErrorApi(codigo, mensaje, 422)
    try:
        return normalizar(secuencia)
    except SecuenciaInvalida as exc:
        raise ErrorApi(codigo, mensaje, 422) from exc


def vector_valido(secuencia: Secuencia) -> np.ndarray:
    return encoder.embed_normalizado(normalizada_valida(secuencia))
