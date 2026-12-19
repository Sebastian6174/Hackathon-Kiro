# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.4
"""Dependencias inyectables del playground.

Todo lo externo (codificador, Qdrant, SQLite, HTTP, DNS, reloj, tiempos) entra por aquí,
así las pruebas lo reemplazan con `app.dependency_overrides`. Este es el único archivo de
`backend/playground/` que importa `backend.lsc` (el codificador y `SecuenciaInvalida`, que se
reexporta para que `gestos.py` la capture sin importar `backend.lsc`).
"""
from __future__ import annotations

import asyncio
import socket
from collections.abc import AsyncIterator, Awaitable, Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime

import httpx
from fastapi import Header

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi
from backend.core.schemas import Secuencia
from backend.lsc import encoder
from backend.lsc.normalizer import SecuenciaInvalida
from backend.playground.almacen import Almacen, abrir_conexion
from backend.playground.vectores import RepositorioQdrant, RepositorioVectores

__all__ = ["SecuenciaInvalida"]  # reexportada para gestos.py (frontera con backend.lsc)

FuncionEmbed = Callable[[Secuencia], list[float]]
Resolvedor = Callable[[str], Awaitable[list[str]]]
Reloj = Callable[[], datetime]


@dataclass(frozen=True)
class Tiempos:
    webhook_s: float = 5.0
    pipeline_s: float = 10.0


def obtener_usuario_id(x_usuario_id: str | None = Header(default=None)) -> str:
    """Lee `X-Usuario-Id`; si falta o está vacío responde 400 `usuario_requerido`."""
    if x_usuario_id is None or not x_usuario_id.strip():
        raise ErrorApi("usuario_requerido", "Falta el identificador de usuario", 400)
    return x_usuario_id.strip()


def obtener_embed() -> FuncionEmbed:
    return encoder.embed


def obtener_version() -> str:
    return encoder.version_codificador()


def obtener_vectores() -> RepositorioVectores:
    return RepositorioQdrant()


def obtener_almacen() -> Iterator[Almacen]:
    """Abre `DATA_DIR/playground.db` por petición y la cierra al terminar."""
    directorio = obtener_config().data_dir
    directorio.mkdir(parents=True, exist_ok=True)
    almacen = Almacen(abrir_conexion(str(directorio / "playground.db")))
    try:
        yield almacen
    finally:
        almacen.cerrar()


async def obtener_cliente_http() -> AsyncIterator[httpx.AsyncClient]:
    """Cliente sin seguir redirecciones, para que un webhook no salte a otra dirección."""
    async with httpx.AsyncClient(follow_redirects=False) as cliente:
        yield cliente


def obtener_resolvedor() -> Resolvedor:
    async def resolver(host: str) -> list[str]:
        try:
            info = await asyncio.to_thread(socket.getaddrinfo, host, None)
        except OSError:
            return []
        return sorted({str(item[4][0]) for item in info})

    return resolver


def obtener_reloj() -> Reloj:
    return lambda: datetime.now(UTC)


def obtener_tiempos() -> Tiempos:
    return Tiempos()
