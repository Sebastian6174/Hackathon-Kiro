# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.3
import sqlite3

import pytest

from backend.playground.almacen import Almacen, NombreDuplicado, abrir_conexion

T = "2024-01-01T00:00:00+00:00"


@pytest.fixture
def almacen() -> Almacen:
    return Almacen(abrir_conexion(":memory:"))


def test_gesto_nuevo_sin_accion_y_duplicado_normalizado(almacen: Almacen) -> None:
    gesto = almacen.crear_gesto("u1", "Ayuda", T)
    assert gesto["accion"] is None
    with pytest.raises(NombreDuplicado):
        almacen.crear_gesto("u1", "  AYUDA ", T)
    almacen.crear_gesto("u2", "ayuda", T)


def test_listar_une_accion_y_aisla_usuarios(almacen: Almacen) -> None:
    g1 = almacen.crear_gesto("u1", "uno", T)
    almacen.crear_gesto("u1", "dos", T)
    almacen.crear_gesto("u2", "otro", T)
    accion = almacen.guardar_accion("u1", g1["id"], {"tipo": "texto", "texto": "hola", "modo": "voz"}, T)
    lista = {g["nombre"]: g for g in almacen.listar_gestos("u1")}
    assert set(lista) == {"uno", "dos"}
    assert lista["uno"]["accion"]["id"] == accion["id"]
    assert lista["dos"]["accion"] is None


def test_reemplazar_accion_conserva_id_y_reinicia_confirmada(almacen: Almacen) -> None:
    g = almacen.crear_gesto("u1", "uno", T)
    a = almacen.guardar_accion("u1", g["id"], {"tipo": "url", "url": "https://a.com"}, T)
    almacen.marcar_confirmada("u1", a["id"])
    assert almacen.obtener_accion("u1", a["id"])["confirmada"] is True
    b = almacen.guardar_accion("u1", g["id"], {"tipo": "url", "url": "https://b.com"}, T)
    assert b["id"] == a["id"]
    guardada = almacen.obtener_accion("u1", a["id"])
    assert guardada["confirmada"] is False
    assert guardada["accion"]["url"] == "https://b.com"
    assert almacen.obtener_accion("u2", a["id"]) is None


def test_claves_foraneas_activas(almacen: Almacen) -> None:
    with pytest.raises(sqlite3.IntegrityError):
        almacen.guardar_accion("u1", "no-existe", {"tipo": "url", "url": "https://a.com"}, T)


def test_historial_orden_y_aislamiento(almacen: Almacen) -> None:
    for i in range(3):
        almacen.registrar_historial("u1", T, "a", None, None, "texto", "ejecutada", f"d{i}")
    almacen.registrar_historial("u2", T, "a", None, None, "texto", "fallida", "x")
    detalles = [r["detalle"] for r in almacen.listar_historial("u1", 2)]
    assert detalles == ["d2", "d1"]
