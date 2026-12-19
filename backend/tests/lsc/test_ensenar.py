# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 6. POST /senas, GET /senas, POST /senas/{id}/validar y GET /senas/{id}/referencia.
from __future__ import annotations

from fastapi.testclient import TestClient

from backend.tests.conftest import USUARIO, generar_secuencia


def _peticion(glosa: str = "dolor", n: int = 5, forma: int = 1, **extra) -> dict:
    return {
        "glosa": glosa,
        "grabaciones": [generar_secuencia(forma=forma, ruido=0.003, semilla=s, **extra).model_dump() for s in range(n)],
    }


def _crear(cliente: TestClient, **k) -> dict:
    r = cliente.post("/senas", json=_peticion(**k), headers=USUARIO)
    assert r.status_code == 201, r.text
    return r.json()


def test_cinco_grabaciones_quedan_pendientes(cliente: TestClient) -> None:
    sena = _crear(cliente)
    assert sena["glosa"] == "DOLOR"
    assert sena["estado"] == "pendiente" and sena["validaciones"] == 0
    assert sena["dominio"] == "cita_medica" and sena["autor_id"] == "autora"
    assert sena["advertencias"] == []


def test_menos_de_cinco_grabaciones(cliente: TestClient) -> None:
    r = cliente.post("/senas", json=_peticion(n=4), headers=USUARIO)
    assert r.status_code == 422
    assert r.json() == {"codigo": "grabaciones_insuficientes", "mensaje": "Se necesitan 5 grabaciones de la seña"}


def test_grabacion_corta_indica_cual(cliente: TestClient) -> None:
    peticion = _peticion()
    peticion["grabaciones"][2] = generar_secuencia(cuadros=10, con_manos=3).model_dump()
    r = cliente.post("/senas", json=peticion, headers=USUARIO)
    assert r.status_code == 422
    assert r.json()["codigo"] == "grabacion_corta" and "3" in r.json()["mensaje"]


def test_glosa_invalida_y_usuario_requerido(cliente: TestClient) -> None:
    r = cliente.post("/senas", json=_peticion(glosa="dolor de cabeza"), headers=USUARIO)
    assert r.status_code == 422 and r.json()["codigo"] == "glosa_invalida"
    r = cliente.post("/senas", json=_peticion())
    assert r.status_code == 400 and r.json()["codigo"] == "usuario_requerido"


def test_duplicada_del_mismo_autor_y_variante_de_otro(cliente: TestClient) -> None:
    _crear(cliente)
    r = cliente.post("/senas", json=_peticion(), headers=USUARIO)
    assert r.status_code == 409 and r.json()["codigo"] == "sena_duplicada"
    r = cliente.post("/senas", json=_peticion(), headers={"X-Usuario-Id": "otra"})
    assert r.status_code == 201  # variante regional


def test_advertencia_por_grabacion_inconsistente(cliente: TestClient) -> None:
    peticion = _peticion()
    peticion["grabaciones"][4] = generar_secuencia(forma=5).model_dump()
    r = cliente.post("/senas", json=peticion, headers=USUARIO)
    assert r.status_code == 201
    assert any("5" in a for a in r.json()["advertencias"])


def test_listado_con_estado_y_validaciones(cliente: TestClient) -> None:
    sena = _crear(cliente)
    cliente.post(f"/senas/{sena['id']}/validar", headers={"X-Usuario-Id": "v1"})
    lista = cliente.get("/senas").json()
    assert [(s["glosa"], s["estado"], s["validaciones"]) for s in lista] == [("DOLOR", "pendiente", 1)]
    assert cliente.get("/senas", params={"estado": "validada"}).json() == []


def test_validacion_comunitaria(cliente: TestClient) -> None:
    sena = _crear(cliente)
    ruta = f"/senas/{sena['id']}/validar"
    r = cliente.post(ruta, headers=USUARIO)
    assert r.status_code == 403 and r.json()["codigo"] == "autovalidacion"
    assert cliente.post(ruta, headers={"X-Usuario-Id": "v1"}).json()["estado"] == "pendiente"
    r = cliente.post(ruta, headers={"X-Usuario-Id": "v1"})
    assert r.status_code == 409 and r.json()["codigo"] == "validacion_repetida"
    assert cliente.post(ruta, headers={"X-Usuario-Id": "v2"}).json()["estado"] == "validada"
    # Ya validada: es reconocible
    r = cliente.post("/reconocer", json=generar_secuencia(forma=1, ruido=0.003, semilla=50).model_dump())
    assert r.json()["candidatos"][0]["glosa"] == "DOLOR"


def test_validar_inexistente_e_id_invalido(cliente: TestClient) -> None:
    r = cliente.post("/senas/00000000-0000-0000-0000-000000000000/validar", headers=USUARIO)
    assert r.status_code == 404 and r.json()["codigo"] == "sena_no_encontrada"
    assert cliente.post("/senas/no-es-uuid/validar", headers=USUARIO).status_code == 422


def test_referencia(cliente: TestClient) -> None:
    sena = _crear(cliente)
    r = cliente.get(f"/senas/{sena['id']}/referencia")
    assert r.status_code == 200 and len(r.json()["cuadros"]) == 30
    assert cliente.get("/senas/00000000-0000-0000-0000-000000000000/referencia").status_code == 404
