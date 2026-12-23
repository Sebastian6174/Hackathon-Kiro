# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 12. Carga LSC-54, LSC50 y LSC70 ya extraídos (formato Secuencia del contrato) y los normaliza con
# backend.lsc.normalizer, exactamente igual que en inferencia.
"""Datos de entrenamiento en el formato `Secuencia` del contrato.

Cada conjunto vive en `<raiz>/<conjunto>/secuencias.jsonl`: una línea JSON por grabación.

    {"glosa": "ROJO", "persona": "03", "dataset": "lsc54", "origen": "Colors/ROJO/p03_1.mp4",
     "secuencia": {"cuadros": [{"t_ms": 0, "pose": [{"x":..,"y":..,"z":..}, ...33] | null,
                                "mano_izquierda": [...21] | null, "mano_derecha": [...21] | null}, ...]}}

Las secuencias se guardan crudas (coordenadas de MediaPipe Holistic, 0 a 1). Se normalizan al cargar con
`backend.lsc.normalizer.normalizar`, así que un cambio en el normalizador no obliga a repetir la extracción.
"""
from __future__ import annotations

import hashlib
import json
import sys
from collections.abc import Iterable, Iterator
from dataclasses import dataclass
from pathlib import Path

import numpy as np

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from backend.lsc import normalizer as nz

ARCHIVO = "secuencias.jsonl"
MIN_CUADROS_CON_MANOS = 8  # igual que POST /reconocer (Requisito 1.4)


# ───────────── Objetos livianos con la forma del contrato (cumplen SecuenciaLike) ─────────────
@dataclass(slots=True)
class Punto:
    x: float
    y: float
    z: float


@dataclass(slots=True)
class Cuadro:
    t_ms: int
    pose: list[Punto] | None
    mano_izquierda: list[Punto] | None
    mano_derecha: list[Punto] | None


@dataclass(slots=True)
class Secuencia:
    cuadros: list[Cuadro]


def _puntos(lista: list | None, n: int) -> list[Punto] | None:
    if not lista or len(lista) != n:
        return None
    return [Punto(float(p["x"]), float(p["y"]), float(p["z"])) for p in lista]


def secuencia_desde_dict(d: dict) -> Secuencia:
    return Secuencia(
        cuadros=[
            Cuadro(
                t_ms=int(c.get("t_ms", 0)),
                pose=_puntos(c.get("pose"), 33),
                mano_izquierda=_puntos(c.get("mano_izquierda"), 21),
                mano_derecha=_puntos(c.get("mano_derecha"), 21),
            )
            for c in d["cuadros"]
        ]
    )


def puntos_a_lista(puntos, decimales: int = 5) -> list[dict] | None:
    """Convierte landmarks de MediaPipe (o Punto) a la lista de dicts del contrato."""
    if not puntos:
        return None
    return [{"x": round(float(p.x), decimales), "y": round(float(p.y), decimales), "z": round(float(p.z), decimales)}
            for p in puntos]


# ───────────── Lectura y escritura ─────────────
def leer_jsonl(ruta: Path) -> Iterator[dict]:
    """Registros del archivo. Las líneas dañadas (p. ej. una escritura cortada en Drive) se saltan con un aviso."""
    from ml.rutas_seguras import validar_ruta_local

    ruta_segura = validar_ruta_local(ruta)
    danadas = 0
    with open(ruta_segura, encoding="utf-8", errors="replace") as f:
        for linea in f:
            linea = linea.strip()
            if not linea:
                continue
            try:
                r = json.loads(linea)
            except json.JSONDecodeError:
                danadas += 1
                continue
            if isinstance(r, dict):
                yield r
            else:
                danadas += 1
    if danadas:
        print(f"Aviso: {danadas} línea(s) dañadas en {ruta}; se saltaron", file=sys.stderr)


def anexar_jsonl(ruta: Path, registros: Iterable[dict]) -> int:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    n = 0
    with open(ruta, "a", encoding="utf-8") as f:
        for r in registros:
            f.write(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n")
            n += 1
        f.flush()
    return n


def origenes_existentes(ruta: Path) -> set[str]:
    """Orígenes ya extraídos, para continuar una extracción interrumpida."""
    if not ruta.exists():
        return set()
    return {r.get("origen", "") for r in leer_jsonl(ruta)}


# ───────────── Carga normalizada para entrenar y evaluar ─────────────
@dataclass
class Conjunto:
    X: np.ndarray            # (N, T_FIJO, DIM_CUADRO) float32
    glosas: list[str]
    personas: list[str]
    datasets: list[str]
    origenes: list[str]

    def por_clase(self, glosas: Iterable[str]) -> dict[str, np.ndarray]:
        idx: dict[str, list[int]] = {}
        for i, g in enumerate(self.glosas):
            idx.setdefault(g, []).append(i)
        return {g: self.X[idx[g]] for g in glosas if g in idx}

    def conteo(self) -> dict[str, int]:
        c: dict[str, int] = {}
        for g in self.glosas:
            c[g] = c.get(g, 0) + 1
        return c


def _huella_normalizador() -> str:
    return hashlib.sha256(Path(nz.__file__).read_bytes()).hexdigest()[:12]


def cargar(raiz: Path, conjuntos: Iterable[str], min_cuadros_con_manos: int = MIN_CUADROS_CON_MANOS,
           cache: bool = True, verbose: bool = True) -> Conjunto:
    """
    Carga y normaliza los conjuntos pedidos. Descarta las grabaciones sin pose utilizable o con menos de
    `min_cuadros_con_manos` cuadros con alguna mano. Guarda una caché `normalizadas.npz` por conjunto que
    se invalida si cambia el normalizador o el archivo de secuencias.
    """
    Xs, glosas, personas, datasets, origenes = [], [], [], [], []
    huella = _huella_normalizador()
    for nombre in conjuntos:
        ruta = Path(raiz) / nombre / ARCHIVO
        if not ruta.exists():
            if verbose:
                print(f"  (no existe, se omite) {ruta}")
            continue
        ruta_cache = ruta.with_name(f"normalizadas_{min_cuadros_con_manos}.npz")
        firma = f"{huella}:{ruta.stat().st_size}:{int(ruta.stat().st_mtime)}"
        if cache and ruta_cache.exists():
            datos = np.load(ruta_cache, allow_pickle=False)
            if str(datos["firma"]) == firma:
                Xs.append(datos["X"])
                for campo, destino in (("glosas", glosas), ("personas", personas), ("datasets", datasets),
                                       ("origenes", origenes)):
                    destino.extend(datos[campo].tolist())
                if verbose:
                    print(f"  {nombre}: {len(datos['X'])} secuencias (caché)")
                continue
        X, g, p, d, o, descartadas = [], [], [], [], [], 0
        for r in leer_jsonl(ruta):
            sec = secuencia_desde_dict(r["secuencia"])
            if nz.cuadros_con_manos(sec) < min_cuadros_con_manos:
                descartadas += 1
                continue
            try:
                X.append(nz.normalizar(sec))
            except nz.SecuenciaInvalida:
                descartadas += 1
                continue
            g.append(str(r["glosa"]).strip().upper())
            p.append(str(r.get("persona", "")))
            d.append(str(r.get("dataset", nombre)))
            o.append(str(r.get("origen", "")))
        if not X:
            if verbose:
                print(f"  {nombre}: 0 secuencias útiles ({descartadas} descartadas)")
            continue
        X = np.stack(X).astype(np.float32)
        if cache:
            np.savez(ruta_cache, X=X, glosas=np.array(g), personas=np.array(p), datasets=np.array(d),
                     origenes=np.array(o), firma=np.array(firma))
        Xs.append(X)
        glosas += g
        personas += p
        datasets += d
        origenes += o
        if verbose:
            print(f"  {nombre}: {len(X)} secuencias, {len(set(g))} glosas ({descartadas} descartadas)")
    if not Xs:
        raise FileNotFoundError(f"No hay secuencias en {raiz} para {list(conjuntos)}. Corra primero la extracción.")
    return Conjunto(np.concatenate(Xs), glosas, personas, datasets, origenes)
