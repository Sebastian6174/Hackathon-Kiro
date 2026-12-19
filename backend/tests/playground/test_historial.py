# Persona 3 · Backend Gestos · spec playground-acciones · tarea 5.2
"""Ejemplos de `registrar` y `listar` del historial (requisitos 6.1 y 6.2)."""
from __future__ import annotations

import sqlite3
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime

import pytest

from backend.core.errors import ErrorApi
from backend.playground import historial
from backend.playground.almacen import Almacen
from backend.playground.dependencias import Reloj


@pytest.fixture
def almacen() -> Iterator[Almacen]:
    a = Almacen(sqlite3.connect(":memory:"))
    yield a
    a.cerrar()


def _registrar(almacen: Almacen, usuario: str, reloj: Reloj, estado: str = "ejecutada") -> str:
    return historial.registrar(
        almacen, usuario, str(uuid.uuid4()), None, None, "texto", estado, "Listo", reloj
    )


def test_registrar_guarda_los_campos_y_fecha_utc(almacen: Almacen, reloj: Reloj) -> None:
    accion_id, gesto_id = str(uuid.uuid4()), str(uuid.uuid4())
    registro_id = historial.registrar(
        almacen, "ana", accion_id, gesto_id, "AYUDA", "webhook", "fallida", "Tiempo agotado", reloj
    )

    (registro,) = historial.listar(almacen, "ana")
    assert str(registro.id) == registro_id
    assert uuid.UUID(registro_id).version == 4
    assert str(registro.accion_id) == accion_id
    assert str(registro.gesto_id) == gesto_id
    assert registro.gesto_nombre == "AYUDA"
    assert (registro.tipo, registro.estado, registro.detalle) == ("webhook", "fallida", "Tiempo agotado")
    assert registro.fecha == datetime(2025, 1, 1, 0, 0, 1, tzinfo=UTC)


@pytest.mark.parametrize("estado", ["ejecutada", "fallida", "cancelada"])
def test_registrar_acepta_estados_validos(almacen: Almacen, reloj: Reloj, estado: str) -> None:
    _registrar(almacen, "ana", reloj, estado)
    assert historial.listar(almacen, "ana")[0].estado == estado


def test_registrar_rechaza_requiere_confirmacion(almacen: Almacen, reloj: Reloj) -> None:
    with pytest.raises(ValueError):
        _registrar(almacen, "ana", reloj, "requiere_confirmacion")
    assert historial.listar(almacen, "ana") == []


def test_listar_ordena_por_fecha_desc_y_luego_rowid_desc(almacen: Almacen, reloj: Reloj) -> None:
    viejo = _registrar(almacen, "ana", reloj)
    nuevo = _registrar(almacen, "ana", reloj)
    fija = datetime(2024, 6, 1, tzinfo=UTC)
    empate_1 = _registrar(almacen, "ana", lambda: fija)
    empate_2 = _registrar(almacen, "ana", lambda: fija)

    ids = [str(r.id) for r in historial.listar(almacen, "ana")]
    assert ids == [nuevo, viejo, empate_2, empate_1]


def test_listar_solo_devuelve_registros_del_usuario(almacen: Almacen, reloj: Reloj) -> None:
    de_ana = _registrar(almacen, "ana", reloj)
    _registrar(almacen, "beto", reloj)

    assert [str(r.id) for r in historial.listar(almacen, "ana")] == [de_ana]
    assert historial.listar(almacen, "carla") == []


def test_listar_respeta_limite(almacen: Almacen, reloj: Reloj) -> None:
    ids = [_registrar(almacen, "ana", reloj) for _ in range(5)]

    assert [str(r.id) for r in historial.listar(almacen, "ana", limite=2)] == ids[::-1][:2]
    assert len(historial.listar(almacen, "ana", limite=1)) == 1
    assert len(historial.listar(almacen, "ana", limite=200)) == 5


@pytest.mark.parametrize("limite", [0, -1, 201])
def test_listar_limite_fuera_de_rango_es_422(almacen: Almacen, limite: int) -> None:
    with pytest.raises(ErrorApi) as error:
        historial.listar(almacen, "ana", limite=limite)
    assert (error.value.codigo, error.value.estado_http) == ("peticion_invalida", 422)
