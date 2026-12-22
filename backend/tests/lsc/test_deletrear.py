# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 11. POST /deletrear con un clasificador falso: estabilidad, repeticiones, pausas y movimiento.
from __future__ import annotations

from collections.abc import Iterator

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.core.schemas import Cuadro, Secuencia
from backend.lsc import deletrear
from backend.lsc.normalizer import normalizar_mano
from backend.tests.conftest import generar_secuencia

FORMAS = {"A": 1, "B": 2}


class _Falso:
    def __init__(self) -> None:
        self.classes_ = np.array(list(FORMAS))
        self.plantillas = np.stack(
            [normalizar_mano(generar_secuencia(forma=f, cuadros=1).cuadros[0].mano_derecha) for f in FORMAS.values()]
        )

    def predict_proba(self, x: np.ndarray) -> np.ndarray:
        d = np.linalg.norm(x[:, None, :] - self.plantillas[None], axis=2)
        e = np.exp(-d * 5)
        return e / e.sum(axis=1, keepdims=True)


@pytest.fixture(autouse=True)
def clasificador() -> Iterator[None]:
    deletrear.establecer_clasificador(_Falso())
    yield
    deletrear.establecer_clasificador(None)


def _letra(letra: str, n: int, **k) -> list[Cuadro]:
    return list(generar_secuencia(forma=FORMAS[letra], cuadros=n, recorrido=0.0, **k).cuadros)


def _pausa(n: int) -> list[Cuadro]:
    return list(generar_secuencia(cuadros=n, con_manos=0).cuadros)


def _enviar(cliente: TestClient, *partes: list[Cuadro]) -> dict:
    cuadros = [c for parte in partes for c in parte]
    secuencia = Secuencia(cuadros=[c.model_copy(update={"t_ms": i * 33}) for i, c in enumerate(cuadros)])
    r = cliente.post("/deletrear", json=secuencia.model_dump())
    assert r.status_code == 200, r.text
    return r.json()


def test_letra_estable(cliente: TestClient) -> None:
    resultado = _enviar(cliente, _letra("A", 10))
    assert [x["letra"] for x in resultado["letras"]] == ["A"]
    assert resultado["letras"][0]["t_inicio_ms"] == 0 and resultado["letras"][0]["t_fin_ms"] == 9 * 33
    assert resultado["palabra_sugerida"] == "A"


def test_pocos_cuadros_no_emiten(cliente: TestClient) -> None:
    assert _enviar(cliente, _letra("A", 7))["letras"] == []


def test_palabra(cliente: TestClient) -> None:
    resultado = _enviar(cliente, _letra("A", 10), _letra("B", 10), _letra("A", 10))
    assert [x["letra"] for x in resultado["letras"]] == ["A", "B", "A"]
    assert resultado["palabra_sugerida"] == "Aba"


def test_repetir_requiere_pausa(cliente: TestClient) -> None:
    assert len(_enviar(cliente, _letra("A", 20))["letras"]) == 1
    assert len(_enviar(cliente, _letra("A", 10), _pausa(2), _letra("A", 10))["letras"]) == 1
    assert len(_enviar(cliente, _letra("A", 10), _pausa(5), _letra("A", 10))["letras"]) == 2


def test_mano_en_movimiento_no_emite(cliente: TestClient) -> None:
    cuadros = list(generar_secuencia(forma=1, cuadros=20, recorrido=0.6).cuadros)
    assert _enviar(cliente, cuadros)["letras"] == []


def test_sin_modelo_es_503(cliente: TestClient, monkeypatch: pytest.MonkeyPatch, tmp_path) -> None:
    from backend.core.config import obtener_config

    deletrear.establecer_clasificador(None)
    monkeypatch.setenv("LETRAS_PATH", str(tmp_path / "no-existe.joblib"))
    obtener_config.cache_clear()
    r = cliente.post("/deletrear", json=generar_secuencia(cuadros=10).model_dump())
    assert r.status_code == 503 and r.json()["codigo"] == "letras_no_disponibles"


def test_clasificador_numpy_npz_produce_probabilidades_validas() -> None:
    from pathlib import Path

    ruta_npz = Path("ml/modelos/letras.npz")
    if not ruta_npz.is_file():
        pytest.skip("letras.npz no disponible")
    clf = deletrear._ClasificadorMLPNumpy(ruta_npz)
    probs = clf.predict_proba(np.zeros((3, 63), dtype=np.float32))
    assert probs.shape == (3, len(clf.classes_))
    assert np.allclose(probs.sum(axis=1), 1.0, atol=1e-5)
    assert np.all(probs >= 0.0)

