# Persona 3 · Backend Gestos · spec playground-acciones · tarea 3.3
"""Ejecutor de `url` (requisito 4.2).

Vuelve a validar la URL antes de devolverla, por si la acción guardada es anterior a una regla
nueva. La valida sin DNS: quien abre la URL es el navegador, no el backend.
"""
from __future__ import annotations

from backend.core.errors import ErrorApi
from backend.playground.ejecutores.base import ContextoEjecucion, Fallo, Salida
from backend.playground.modelos import AccionUrl, ResultadoUrl
from backend.playground.validacion import validar_url


async def ejecutar(accion: AccionUrl, contexto: ContextoEjecucion) -> Salida:
    try:
        await validar_url(accion.url)
    except ErrorApi as exc:
        return Fallo(mensaje=exc.mensaje)
    return ResultadoUrl(tipo="url", url=accion.url)
