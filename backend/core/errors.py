# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.2. Excepción de dominio y respuestas de error {codigo, mensaje} en español.
from __future__ import annotations

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger(__name__)


class ErrorApi(Exception):
    """Error esperado del dominio. `mensaje` siempre en español, sin detalles internos."""

    def __init__(self, codigo: str, mensaje: str, estado_http: int = 400) -> None:
        super().__init__(mensaje)
        self.codigo = codigo
        self.mensaje = mensaje
        self.estado_http = estado_http


def respuesta_error(codigo: str, mensaje: str, estado_http: int) -> JSONResponse:
    return JSONResponse(status_code=estado_http, content={"codigo": codigo, "mensaje": mensaje})


_MENSAJES_HTTP: dict[int, tuple[str, str]] = {
    404: ("ruta_no_encontrada", "La ruta no existe"),
    405: ("metodo_no_permitido", "Ese método no está permitido en esta ruta"),
}


async def _manejar_error_api(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, ErrorApi)
    return respuesta_error(exc.codigo, exc.mensaje, exc.estado_http)


async def _manejar_validacion(_: Request, exc: Exception) -> JSONResponse:
    return respuesta_error("peticion_invalida", "La petición no tiene el formato esperado", 422)


async def _manejar_http(_: Request, exc: Exception) -> JSONResponse:
    assert isinstance(exc, StarletteHTTPException)
    codigo, mensaje = _MENSAJES_HTTP.get(exc.status_code, ("error_http", "No se pudo atender la petición"))
    return respuesta_error(codigo, mensaje, exc.status_code)


async def _manejar_inesperado(_: Request, exc: Exception) -> JSONResponse:
    log.exception("Error no previsto: %s", type(exc).__name__)
    return respuesta_error("error_interno", "Ocurrió un error inesperado", 500)


def registrar_manejadores(app: FastAPI) -> None:
    app.add_exception_handler(ErrorApi, _manejar_error_api)
    app.add_exception_handler(RequestValidationError, _manejar_validacion)
    app.add_exception_handler(StarletteHTTPException, _manejar_http)
    app.add_exception_handler(Exception, _manejar_inesperado)
