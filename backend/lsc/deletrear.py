# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 11. Letras estáticas del alfabeto de la LSC: clasificación por cuadro y segmentación por estabilidad.
from __future__ import annotations

import logging
import threading
from dataclasses import dataclass, field
from typing import Any, Protocol

import numpy as np

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi
from backend.core.schemas import Cuadro, Letra, ResultadoDeletreo, Secuencia
from backend.lsc.normalizer import BASE_MEDIO, MUNECA_MANO, normalizar_mano

log = logging.getLogger(__name__)

CONFIANZA_MINIMA = 0.6
MOVIMIENTO_MAXIMO = 0.05  # desplazamiento de la muñeca por cuadro, en tamaños de mano
CUADROS_PAUSA = 5  # cuadros sin mano que permiten repetir la misma letra
CUADROS_CAMBIO = 3  # cuadros de otra letra que permiten repetir la anterior


class Clasificador(Protocol):
    classes_: Any

    def predict_proba(self, x: np.ndarray) -> np.ndarray: ...


_clasificador: Clasificador | None = None
_candado = threading.Lock()


def establecer_clasificador(clasificador: Clasificador | None) -> None:
    global _clasificador
    with _candado:
        _clasificador = clasificador


def _obtener_clasificador() -> Clasificador:
    global _clasificador
    with _candado:
        if _clasificador is None:
            ruta = obtener_config().letras_path
            try:
                import joblib

                # joblib usa pickle: solo se carga el archivo local del equipo (LETRAS_PATH), nunca uno subido.
                _clasificador = joblib.load(ruta)
            except Exception as exc:
                log.warning("Modelo de letras no disponible (%s)", type(exc).__name__)
                raise ErrorApi(
                    "letras_no_disponibles", "El deletreo no está disponible en este momento", 503
                ) from exc
        return _clasificador


def _mano_dominante(cuadro: Cuadro) -> tuple[np.ndarray, np.ndarray, float] | None:
    """(rasgos de 63, muñeca en la imagen, tamaño de la mano) o None si no hay mano utilizable."""
    for mano, espejo in ((cuadro.mano_derecha, False), (cuadro.mano_izquierda, True)):
        if mano is None:
            continue
        crudo = np.array([[p.x, p.y, p.z] for p in mano], dtype=np.float32)
        tam = float(np.linalg.norm(crudo[BASE_MEDIO] - crudo[MUNECA_MANO]))
        try:
            return normalizar_mano(mano, espejo=espejo), crudo[MUNECA_MANO], tam
        except ValueError:
            continue
    return None


@dataclass
class _Racha:
    letra: str = ""
    inicio_ms: int = 0
    fin_ms: int = 0
    confianzas: list[float] = field(default_factory=list)
    emitida: Letra | None = None


def deletrear(secuencia: Secuencia) -> ResultadoDeletreo:
    clasificador = _obtener_clasificador()
    estables = obtener_config().cuadros_estables
    manos = [_mano_dominante(c) for c in secuencia.cuadros]
    indices = [i for i, m in enumerate(manos) if m is not None]
    probabilidades: dict[int, np.ndarray] = {}
    if indices:
        x = np.stack([manos[i][0] for i in indices])  # type: ignore[index]
        probabilidades = dict(zip(indices, clasificador.predict_proba(x), strict=True))
    clases = [str(c) for c in clasificador.classes_]

    letras: list[Letra] = []
    racha = _Racha()
    ultima: str | None = None  # última letra emitida; None = se puede repetir cualquier letra
    sin_mano = 0
    muneca_anterior: np.ndarray | None = None
    for i, cuadro in enumerate(secuencia.cuadros):
        mano = manos[i]
        if mano is None:
            sin_mano += 1
            if sin_mano >= CUADROS_PAUSA:
                ultima = None
            racha, muneca_anterior = _Racha(), None
            continue
        sin_mano = 0
        _, muneca, tam = mano
        quieta = muneca_anterior is None or float(np.linalg.norm(muneca - muneca_anterior)) < MOVIMIENTO_MAXIMO * tam
        muneca_anterior = muneca
        if not quieta:
            racha = _Racha()  # la mano se mueve: no hay letra estática
            continue
        proba = probabilidades[i]
        letra = clases[int(np.argmax(proba))]
        if letra != racha.letra:
            racha = _Racha(letra=letra, inicio_ms=cuadro.t_ms)
        racha.confianzas.append(float(np.max(proba)))
        racha.fin_ms = cuadro.t_ms
        if len(racha.confianzas) >= CUADROS_CAMBIO and racha.letra != ultima:
            ultima = None  # otra letra sostenida: después se puede repetir la anterior
        confianza = float(np.mean(racha.confianzas))
        if racha.emitida is not None:
            racha.emitida.t_fin_ms = cuadro.t_ms
        elif len(racha.confianzas) >= estables and confianza >= CONFIANZA_MINIMA and racha.letra != ultima:
            racha.emitida = Letra(
                letra=racha.letra, confianza=round(confianza, 3), t_inicio_ms=racha.inicio_ms, t_fin_ms=racha.fin_ms
            )
            letras.append(racha.emitida)
            ultima = racha.letra
    palabra = "".join(letra.letra for letra in letras).capitalize()
    return ResultadoDeletreo(letras=letras, palabra_sugerida=palabra)
