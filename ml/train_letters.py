# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 11. MLP de scikit-learn sobre normalizar_mano (63 valores) con el alfabeto de LSC70 → ml/modelos/letras.joblib.
"""Entrena el clasificador de letras estáticas.

    python ml/train_letters.py --datos ml/data/procesados [--conjunto lsc70]

- Usa las secuencias `DELETREO_<letra>` que escribe `ml/extraer_puntos_lsc70.py`.
- Por cuadro toma la mano dominante como `backend/lsc/deletrear.py`: la derecha si está; si no, la izquierda
  espejada (`normalizar_mano(mano, espejo=True)`).
- Solo letras estáticas: se excluyen J, Ñ, Z, LL y RR, que llevan movimiento.
- Separa validación por persona si los datos la traen, para medir con gente que el modelo no vio.
- Guarda `letras.joblib` (un `Pipeline` con `predict_proba` y `classes_` = letras como texto) y `letras_meta.json`.
"""
from __future__ import annotations

import argparse
import json
import platform
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from backend.lsc.normalizer import normalizar_mano
from ml.datasets import ARCHIVO, leer_jsonl, secuencia_desde_dict
from ml.episodios import PREFIJO_DELETREO

LETRAS_CON_MOVIMIENTO = {"J", "Ñ", "NN", "Z", "LL", "RR"}  # LSC70 escribe la Ñ como NN


def vector_mano_dominante(cuadro) -> np.ndarray | None:
    """Igual que deletrear.py: derecha si está; si no, izquierda espejada."""
    try:
        if cuadro.mano_derecha is not None:
            return normalizar_mano(cuadro.mano_derecha)
        if cuadro.mano_izquierda is not None:
            return normalizar_mano(cuadro.mano_izquierda, espejo=True)
    except ValueError:
        return None
    return None


def cargar_letras(ruta: Path, fraccion_central: float = 0.5) -> tuple[np.ndarray, list[str], list[str]]:
    """(X (M, 63), letras, grupos). Toma los cuadros centrales de cada secuencia del alfabeto."""
    X, y, grupos = [], [], []
    for r in leer_jsonl(ruta):
        glosa = str(r["glosa"]).upper()
        if not glosa.startswith(PREFIJO_DELETREO):
            continue
        letra = glosa[len(PREFIJO_DELETREO):]
        if not letra.isalpha() or len(letra) != 1 or letra in LETRAS_CON_MOVIMIENTO:
            continue
        cuadros = secuencia_desde_dict(r["secuencia"]).cuadros
        n = len(cuadros)
        margen = int(n * (1 - fraccion_central) / 2)
        for c in cuadros[margen: max(margen + 1, n - margen)]:
            v = vector_mano_dominante(c)
            if v is not None:
                X.append(v)
                y.append(letra)
                grupos.append(r.get("persona") or r.get("origen", ""))
    if not X:
        raise ValueError(f"No hay letras del alfabeto en {ruta}")
    return np.stack(X).astype(np.float32), y, grupos


def entrenar(args: argparse.Namespace) -> dict:
    import joblib
    import sklearn
    from sklearn.metrics import accuracy_score
    from sklearn.model_selection import GroupShuffleSplit
    from sklearn.neural_network import MLPClassifier
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    X, y, grupos = cargar_letras(Path(args.datos) / args.conjunto / ARCHIVO)
    y = np.array(y)
    conteo = {l: int((y == l).sum()) for l in sorted(set(y))}
    letras = [l for l, n in conteo.items() if n >= args.min_ejemplos]
    mantener = np.isin(y, letras)
    X, y, grupos = X[mantener], y[mantener], np.array(grupos)[mantener]
    print(f"{len(X)} cuadros, {len(letras)} letras: {' '.join(letras)}")

    separador = GroupShuffleSplit(n_splits=1, test_size=args.validacion, random_state=args.semilla)
    i_tr, i_va = next(separador.split(X, y, grupos))
    clf = make_pipeline(
        StandardScaler(),
        MLPClassifier(hidden_layer_sizes=(128, 64), alpha=1e-3, max_iter=300, early_stopping=False,
                      random_state=args.semilla),
    )
    clf.fit(X[i_tr], y[i_tr])
    pred = clf.predict(X[i_va])
    precision = float(accuracy_score(y[i_va], pred))
    por_letra = {l: round(float((pred[y[i_va] == l] == l).mean()), 3) for l in letras if (y[i_va] == l).any()}
    print(f"Precisión en validación (personas no vistas): {precision:.3f}")
    print("Por letra:", " ".join(f"{l}:{v:.2f}" for l, v in sorted(por_letra.items(), key=lambda t: t[1])))

    # Reentrenar con todo antes de exportar
    clf.fit(X, y)
    assert all(isinstance(c, str) for c in clf.classes_)
    from ml.rutas_seguras import validar_ruta_local

    salida = validar_ruta_local(args.salida)
    salida.mkdir(parents=True, exist_ok=True)
    ruta_joblib = validar_ruta_local(salida / "letras.joblib", base=salida)
    ruta_meta = validar_ruta_local(salida / "letras_meta.json", base=salida)
    joblib.dump(clf, ruta_joblib)
    meta = {
        "fecha": datetime.now(UTC).isoformat(timespec="seconds"),
        "clases": [str(c) for c in clf.classes_],
        "precision_validacion": round(precision, 4),
        "precision_por_letra": por_letra,
        "cuadros": len(X),
        "separacion": "por persona" if any(grupos) else "por secuencia",
        "versiones": {"python": platform.python_version(), "sklearn": sklearn.__version__,
                      "joblib": joblib.__version__, "numpy": np.__version__},
    }
    ruta_meta.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Guardado", ruta_joblib)
    return meta


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--datos", default=str(RAIZ_REPO / "ml" / "data" / "procesados"))
    ap.add_argument("--conjunto", default="lsc70")
    ap.add_argument("--salida", default=str(RAIZ_REPO / "ml" / "modelos"))
    ap.add_argument("--min-ejemplos", type=int, default=20)
    ap.add_argument("--validacion", type=float, default=0.2)
    ap.add_argument("--semilla", type=int, default=7)
    entrenar(ap.parse_args(argv))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
