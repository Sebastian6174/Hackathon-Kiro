# Persona 3 · Backend Gestos · spec playground-acciones · tarea 7.1
"""Endpoints del playground según `contracts/openapi.yaml` (tag `playground`).

`backend/main.py` monta `router` si este módulo existe. Todo lo externo entra por las
dependencias de `dependencias.py`, así las pruebas lo reemplazan con `dependency_overrides`.
"""
from __future__ import annotations

from typing import Annotated, Any
from uuid import UUID

import httpx
from fastapi import APIRouter, Body, Depends, Query, Response
from fastapi.responses import JSONResponse

from backend.core.schemas import Secuencia
from backend.playground import acciones, gestos, historial
from backend.playground.almacen import Almacen
from backend.playground.dependencias import (
    FuncionEmbed,
    Reloj,
    Resolvedor,
    Tiempos,
    obtener_almacen,
    obtener_cliente_http,
    obtener_embed,
    obtener_reloj,
    obtener_resolvedor,
    obtener_tiempos,
    obtener_usuario_id,
    obtener_vectores,
    obtener_version,
)
from backend.playground.modelos import (
    Gesto,
    GestoNuevo,
    PeticionEjecucion,
    RegistroHistorial,
    ResultadoEjecucion,
    ResultadoGesto,
)
from backend.playground.vectores import RepositorioVectores

router = APIRouter(tags=["playground"])

UsuarioId = Annotated[str, Depends(obtener_usuario_id)]
AlmacenDep = Annotated[Almacen, Depends(obtener_almacen)]
VectoresDep = Annotated[RepositorioVectores, Depends(obtener_vectores)]
EmbedDep = Annotated[FuncionEmbed, Depends(obtener_embed)]
VersionDep = Annotated[str, Depends(obtener_version)]
RelojDep = Annotated[Reloj, Depends(obtener_reloj)]


@router.post("/gestos", response_model=Gesto, status_code=201, operation_id="registrarGesto")
def registrar_gesto(
    nuevo: GestoNuevo,
    usuario_id: UsuarioId,
    almacen: AlmacenDep,
    vectores: VectoresDep,
    embed: EmbedDep,
    version: VersionDep,
    reloj: RelojDep,
) -> Gesto:
    return gestos.registrar(almacen, vectores, embed, version, usuario_id, nuevo, reloj)


@router.get("/gestos", response_model=list[Gesto], operation_id="listarGestos")
def listar_gestos(usuario_id: UsuarioId, almacen: AlmacenDep) -> list[Gesto]:
    return gestos.listar(almacen, usuario_id)


@router.delete("/gestos/{id}", status_code=204, operation_id="eliminarGesto")
def eliminar_gesto(
    id: UUID,
    usuario_id: UsuarioId,
    almacen: AlmacenDep,
    vectores: VectoresDep,
) -> Response:
    gestos.eliminar(almacen, vectores, usuario_id, str(id))
    return Response(status_code=204)


@router.get("/gestos/{id}/referencia", response_model=Secuencia, operation_id="obtenerReferenciaGesto")
def obtener_referencia_gesto(
    id: UUID,
    usuario_id: UsuarioId,
    almacen: AlmacenDep,
) -> Secuencia:
    return gestos.obtener_referencia(almacen, usuario_id, str(id))


@router.post(
    "/gestos/reconocer", response_model=ResultadoGesto, operation_id="reconocerGesto"
)
def reconocer_gesto(
    secuencia: Secuencia,
    usuario_id: UsuarioId,
    almacen: AlmacenDep,
    vectores: VectoresDep,
    embed: EmbedDep,
    version: VersionDep,
) -> JSONResponse:
    resultado = gestos.reconocer(almacen, vectores, embed, version, usuario_id, secuencia)
    # sin_coincidencia no trae `gesto` ni `accion`; coincidencia conserva `accion: null`.
    excluir = {"gesto", "accion"} if resultado.estado == "sin_coincidencia" else set()
    return JSONResponse(resultado.model_dump(mode="json", exclude=excluir))


@router.put("/gestos/{id}/accion", response_model=Gesto, operation_id="asociarAccion")
def asociar_accion(
    id: UUID,
    usuario_id: UsuarioId,
    almacen: AlmacenDep,
    reloj: RelojDep,
    datos: Annotated[dict[str, Any], Body()],
) -> Gesto:
    # El cuerpo llega como dict para que validar_accion responda códigos específicos.
    return acciones.asociar(almacen, usuario_id, str(id), datos, reloj)


@router.post(
    "/acciones/{id}/ejecutar", response_model=ResultadoEjecucion, operation_id="ejecutarAccion"
)
async def ejecutar_accion(
    id: UUID,
    usuario_id: UsuarioId,
    almacen: AlmacenDep,
    cliente_http: Annotated[httpx.AsyncClient, Depends(obtener_cliente_http)],
    resolvedor: Annotated[Resolvedor, Depends(obtener_resolvedor)],
    reloj: RelojDep,
    tiempos: Annotated[Tiempos, Depends(obtener_tiempos)],
    peticion: Annotated[PeticionEjecucion | None, Body()] = None,
) -> ResultadoEjecucion:
    return await acciones.ejecutar(
        almacen,
        usuario_id,
        str(id),
        peticion,
        cliente_http=cliente_http,
        resolvedor=resolvedor,
        reloj=reloj,
        tiempos=tiempos,
    )


@router.get(
    "/acciones/historial",
    response_model=list[RegistroHistorial],
    operation_id="historialAcciones",
)
def historial_acciones(
    usuario_id: UsuarioId,
    almacen: AlmacenDep,
    limite: Annotated[int, Query(ge=1, le=200)] = historial.LIMITE_POR_DEFECTO,
) -> list[RegistroHistorial]:
    return historial.listar(almacen, usuario_id, limite)
