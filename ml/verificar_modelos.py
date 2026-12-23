# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 9, 11 y 12. Comprueba en segundos que los modelos exportados sirven al backend.
"""Verifica encoder.pt, letras.joblib y los datos de demo tal como los cargará el backend.

    python ml/verificar_modelos.py

Revisa:
1. `encoder.pt` se carga con `backend.lsc.encoder` (`weights_only=True`), la versión es `gru-…` y no el plan B,
   y la salida tiene 128 valores con norma 1 para una secuencia real o sintética.
2. `letras.joblib` se carga con joblib, tiene `predict_proba` y `classes_` son letras como texto, y acepta los
   63 valores de `normalizar_mano`.
3. `backend/data/demo/` tiene glosas válidas con 5 secuencias del contrato y al menos 8 cuadros con manos.
4. Las versiones de torch y scikit-learn coinciden con las de entrenamiento (`*_meta.json`).

Termina con código 1 si algo falla.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from backend.core.schemas import PATRON_GLOSA, Cuadro, Punto, Secuencia
from backend.lsc import encoder
from backend.lsc.normalizer import cuadros_con_manos, normalizar_mano

OK, MAL, AVISO = "OK   ", "FALLA", "AVISO"


def _secuencia_sintetica(n: int = 20) -> Secuencia:
    rng = np.random.default_rng(0)
    pose = rng.uniform(0.3, 0.7, (33, 3))
    pose[11], pose[12] = [0.42, 0.45, 0], [0.58, 0.45, 0]
    mano = rng.normal(0, 0.02, (21, 3)) + [0.6, 0.6, 0]

    def pts(a):
        return [Punto(x=float(x), y=float(y), z=float(z)) for x, y, z in a]

    return Secuencia(cuadros=[Cuadro(t_ms=33 * i, pose=pts(pose), mano_izquierda=None, mano_derecha=pts(mano))
                              for i in range(n)])


def verificar(args: argparse.Namespace) -> int:
    fallas = 0

    def informe(estado: str, texto: str) -> None:
        nonlocal fallas
        fallas += estado == MAL
        print(f"[{estado}] {texto}")

    demo = Path(args.demo)
    ejemplo = None
    if demo.is_dir():
        archivos = sorted(demo.glob("*/*.json"))
        if archivos:
            ejemplo = Secuencia.model_validate_json(archivos[0].read_text(encoding="utf-8"))

    # 1. Codificador
    ruta_enc = Path(args.encoder)
    if not ruta_enc.is_file():
        informe(MAL, f"No existe {ruta_enc}")
    else:
        version = encoder.cargar_codificador(ruta_enc)
        if not version.startswith("gru-"):
            informe(MAL, f"{ruta_enc} no se pudo cargar como GRU (versión {version}). ¿Es un state_dict de "
                         "CodificadorGRU() y está instalado torch?")
        else:
            sec = ejemplo or _secuencia_sintetica()
            v = np.array(encoder.embed(sec))
            norma = float(np.linalg.norm(v))
            if v.shape == (128,) and abs(norma - 1) < 1e-5 and np.isfinite(v).all():
                informe(OK, f"Codificador {version}: salida (128,), norma {norma:.6f}"
                            f"{' (con una secuencia de demo)' if ejemplo else ' (con una secuencia sintética)'}")
            else:
                informe(MAL, f"Codificador: forma {v.shape}, norma {norma}")

    # 2. Letras
    ruta_letras = Path(args.letras)
    if not ruta_letras.is_file():
        informe(MAL, f"No existe {ruta_letras}")
    else:
        try:
            import joblib

            clf = joblib.load(ruta_letras)
            clases = list(getattr(clf, "classes_", []))
            mano = _secuencia_sintetica(1).cuadros[0].mano_derecha
            p = clf.predict_proba(normalizar_mano(mano)[None])[0]
            if clases and all(isinstance(c, str) for c in clases) and len(p) == len(clases) and abs(p.sum() - 1) < 1e-5:
                informe(OK, f"Letras: {len(clases)} clases ({' '.join(clases)}); predict_proba suma {p.sum():.4f}")
            else:
                informe(MAL, f"Letras: clases {clases[:5]}…, salida {p.shape}")
        except Exception as e:  # noqa: BLE001
            informe(MAL, f"Letras: no se pudo cargar o predecir ({type(e).__name__}: {e})")

    # 3. Demo
    if not demo.is_dir():
        informe(MAL, f"No existe {demo}")
    else:
        glosas = sorted(d for d in demo.iterdir() if d.is_dir())
        problemas = []
        for d in glosas:
            if not re.fullmatch(PATRON_GLOSA, d.name):
                problemas.append(f"{d.name}: glosa inválida")
            archivos = sorted(d.glob("*.json"))
            if len(archivos) < 5:
                problemas.append(f"{d.name}: {len(archivos)} secuencias (se esperan 5)")
            for a in archivos:
                try:
                    s = Secuencia.model_validate_json(a.read_text(encoding="utf-8"))
                    if cuadros_con_manos(s) < 8:
                        problemas.append(f"{d.name}/{a.name}: menos de 8 cuadros con manos")
                except Exception as e:  # noqa: BLE001
                    problemas.append(f"{d.name}/{a.name}: no cumple el contrato ({str(e)[:80]})")
        if problemas:
            for p in problemas[:10]:
                informe(MAL, "Demo: " + p)
        else:
            estado = OK if len(glosas) >= args.glosas_demo else AVISO
            informe(estado, f"Demo: {len(glosas)} glosas con 5 secuencias válidas"
                            f"{'' if estado == OK else f' (se esperan {args.glosas_demo})'}")

    # 4. Versiones
    from ml.rutas_seguras import validar_ruta_local

    dir_modelos = validar_ruta_local(args.modelos)
    for nombre_meta, mods in (("encoder_meta.json", ("torch",)), ("letras_meta.json", ("sklearn",))):
        ruta = validar_ruta_local(dir_modelos / nombre_meta, base=dir_modelos)
        if not ruta.is_file():
            continue
        esperadas = json.loads(ruta.read_text(encoding="utf-8")).get("versiones", {})
        for m in mods:
            try:
                actual = __import__(m).__version__
            except Exception:  # noqa: BLE001
                actual = None
            esperada = esperadas.get(m)
            if esperada and actual and actual.split("+")[0] != esperada.split("+")[0]:
                informe(MAL if m == "sklearn" else AVISO,
                        f"{m}: instalado {actual}, entrenado con {esperada}. Instale la misma versión.")
            elif esperada:
                informe(OK, f"{m} {actual} (entrenado con {esperada})")

    print("\nTodo listo." if not fallas else f"\n{fallas} falla(s).")
    return 1 if fallas else 0


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--modelos", default=str(RAIZ_REPO / "ml" / "modelos"))
    ap.add_argument("--encoder", default=str(RAIZ_REPO / "ml" / "modelos" / "encoder.pt"))
    ap.add_argument("--letras", default=str(RAIZ_REPO / "ml" / "modelos" / "letras.joblib"))
    ap.add_argument("--demo", default=str(RAIZ_REPO / "backend" / "data" / "demo"))
    ap.add_argument("--glosas-demo", type=int, default=20)
    return verificar(ap.parse_args(argv))


if __name__ == "__main__":
    raise SystemExit(main())
