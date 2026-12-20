# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 4. Señas, grabaciones, prototipos, estados y validaciones sobre la colección senas_lsc.
from __future__ import annotations

import threading
import uuid
from datetime import UTC, datetime
from typing import Any

import numpy as np

from backend.core import qdrant
from backend.core.errors import ErrorApi
from backend.core.schemas import EstadoSena, Secuencia, Sena
from backend.lsc import crudos, encoder

C = qdrant.COLECCION_SENAS
VALIDACIONES_NECESARIAS = 2
_candado = threading.Lock()


def _a_sena(payload: dict[str, Any]) -> Sena:
    return Sena(
        id=payload["sena_id"],
        glosa=payload["glosa"],
        dominio=payload["dominio"],
        estado=payload["estado"],
        validaciones=payload.get("validaciones", 0),
        autor_id=payload["autor_id"],
        creado=payload["creado"],
    )


def crear_sena(
    glosa: str,
    dominio: str,
    autor_id: str,
    grabaciones: list[Secuencia],
    vectores: list[np.ndarray],
    prototipo: np.ndarray,
    estado: EstadoSena = "pendiente",
    origen: str = "comunidad",
) -> Sena:
    """Guarda crudos, un punto por grabación y el prototipo. El id del prototipo es el sena_id."""
    sena_id = str(uuid.uuid4())
    creado = datetime.now(UTC).isoformat()
    version = encoder.version_codificador()
    comun = {"sena_id": sena_id, "glosa": glosa, "dominio": dominio, "estado": estado,
             "autor_id": autor_id, "version_codificador": version, "origen": origen, "creado": creado}
    puntos: list[tuple[list[float], dict[str, Any], str | None]] = []
    for n, (secuencia, vector) in enumerate(zip(grabaciones, vectores, strict=True), start=1):
        ruta = crudos.guardar_crudo(sena_id, n, secuencia)
        puntos.append((vector.tolist(), {**comun, "tipo": "grabacion", "ruta_crudos": ruta}, None))
    payload = {**comun, "tipo": "prototipo", "validadores": [], "validaciones": 0,
               "n_grabaciones": len(grabaciones)}
    if estado == "validada" and origen.startswith("dataset:"):
        payload["validaciones"] = VALIDACIONES_NECESARIAS  # datos de demo: se consideran revisados
    puntos.append((prototipo.tolist(), payload, sena_id))
    qdrant.guardar_varios(C, puntos)
    return _a_sena(payload)


def buscar_validadas(vector: list[float], limite: int = 3) -> list[qdrant.Vecino]:
    filtros = {"tipo": "prototipo", "estado": "validada", "version_codificador": encoder.version_codificador()}
    return qdrant.buscar(C, vector, filtros, limite)


def obtener_prototipo(sena_id: str) -> qdrant.Vecino | None:
    punto = qdrant.obtener(C, sena_id)
    if punto is None or punto.payload.get("tipo") != "prototipo":
        return None
    return punto


def obtener_sena(sena_id: str) -> Sena | None:
    punto = obtener_prototipo(sena_id)
    return _a_sena(punto.payload) if punto else None


def listar_senas(estado: EstadoSena | None = None, dominio: str | None = None) -> list[Sena]:
    filtros: dict[str, Any] = {"tipo": "prototipo"}
    if estado:
        filtros["estado"] = estado
    if dominio:
        filtros["dominio"] = dominio
    senas = [_a_sena(p.payload) for p in qdrant.listar(C, filtros)]
    return sorted(senas, key=lambda s: s.creado)


def existe_glosa_de_autor(glosa: str, autor_id: str) -> bool:
    return bool(qdrant.listar(C, {"tipo": "prototipo", "glosa": glosa, "autor_id": autor_id}, limite=1))


def ids_de_sena(sena_id: str) -> list[str]:
    return [p.id for p in qdrant.listar(C, {"sena_id": sena_id})]


def grabaciones_crudas(sena_id: str) -> list[Secuencia]:
    puntos = qdrant.listar(C, {"sena_id": sena_id, "tipo": "grabacion"})
    rutas = sorted(p.payload["ruta_crudos"] for p in puntos)
    return [crudos.leer_crudo(r) for r in rutas]


def eliminar_sena(sena_id: str) -> None:
    """Elimina una seña (prototipo, todas sus grabaciones en Qdrant y sus crudos en disco)."""
    if obtener_prototipo(sena_id) is None:
        raise ErrorApi("sena_no_encontrada", "No encontramos esa seña", 404)
    ids = list(dict.fromkeys([*ids_de_sena(sena_id), sena_id]))
    qdrant.borrar(C, ids)
    try:
        crudos.borrar_crudos(sena_id)
    except OSError:
        pass


def validar(sena_id: str, validador_id: str) -> Sena:
    with _candado:
        punto = obtener_prototipo(sena_id)
        if punto is None:
            raise ErrorApi("sena_no_encontrada", "No encontramos esa seña", 404)
        payload = punto.payload
        if payload["autor_id"] == validador_id:
            raise ErrorApi("autovalidacion", "No puedes validar tu propia seña", 403)
        if payload["estado"] == "validada":
            return _a_sena(payload)
        validadores: list[str] = list(payload.get("validadores", []))
        if validador_id in validadores:
            raise ErrorApi("validacion_repetida", "Ya validaste esta seña", 409)
        validadores.append(validador_id)
        cambios: dict[str, Any] = {"validadores": validadores, "validaciones": len(validadores)}
        if len(validadores) >= VALIDACIONES_NECESARIAS:
            cambios["estado"] = "validada"
            qdrant.actualizar_payload(C, ids_de_sena(sena_id), {"estado": "validada"})
        qdrant.actualizar_payload(C, [sena_id], cambios)
        return _a_sena({**payload, **cambios})
