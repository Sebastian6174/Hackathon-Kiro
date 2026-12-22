# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.4. App FastAPI: CORS, errores {codigo, mensaje}, lifespan y routers de lsc y playground.
from __future__ import annotations

import importlib
import logging
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from backend.agente.router import router as router_agente
from backend.core import memoria, qdrant, seguridad
from backend.core.config import obtener_config
from backend.core.errors import ErrorApi, registrar_manejadores
from backend.lsc import encoder, recalcular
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
    qdrant_ok = False
    try:
        qdrant.crear_colecciones()
        qdrant_ok = True
    except ErrorApi:
        log.error("Qdrant no responde al arrancar; los endpoints que lo usan responderán 503")
    version = encoder.cargar_codificador()
    log.info("Codificador: %s", version)
    if qdrant_ok:
        try:
            actualizadas = recalcular.recalcular()
            if actualizadas:
                log.info("Señas reindexadas a %s: %d", version, actualizadas)
        except Exception as exc:  # noqa: BLE001 - no bloquea el arranque si faltan crudos
            log.warning("No se pudieron reindexar señas antiguas: %s", type(exc).__name__)
    memoria.recortar_memoria_proceso()
    yield


def crear_app() -> FastAPI:
    config = obtener_config()
    app = FastAPI(title="Señas Vivas API", version="0.1.0", lifespan=lifespan)
    app.add_middleware(seguridad.MiddlewareSeguridadIris)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(config.cors_origenes),
        allow_methods=["GET", "POST", "PUT", "DELETE"],
        allow_headers=["Content-Type", "X-Usuario-Id", "X-Iris-Token"],
    )
    registrar_manejadores(app)

    @app.get("/salud", tags=["sistema"])
    def get_salud() -> dict[str, bool]:
        return {"ok": True}

    app.include_router(router_lsc)
    app.include_router(router_agente)
    router_playground = _router_playground()
    if router_playground is not None:
        app.include_router(router_playground)
    return app


app = crear_app()
