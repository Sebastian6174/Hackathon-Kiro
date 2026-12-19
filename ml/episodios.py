# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 12. Episodios N señas × K ejemplos para el meta-entrenamiento, aumento de datos y evaluación por episodios.
"""Herramientas de meta-aprendizaje (red prototípica).

Todo trabaja sobre matrices ya normalizadas por `backend.lsc.normalizer` (T_FIJO × DIM_CUADRO = 32 × 164).
"""
from __future__ import annotations

import math
import random
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from backend.lsc import normalizer as nz

PREFIJO_DELETREO = "DELETREO_"


# ───────────── División de señas ─────────────
def dividir_clases(conteo: dict[str, int], n_prueba: int = 15, n_val: int = 10, semilla: int = 7,
                   min_ejemplos: int = 10) -> dict[str, list[str]]:
    """
    Separa las glosas en entrenamiento, validación y prueba. Las de prueba se escogen entre palabras (no
    letras del deletreo) y nunca se ven al entrenar. Determinista con la misma semilla y los mismos datos.
    """
    utiles = sorted(g for g, n in conteo.items() if n >= min_ejemplos)
    palabras = [g for g in utiles if not g.startswith(PREFIJO_DELETREO)]
    rnd = random.Random(semilla)
    n_prueba = min(n_prueba, max(2, len(palabras) // 3))
    prueba = sorted(rnd.sample(palabras, n_prueba)) if len(palabras) >= 2 else []
    resto = [g for g in utiles if g not in prueba]
    n_val = min(n_val, max(2, len(resto) // 6)) if len(resto) >= 4 else 0
    val = sorted(rnd.sample(resto, n_val)) if n_val else []
    train = [g for g in resto if g not in val]
    return {"entrenamiento": train, "validacion": val, "prueba": prueba}


# ───────────── Episodios ─────────────
class MuestreadorEpisodios:
    """Episodios de `n_way` señas con `k_shot` ejemplos de soporte y `q_query` de consulta cada una."""

    def __init__(self, por_clase: dict[str, np.ndarray], n_way: int, k_shot: int, q_query: int, semilla: int = 0):
        self.validas = [g for g, xs in por_clase.items() if len(xs) >= k_shot + q_query]
        if len(self.validas) < 2:
            raise ValueError(f"Hacen falta al menos 2 señas con {k_shot + q_query} ejemplos; hay {len(self.validas)}")
        self.por_clase = por_clase
        self.n_way = min(n_way, len(self.validas))
        self.k, self.q = k_shot, q_query
        self.rng = random.Random(semilla)

    def episodio(self) -> tuple[list[str], np.ndarray, np.ndarray]:
        """(señas, soporte (N, K, T, D), consulta (N, Q, T, D))."""
        clases = self.rng.sample(self.validas, self.n_way)
        soporte, consulta = [], []
        for c in clases:
            idx = self.rng.sample(range(len(self.por_clase[c])), self.k + self.q)
            xs = self.por_clase[c][idx]
            soporte.append(xs[: self.k])
            consulta.append(xs[self.k:])
        return clases, np.stack(soporte), np.stack(consulta)


# ───────────── Aumento de datos ─────────────
def aumentar(x: np.ndarray, rng: np.random.Generator) -> np.ndarray:
    """
    Aumentos suaves sobre un lote (B, T, 164) con la disposición de `normalizer.py`:
    rotación pequeña en el plano (igual para pose y manos), escala de la pose, ruido y desfase temporal.
    Las manos ausentes siguen en cero.
    """
    x = x.copy()
    b, t, _ = x.shape
    pose = x[:, :, nz.SL_POSE].reshape(b, t, -1, 3)
    izq = x[:, :, nz.SL_MANO_IZQ].reshape(b, t, 21, 3)
    der = x[:, :, nz.SL_MANO_DER].reshape(b, t, 21, 3)
    presencia = x[:, :, nz.SL_PRESENCIA]
    ang = rng.uniform(-0.15, 0.15, size=b)
    c, s = np.cos(ang)[:, None, None], np.sin(ang)[:, None, None]
    for arr, ruido in ((pose, 0.01), (izq, 0.02), (der, 0.02)):
        x0, y0 = arr[..., 0].copy(), arr[..., 1].copy()
        arr[..., 0] = c * x0 - s * y0
        arr[..., 1] = s * x0 + c * y0
        arr += rng.normal(0, ruido, size=arr.shape).astype(np.float32)
    pose *= rng.uniform(0.9, 1.1, size=(b, 1, 1, 1)).astype(np.float32)
    izq *= presencia[:, :, 0, None, None]
    der *= presencia[:, :, 1, None, None]
    x[:, :, nz.SL_POSE] = pose.reshape(b, t, -1)
    x[:, :, nz.SL_MANO_IZQ] = izq.reshape(b, t, -1)
    x[:, :, nz.SL_MANO_DER] = der.reshape(b, t, -1)
    desfase = int(rng.integers(-2, 3))
    if desfase > 0:
        x = np.concatenate([np.repeat(x[:, :1], desfase, axis=1), x[:, :-desfase]], axis=1)
    elif desfase < 0:
        x = np.concatenate([x[:, -desfase:], np.repeat(x[:, -1:], -desfase, axis=1)], axis=1)
    return x.astype(np.float32)


# ───────────── Evaluación por episodios ─────────────
@dataclass
class ResultadoEvaluacion:
    precision: float                 # top 1 media por episodio
    ic95: tuple[float, float]        # intervalo de confianza del 95 % de la media
    n_way: int
    k_shot: int
    episodios: int
    consultas: int
    tasa_desconocida_conocidas: float   # consultas de señas conocidas que el umbral marcaría "desconocida"
    tasa_desconocida_nuevas: float      # consultas de una seña sin prototipo que el umbral marcaría "desconocida"
    umbral: float
    dist_aciertos_p95: float = math.nan
    dist_nuevas_p05: float = math.nan
    extra: dict = field(default_factory=dict)

    def resumen(self) -> dict:
        return {
            "precision": round(self.precision, 4), "ic95": [round(v, 4) for v in self.ic95],
            "n_way": self.n_way, "k_shot": self.k_shot, "episodios": self.episodios, "consultas": self.consultas,
            "umbral": self.umbral,
            "tasa_desconocida_conocidas": round(self.tasa_desconocida_conocidas, 4),
            "tasa_desconocida_nuevas": round(self.tasa_desconocida_nuevas, 4),
            "dist_aciertos_p95": round(self.dist_aciertos_p95, 4) if not math.isnan(self.dist_aciertos_p95) else None,
            "dist_nuevas_p05": round(self.dist_nuevas_p05, 4) if not math.isnan(self.dist_nuevas_p05) else None,
        }


def _unit(v: np.ndarray) -> np.ndarray:
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def evaluar_episodios(vectores: Callable[[np.ndarray], np.ndarray], por_clase: dict[str, np.ndarray],
                      k_shot: int = 5, episodios: int = 200, umbral: float = 0.35, n_way: int | None = None,
                      semilla: int = 0) -> ResultadoEvaluacion:
    """
    Cada episodio: `k_shot` ejemplos de soporte por seña forman el prototipo y el resto son consultas.
    `vectores`: (M, T, D) → (M, 128). Además, en cada episodio una seña se deja sin prototipo para medir
    cuántas de sus consultas detecta el umbral como "desconocida".
    """
    clases = [g for g, xs in por_clase.items() if len(xs) >= k_shot + 1]
    if len(clases) < 2:
        raise ValueError(f"Hacen falta al menos 2 señas con {k_shot + 1} ejemplos para evaluar")
    n_way = min(n_way or len(clases), len(clases))
    V = {g: _unit(np.asarray(vectores(por_clase[g]), dtype=np.float32)) for g in clases}
    rng = random.Random(semilla)
    precisiones, dist_ok, dist_nuevas, rechazos_conocidas, consultas_total = [], [], [], [], 0
    for _ in range(episodios):
        elegidas = rng.sample(clases, n_way)
        protos, consultas = [], []
        for ci, g in enumerate(elegidas):
            idx = list(range(len(V[g])))
            rng.shuffle(idx)
            protos.append(_unit(V[g][idx[:k_shot]].mean(axis=0)))
            consultas += [(ci, V[g][i]) for i in idx[k_shot:]]
        P = np.stack(protos)
        aciertos = []
        for ci, v in consultas:
            sim = P @ v
            j = int(sim.argmax())
            d = 1.0 - float(sim[j])
            aciertos.append(j == ci)
            rechazos_conocidas.append(d > umbral)
            if j == ci:
                dist_ok.append(d)
        precisiones.append(float(np.mean(aciertos)))
        consultas_total += len(consultas)
        # Seña "nueva": se quita su prototipo y se miden sus consultas contra el resto
        if n_way >= 3:
            fuera = rng.randrange(n_way)
            P2 = np.delete(P, fuera, axis=0)
            for ci, v in consultas:
                if ci == fuera:
                    dist_nuevas.append(1.0 - float((P2 @ v).max()))
    media = float(np.mean(precisiones))
    error = 1.96 * float(np.std(precisiones, ddof=1)) / math.sqrt(len(precisiones)) if len(precisiones) > 1 else 0.0
    return ResultadoEvaluacion(
        precision=media, ic95=(max(0.0, media - error), min(1.0, media + error)), n_way=n_way, k_shot=k_shot,
        episodios=episodios, consultas=consultas_total, umbral=umbral,
        tasa_desconocida_conocidas=float(np.mean(rechazos_conocidas)) if rechazos_conocidas else math.nan,
        tasa_desconocida_nuevas=float(np.mean([d > umbral for d in dist_nuevas])) if dist_nuevas else math.nan,
        dist_aciertos_p95=float(np.percentile(dist_ok, 95)) if dist_ok else math.nan,
        dist_nuevas_p05=float(np.percentile(dist_nuevas, 5)) if dist_nuevas else math.nan,
    )
