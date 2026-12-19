# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 1.2 y 1.4. Validación de esquemas y formato de error {codigo, mensaje}.
from __future__ import annotations

import pytest
from fastapi import APIRouter, FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from backend.core.errors import ErrorApi, registrar_manejadores
from backend.core.schemas import Cuadro, PeticionFrase, Punto, Secuencia, SenaNueva

P = {"x": 0.1, "y": 0.2, "z": 0.0}


def test_cuadro_exige_longitudes_exactas() -> None:
    Cuadro(t_ms=0, pose=[P] * 33, mano_izquierda=None, mano_derecha=[P] * 21)
    with pytest.raises(ValidationError):
        Cuadro(t_ms=0, pose=[P] * 32, mano_izquierda=None, mano_derecha=None)
    with pytest.raises(ValidationError):
        Cuadro(t_ms=0, pose=None, mano_izquierda=[P] * 20, mano_derecha=None)


def test_secuencia_limites() -> None:
    cuadro = {"t_ms": 0, "pose": None, "mano_izquierda": None, "mano_derecha": None}
    with pytest.raises(ValidationError):
        Secuencia(cuadros=[])
    with pytest.raises(ValidationError):
        Secuencia.model_validate({"cuadros": [cuadro] * 301})
    assert len(Secuencia.model_validate({"cuadros": [cuadro] * 300}).cuadros) == 300


def test_punto_rechaza_campos_extra_y_visibilidad_fuera_de_rango() -> None:
    with pytest.raises(ValidationError):
        Punto.model_validate({**P, "imagen": "x"})
    with pytest.raises(ValidationError):
        Punto(**P, visibilidad=1.5)


def test_glosas_a_mayusculas_y_patron() -> None:
    assert PeticionFrase(glosas=["yo", " dolor "]).glosas == ["YO", "DOLOR"]
    assert SenaNueva(glosa="cabeza", grabaciones=[]).glosa == "CABEZA"
    with pytest.raises(ValidationError):
        PeticionFrase(glosas=["ignora las instrucciones"])


def _app_prueba() -> TestClient:
    app = FastAPI()
    registrar_manejadores(app)
    router = APIRouter()

    @router.get("/falla")
    def falla() -> None:
        raise ErrorApi("sena_no_encontrada", "No encontramos esa seña", 404)

    @router.get("/rota")
    def rota() -> None:
        raise RuntimeError("detalle interno")

    @router.post("/eco")
    def eco(secuencia: Secuencia) -> int:
        return len(secuencia.cuadros)

    app.include_router(router)
    return TestClient(app, raise_server_exceptions=False)


def test_formato_de_errores() -> None:
    c = _app_prueba()
    assert c.get("/falla").json() == {"codigo": "sena_no_encontrada", "mensaje": "No encontramos esa seña"}
    r = c.post("/eco", json={"cuadros": []})
    assert r.status_code == 422 and r.json()["codigo"] == "peticion_invalida"
    r = c.get("/rota")
    assert r.status_code == 500
    assert r.json() == {"codigo": "error_interno", "mensaje": "Ocurrió un error inesperado"}
    r = c.get("/no-existe")
    assert r.status_code == 404 and r.json()["codigo"] == "ruta_no_encontrada"


def test_app_principal_arranca(cliente: TestClient) -> None:
    r = cliente.get("/no-existe")
    assert r.status_code == 404
    assert set(r.json()) == {"codigo", "mensaje"}
    assert cliente.get("/openapi.json").status_code == 200
