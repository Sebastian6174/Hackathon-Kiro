# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 10. POST /practicar: puntaje y parte que más difiere.
from __future__ import annotations

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.core.schemas import SenaNueva
from backend.lsc import ensenar, practicar
from backend.tests.conftest import generar_secuencia


def _sena(estado: str = "validada", glosa: str = "DOLOR") -> str:
    grabaciones = [generar_secuencia(forma=1, ruido=0.003, semilla=s) for s in range(5)]
    return str(ensenar.ensenar(SenaNueva(glosa=glosa, grabaciones=grabaciones), "dataset:prueba", estado=estado).id)


def _practicar(cliente: TestClient, sena_id: str, **k) -> dict:
    r = cliente.post("/practicar", json={"sena_id": sena_id, "intento": generar_secuencia(**k).model_dump()})
    assert r.status_code == 200, r.text
    return r.json()


def test_intento_casi_igual(cliente: TestClient) -> None:
    resultado = _practicar(cliente, _sena(), forma=1, ruido=0.003, semilla=77)
    assert resultado["puntaje"] >= 95
    assert resultado["parte_a_mejorar"] is None
    assert resultado["mensaje"] == "Muy bien, tu seña se parece mucho"
    assert all(v >= 90 for v in resultado["partes"].values())


def test_otra_forma_de_mano(cliente: TestClient) -> None:
    resultado = _practicar(cliente, _sena(), forma=5, ruido=0.003, semilla=77)
    assert resultado["puntaje"] < 85
    assert resultado["parte_a_mejorar"] == "forma_mano"
    assert resultado["mensaje"] == "Revisa la forma de la mano"


@pytest.mark.parametrize(
    ("cambio", "parte"),
    [
        ({"posicion": (0.0, -0.3)}, "posicion"),
        # Mismo recorrido en sentido contrario: igual lugar medio, otro movimiento.
        ({"movimiento": np.pi, "posicion": (0.15, 0.0)}, "movimiento"),
    ],
)
def test_diagnostico_por_parte(cliente: TestClient, monkeypatch: pytest.MonkeyPatch, cambio: dict, parte: str) -> None:
    # El plan B casi no distingue posición ni movimiento; se fuerza el diagnóstico para probarlo aislado.
    monkeypatch.setattr(practicar, "PUNTAJE_SIN_CONSEJO", 101)
    resultado = _practicar(cliente, _sena(), forma=1, ruido=0.003, semilla=77, **cambio)
    assert resultado["parte_a_mejorar"] == parte
    assert resultado["partes"][parte] == min(resultado["partes"].values())


def test_errores(cliente: TestClient) -> None:
    pendiente = _sena(estado="pendiente", glosa="CABEZA")
    r = cliente.post("/practicar", json={"sena_id": pendiente, "intento": generar_secuencia().model_dump()})
    assert r.status_code == 404 and r.json()["codigo"] == "sena_no_encontrada"
    validada = _sena()
    corta = generar_secuencia(cuadros=10, con_manos=2).model_dump()
    r = cliente.post("/practicar", json={"sena_id": validada, "intento": corta})
    assert r.status_code == 422 and r.json()["codigo"] == "secuencia_corta"
