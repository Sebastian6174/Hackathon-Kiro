# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 2. Casos con valores conocidos y secuencias sin manos.
from __future__ import annotations

import numpy as np
import pytest

from backend.core.schemas import Cuadro, Secuencia
from backend.lsc import normalizer as nz


def test_forma_y_remuestreo(hacer_secuencia) -> None:
    for cuadros in (1, 10, 30, 90):
        assert nz.normalizar(hacer_secuencia(cuadros=cuadros)).shape == (nz.T_FIJO, nz.DIM_CUADRO)
    assert nz.normalizar(hacer_secuencia(), t=16).shape == (16, nz.DIM_CUADRO)
    assert nz.DIM_CUADRO == 164


def test_hombros_en_el_origen_a_distancia_uno(hacer_secuencia) -> None:
    cuadro = hacer_secuencia(cuadros=1).cuadros[0]
    pose = nz.cuadro_a_vector(cuadro)[nz.SL_POSE].reshape(-1, 3)
    hombro_izq, hombro_der = pose[0], pose[1]  # puntos 11 y 12
    np.testing.assert_allclose((hombro_izq + hombro_der) / 2, 0, atol=1e-6)
    assert np.linalg.norm(hombro_izq - hombro_der) == pytest.approx(1.0, abs=1e-5)


def test_invariante_a_traslacion_y_escala(hacer_secuencia) -> None:
    base = nz.normalizar(hacer_secuencia(forma=2, movimiento=1))
    movida = nz.normalizar(hacer_secuencia(forma=2, movimiento=1, desplazamiento=(0.1, -0.05), escala=0.7))
    np.testing.assert_allclose(base, movida, atol=1e-4)


def test_mano_relativa_a_la_muneca_y_escalada(hacer_secuencia) -> None:
    vector = nz.cuadro_a_vector(hacer_secuencia(cuadros=1).cuadros[0])
    mano = vector[nz.SL_MANO_DER].reshape(21, 3)
    np.testing.assert_allclose(mano[0], 0, atol=1e-6)
    assert np.linalg.norm(mano[9]) == pytest.approx(1.0, abs=1e-5)


def test_mano_ausente_es_cero_con_presencia_cero(hacer_secuencia) -> None:
    vector = nz.cuadro_a_vector(hacer_secuencia(cuadros=1).cuadros[0])
    assert not vector[nz.SL_MANO_IZQ].any()
    assert vector[nz.SL_PRESENCIA].tolist() == [0.0, 1.0]
    sin_manos = nz.cuadro_a_vector(hacer_secuencia(cuadros=1, con_manos=0).cuadros[0])
    assert not sin_manos[nz.SL_MANOS].any()
    assert sin_manos[nz.SL_PRESENCIA].tolist() == [0.0, 0.0]


def test_cuadros_sin_pose_se_descartan(hacer_secuencia) -> None:
    secuencia = hacer_secuencia(cuadros=20)
    con_huecos = Secuencia(
        cuadros=[c if i % 3 else Cuadro(t_ms=c.t_ms, pose=None, mano_izquierda=None, mano_derecha=None)
                 for i, c in enumerate(secuencia.cuadros)]
    )
    assert np.isfinite(nz.normalizar(con_huecos)).all()
    vacia = Secuencia(cuadros=[Cuadro(t_ms=0, pose=None, mano_izquierda=None, mano_derecha=None)])
    with pytest.raises(nz.SecuenciaInvalida):
        nz.normalizar(vacia)


def test_remuestreo_lineal_valores_conocidos() -> None:
    matriz = np.array([[0.0], [10.0]], dtype=np.float32)
    salida = nz.remuestrear(matriz, np.array([0.0, 1.0]), 5)
    np.testing.assert_allclose(salida[:, 0], [0, 2.5, 5, 7.5, 10])


def test_cuadros_con_manos(hacer_secuencia) -> None:
    assert nz.cuadros_con_manos(hacer_secuencia(cuadros=20, con_manos=7)) == 7


def test_normalizar_mano_y_espejo(hacer_secuencia) -> None:
    mano = hacer_secuencia(cuadros=1).cuadros[0].mano_derecha
    normal = nz.normalizar_mano(mano)
    espejo = nz.normalizar_mano(mano, espejo=True).reshape(21, 3)
    assert normal.shape == (63,)
    np.testing.assert_allclose(espejo[:, 0], -normal.reshape(21, 3)[:, 0], atol=1e-6)
