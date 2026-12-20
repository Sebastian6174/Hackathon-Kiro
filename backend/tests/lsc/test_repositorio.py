# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 4. Repositorio de señas y crudos.
from __future__ import annotations

import pytest

from backend.core import qdrant
from backend.core.errors import ErrorApi
from backend.core.schemas import SenaNueva
from backend.lsc import crudos, ensenar, repositorio
from backend.tests.conftest import generar_secuencia


def _crear(glosa: str = "DOLOR", autor: str = "autora", forma: int = 1, estado: str = "pendiente"):
    grabaciones = [generar_secuencia(forma=forma, ruido=0.003, semilla=s) for s in range(5)]
    return ensenar.ensenar(SenaNueva(glosa=glosa, grabaciones=grabaciones), autor, estado=estado)


def test_payload_completo_y_crudos(colecciones) -> None:
    sena = _crear()
    puntos = qdrant.listar(qdrant.COLECCION_SENAS, {"sena_id": str(sena.id)})
    assert len(puntos) == 6
    tipos = sorted(p.payload["tipo"] for p in puntos)
    assert tipos == ["grabacion"] * 5 + ["prototipo"]
    for p in puntos:
        assert p.payload["version_codificador"] == "planb-v1"
        assert p.payload["glosa"] == "DOLOR" and p.payload["estado"] == "pendiente"
    prototipo = repositorio.obtener_prototipo(str(sena.id))
    assert prototipo is not None
    assert prototipo.payload["validadores"] == [] and prototipo.payload["n_grabaciones"] == 5
    assert len(repositorio.grabaciones_crudas(str(sena.id))) == 5


def test_crudos_no_salen_de_su_carpeta() -> None:
    with pytest.raises(ValueError):
        crudos.leer_crudo("../../secreto.json")


def test_listar_y_filtrar(colecciones) -> None:
    _crear("DOLOR")
    _crear("CABEZA", forma=2, estado="validada")
    assert [s.glosa for s in repositorio.listar_senas()] == ["DOLOR", "CABEZA"]
    assert [s.glosa for s in repositorio.listar_senas(estado="validada")] == ["CABEZA"]
    assert repositorio.listar_senas(dominio="otro") == []


def test_validar_cambia_estado_de_prototipo_y_grabaciones(colecciones) -> None:
    sena = _crear()
    assert repositorio.validar(str(sena.id), "v1").estado == "pendiente"
    final = repositorio.validar(str(sena.id), "v2")
    assert final.estado == "validada" and final.validaciones == 2
    estados = {p.payload["estado"] for p in qdrant.listar(qdrant.COLECCION_SENAS, {"sena_id": str(sena.id)})}
    assert estados == {"validada"}


def test_validar_errores(colecciones) -> None:
    sena = _crear()
    with pytest.raises(ErrorApi) as e:
        repositorio.validar(str(sena.id), "autora")
    assert e.value.estado_http == 403
    repositorio.validar(str(sena.id), "v1")
    with pytest.raises(ErrorApi) as e:
        repositorio.validar(str(sena.id), "v1")
    assert e.value.estado_http == 409
    with pytest.raises(ErrorApi) as e:
        repositorio.validar("00000000-0000-0000-0000-000000000000", "v1")
    assert e.value.estado_http == 404


def test_eliminar_sena_borra_prototipo_grabaciones_y_crudos(colecciones) -> None:
    sena = _crear("HOLA", estado="validada")
    assert len(repositorio.listar_senas()) == 1
    repositorio.eliminar_sena(str(sena.id))
    assert repositorio.listar_senas() == []
    assert qdrant.listar(qdrant.COLECCION_SENAS, {"sena_id": str(sena.id)}) == []
    assert repositorio.grabaciones_crudas(str(sena.id)) == []
    with pytest.raises(ErrorApi) as e:
        repositorio.eliminar_sena(str(sena.id))
    assert e.value.estado_http == 404
