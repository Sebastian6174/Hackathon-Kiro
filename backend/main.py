# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.4. App FastAPI: CORS, errores {codigo, mensaje}, lifespan y routers de lsc y playground.
from __future__ import annotations

import importlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.core import qdrant
from backend.core.config import obtener_config
from backend.core.errors import ErrorApi, registrar_manejadores
from backend.lsc import encoder
from backend.lsc.router import router as router_lsc

log = logging.getLogger(__name__)


def _router_playground() -> APIRouter | None:
    """El playground es de otra spec: se monta solo cuando su router existe."""
    try:
        modulo = importlib.import_module("backend.playground.router")
    except Exception as exc:  # noqa: BLE001
        log.warning("No se pudo importar el router del playground: %s", type(exc).__name__)
        return None
    router = getattr(modulo, "router", None)
    return router if isinstance(router, APIRouter) else None


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    try:
        qdrant.crear_colecciones()
    except ErrorApi:
        log.error("Qdrant no responde al arrancar; los endpoints que lo usan responderán 503")
    log.info("Codificador: %s", encoder.cargar_codificador())
    yield


def crear_app() -> FastAPI:
    config = obtener_config()
    app = FastAPI(title="Señas Vivas API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(config.cors_origenes),
        allow_methods=["GET", "POST", "PUT"],
        allow_headers=["Content-Type", "X-Usuario-Id"],
    )
    registrar_manejadores(app)
    app.include_router(router_lsc)
    router_playground = _router_playground()
    if router_playground is not None:
        app.include_router(router_playground)
    return app


app = crear_app()
