# Persona 3 · Backend Gestos · spec playground-acciones · tarea 5.3
"""Asociar y ejecutar acciones (requisitos 3.1, 5.1, 5.2 y 6.1).

Orden de `ejecutar`: cancelado, después confirmación, después ejecución.
- `cancelado = true` registra `cancelada` y no ejecuta nada (gana sobre `confirmado`).
- webhook o pipeline sin confirmación previa ni `confirmado = true` responde
  `requiere_confirmacion` sin tocar el historial.
- En otro caso, si `confirmado = true` se guarda `confirmada = 1`, se ejecuta y se registra
  `ejecutada` o `fallida`.
El gesto del historial sale de la acción guardada, no del `gesto_id` de la petición.
"""
from __future__ import annotations

from datetime import UTC
from typing import Any

import httpx
from pydantic import TypeAdapter

from backend.core.errors import ErrorApi
from backend.playground import ejecutores, historial
from backend.playground.almacen import Almacen
from backend.playground.confirmacion import necesita_confirmacion
from backend.playground.dependencias import Reloj, Resolvedor, Tiempos
from backend.playground.ejecutores.base import ContextoEjecucion, Fallo, ResultadoAccion
from backend.playground.modelos import (
    Accion,
    Gesto,
    PeticionEjecucion,
    ResultadoEjecucion,
    ResultadoPipeline,
    ResultadoTexto,
    ResultadoUrl,
    ResultadoWebhook,
)
from backend.playground.validacion import validar_accion

MENSAJE_GESTO_NO_ENCONTRADO = "No encontramos ese gesto"
MENSAJE_ACCION_NO_ENCONTRADA = "No encontramos esa acción"
MENSAJE_LISTO = "Listo"
MENSAJE_CONFIRMAR = "Confirma antes de enviar el aviso"
MENSAJE_CANCELADA = "Acción cancelada"
DETALLE_CANCELADA = "El usuario canceló la acción"

_ADAPTADOR_ACCION: TypeAdapter[Any] = TypeAdapter(Accion)


def _fecha_iso(reloj: Reloj) -> str:
    return reloj().astimezone(UTC).isoformat(timespec="microseconds")


def asociar(
    almacen: Almacen, usuario_id: str, gesto_id: str, datos: dict[str, Any], reloj: Reloj
) -> Gesto:
    """Valida la acción y la asocia (o reemplaza) en el gesto del usuario."""
    accion = validar_accion(datos)
    if almacen.obtener_gesto(usuario_id, gesto_id) is None:
        raise ErrorApi("gesto_no_encontrado", MENSAJE_GESTO_NO_ENCONTRADO, 404)
    almacen.guardar_accion(
        usuario_id, gesto_id, accion.model_dump(mode="json", exclude_none=True), _fecha_iso(reloj)
    )
    gesto = almacen.obtener_gesto(usuario_id, gesto_id)
    return Gesto.model_validate(gesto)


def _detalle_exito(resultado: ResultadoAccion) -> str:
    """Resumen en español para el historial; nunca incluye URLs completas."""
    if isinstance(resultado, ResultadoTexto):
        return "Se mostró el texto"
    if isinstance(resultado, ResultadoUrl):
        return "Dirección lista para abrir"
    if isinstance(resultado, ResultadoWebhook):
        return f"Aviso enviado (código {resultado.codigo_http})"
    if isinstance(resultado, ResultadoPipeline):
        return f"Pipeline completado ({len(resultado.pasos)} pasos)"
    return MENSAJE_LISTO


async def ejecutar(
    almacen: Almacen,
    usuario_id: str,
    accion_id: str,
    peticion: PeticionEjecucion | None,
    *,
    cliente_http: httpx.AsyncClient | None,
    resolvedor: Resolvedor | None,
    reloj: Reloj,
    tiempos: Tiempos,
) -> ResultadoEjecucion:
    peticion = peticion or PeticionEjecucion()
    guardada = almacen.obtener_accion(usuario_id, accion_id)
    if guardada is None:
        raise ErrorApi("accion_no_encontrada", MENSAJE_ACCION_NO_ENCONTRADA, 404)

    accion = _ADAPTADOR_ACCION.validate_python(guardada["accion"])
    tipo: str = accion.tipo
    gesto_id: str | None = guardada["gesto_id"]
    gesto_nombre: str | None = guardada["gesto_nombre"]

    def registrar(estado: str, detalle: str) -> str:
        return historial.registrar(
            almacen, usuario_id, accion_id, gesto_id, gesto_nombre, tipo, estado, detalle, reloj
        )

    # 1. Cancelación: gana sobre confirmado.
    if peticion.cancelado:
        historial_id = registrar("cancelada", DETALLE_CANCELADA)
        return ResultadoEjecucion(
            estado="cancelada", tipo=tipo, mensaje=MENSAJE_CANCELADA,
            historial_id=historial_id, resultado=None,
        )

    # 2. Confirmación: no se ejecuta ni se registra nada.
    if necesita_confirmacion(tipo, guardada["confirmada"], peticion.confirmado):
        return ResultadoEjecucion(
            estado="requiere_confirmacion", tipo=tipo, mensaje=MENSAJE_CONFIRMAR,
            historial_id=None, resultado=None,
        )

    # 3. Ejecución.
    if peticion.confirmado and not guardada["confirmada"]:
        almacen.marcar_confirmada(usuario_id, accion_id)

    contexto = ContextoEjecucion(
        usuario_id=usuario_id,
        tiempos=tiempos,
        gesto_nombre=gesto_nombre,
        cliente_http=cliente_http,
        resolvedor=resolvedor,
        variables={
            "usuario.id": usuario_id,
            "usuario.nombre": usuario_id,
            "gesto.nombre": gesto_nombre or "",
            "fecha": _fecha_iso(reloj),
        },
    )
    salida = await ejecutores.ejecutar(accion, contexto)

    if isinstance(salida, Fallo):
        historial_id = registrar("fallida", salida.detalle_historial)
        return ResultadoEjecucion(
            estado="fallida", tipo=tipo, mensaje=salida.mensaje,
            historial_id=historial_id, resultado=None,
        )
    historial_id = registrar("ejecutada", _detalle_exito(salida))
    return ResultadoEjecucion(
        estado="ejecutada", tipo=tipo, mensaje=MENSAJE_LISTO,
        historial_id=historial_id, resultado=salida,
    )
