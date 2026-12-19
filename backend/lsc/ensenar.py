# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 6. Enseñar una seña: 5 a 10 grabaciones → prototipo. POST /senas lo guarda validado (la validación comunitaria es trabajo futuro).
from __future__ import annotations

import re

import numpy as np

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi
from backend.core.schemas import PATRON_GLOSA, EstadoSena, SenaCreada, SenaNueva
from backend.lsc import encoder, repositorio
from backend.lsc.comun import normalizada_valida

MIN_GRABACIONES = 5


def _prototipo(vectores: list[np.ndarray]) -> np.ndarray:
    promedio = np.mean(np.stack(vectores), axis=0)
    return (promedio / np.linalg.norm(promedio)).astype(np.float32)


def ensenar(
    nueva: SenaNueva, autor_id: str, estado: EstadoSena = "pendiente", origen: str = "comunidad"
) -> SenaCreada:
    if len(nueva.grabaciones) < MIN_GRABACIONES:
        raise ErrorApi("grabaciones_insuficientes", "Se necesitan 5 grabaciones de la seña", 422)
    if not re.fullmatch(PATRON_GLOSA, nueva.glosa):
        raise ErrorApi(
            "glosa_invalida", "La glosa solo puede tener letras, números, guion o guion bajo", 422
        )
    if repositorio.existe_glosa_de_autor(nueva.glosa, autor_id):
        raise ErrorApi("sena_duplicada", "Ya enseñaste esta seña", 409)

    vectores = []
    for n, grabacion in enumerate(nueva.grabaciones, start=1):
        matriz = normalizada_valida(
            grabacion, "grabacion_corta", f"La grabación {n} es muy corta o no se ven las manos"
        )
        vectores.append(encoder.embed_normalizado(matriz))
    prototipo = _prototipo(vectores)

    umbral = obtener_config().umbral_desconocida
    # Cada grabación se compara con el prototipo de las otras cuatro, para que una sola no se esconda en el promedio.
    advertencias = [
        f"La grabación {n} es muy distinta a las demás; puedes repetirla"
        for n, v in enumerate(vectores, start=1)
        if 1.0 - float(np.dot(v, _prototipo(vectores[: n - 1] + vectores[n:]))) > umbral
    ]
    sena = repositorio.crear_sena(
        nueva.glosa, nueva.dominio, autor_id, nueva.grabaciones, vectores, prototipo, estado, origen
    )
    return SenaCreada(**sena.model_dump(), advertencias=advertencias)
