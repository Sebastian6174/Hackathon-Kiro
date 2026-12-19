# Persona 3 · Backend Gestos · spec playground-acciones · tarea 5.2
"""Historial de ejecuciones del playground (requisitos 6.1 y 6.2).

Se registra una fila por cada resultado `ejecutada`, `fallida` o `cancelada`;
`requiere_confirmacion` nunca llega aquí porque no se ejecutó nada.
"""
from __future__ import annotations

from datetime import UTC

from backend.core.errors import ErrorApi
from backend.playground.almacen import Almacen
from backend.playground.dependencias import Reloj
from backend.playground.modelos import RegistroHistorial

ESTADOS_REGISTRABLES = frozenset({"ejecutada", "fallida", "cancelada"})
TIPOS = frozenset({"texto", "url", "webhook", "pipeline"})
LIMITE_MINIMO = 1
LIMITE_MAXIMO = 200
LIMITE_POR_DEFECTO = 50


def registrar(
    almacen: Almacen,
    usuario_id: str,
    accion_id: str,
    gesto_id: str | None,
    gesto_nombre: str | None,
    tipo: str,
    estado: str,
    detalle: str,
    reloj: Reloj,
) -> str:
    """Guarda una ejecución y devuelve el id (uuid4) del registro."""
    if estado not in ESTADOS_REGISTRABLES:
        raise ValueError(f"Estado no registrable en el historial: {estado}")
    if tipo not in TIPOS:
        raise ValueError(f"Tipo de acción desconocido: {tipo}")
    # Formato fijo (siempre con microsegundos y +00:00) para que el orden de texto
    # en SQLite coincida con el orden cronológico.
    fecha = reloj().astimezone(UTC).isoformat(timespec="microseconds")
    return almacen.registrar_historial(
        usuario_id, fecha, accion_id, gesto_id, gesto_nombre, tipo, estado, detalle
    )


def listar(
    almacen: Almacen, usuario_id: str, limite: int = LIMITE_POR_DEFECTO
) -> list[RegistroHistorial]:
    """Registros del usuario, del más reciente al más antiguo (fecha DESC, rowid DESC)."""
    if isinstance(limite, bool) or not LIMITE_MINIMO <= limite <= LIMITE_MAXIMO:
        raise ErrorApi(
            "peticion_invalida",
            f"El límite debe estar entre {LIMITE_MINIMO} y {LIMITE_MAXIMO}",
            422,
        )
    filas = almacen.listar_historial(usuario_id, limite)
    return [RegistroHistorial.model_validate(fila) for fila in filas]
