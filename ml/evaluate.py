# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 12. Lo ejecuta el hook evaluar-modelo.
# Requisito 9: precisión con 5 ejemplos sobre 15 señas no vistas, con el codificador y con puntos crudos (plan B).
"""Evalúa el codificador con señas que no vio al entrenar.

    python ml/evaluate.py --signs-held-out 15 --shots 5

- Usa las señas de prueba de `ml/modelos/division.json` (las escribe `ml/train_encoder.py`).
- 200 episodios: 5 ejemplos de soporte por seña forman el prototipo y el resto son consultas.
- Reporta la precisión top 1 media con intervalo de confianza del 95 % para la GRU y para el plan B, y la tasa
  de "desconocida" con el umbral actual (`UMBRAL_DESCONOCIDA`, 0,35 por defecto).
- Carga la GRU con `backend.lsc.encoder`, igual que el backend en producción.

Si no hay datos extraídos, avisa y termina sin error (para que el hook de Kiro no falle en equipos sin datos).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from backend.core.config import obtener_config
from backend.lsc import encoder
from ml.datasets import cargar
from ml.episodios import dividir_clases, evaluar_episodios


def _vectores_plan_b(xs: np.ndarray) -> np.ndarray:
    return np.stack([encoder.embed_plan_b(x) for x in xs])


def _vectores_gru(xs: np.ndarray) -> np.ndarray:
    return np.stack([encoder.embed_normalizado(np.ascontiguousarray(x)) for x in xs])


def evaluar(args: argparse.Namespace) -> dict | None:
    from ml.rutas_seguras import validar_ruta_local

    ruta_datos = validar_ruta_local(args.datos)
    try:
        datos = cargar(ruta_datos, args.conjuntos.split(","), min_cuadros_con_manos=args.min_cuadros_con_manos,
                       verbose=False)
    except FileNotFoundError:
        print(f"Sin datos extraídos en {ruta_datos}: no hay nada que evaluar.")
        return None

    ruta_division = validar_ruta_local(args.division)
    if ruta_division.exists():
        division = json.loads(ruta_division.read_text(encoding="utf-8"))
        prueba = division["prueba"][: args.signs_held_out]
        origen_division = str(ruta_division)
    else:
        prueba = dividir_clases(datos.conteo(), args.signs_held_out, semilla=args.semilla)["prueba"]
        origen_division = "calculada (no hay division.json: puede incluir señas vistas al entrenar)"
    por_clase = datos.por_clase(prueba)
    faltan = [g for g in prueba if g not in por_clase]
    if faltan:
        print("Aviso: señas de prueba sin datos:", faltan)
    if len(por_clase) < 2:
        print("Hacen falta al menos 2 señas de prueba con datos.")
        return None

    umbral = args.umbral if args.umbral is not None else obtener_config().umbral_desconocida
    resultados = {}
    resultados["plan_b"] = evaluar_episodios(_vectores_plan_b, por_clase, k_shot=args.shots,
                                             episodios=args.episodios, umbral=umbral, semilla=args.semilla)
    ruta_encoder = Path(args.encoder)
    version = encoder.cargar_codificador(ruta_encoder)
    if version.startswith("gru-"):
        resultados["gru"] = evaluar_episodios(_vectores_gru, por_clase, k_shot=args.shots,
                                              episodios=args.episodios, umbral=umbral, semilla=args.semilla)
    else:
        print(f"No se pudo cargar {ruta_encoder}: se evalúa solo el plan B.")

    print(f"\nSeñas no vistas: {len(por_clase)} | {args.shots} ejemplos por seña | {args.episodios} episodios | "
          f"umbral {umbral}")
    print(f"{'Codificador':12s} {'Precisión':>10s} {'IC 95 %':>17s} {'Desconocida (conocidas)':>24s} "
          f"{'Desconocida (nuevas)':>21s}")
    for nombre, r in resultados.items():
        print(f"{nombre:12s} {r.precision:10.3f} {f'[{r.ic95[0]:.3f}, {r.ic95[1]:.3f}]':>17s} "
              f"{r.tasa_desconocida_conocidas:24.3f} {r.tasa_desconocida_nuevas:21.3f}")
    if "gru" in resultados:
        g = resultados["gru"]
        sugerido = (g.dist_aciertos_p95 + g.dist_nuevas_p05) / 2 if np.isfinite(g.dist_nuevas_p05) else None
        if sugerido is not None:
            print(f"\nUmbral sugerido para la GRU (punto medio entre el 95 % de los aciertos y el 5 % de las nuevas): "
                  f"{sugerido:.3f}")
    salida = {
        "version_codificador": version,
        "division": origen_division,
        "senas_prueba": sorted(por_clase),
        "resultados": {k: v.resumen() for k, v in resultados.items()},
    }
    if args.salida:
        ruta_salida = validar_ruta_local(args.salida)
        ruta_salida.parent.mkdir(parents=True, exist_ok=True)
        ruta_salida.write_text(json.dumps(salida, ensure_ascii=False, indent=2), encoding="utf-8")
        print("Resultados guardados en", ruta_salida)
    return salida


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--signs-held-out", type=int, default=15)
    ap.add_argument("--shots", type=int, default=5)
    ap.add_argument("--episodios", type=int, default=200)
    ap.add_argument("--datos", default=str(RAIZ_REPO / "ml" / "data" / "procesados"))
    ap.add_argument("--conjuntos", default="lsc54,lsc70,lsc50")
    ap.add_argument("--encoder", default=str(RAIZ_REPO / "ml" / "modelos" / "encoder.pt"))
    ap.add_argument("--division", default=str(RAIZ_REPO / "ml" / "modelos" / "division.json"))
    ap.add_argument("--min-cuadros-con-manos", type=int, default=4)
    ap.add_argument("--umbral", type=float, default=None)
    ap.add_argument("--semilla", type=int, default=7)
    ap.add_argument("--salida", default=str(RAIZ_REPO / "ml" / "modelos" / "evaluacion.json"))
    evaluar(ap.parse_args(argv))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
