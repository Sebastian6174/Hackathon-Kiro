# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.3. Cliente único de Qdrant. Lo usan lsc y playground (cada uno en su colección).
from __future__ import annotations

import logging
import threading
import uuid
from dataclasses import dataclass
from typing import Any

from qdrant_client import QdrantClient, models

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi

log = logging.getLogger(__name__)

COLECCION_SENAS = "senas_lsc"
COLECCION_GESTOS = "gestos_personales"
COLECCIONES = (COLECCION_SENAS, COLECCION_GESTOS)
DIMENSION = 128
CAMPOS_INDICE: dict[str, models.PayloadSchemaType] = {
    "tipo": models.PayloadSchemaType.KEYWORD,
    "estado": models.PayloadSchemaType.KEYWORD,
    "glosa": models.PayloadSchemaType.KEYWORD,
    "sena_id": models.PayloadSchemaType.KEYWORD,
    "usuario_id": models.PayloadSchemaType.KEYWORD,
    "autor_id": models.PayloadSchemaType.KEYWORD,
    "version_codificador": models.PayloadSchemaType.KEYWORD,
}


@dataclass(frozen=True)
class Vecino:
    id: str
    similitud: float  # coseno según Qdrant: 1 = idéntico
    payload: dict[str, Any]

    @property
    def distancia(self) -> float:
        return 1.0 - self.similitud


_cliente: QdrantClient | None = None
_candado = threading.Lock()


def obtener_cliente() -> QdrantClient:
    global _cliente
    with _candado:
        if _cliente is None:
            url = obtener_config().qdrant_url
            _cliente = QdrantClient(location=":memory:") if url == ":memory:" else QdrantClient(url=url, timeout=5)
        return _cliente


def reiniciar_cliente() -> None:
    """Descarta el cliente actual (pruebas o cambio de QDRANT_URL)."""
    global _cliente
    with _candado:
        if _cliente is not None:
            _cliente.close()
        _cliente = None


def _no_disponible(exc: Exception) -> ErrorApi:
    log.error("Qdrant no disponible: %s", type(exc).__name__)
    return ErrorApi("almacen_no_disponible", "El vocabulario no está disponible en este momento", 503)


def _filtro(filtros: dict[str, Any] | None) -> models.Filter | None:
    if not filtros:
        return None
    return models.Filter(
        must=[models.FieldCondition(key=k, match=models.MatchValue(value=v)) for k, v in filtros.items()]
    )


def _validar_coleccion(coleccion: str) -> None:
    if coleccion not in COLECCIONES:
        raise ValueError(f"Colección desconocida: {coleccion}")


def _validar_vector(vector: list[float]) -> None:
    if len(vector) != DIMENSION:
        raise ValueError(f"El vector debe tener {DIMENSION} valores, tiene {len(vector)}")


def crear_colecciones() -> None:
    """Crea las colecciones y los índices que falten. Idempotente.

    Revisa los índices también en colecciones que ya existen: si un arranque anterior se cortó
    a mitad de camino, la colección queda sin algunos índices y aquí se completan.
    """
    cliente = obtener_cliente()
    try:
        for nombre in COLECCIONES:
            if not cliente.collection_exists(nombre):
                cliente.create_collection(
                    nombre,
                    vectors_config=models.VectorParams(size=DIMENSION, distance=models.Distance.COSINE),
                )
            existentes = set(cliente.get_collection(nombre).payload_schema or {})
            for campo, tipo in CAMPOS_INDICE.items():
                if campo not in existentes:
                    cliente.create_payload_index(nombre, field_name=campo, field_schema=tipo)
    except ErrorApi:
        raise
    except Exception as exc:  # cualquier falla de red o del servidor
        raise _no_disponible(exc) from exc


def guardar(coleccion: str, vector: list[float], payload: dict[str, Any], id: str | None = None) -> str:
    _validar_coleccion(coleccion)
    _validar_vector(vector)
    punto_id = id or str(uuid.uuid4())
    try:
        obtener_cliente().upsert(
            coleccion,
            points=[models.PointStruct(id=punto_id, vector=[float(v) for v in vector], payload=payload)],
            wait=True,
        )
    except Exception as exc:
        raise _no_disponible(exc) from exc
    return punto_id


def buscar(
    coleccion: str, vector: list[float], filtros: dict[str, Any] | None = None, limite: int = 3
) -> list[Vecino]:
    _validar_coleccion(coleccion)
    _validar_vector(vector)
    try:
        respuesta = obtener_cliente().query_points(
            coleccion,
            query=[float(v) for v in vector],
            query_filter=_filtro(filtros),
            limit=limite,
            with_payload=True,
        )
    except Exception as exc:
        raise _no_disponible(exc) from exc
    return [Vecino(str(p.id), float(p.score), dict(p.payload or {})) for p in respuesta.points]


def listar(coleccion: str, filtros: dict[str, Any] | None = None, limite: int = 1000) -> list[Vecino]:
    """Devuelve puntos con su payload, sin vector y sin orden por similitud (similitud = 0)."""
    _validar_coleccion(coleccion)
    try:
        puntos, _ = obtener_cliente().scroll(
            coleccion, scroll_filter=_filtro(filtros), limit=limite, with_payload=True, with_vectors=False
        )
    except Exception as exc:
        raise _no_disponible(exc) from exc
    return [Vecino(str(p.id), 0.0, dict(p.payload or {})) for p in puntos]


def obtener(coleccion: str, id: str) -> Vecino | None:
    _validar_coleccion(coleccion)
    try:
        puntos = obtener_cliente().retrieve(coleccion, ids=[id], with_payload=True)
    except ValueError:
        return None  # id con formato inválido
    except Exception as exc:
        raise _no_disponible(exc) from exc
    if not puntos:
        return None
    return Vecino(str(puntos[0].id), 1.0, dict(puntos[0].payload or {}))


def actualizar_payload(coleccion: str, ids: list[str], payload: dict[str, Any]) -> None:
    """Combina `payload` con el existente en cada punto (no borra otros campos)."""
    _validar_coleccion(coleccion)
    if not ids:
        return
    try:
        obtener_cliente().set_payload(coleccion, payload=payload, points=list(ids), wait=True)
    except Exception as exc:
        raise _no_disponible(exc) from exc
