# Persona 3 · Backend Gestos · spec playground-acciones · tarea 3.3
"""Ejecutor de `texto` (requisito 4.1).

Devuelve el texto y el modo. El frontend lo muestra siempre en pantalla, también en modo `voz`.
"""
from __future__ import annotations

from backend.playground.ejecutores.base import ContextoEjecucion, Salida
from backend.playground.modelos import AccionTexto, ResultadoTexto


async def ejecutar(accion: AccionTexto, contexto: ContextoEjecucion) -> Salida:
    return ResultadoTexto(tipo="texto", texto=accion.texto, modo=accion.modo)
