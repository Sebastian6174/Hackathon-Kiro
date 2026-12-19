# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 9, 11 y 12. Pruebas rápidas de ml/ con datos sintéticos en el formato Secuencia.
# Ejecutar: python -m pytest -q ml/tests
from __future__ import annotations

import json
import sys
import types
from pathlib import Path

import numpy as np
import pytest

RAIZ_REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(RAIZ_REPO))

from backend.core.schemas import Secuencia
from backend.lsc import normalizer as nz
from ml import datasets, episodios, exportar_demo, extraer_puntos, verificar_modelos


def _pts(a):
    return [{"x": float(x), "y": float(y), "z": float(z)} for x, y, z in a]


def _secuencia(clase: int, cuadros: int, rng: np.random.Generator) -> dict:
    r = np.random.default_rng(clase)
    fase, forma = r.uniform(0, 6), r.normal(0, 0.03, (21, 3))
    forma[0] = 0
    salida = []
    for t in range(cuadros):
        pose = np.full((33, 3), 0.5)
        pose[11], pose[12] = [0.42, 0.45, 0], [0.58, 0.45, 0]
        centro = np.array([0.6 + 0.08 * np.sin(6 * t / cuadros + fase), 0.6, 0])
        salida.append({"t_ms": 33 * t, "pose": _pts(pose), "mano_izquierda": None,
                       "mano_derecha": _pts(centro + forma + rng.normal(0, 0.003, (21, 3)))})
    return {"cuadros": salida}


@pytest.fixture
def datos(tmp_path: Path) -> Path:
    rng = np.random.default_rng(0)
    regs = [{"glosa": f"S{c}", "persona": str(p), "dataset": "lsc54", "origen": f"{c}/{p}/{k}",
             "secuencia": _secuencia(c, 20, rng)} for c in range(8) for p in range(3) for k in range(4)]
    regs += [{"glosa": f"DELETREO_{l}", "persona": str(p), "dataset": "lsc70", "origen": f"{l}/{p}",
              "secuencia": _secuencia(100 + i, 6, rng)} for i, l in enumerate("ABCJ") for p in range(10)]
    datasets.anexar_jsonl(tmp_path / "lsc54" / datasets.ARCHIVO, [r for r in regs if r["dataset"] == "lsc54"])
    datasets.anexar_jsonl(tmp_path / "lsc70" / datasets.ARCHIVO, [r for r in regs if r["dataset"] == "lsc70"])
    return tmp_path


def test_lectura_y_normalizacion_igual_al_backend(datos: Path) -> None:
    conj = datasets.cargar(datos, ["lsc54"], verbose=False)
    assert conj.X.shape == (96, nz.T_FIJO, nz.DIM_CUADRO)
    primera = next(datasets.leer_jsonl(datos / "lsc54" / datasets.ARCHIVO))
    esperado = nz.normalizar(Secuencia.model_validate(primera["secuencia"]))
    np.testing.assert_allclose(conj.X[0], esperado, atol=1e-6)
    assert datasets.cargar(datos, ["lsc54"], verbose=False).X.shape == conj.X.shape  # desde la caché


def test_division_determinista_y_sin_letras_en_prueba(datos: Path) -> None:
    conteo = datasets.cargar(datos, ["lsc54", "lsc70"], min_cuadros_con_manos=4, verbose=False).conteo()
    a = episodios.dividir_clases(conteo, n_prueba=3, n_val=2, semilla=7)
    assert a == episodios.dividir_clases(conteo, n_prueba=3, n_val=2, semilla=7)
    assert not any(g.startswith("DELETREO_") for g in a["prueba"])
    assert not set(a["prueba"]) & set(a["entrenamiento"])


def test_aumento_conserva_forma_y_manos_ausentes() -> None:
    x = np.zeros((2, nz.T_FIJO, nz.DIM_CUADRO), np.float32)
    x[:, :, nz.SL_POSE] = 0.3
    x[:, :, nz.SL_MANO_DER] = 0.5
    x[:, :, nz.SL_PRESENCIA.start + 1] = 1
    y = episodios.aumentar(x, np.random.default_rng(0))
    assert y.shape == x.shape
    assert not y[:, :, nz.SL_MANO_IZQ].any()


def test_evaluacion_por_episodios_separa_senas() -> None:
    rng = np.random.default_rng(0)
    por_clase = {f"S{i}": rng.normal(i * 3, 0.1, (8, 4, 2)).astype(np.float32) for i in range(4)}

    def vectores(xs):
        v = xs.reshape(len(xs), -1)
        v = np.concatenate([v, np.ones((len(v), 1))], axis=1)
        return v / np.linalg.norm(v, axis=1, keepdims=True)

    r = episodios.evaluar_episodios(vectores, por_clase, k_shot=5, episodios=20)
    assert 0 <= r.precision <= 1 and r.ic95[0] <= r.precision <= r.ic95[1]


def test_entrenar_evaluar_letras_demo_y_verificar(datos: Path, tmp_path: Path) -> None:
    pytest.importorskip("torch")
    from ml import evaluate, train_encoder, train_letters

    modelos = tmp_path / "modelos"
    train_encoder.main(["--datos", str(datos), "--conjuntos", "lsc54", "--salida", str(modelos),
                        "--episodios", "20", "--eval-cada", "10", "--episodios-val", "5", "--signs-held-out", "3",
                        "--val", "2", "--n-way", "3"])
    assert (modelos / "encoder.pt").is_file() and (modelos / "division.json").is_file()
    salida = evaluate.evaluar(evaluate.main.__globals__["argparse"].Namespace(
        datos=str(datos), conjuntos="lsc54", encoder=str(modelos / "encoder.pt"),
        division=str(modelos / "division.json"), signs_held_out=15, shots=5, episodios=10,
        min_cuadros_con_manos=4, umbral=None, semilla=7, salida=str(modelos / "evaluacion.json")))
    assert {"plan_b", "gru"} <= set(salida["resultados"])
    train_letters.main(["--datos", str(datos), "--salida", str(modelos), "--min-ejemplos", "5"])
    meta = json.loads((modelos / "letras_meta.json").read_text(encoding="utf-8"))
    assert "J" not in meta["clases"] and meta["clases"] == ["A", "B", "C"]
    demo = tmp_path / "demo"
    exportar_demo.main(["--datos", str(datos), "--n-glosas", "4", "--salida", str(demo),
                        "--meta", str(modelos / "demo_meta.json")])
    assert len(list(demo.glob("*/*.json"))) == 20
    codigo = verificar_modelos.main(["--modelos", str(modelos), "--encoder", str(modelos / "encoder.pt"),
                                     "--letras", str(modelos / "letras.joblib"), "--demo", str(demo),
                                     "--glosas-demo", "4"])
    assert codigo == 0


def test_etiquetas_de_rutas() -> None:
    assert extraer_puntos.etiqueta_y_persona("Colors/Rojo/P03_rojo_1.mp4") == ("ROJO", "03")
    assert extraer_puntos.etiqueta_y_persona("LSC70W/HOLA/persona_12/1.jpg") == ("HOLA", "12")
    assert extraer_puntos.etiqueta_y_persona("x/P07_Verde_2.mp4", r"P(?P<persona>\d+)_(?P<glosa>[^_]+)_") == ("VERDE", "07")
    assert extraer_puntos.normalizar_glosa("buenos días!") == "BUENOS_DÍAS"


def test_resultado_holistic_a_cuadro_del_contrato() -> None:
    def lm(n):
        return [types.SimpleNamespace(x=0.5, y=0.5, z=0.0) for _ in range(n)]

    r = types.SimpleNamespace(pose_landmarks=lm(33), left_hand_landmarks=[], right_hand_landmarks=lm(21))
    cuadro = extraer_puntos.resultado_a_cuadro(r, 66)
    assert cuadro["t_ms"] == 66 and cuadro["mano_izquierda"] is None and len(cuadro["mano_derecha"]) == 21
    Secuencia.model_validate({"cuadros": [cuadro]})


def test_etiquetas_lsc70_y_lsc54() -> None:
    assert extraer_puntos.etiqueta_y_persona("LSC70/LSC70W/Per62/NOCHES/1.jpg") == ("NOCHES", "62")
    assert extraer_puntos.etiqueta_y_persona("LSC70/LSC70AN/Per07/A/3.jpg") == ("A", "07")
    patron = r"/(?P<persona>\d+)/[^/]+/(?P<glosa>[^/]+)/[^/]+$"
    assert extraer_puntos.etiqueta_y_persona("Videos_Colors/Videos Colors/12/Colores/rosado/1.avi", patron) == ("ROSADO", "12")


def test_reetiquetar_cambia_persona(tmp_path: Path) -> None:
    from ml import reetiquetar

    ruta = tmp_path / "lsc54" / datasets.ARCHIVO
    datasets.anexar_jsonl(ruta, [{"glosa": "ROSADO", "persona": "", "dataset": "lsc54",
                                  "origen": "Videos_Colors/Videos Colors/3/Colores/rosado/1.avi",
                                  "secuencia": {"cuadros": []}}])
    assert reetiquetar.reetiquetar(ruta, r"/(?P<persona>\d+)/[^/]+/(?P<glosa>[^/]+)/[^/]+$") == (1, 1)
    r = next(datasets.leer_jsonl(ruta))
    assert r["persona"] == "3" and r["glosa"] == "ROSADO"


def test_lineas_danadas_se_saltan(tmp_path: Path) -> None:
    from ml import reetiquetar

    ruta = tmp_path / "lsc54" / datasets.ARCHIVO
    datasets.anexar_jsonl(ruta, [{"glosa": "A", "persona": "", "dataset": "lsc54", "origen": "x/2/C/a/1.avi",
                                  "secuencia": {"cuadros": []}}])
    with open(ruta, "a", encoding="utf-8") as f:
        f.write('{"glosa": "B", "secuencia": {"cuad\n')
    assert len(list(datasets.leer_jsonl(ruta))) == 1
    assert reetiquetar.reetiquetar(ruta, r"/(?P<persona>\d+)/[^/]+/(?P<glosa>[^/]+)/[^/]+$") == (1, 1)


def test_exportar_demo_reemplaza_en_carpeta_enlazada(datos: Path, tmp_path: Path) -> None:
    real = tmp_path / "real"
    (real / "VIEJA").mkdir(parents=True)
    enlace = tmp_path / "demo"
    try:
        enlace.symlink_to(real, target_is_directory=True)
    except OSError:  # Windows sin modo desarrollador no permite crear enlaces
        pytest.skip("El sistema no permite crear enlaces simbólicos")
    exportar_demo.main(["--datos", str(datos), "--n-glosas", "2", "--salida", str(enlace), "--reemplazar",
                        "--meta", str(tmp_path / "demo_meta.json")])
    assert not (real / "VIEJA").exists() and len(list(real.glob("*/*.json"))) == 10
