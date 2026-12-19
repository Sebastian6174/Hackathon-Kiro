# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 9 y 12. Carga de demo idempotente y recálculo de vectores al cambiar el codificador.
from __future__ import annotations

import pytest

from backend.core import qdrant
from backend.core.config import obtener_config
from backend.core.schemas import SenaNueva
from backend.lsc import datos_demo, encoder, ensenar, recalcular, repositorio
from backend.lsc.reconocer import reconocer
from backend.tests.conftest import generar_secuencia


def _escribir_demo(glosas: dict[str, int]) -> None:
    for glosa, forma in glosas.items():
        carpeta = obtener_config().data_dir / "demo" / glosa
        carpeta.mkdir(parents=True)
        for n in range(5):
            secuencia = generar_secuencia(forma=forma, ruido=0.003, semilla=n)
            (carpeta / f"{n}.json").write_text(secuencia.model_dump_json(), encoding="utf-8")


def test_carga_demo_validada_e_idempotente(colecciones) -> None:
    _escribir_demo({"DOLOR": 1, "CABEZA": 2})
    assert datos_demo.cargar_demo(origen="prueba") == {"CABEZA": "cargada", "DOLOR": "cargada"}
    senas = repositorio.listar_senas(estado="validada")
    assert sorted(s.glosa for s in senas) == ["CABEZA", "DOLOR"]
    assert all(s.autor_id == "dataset:prueba" for s in senas)
    assert datos_demo.cargar_demo(origen="prueba") == {"CABEZA": "ya existía", "DOLOR": "ya existía"}
    assert len(repositorio.listar_senas()) == 2
    assert reconocer(generar_secuencia(forma=1, ruido=0.003, semilla=9)).candidatos[0].glosa == "DOLOR"


def test_glosa_con_pocas_grabaciones_se_informa(colecciones) -> None:
    _escribir_demo({"TOS": 3})
    for archivo in list((obtener_config().data_dir / "demo" / "TOS").glob("*.json"))[:2]:
        archivo.unlink()
    assert datos_demo.cargar_demo(origen="prueba") == {"TOS": "Se necesitan 5 grabaciones de la seña"}


def test_recalcular_al_cambiar_version(colecciones, monkeypatch: pytest.MonkeyPatch) -> None:
    grabaciones = [generar_secuencia(forma=1, ruido=0.003, semilla=s) for s in range(5)]
    sena = ensenar.ensenar(SenaNueva(glosa="DOLOR", grabaciones=grabaciones), "dataset:prueba", estado="validada")
    monkeypatch.setattr(encoder, "VERSION_CODIFICADOR", "gru-prueba")
    assert reconocer(grabaciones[0]).estado == "desconocida"  # vectores de otra versión
    assert recalcular.recalcular() == 1
    versiones = {p.payload["version_codificador"] for p in qdrant.listar(qdrant.COLECCION_SENAS, {"sena_id": str(sena.id)})}
    assert versiones == {"gru-prueba"}
    assert reconocer(grabaciones[0]).estado == "reconocida"
    assert recalcular.recalcular() == 0
