# Compartido · lo cambia cualquiera avisando al equipo
# Tarea 1.4 de lsc-core. Fixtures: Qdrant en memoria, DATA_DIR temporal, cliente FastAPI y secuencias sintéticas.
from __future__ import annotations

from collections.abc import Callable, Iterator

import numpy as np
import pytest
from fastapi.testclient import TestClient

from backend.core import qdrant
from backend.core.config import obtener_config
from backend.core.schemas import Cuadro, Punto, Secuencia


@pytest.fixture(autouse=True)
def entorno_aislado(monkeypatch: pytest.MonkeyPatch, tmp_path) -> Iterator[None]:
    monkeypatch.setattr("backend.core.config.RUTA_ENV", tmp_path / "sin.env")  # no leer el .env real
    monkeypatch.setenv("QDRANT_URL", ":memory:")
    monkeypatch.setenv("DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("ENCODER_PATH", str(tmp_path / "no-existe.pt"))
    obtener_config.cache_clear()
    qdrant.reiniciar_cliente()
    from backend.lsc import encoder

    encoder.cargar_codificador()
    yield
    qdrant.reiniciar_cliente()
    obtener_config.cache_clear()


@pytest.fixture
def cliente() -> Iterator[TestClient]:
    from backend.main import crear_app

    with TestClient(crear_app()) as c:
        yield c


def _puntos(arr: np.ndarray) -> list[Punto]:
    return [Punto(x=float(x), y=float(y), z=float(z)) for x, y, z in arr]


def _pose_base() -> np.ndarray:
    pose = np.zeros((33, 3), dtype=np.float64)
    pose[:, :2] = 0.5
    pose[11] = (0.6, 0.5, 0.0)  # hombro izquierdo (a la derecha de la imagen)
    pose[12] = (0.4, 0.5, 0.0)
    pose[13], pose[14] = (0.65, 0.65, 0.0), (0.35, 0.65, 0.0)
    pose[15], pose[16] = (0.62, 0.75, 0.0), (0.38, 0.75, 0.0)
    for i in range(17, 23):
        pose[i] = pose[15 + (i % 2 == 0)] + (0.01, 0.02, 0.0)
    pose[23], pose[24] = (0.57, 0.85, 0.0), (0.43, 0.85, 0.0)
    return pose


def _mano(forma: int, muneca: np.ndarray, tam: float) -> np.ndarray:
    rng = np.random.default_rng(1000 + forma)
    plantilla = rng.normal(0, 0.5, (21, 3))
    plantilla[0] = 0
    plantilla[9] = (0.0, -1.0, 0.0)  # base del dedo medio a distancia 1
    return muneca + plantilla * tam


GeneradorSecuencia = Callable[..., Secuencia]


def generar_secuencia(
    forma: int = 0,
    movimiento: float = 0,
    cuadros: int = 30,
    con_manos: int | None = None,
    ruido: float = 0.0,
    semilla: int = 0,
    desplazamiento: tuple[float, float] = (0.0, 0.0),
    escala: float = 1.0,
    posicion: tuple[float, float] = (0.0, 0.0),
    recorrido: float = 0.15,
) -> Secuencia:
    """Secuencia sintética reproducible.

    forma: forma de la mano derecha; movimiento: dirección (radianes) de la trayectoria de la muñeca;
    posicion: desplazamiento de la muñeca respecto al torso; ruido: desviación del ruido gaussiano;
    desplazamiento, escala: transformación global de la imagen (no debe cambiar nada tras normalizar).
    """
    rng = np.random.default_rng(semilla)
    direccion = np.array([np.cos(movimiento), np.sin(movimiento), 0.0]) * recorrido
    con_manos = cuadros if con_manos is None else con_manos
    desp = np.array([*desplazamiento, 0.0])

    def ajuste(a: np.ndarray) -> np.ndarray:
        return (a - 0.5) * escala + 0.5 + desp

    lista: list[Cuadro] = []
    for i in range(cuadros):
        avance = i / max(cuadros - 1, 1)
        pose = _pose_base()
        pose[16] = pose[16] + np.array([*posicion, 0.0]) + direccion * avance
        mano = _mano(forma, pose[16], 0.05) if i < con_manos else None
        lista.append(
            Cuadro(
                t_ms=i * 33,
                pose=_puntos(ajuste(pose) + rng.normal(0, ruido, pose.shape)),
                mano_izquierda=None,
                mano_derecha=_puntos(ajuste(mano) + rng.normal(0, ruido, mano.shape)) if mano is not None else None,
            )
        )
    return Secuencia(cuadros=lista)


@pytest.fixture
def hacer_secuencia() -> GeneradorSecuencia:
    return generar_secuencia


@pytest.fixture
def colecciones() -> None:
    qdrant.crear_colecciones()


USUARIO = {"X-Usuario-Id": "autora"}
