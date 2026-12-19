# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 9. Corrige glosa y persona de un secuencias.jsonl ya extraído, sin volver a correr MediaPipe.
"""Vuelve a calcular `glosa` y `persona` desde `origen` con un patrón, y reescribe el archivo.

Uso (LSC-54: .../Videos Colors/<persona>/Colores/<seña>/<repetición>.avi):
    python ml/reetiquetar.py --dataset lsc54 --patron '/(?P<persona>\\d+)/[^/]+/(?P<glosa>[^/]+)/[^/]+$'
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from ml.datasets import ARCHIVO, leer_jsonl
from ml.extraer_puntos import normalizar_glosa


def reetiquetar(ruta: Path, patron: str, solo_persona: bool = False) -> tuple[int, int]:
    """(registros, cambiados). Los que no cumplen el patrón se dejan como estaban."""
    regex = re.compile(patron)
    temporal = ruta.with_suffix(".tmp")
    total = cambiados = 0
    with open(temporal, "w", encoding="utf-8") as sal:
        for r in leer_jsonl(ruta):   # salta líneas dañadas
            total += 1
            m = regex.search(str(r.get("origen", "")).replace("\\", "/"))
            if m:
                d = m.groupdict()
                nuevo = dict(r)
                if d.get("persona"):
                    nuevo["persona"] = d["persona"]
                if d.get("glosa") and not solo_persona:
                    nuevo["glosa"] = normalizar_glosa(d["glosa"])
                if nuevo != r:
                    cambiados += 1
                r = nuevo
            sal.write(json.dumps(r, ensure_ascii=False, separators=(",", ":")) + "\n")
    os.replace(temporal, ruta)
    return total, cambiados


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--datos", type=Path, default=RAIZ_REPO / "ml" / "data" / "procesados")
    ap.add_argument("--dataset", required=True)
    ap.add_argument("--patron", required=True, help="regex con grupos (?P<persona>...) y opcional (?P<glosa>...)")
    ap.add_argument("--solo-persona", action="store_true")
    a = ap.parse_args(argv)
    ruta = a.datos / a.dataset / ARCHIVO
    total, cambiados = reetiquetar(ruta, a.patron, a.solo_persona)
    personas: dict[str, int] = {}
    for r in leer_jsonl(ruta):
        p = r.get("persona") or "?"
        personas[p] = personas.get(p, 0) + 1
    print(f"{ruta}: {total} registros, {cambiados} cambiados, {len(personas)} personas distintas")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
