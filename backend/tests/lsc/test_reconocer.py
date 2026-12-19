# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 5. POST /reconocer: top 3, umbral "desconocida", solo validadas, 422 y tiempo.
from __future__ import annotations

import time

from fastapi.testclient import TestClient

from backend.core.schemas import SenaNueva
from backend.lsc import ensenar
from backend.tests.conftest import generar_secuencia


def _sena(glosa: str, forma: int, estado: str = "validada", autor: str = "dataset:prueba") -> str:
    grabaciones = [generar_secuencia(forma=forma, ruido=0.003, semilla=s) for s in range(5)]
    return str(ensenar.ensenar(SenaNueva(glosa=glosa, grabaciones=grabaciones), autor, estado=estado).id)


def _json(**k) -> dict:
    return generar_secuencia(**k).model_dump()


def test_top3_ordenado(cliente: TestClient) -> None:
    dolor = _sena("DOLOR", forma=1)
    for glosa, forma in (("CABEZA", 2), ("FIEBRE", 3), ("TOS", 4)):
        _sena(glosa, forma)
    r = cliente.post("/reconocer", json=_json(forma=1, ruido=0.003, semilla=99))
    assert r.status_code == 200
    cuerpo = r.json()
    assert cuerpo["estado"] == "reconocida"
    assert len(cuerpo["candidatos"]) == 3
    assert cuerpo["candidatos"][0]["glosa"] == "DOLOR"
    assert cuerpo["candidatos"][0]["sena_id"] == dolor
    confianzas = [c["confianza"] for c in cuerpo["candidatos"]]
    assert confianzas == sorted(confianzas, reverse=True)
    assert cuerpo["umbral"] == 0.35


def test_desconocida_sin_candidatos(cliente: TestClient) -> None:
    _sena("DOLOR", forma=1)
    r = cliente.post("/reconocer", json=_json(forma=5, semilla=3))
    assert r.json() == {"estado": "desconocida", "candidatos": [], "umbral": 0.35}


def test_sin_vocabulario_es_desconocida(cliente: TestClient) -> None:
    assert cliente.post("/reconocer", json=_json()).json()["estado"] == "desconocida"


def test_ignora_senas_pendientes(cliente: TestClient) -> None:
    _sena("DOLOR", forma=1, estado="pendiente", autor="autora")
    assert cliente.post("/reconocer", json=_json(forma=1)).json()["estado"] == "desconocida"


def test_menos_de_8_cuadros_con_manos(cliente: TestClient) -> None:
    r = cliente.post("/reconocer", json=_json(cuadros=20, con_manos=7))
    assert r.status_code == 422
    assert r.json() == {"codigo": "secuencia_corta", "mensaje": "La seña es muy corta o no se ven las manos"}


def test_formato_invalido(cliente: TestClient) -> None:
    r = cliente.post("/reconocer", json={"cuadros": [{"t_ms": 0, "pose": [], "mano_izquierda": None, "mano_derecha": None}]})
    assert r.status_code == 422 and r.json()["codigo"] == "peticion_invalida"


def test_tiempo_menor_a_300_ms(cliente: TestClient) -> None:
    for i in range(20):
        _sena(f"SENA{i}", forma=i)
    cuerpo = _json(forma=3, cuadros=60, ruido=0.003)
    cliente.post("/reconocer", json=cuerpo)  # calentamiento
    inicio = time.perf_counter()
    assert cliente.post("/reconocer", json=cuerpo).status_code == 200
    assert time.perf_counter() - inicio < 0.3
