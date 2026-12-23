# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.5
"""Repositorio de vectores de gestos personales.

La colección queda fija en COLECCION_GESTOS: no es un parámetro, así que nunca se escribe en senas_lsc.
"""
from __future__ import annotations

import math
import uuid
from typing import Protocol

from qdrant_client import models

from backend.core import qdrant
from backend.core.errors import ErrorApi
from backend.core.qdrant import COLECCION_GESTOS, DIMENSION, Vecino


class RepositorioVectores(Protocol):
    def guardar(self, vector: list[float], usuario_id: str, gesto_id: str, version: str) -> str: ...

    def buscar(self, vector: list[float], usuario_id: str, version: str, limite: int) -> list[Vecino]: ...

    def borrar_gesto(self, gesto_id: str) -> None: ...  # compensación si falla el registro


def _payload(usuario_id: str, gesto_id: str, version: str) -> dict[str, str]:
    return {"usuario_id": usuario_id, "gesto_id": gesto_id, "version_codificador": version}


class RepositorioQdrant:
    """Guarda y busca en `gestos_personales` a través de backend.core.qdrant."""

    def guardar(self, vector: list[float], usuario_id: str, gesto_id: str, version: str) -> str:
        return qdrant.guardar(COLECCION_GESTOS, vector, _payload(usuario_id, gesto_id, version))

    def guardar_varios(
        self, vectores: list[list[float]], usuario_id: str, gesto_id: str, version: str
    ) -> list[str]:
        payload = _payload(usuario_id, gesto_id, version)
        return qdrant.guardar_varios(COLECCION_GESTOS, [(v, dict(payload), None) for v in vectores])

    def buscar(self, vector: list[float], usuario_id: str, version: str, limite: int) -> list[Vecino]:
        filtros = {"usuario_id": usuario_id, "version_codificador": version}
        return qdrant.buscar(COLECCION_GESTOS, vector, filtros, limite)

    def borrar_gesto(self, gesto_id: str) -> None:
        filtro = models.Filter(
            must=[models.FieldCondition(key="gesto_id", match=models.MatchValue(value=gesto_id))]
        )
        try:
            qdrant.obtener_cliente().delete(
                COLECCION_GESTOS, points_selector=models.FilterSelector(filter=filtro), wait=True
            )
        except Exception as exc:
            raise ErrorApi(
                "almacen_no_disponible", "El almacén de gestos no está disponible en este momento", 503
            ) from exc


class RepositorioEnMemoria:
    """Para pruebas: coseno calculado en Python, sin Qdrant."""

    def __init__(self) -> None:
        self._puntos: dict[str, tuple[list[float], dict[str, str]]] = {}

    def guardar(self, vector: list[float], usuario_id: str, gesto_id: str, version: str) -> str:
        if len(vector) != DIMENSION:
            raise ValueError(f"El vector debe tener {DIMENSION} valores, tiene {len(vector)}")
        punto_id = str(uuid.uuid4())
        self._puntos[punto_id] = ([float(v) for v in vector], _payload(usuario_id, gesto_id, version))
        return punto_id

    def guardar_varios(
        self, vectores: list[list[float]], usuario_id: str, gesto_id: str, version: str
    ) -> list[str]:
        return [self.guardar(v, usuario_id, gesto_id, version) for v in vectores]

    def buscar(self, vector: list[float], usuario_id: str, version: str, limite: int) -> list[Vecino]:
        vecinos = [
            Vecino(pid, _coseno(vector, v), dict(p))
            for pid, (v, p) in self._puntos.items()
            if p["usuario_id"] == usuario_id and p["version_codificador"] == version
        ]
        vecinos.sort(key=lambda n: n.similitud, reverse=True)
        return vecinos[:limite]

    def borrar_gesto(self, gesto_id: str) -> None:
        self._puntos = {k: t for k, t in self._puntos.items() if t[1]["gesto_id"] != gesto_id}


def _coseno(a: list[float], b: list[float]) -> float:
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if math.isclose(na, 0.0, abs_tol=1e-12) or math.isclose(nb, 0.0, abs_tol=1e-12):
        return 0.0
    return sum(x * y for x, y in zip(a, b, strict=True)) / (na * nb)
