# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.5
from __future__ import annotations

import pytest

from backend.core import qdrant
from backend.core.qdrant import COLECCION_GESTOS, COLECCION_SENAS, DIMENSION
from backend.playground.vectores import RepositorioEnMemoria, RepositorioQdrant


def _vec(i: int) -> list[float]:
    v = [0.0] * DIMENSION
    v[i] = 1.0
    return v


@pytest.fixture(params=["memoria", "qdrant"])
def repo(request: pytest.FixtureRequest):
    if request.param == "qdrant":
        qdrant.crear_colecciones()
        return RepositorioQdrant()
    return RepositorioEnMemoria()


def test_buscar_filtra_por_usuario_y_version(repo) -> None:
    repo.guardar(_vec(0), "ana", "g1", "v1")
    repo.guardar(_vec(0), "luis", "g2", "v1")
    repo.guardar(_vec(0), "ana", "g3", "v2")
    res = repo.buscar(_vec(0), "ana", "v1", 10)
    assert [r.payload["gesto_id"] for r in res] == ["g1"]
    assert res[0].similitud == pytest.approx(1.0)


def test_payload_exacto_y_orden_por_similitud(repo) -> None:
    repo.guardar(_vec(1), "ana", "g1", "v1")
    repo.guardar(_vec(0), "ana", "g2", "v1")
    res = repo.buscar(_vec(0), "ana", "v1", 10)
    assert [r.payload["gesto_id"] for r in res] == ["g2", "g1"]
    assert set(res[0].payload) == {"usuario_id", "gesto_id", "version_codificador"}


def test_borrar_gesto_quita_todas_sus_grabaciones(repo) -> None:
    for _ in range(3):
        repo.guardar(_vec(0), "ana", "g1", "v1")
    repo.guardar(_vec(0), "ana", "g2", "v1")
    repo.borrar_gesto("g1")
    assert [r.payload["gesto_id"] for r in repo.buscar(_vec(0), "ana", "v1", 10)] == ["g2"]


def test_qdrant_nunca_escribe_en_senas_lsc() -> None:
    qdrant.crear_colecciones()
    RepositorioQdrant().guardar(_vec(0), "ana", "g1", "v1")
    assert qdrant.listar(COLECCION_SENAS) == []
    assert len(qdrant.listar(COLECCION_GESTOS)) == 1
