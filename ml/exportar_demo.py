# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 9. Escribe backend/data/demo/<GLOSA>/<n>.json (5 secuencias por glosa) desde los datos extraídos.
"""Genera los datos de demo para `python -m backend.lsc.datos_demo`.

    python ml/exportar_demo.py --conjunto lsc54 --n-glosas 20 --por-glosa 5
    python ml/exportar_demo.py --conjunto lsc54 --glosas ROJO,AZUL,GRACIAS ...

- Cada archivo es una `Secuencia` del contrato y se valida con `backend.core.schemas.Secuencia`.
- Solo se usan grabaciones con al menos 8 cuadros con manos (Requisito 1.4) y hasta 300 cuadros.
- Se prefieren grabaciones de personas distintas.
- Escribe también `ml/modelos/demo_meta.json` con el dataset de origen de cada glosa.

Las 20 señas de cita médica deben salir de grabaciones de personas sordas. Mientras no existan, se pueden usar
glosas de un dataset público (por ejemplo LSC-54). `backend/data/demo/` está en .gitignore.
"""
from __future__ import annotations

import argparse
import json
import random
import shutil
import sys
from pathlib import Path

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from backend.core.schemas import MAX_CUADROS, PATRON_GLOSA, Secuencia
from backend.lsc.normalizer import cuadros_con_manos
from ml.datasets import ARCHIVO, MIN_CUADROS_CON_MANOS, leer_jsonl, secuencia_desde_dict
from ml.episodios import PREFIJO_DELETREO


def exportar(args: argparse.Namespace) -> dict:
    import re

    ruta = Path(args.datos) / args.conjunto / ARCHIVO
    por_glosa: dict[str, list[dict]] = {}
    for r in leer_jsonl(ruta):
        glosa = str(r["glosa"]).upper()
        if glosa.startswith(PREFIJO_DELETREO) or not re.fullmatch(PATRON_GLOSA, glosa):
            continue
        sec = r["secuencia"]
        if len(sec["cuadros"]) > MAX_CUADROS:
            sec = {"cuadros": sec["cuadros"][:MAX_CUADROS]}
        if cuadros_con_manos(secuencia_desde_dict(sec)) < MIN_CUADROS_CON_MANOS:
            continue
        por_glosa.setdefault(glosa, []).append({**r, "secuencia": sec})

    if args.glosas:
        glosas = [g.strip().upper() for g in args.glosas.split(",") if g.strip()]
        faltan = [g for g in glosas if len(por_glosa.get(g, [])) < args.por_glosa]
        if faltan:
            raise SystemExit(f"Estas glosas no tienen {args.por_glosa} grabaciones útiles: {faltan}")
    else:
        candidatas = sorted((g for g, rs in por_glosa.items() if len(rs) >= args.por_glosa),
                            key=lambda g: (-len({r.get('persona') for r in por_glosa[g]}), g))
        glosas = sorted(candidatas[: args.n_glosas])
    if len(glosas) < args.n_glosas and not args.glosas:
        print(f"Aviso: solo {len(glosas)} glosas tienen {args.por_glosa} grabaciones útiles")

    from ml.rutas_seguras import validar_ruta_local

    destino = validar_ruta_local(args.salida)
    if destino.exists() and args.reemplazar:
        # Se vacía el contenido, no la carpeta: puede ser un enlace (p. ej. a Drive en Colab)
        for hijo in destino.iterdir():
            if hijo.is_dir() and not hijo.is_symlink():
                shutil.rmtree(hijo)
            else:
                hijo.unlink()
    rnd = random.Random(args.semilla)
    meta = {"conjunto": args.conjunto, "glosas": {}}
    for g in glosas:
        registros = por_glosa[g][:]
        rnd.shuffle(registros)
        # Una por persona primero, luego el resto
        vistos, elegidos = set(), []
        for r in registros:
            if r.get("persona") not in vistos:
                elegidos.append(r)
                vistos.add(r.get("persona"))
        elegidos += [r for r in registros if r not in elegidos]
        carpeta = validar_ruta_local(destino / g, base=destino)
        carpeta.mkdir(parents=True, exist_ok=True)
        for n, r in enumerate(elegidos[: args.por_glosa], start=1):
            Secuencia.model_validate(r["secuencia"])  # contrato
            archivo_salida = validar_ruta_local(carpeta / f"{n}.json", base=carpeta)
            archivo_salida.write_text(json.dumps(r["secuencia"], ensure_ascii=False), encoding="utf-8")
        meta["glosas"][g] = {"dataset": elegidos[0].get("dataset", args.conjunto),
                             "personas": sorted({str(r.get("persona", "")) for r in elegidos[: args.por_glosa]}),
                             "origenes": [r.get("origen", "") for r in elegidos[: args.por_glosa]]}
    ruta_meta = validar_ruta_local(args.meta)
    ruta_meta.parent.mkdir(parents=True, exist_ok=True)
    ruta_meta.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"{len(glosas)} glosas × {args.por_glosa} secuencias en {destino}: {', '.join(glosas)}")
    return meta


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--datos", default=str(RAIZ_REPO / "ml" / "data" / "procesados"))
    ap.add_argument("--conjunto", default="lsc54")
    ap.add_argument("--glosas", default="", help="lista separada por comas; vacío = las de más personas")
    ap.add_argument("--n-glosas", type=int, default=20)
    ap.add_argument("--por-glosa", type=int, default=5)
    ap.add_argument("--salida", default=str(RAIZ_REPO / "backend" / "data" / "demo"))
    ap.add_argument("--meta", default=str(RAIZ_REPO / "ml" / "modelos" / "demo_meta.json"))
    ap.add_argument("--reemplazar", action="store_true", help="borrar la carpeta de demo antes de escribir")
    ap.add_argument("--semilla", type=int, default=7)
    exportar(ap.parse_args(argv))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
