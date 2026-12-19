# Persona 3 · Backend Gestos · spec playground-acciones · tarea 3.5
"""Ejecutor de `pipeline` (requisito 4.4).

Ejecuta los pasos en orden, todos dentro de `asyncio.timeout(tiempos.pipeline_s)`:
- el primer paso que falla detiene el pipeline; el `detalle` dice el número del paso;
- si se vence el tiempo, se cancela el paso en curso y el `detalle` es `tiempo_agotado`;
- si todo sale bien, devuelve `ResultadoPipeline {tipo, pasos}`.
Un paso nunca es otro pipeline (lo garantiza `validar_accion` y el modelo `PasoPipeline`).
"""
from __future__ import annotations

import asyncio

from backend.playground.ejecutores import texto, url, webhook
from backend.playground.ejecutores.base import (
    ContextoEjecucion,
    Ejecutor,
    Fallo,
    Salida,
)
from backend.playground.modelos import AccionPipeline, ResultadoPipeline

MENSAJE_TIEMPO_AGOTADO = "La acción tardó demasiado y se canceló"
DETALLE_TIEMPO_AGOTADO = "tiempo_agotado"
MENSAJE_PASO_NO_PERMITIDO = "Este paso del pipeline no está permitido"

_EJECUTORES_PASO: dict[str, Ejecutor] = {
    "texto": texto.ejecutar,
    "url": url.ejecutar,
    "webhook": webhook.ejecutar,
}


def detalle_paso(numero: int, total: int, mensaje: str) -> str:
    return f"Falló el paso {numero} de {total}: {mensaje}"


async def _ejecutar_pasos(accion: AccionPipeline, contexto: ContextoEjecucion) -> Salida:
    total = len(accion.pasos)
    resultados = []
    for numero, paso in enumerate(accion.pasos, start=1):
        ejecutor = _EJECUTORES_PASO.get(getattr(paso, "tipo", ""))
        if ejecutor is None:
            return Fallo(
                mensaje=MENSAJE_PASO_NO_PERMITIDO,
                detalle=detalle_paso(numero, total, MENSAJE_PASO_NO_PERMITIDO),
            )
        salida = await ejecutor(paso, contexto)
        if isinstance(salida, Fallo):
            return Fallo(mensaje=salida.mensaje, detalle=detalle_paso(numero, total, salida.mensaje))
        resultados.append(salida)
    return ResultadoPipeline(tipo="pipeline", pasos=resultados)


async def ejecutar(accion: AccionPipeline, contexto: ContextoEjecucion) -> Salida:
    try:
        async with asyncio.timeout(contexto.tiempos.pipeline_s):
            return await _ejecutar_pasos(accion, contexto)
    except TimeoutError:
        return Fallo(mensaje=MENSAJE_TIEMPO_AGOTADO, detalle=DETALLE_TIEMPO_AGOTADO)
