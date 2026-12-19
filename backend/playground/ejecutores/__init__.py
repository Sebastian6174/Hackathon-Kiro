# Persona 3 · Backend Gestos · spec playground-acciones · tareas 3.3 y 3.5
"""Ejecutores de acciones, uno por tipo. Interfaz común en `base.py`.

`ejecutar` despacha por `accion.tipo`. Un tipo fuera de la lista blanca no debería llegar
(lo rechaza `validar_accion`), pero si llega se devuelve un `Fallo` sin ejecutar nada.
"""
from __future__ import annotations

from typing import Any

from backend.playground.ejecutores import pipeline, texto, url, webhook
from backend.playground.ejecutores.base import (
    ContextoEjecucion,
    Ejecutor,
    Fallo,
    Salida,
)

MENSAJE_ACCION_NO_PERMITIDA = "Esta acción no está permitida"

EJECUTORES: dict[str, Ejecutor] = {
    "texto": texto.ejecutar,
    "url": url.ejecutar,
    "webhook": webhook.ejecutar,
    "pipeline": pipeline.ejecutar,
}


async def ejecutar(accion: Any, contexto: ContextoEjecucion) -> Salida:
    ejecutor = EJECUTORES.get(getattr(accion, "tipo", ""))
    if ejecutor is None:
        return Fallo(mensaje=MENSAJE_ACCION_NO_PERMITIDA)
    return await ejecutor(accion, contexto)
