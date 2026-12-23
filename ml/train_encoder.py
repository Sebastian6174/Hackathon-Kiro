# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 12. Meta-entrenamiento del CodificadorGRU como red prototípica; guarda ml/modelos/encoder.pt.
"""Entrena el codificador de señas.

    python ml/train_encoder.py --datos ml/data/procesados --conjuntos lsc54,lsc70 [--episodios 4000]

Guarda en `--salida` (por defecto `ml/modelos/`):
- `encoder.pt`: solo el `state_dict` de `ml.modelo.CodificadorGRU()` con sus argumentos por defecto, en CPU.
  El backend lo carga con `torch.load(..., weights_only=True)`.
- `division.json`: señas de entrenamiento, validación y prueba. `ml/evaluate.py` la usa para evaluar solo
  con señas que el codificador no vio.
- `encoder_meta.json`: argumentos, historial, conjuntos y versiones de las librerías.
"""
from __future__ import annotations

import argparse
import json
import platform
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

import numpy as np

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from ml.datasets import cargar
from ml.episodios import (
    MuestreadorEpisodios,
    aumentar,
    dividir_clases,
    evaluar_episodios,
)


def versiones() -> dict:
    v = {"python": platform.python_version(), "numpy": np.__version__}
    for mod in ("torch", "sklearn", "joblib", "mediapipe"):
        try:
            v[mod] = __import__(mod).__version__
        except ImportError:
            v[mod] = "no instalado"
    return v


def entrenar(args: argparse.Namespace) -> dict:
    import torch
    from torch.nn import functional as F

    from ml.modelo import CodificadorGRU

    torch.manual_seed(args.semilla)
    rng = np.random.default_rng(args.semilla)
    dispositivo = args.dispositivo if args.dispositivo != "auto" else ("cuda" if torch.cuda.is_available() else "cpu")
    print("Dispositivo:", dispositivo)

    print("Cargando datos:")
    datos = cargar(Path(args.datos), args.conjuntos.split(","), min_cuadros_con_manos=args.min_cuadros_con_manos)
    division = dividir_clases(datos.conteo(), args.signs_held_out, args.val, args.semilla, args.min_ejemplos)
    print(f"Señas: {len(division['entrenamiento'])} entrenamiento, {len(division['validacion'])} validación, "
          f"{len(division['prueba'])} prueba")
    train = datos.por_clase(division["entrenamiento"])
    val = datos.por_clase(division["validacion"])

    modelo = CodificadorGRU().to(dispositivo)
    escala = torch.nn.Parameter(torch.tensor(10.0, device=dispositivo))
    opt = torch.optim.Adam([*modelo.parameters(), escala], lr=args.lr)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=args.episodios)
    muestreador = MuestreadorEpisodios(train, args.n_way, args.k_shot, args.q_query, args.semilla)

    def vectores(xs: np.ndarray) -> np.ndarray:
        modelo.eval()
        with torch.inference_mode():
            return modelo(torch.from_numpy(np.ascontiguousarray(xs)).to(dispositivo)).cpu().numpy()

    mejor, mejor_estado, historial, t0 = -1.0, None, [], time.time()
    for ep in range(1, args.episodios + 1):
        modelo.train()
        _, sop, con = muestreador.episodio()
        n, k = sop.shape[:2]
        q = con.shape[1]
        lote = np.concatenate([sop.reshape(n * k, *sop.shape[2:]), con.reshape(n * q, *con.shape[2:])])
        if args.aumentar:
            lote = aumentar(lote, rng)
        emb = modelo(torch.from_numpy(lote).to(dispositivo))
        proto = F.normalize(emb[: n * k].reshape(n, k, -1).mean(dim=1), dim=-1)
        logits = escala * emb[n * k:] @ proto.t()
        etiquetas = torch.arange(n, device=dispositivo).repeat_interleave(q)
        perdida = F.cross_entropy(logits, etiquetas)
        opt.zero_grad()
        perdida.backward()
        torch.nn.utils.clip_grad_norm_(modelo.parameters(), 1.0)
        opt.step()
        sched.step()
        if ep % args.eval_cada == 0 or ep == args.episodios:
            acierto = (logits.argmax(1) == etiquetas).float().mean().item()
            fila = {"episodio": ep, "perdida": round(perdida.item(), 4), "acierto_entrenamiento": round(acierto, 4),
                    "segundos": round(time.time() - t0, 1)}
            if len(val) >= 2:
                r = evaluar_episodios(vectores, val, k_shot=args.k_shot, episodios=args.episodios_val, semilla=1)
                fila["precision_validacion"] = round(r.precision, 4)
                actual = r.precision
            else:
                actual = acierto
            historial.append(fila)
            print("  " + " | ".join(f"{k} {v}" for k, v in fila.items()))
            if actual > mejor:
                mejor = actual
                mejor_estado = {k: v.detach().cpu().clone() for k, v in modelo.state_dict().items()}

    from ml.rutas_seguras import validar_ruta_local

    salida = validar_ruta_local(args.salida)
    salida.mkdir(parents=True, exist_ok=True)
    import torch as _t
    ruta_pt = validar_ruta_local(salida / "encoder.pt", base=salida)
    ruta_div = validar_ruta_local(salida / "division.json", base=salida)
    ruta_meta = validar_ruta_local(salida / "encoder_meta.json", base=salida)
    _t.save(mejor_estado, ruta_pt)
    ruta_div.write_text(json.dumps(division, ensure_ascii=False, indent=2), encoding="utf-8")
    meta = {
        "fecha": datetime.now(UTC).isoformat(timespec="seconds"),
        "argumentos": {k: v for k, v in vars(args).items()},
        "conjuntos": sorted(set(datos.datasets)),
        "secuencias": len(datos.X),
        "personas": len({p for p in datos.personas if p}),
        "mejor_precision_validacion": round(mejor, 4),
        "historial": historial,
        "versiones": versiones(),
    }
    ruta_meta.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Guardado {ruta_pt} (mejor precisión de validación {mejor:.3f})")
    return meta


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--datos", default=str(RAIZ_REPO / "ml" / "data" / "procesados"))
    ap.add_argument("--conjuntos", default="lsc54,lsc70,lsc50")
    ap.add_argument("--salida", default=str(RAIZ_REPO / "ml" / "modelos"))
    ap.add_argument("--episodios", type=int, default=4000)
    ap.add_argument("--n-way", type=int, default=10)
    ap.add_argument("--k-shot", type=int, default=5)
    ap.add_argument("--q-query", type=int, default=5)
    ap.add_argument("--lr", type=float, default=1e-3)
    ap.add_argument("--signs-held-out", type=int, default=15)
    ap.add_argument("--val", type=int, default=10)
    ap.add_argument("--min-ejemplos", type=int, default=10)
    ap.add_argument("--min-cuadros-con-manos", type=int, default=4,
                    help="para entrenar; LSC70 trae secuencias de 6 imágenes")
    ap.add_argument("--eval-cada", type=int, default=250)
    ap.add_argument("--episodios-val", type=int, default=100)
    ap.add_argument("--semilla", type=int, default=7)
    ap.add_argument("--sin-aumento", dest="aumentar", action="store_false")
    ap.add_argument("--dispositivo", default="auto", help="auto, cpu o cuda")
    entrenar(ap.parse_args(argv))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
