# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 5. Top 3 entre señas validadas; "desconocida" si la distancia supera el umbral. Nunca adivina.
from __future__ import annotations

from backend.core.config import obtener_config
from backend.core.schemas import Candidato, ResultadoReconocer, Secuencia
from backend.lsc import repositorio
from backend.lsc.comun import vector_valido


def reconocer(secuencia: Secuencia) -> ResultadoReconocer:
    umbral = obtener_config().umbral_desconocida
    vecinos = repositorio.buscar_validadas(vector_valido(secuencia).tolist(), limite=3)
    if not vecinos or vecinos[0].distancia > umbral:
        return ResultadoReconocer(estado="desconocida", candidatos=[], umbral=umbral)
    candidatos = [
        Candidato(
            sena_id=v.payload["sena_id"],
            glosa=v.payload["glosa"],
            confianza=round(min(max(1.0 - v.distancia, 0.0), 1.0), 3),
        )
        for v in vecinos
    ]
    return ResultadoReconocer(estado="reconocida", candidatos=candidatos, umbral=umbral)
