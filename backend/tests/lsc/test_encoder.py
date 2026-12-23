# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 3. Salida de 128 con norma 1; misma entrada, mismo vector; plan B sin modelo.
from __future__ import annotations

import numpy as np
import pytest

from backend.lsc import encoder


def _coseno(a: list[float], b: list[float]) -> float:
    return float(np.dot(a, b))


def test_dimension_y_norma(hacer_secuencia) -> None:
    vector = encoder.embed(hacer_secuencia())
    assert len(vector) == 128
    assert np.linalg.norm(vector) == pytest.approx(1.0, abs=1e-6)


def test_determinista(hacer_secuencia) -> None:
    primero = encoder.embed(hacer_secuencia(semilla=3))
    segundo = encoder.embed(hacer_secuencia(semilla=3))
    assert primero == segundo


def test_misma_sena_mas_cerca_que_otra(hacer_secuencia) -> None:
    base = encoder.embed(hacer_secuencia(forma=1, movimiento=0, ruido=0.002, semilla=1))
    repeticion = encoder.embed(hacer_secuencia(forma=1, movimiento=0, ruido=0.002, semilla=2))
    otra_forma = encoder.embed(hacer_secuencia(forma=5, movimiento=0, ruido=0.002, semilla=2))
    otro_movimiento = encoder.embed(hacer_secuencia(forma=1, movimiento=3, ruido=0.002, semilla=2))
    assert _coseno(base, repeticion) > _coseno(base, otra_forma)
    assert _coseno(base, repeticion) > _coseno(base, otro_movimiento)


def test_plan_b_sin_modelo(tmp_path) -> None:
    assert encoder.cargar_codificador(tmp_path / "no-existe.pt") == "planb-v1"
    assert encoder.version_codificador() == "planb-v1"


def test_modelo_ilegible_vuelve_al_plan_b(tmp_path) -> None:
    roto = tmp_path / "encoder.pt"
    roto.write_bytes(b"no es un modelo")
    assert encoder.cargar_codificador(roto) == "planb-v1"


def test_rechaza_matriz_con_forma_incorrecta() -> None:
    with pytest.raises(ValueError):
        encoder.embed_normalizado(np.zeros((10, 164), dtype=np.float32))


def test_codificador_numpy_npz_sin_pytorch() -> None:
    from pathlib import Path

    ruta_npz = Path("ml/modelos/encoder.npz")
    if not ruta_npz.is_file():
        pytest.skip("encoder.npz no disponible")
    version = encoder.cargar_codificador(ruta_npz)
    assert version.startswith("gru-")
    vec = encoder.embed_normalizado(np.ones((32, 164), dtype=np.float32) * 0.1)
    assert vec.shape == (128,)
    assert np.linalg.norm(vec) == pytest.approx(1.0, abs=1e-5)

