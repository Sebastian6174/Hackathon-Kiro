# Persona 3 · Backend Gestos · spec playground-acciones · tarea 3.4
"""Ejecutor de `webhook` (requisitos 4.3 y 4.5).

1. Revalida la URL con el resolvedor DNS inyectado (rechaza IPs resueltas no públicas).
2. Sustituye solo variables conocidas en cada valor del cuerpo (`plantillas.sustituir`).
3. POST envía el cuerpo como JSON; GET lo envía como parámetros de consulta.
4. Sin redirecciones y con `asyncio.timeout(tiempos.webhook_s)` más el mismo timeout en httpx.

Los mensajes de fallo nunca incluyen la URL, trazas ni el cuerpo de la respuesta.
"""

from __future__ import annotations

import asyncio

import httpx

from backend.core.errors import ErrorApi
from backend.playground import plantillas
from backend.playground.ejecutores.base import ContextoEjecucion, Fallo, Salida
from backend.playground.modelos import AccionWebhook, ResultadoWebhook
from backend.playground.validacion import validar_url

MENSAJE_SIN_CONEXION = "No pudimos contactar el servicio del aviso"
MENSAJE_TIEMPO_AGOTADO = "La acción tardó demasiado y se canceló"


def mensaje_codigo_http(codigo: int) -> str:
    return f"El servicio del aviso respondió con un error (código {codigo})"


async def _enviar(
    cliente: httpx.AsyncClient, accion: AccionWebhook, cuerpo: dict[str, str], limite_s: float
) -> httpx.Response:
    if accion.metodo == "GET":
        return await cliente.get(
            accion.url, params=cuerpo, follow_redirects=False, timeout=limite_s
        )
    return await cliente.post(accion.url, json=cuerpo, follow_redirects=False, timeout=limite_s)


async def ejecutar(accion: AccionWebhook, contexto: ContextoEjecucion) -> Salida:
    try:
        await validar_url(accion.url, contexto.resolvedor)
    except ErrorApi as exc:
        return Fallo(mensaje=exc.mensaje)

    cuerpo = {
        clave: plantillas.sustituir(valor, contexto.variables)
        for clave, valor in (accion.cuerpo or {}).items()
    }
    limite_s = contexto.tiempos.webhook_s

    try:
        async with asyncio.timeout(limite_s):
            if contexto.cliente_http is not None:
                respuesta = await _enviar(contexto.cliente_http, accion, cuerpo, limite_s)
            else:
                async with httpx.AsyncClient(follow_redirects=False) as cliente:
                    respuesta = await _enviar(cliente, accion, cuerpo, limite_s)
    except (TimeoutError, httpx.TimeoutException):
        return Fallo(mensaje=MENSAJE_TIEMPO_AGOTADO)
    except httpx.HTTPError:
        return Fallo(mensaje=MENSAJE_SIN_CONEXION)

    if 200 <= respuesta.status_code < 300:
        return ResultadoWebhook(tipo="webhook", ok=True, codigo_http=respuesta.status_code)
    return Fallo(mensaje=mensaje_codigo_http(respuesta.status_code))
