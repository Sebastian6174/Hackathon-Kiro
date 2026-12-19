# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.3. Cliente de Qdrant en memoria.
from __future__ import annotations

import numpy as np
import pytest

from backend.core import qdrant


def _vector(semilla: int) -> list[float]:
    v = np.random.default_rng(semilla).standard_normal(qdrant.DIMENSION)
    return (v / np.linalg.norm(v)).tolist()


def test_crear_colecciones_es_idempotente() -> None:
    qdrant.crear_colecciones()
    qdrant.crear_colecciones()
    cliente = qdrant.obtener_cliente()
    for nombre in qdrant.COLECCIONES:
        assert cliente.collection_exists(nombre)


def test_guardar_y_buscar_con_filtros() -> None:
    qdrant.crear_colecciones()
    v = _vector(1)
    id_validada = qdrant.guardar(qdrant.COLECCION_SENAS, v, {"tipo": "prototipo", "estado": "validada", "glosa": "DOLOR"})
    qdrant.guardar(qdrant.COLECCION_SENAS, v, {"tipo": "prototipo", "estado": "pendiente", "glosa": "DOLOR"})
    qdrant.guardar(qdrant.COLECCION_SENAS, _vector(2), {"tipo": "prototipo", "estado": "validada", "glosa": "CABEZA"})

    vecinos = qdrant.buscar(qdrant.COLECCION_SENAS, v, {"tipo": "prototipo", "estado": "validada"}, limite=3)
    assert len(vecinos) == 2
    assert vecinos[0].id == id_validada
    assert vecinos[0].distancia == pytest.approx(0.0, abs=1e-5)
    assert vecinos[0].similitud >= vecinos[1].similitud
    assert all(x.payload["estado"] == "validada" for x in vecinos)


def test_colecciones_separadas() -> None:
    qdrant.crear_colecciones()
    qdrant.guardar(qdrant.COLECCION_GESTOS, _vector(3), {"usuario_id": "u1"})
    assert qdrant.buscar(qdrant.COLECCION_SENAS, _vector(3)) == []


def test_obtener_listar_y_actualizar_payload() -> None:
    qdrant.crear_colecciones()
    ids = [qdrant.guardar(qdrant.COLECCION_SENAS, _vector(i), {"sena_id": "s1", "estado": "pendiente"}) for i in range(3)]
    qdrant.actualizar_payload(qdrant.COLECCION_SENAS, ids[:2], {"estado": "validada"})
    validadas = qdrant.listar(qdrant.COLECCION_SENAS, {"estado": "validada"})
    assert {x.id for x in validadas} == set(ids[:2])
    punto = qdrant.obtener(qdrant.COLECCION_SENAS, ids[0])
    assert punto is not None and punto.payload == {"sena_id": "s1", "estado": "validada"}
    assert qdrant.obtener(qdrant.COLECCION_SENAS, "00000000-0000-0000-0000-000000000000") is None


def test_guardar_varios_inserta_en_lote() -> None:
    qdrant.crear_colecciones()
    ids = qdrant.guardar_varios(
        qdrant.COLECCION_SENAS,
        [
            (_vector(10), {"sena_id": "lote-1", "tipo": "grabacion"}, None),
            (_vector(11), {"sena_id": "lote-1", "tipo": "prototipo"}, "00000000-0000-0000-0000-000000000010"),
        ],
    )
    assert len(ids) == 2
    assert ids[1] == "00000000-0000-0000-0000-000000000010"
    assert len(qdrant.listar(qdrant.COLECCION_SENAS, {"sena_id": "lote-1"})) == 2


def test_normalizar_url_cambia_localhost_a_ipv4() -> None:
    assert qdrant._normalizar_url("http://localhost:6333") == "http://127.0.0.1:6333"
    assert qdrant._normalizar_url("http://127.0.0.1:6333") == "http://127.0.0.1:6333"
    assert qdrant._normalizar_url(":memory:") == ":memory:"


def test_rechaza_dimension_y_coleccion_desconocidas() -> None:
    qdrant.crear_colecciones()
    with pytest.raises(ValueError):
        qdrant.guardar(qdrant.COLECCION_SENAS, [0.1] * 10, {})
    with pytest.raises(ValueError):
        qdrant.buscar("otra", _vector(1))


def test_qdrant_caido_responde_503(monkeypatch: pytest.MonkeyPatch) -> None:
    from backend.core.config import obtener_config
    from backend.core.errors import ErrorApi

    monkeypatch.setenv("QDRANT_URL", "http://127.0.0.1:1")
    obtener_config.cache_clear()
    qdrant.reiniciar_cliente()
    with pytest.raises(ErrorApi) as error:
        qdrant.crear_colecciones()
    assert error.value.estado_http == 503
    assert error.value.codigo == "almacen_no_disponible"


def test_crear_colecciones_completa_indices_faltantes(monkeypatch: pytest.MonkeyPatch) -> None:
    """Si un arranque anterior se cortó, la colección existe pero le faltan índices."""

    class _Info:
        def __init__(self, campos: list[str]) -> None:
            self.payload_schema = dict.fromkeys(campos)

    creados: list[tuple[str, str]] = []

    class _ClienteFalso:
        def collection_exists(self, nombre: str) -> bool:
            return True

        def get_collection(self, nombre: str) -> _Info:
            return _Info(["tipo", "estado"])

        def create_payload_index(self, nombre: str, field_name: str, field_schema: object) -> None:
            creados.append((nombre, field_name))

    monkeypatch.setattr(qdrant, "obtener_cliente", lambda: _ClienteFalso())
    qdrant.crear_colecciones()
    faltantes = set(qdrant.CAMPOS_INDICE) - {"tipo", "estado"}
    for nombre in qdrant.COLECCIONES:
        assert {c for n, c in creados if n == nombre} == faltantes
