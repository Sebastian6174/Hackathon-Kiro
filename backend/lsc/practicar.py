# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 10. Puntaje 0–100 del intento de un oyente y la parte que más difiere.
from __future__ import annotations

import numpy as np

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi
from backend.core.schemas import (
    ParteSena,
    PartesPractica,
    PeticionPractica,
    ResultadoPractica,
)
from backend.lsc import encoder, repositorio
from backend.lsc.comun import normalizada_valida
from backend.lsc.normalizer import IDX_MUNECAS_POSE, SL_MANOS, normalizar

PUNTAJE_SIN_CONSEJO = 85
# Piso de la variación entre grabaciones, para que grabaciones casi idénticas no vuelvan todo "distinto".
PISO: dict[ParteSena, float] = {"forma_mano": 0.1, "movimiento": 0.05, "posicion": 0.05}
MENSAJES: dict[ParteSena | None, str] = {
    "forma_mano": "Revisa la forma de la mano",
    "movimiento": "Revisa el movimiento",
    "posicion": "Revisa dónde pones la mano respecto al cuerpo",
    None: "Muy bien, tu seña se parece mucho",
}
_COLUMNAS_MUNECAS = [c for i in IDX_MUNECAS_POSE for c in range(i * 3, i * 3 + 3)]


def _partes(m: np.ndarray) -> dict[ParteSena, np.ndarray]:
    """forma: manos relativas a la muñeca; posicion: lugar medio de las muñecas respecto al torso;
    movimiento: trayectoria de las muñecas respecto a ese lugar medio (separa "dónde" de "cómo se mueve")."""
    munecas = m[:, _COLUMNAS_MUNECAS]
    centro = munecas.mean(axis=0, keepdims=True)
    return {"forma_mano": m[:, SL_MANOS], "movimiento": munecas - centro, "posicion": centro}


def _distancia(a: np.ndarray, b: np.ndarray) -> float:
    return float(np.linalg.norm(a - b, axis=1).mean())


def _variacion(grabaciones: list[dict[ParteSena, np.ndarray]], parte: ParteSena) -> float:
    pares = [
        _distancia(grabaciones[i][parte], grabaciones[j][parte])
        for i in range(len(grabaciones))
        for j in range(i + 1, len(grabaciones))
    ]
    return max(float(np.mean(pares)) if pares else 0.0, PISO[parte])


def _subpuntaje(razon: float) -> int:
    return round(100 * min(max(1 - (razon - 1) / 3, 0.0), 1.0))


def practicar(peticion: PeticionPractica) -> ResultadoPractica:
    sena = repositorio.obtener_sena(str(peticion.sena_id))
    if sena is None or sena.estado != "validada":
        raise ErrorApi("sena_no_encontrada", "No encontramos esa seña", 404)
    intento = normalizada_valida(peticion.intento)
    referencias = [normalizar(g) for g in repositorio.grabaciones_crudas(str(peticion.sena_id))]
    if not referencias:
        raise ErrorApi("sena_no_encontrada", "No encontramos esa seña", 404)

    # Puntaje global con el codificador vigente (el prototipo se recalcula desde los crudos).
    vectores = np.stack([encoder.embed_normalizado(r) for r in referencias])
    prototipo = vectores.mean(axis=0)
    prototipo /= np.linalg.norm(prototipo)
    distancia = 1.0 - float(np.dot(encoder.embed_normalizado(intento), prototipo))
    umbral = obtener_config().umbral_desconocida
    puntaje = round(100 * min(max(1 - distancia / (2 * umbral), 0.0), 1.0))

    # Diagnóstico por parte contra la grabación más parecida.
    cercana = min(referencias, key=lambda r: float(np.linalg.norm(r - intento)))
    partes_ref = [_partes(r) for r in referencias]
    partes_cercana, partes_intento = _partes(cercana), _partes(intento)
    razones: dict[ParteSena, float] = {
        parte: _distancia(partes_intento[parte], partes_cercana[parte]) / _variacion(partes_ref, parte)
        for parte in PISO
    }
    parte = None if puntaje >= PUNTAJE_SIN_CONSEJO else max(razones, key=lambda p: razones[p])
    return ResultadoPractica(
        puntaje=puntaje,
        parte_a_mejorar=parte,
        partes=PartesPractica(**{p: _subpuntaje(r) for p, r in razones.items()}),
        mensaje=MENSAJES[parte],
    )
