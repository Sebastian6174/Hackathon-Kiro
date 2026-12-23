# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 9 y 12. Extrae puntos clave con MediaPipe HolisticLandmarker (el mismo modelo que usa el frontend)
# y los guarda en el formato Secuencia del contrato.
"""Extracción de puntos clave con MediaPipe HolisticLandmarker.

Usa el mismo modelo que el frontend (`holistic_landmarker.task` de `@mediapipe/tasks-vision`), así que
`mano_izquierda` y `mano_derecha` significan lo mismo en entrenamiento y en la app.

Uso:
    # Videos (LSC-54): una seña por video
    python -m ml.extraer_puntos videos --entrada RUTA_VIDEOS --dataset lsc54 --salida ml/data/procesados

    # Imágenes (LSC70): una seña = una carpeta (o un prefijo) con varias imágenes en orden
    python -m ml.extraer_puntos imagenes --entrada RUTA_LSC70 --dataset lsc70 --salida ml/data/procesados

Etiquetas: por defecto se deducen de las carpetas y del nombre del archivo. Si no aciertan, use
`--patron` con grupos con nombre sobre la ruta relativa, por ejemplo:
    --patron '(?P<glosa>[^/]+)/[Pp](?P<persona>\\d+)_'
Revise primero con `--solo-listar`.

La extracción se puede interrumpir: al volver a correrla salta lo que ya está en `secuencias.jsonl`.
"""
from __future__ import annotations

import argparse
import os
import re
import sys
import time
import urllib.request
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from ml.datasets import ARCHIVO, anexar_jsonl, origenes_existentes, puntos_a_lista

os.environ.setdefault("GLOG_minloglevel", "2")
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "3")

URL_MODELO = ("https://storage.googleapis.com/mediapipe-models/holistic_landmarker/"
              "holistic_landmarker/float16/latest/holistic_landmarker.task")
EXT_VIDEO = (".mp4", ".avi", ".mov", ".mkv", ".webm", ".m4v")
EXT_IMAGEN = (".jpg", ".jpeg", ".png", ".bmp")
_GENERICAS = {"frames", "frame", "images", "imagenes", "img", "imgs", "data", "datos", "train", "test", "val",
              "dataset", "videos", "video", "cuadros", "lsc70", "lsc70an", "lsc70w", "lsc70anh", "lsc54", "lsc50"}
_PATRON_PERSONA = r"(?i)(?:persona|person|per|sujeto|subject|user|usuario|voluntario|signer|participante|participant|^p|/p|_p)[_\-]?(\d+)"


# ───────────── Etiquetas ─────────────
def etiqueta_y_persona(relativa: str, patron: str | None = None) -> tuple[str, str]:
    """(glosa, persona) a partir de la ruta relativa. Con `patron`, usa sus grupos `glosa` y `persona`."""
    rel = relativa.replace("\\", "/")
    if patron:
        m = re.search(patron, rel)
        if m:
            d = m.groupdict()
            return normalizar_glosa(d.get("glosa", "")), d.get("persona", "") or ""
    partes = [p for p in rel.split("/") if p]
    carpetas = partes[:-1] if partes and os.path.splitext(partes[-1])[1] else partes
    glosa = ""
    for p in reversed(carpetas):
        if re.fullmatch(r"[\d_\-\s]+", p) or p.lower() in _GENERICAS:
            continue
        if re.fullmatch(r"(?i)(persona|person|per|p|sujeto|subject|user|usuario|vol|voluntario|signer|s|participante)[_\-]?\d+", p):
            continue
        glosa = p
        break
    if not glosa and partes:
        # Sin carpeta útil: primera palabra del nombre del archivo que no sea número ni persona
        for t in re.split(r"[_\-\s.]+", os.path.splitext(partes[-1])[0]):
            if t and not t.isdigit() and not re.fullmatch(r"(?i)p\d+", t):
                glosa = t
                break
    m = re.search(_PATRON_PERSONA, rel)
    return normalizar_glosa(glosa), (m.group(1) if m else "")


def normalizar_glosa(texto: str) -> str:
    """Mayúsculas, espacios a guion bajo y solo caracteres permitidos por el contrato (PATRON_GLOSA)."""
    g = texto.strip().upper().replace(" ", "_")
    g = re.sub(r"[^A-ZÁÉÍÓÚÜÑ0-9_-]", "", g)
    return g[:40]


# ───────────── Modelo ─────────────
def asegurar_modelo(carpeta: Path) -> Path:
    from ml.rutas_seguras import validar_ruta_local

    carpeta_segura = validar_ruta_local(carpeta)
    carpeta_segura.mkdir(parents=True, exist_ok=True)
    ruta = validar_ruta_local(carpeta_segura / "holistic_landmarker.task", base=carpeta_segura)
    if not ruta.exists():
        urllib.request.urlretrieve(URL_MODELO, ruta)
    return ruta


def crear_landmarker(ruta_modelo: str, modo: str, delegado: str = "CPU"):
    from mediapipe.tasks import python as mpp
    from mediapipe.tasks.python import vision

    d = mpp.BaseOptions.Delegate.GPU if delegado == "GPU" else mpp.BaseOptions.Delegate.CPU
    opciones = vision.HolisticLandmarkerOptions(
        base_options=mpp.BaseOptions(model_asset_path=ruta_modelo, delegate=d),
        running_mode=vision.RunningMode.VIDEO if modo == "video" else vision.RunningMode.IMAGE,
    )
    return vision.HolisticLandmarker.create_from_options(opciones)


def resultado_a_cuadro(r, t_ms: int) -> dict:
    return {
        "t_ms": int(t_ms),
        "pose": puntos_a_lista(r.pose_landmarks) if r.pose_landmarks and len(r.pose_landmarks) == 33 else None,
        "mano_izquierda": puntos_a_lista(r.left_hand_landmarks) if r.left_hand_landmarks and len(r.left_hand_landmarks) == 21 else None,
        "mano_derecha": puntos_a_lista(r.right_hand_landmarks) if r.right_hand_landmarks and len(r.right_hand_landmarks) == 21 else None,
    }


# ───────────── Trabajo por elemento (corre en procesos hijos) ─────────────
_CFG: dict = {}
_LM_IMAGEN = None


def _iniciar(cfg: dict) -> None:
    global _CFG
    _CFG = cfg


def extraer_video(ruta: str, cfg: dict | None = None) -> dict:
    """Secuencia (dict del contrato) de un video, en modo VIDEO (seguimiento entre cuadros)."""
    import cv2
    import mediapipe as mp

    cfg = cfg or _CFG
    lm = crear_landmarker(cfg["modelo"], "video", cfg.get("delegado", "CPU"))
    cap = cv2.VideoCapture(ruta)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    cuadros, i = [], 0
    try:
        while len(cuadros) < cfg.get("max_cuadros", 300):
            if i % cfg.get("cada", 1) != 0:
                if not cap.grab():
                    break
                i += 1
                continue
            ok, bgr = cap.read()
            if not ok:
                break
            h, w = bgr.shape[:2]
            ancho = cfg.get("ancho_max", 960)
            if w > ancho:
                bgr = cv2.resize(bgr, (ancho, int(h * ancho / w)), interpolation=cv2.INTER_AREA)
            img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB))
            t_ms = int(i * 1000 / fps)
            cuadros.append(resultado_a_cuadro(lm.detect_for_video(img, t_ms), t_ms))
            i += 1
    finally:
        cap.release()
        lm.close()
    return {"cuadros": cuadros}


def extraer_imagenes(rutas: list[str], cfg: dict | None = None) -> dict:
    """Secuencia de varias imágenes ordenadas, en modo IMAGE (cada imagen por separado)."""
    import mediapipe as mp

    global _LM_IMAGEN
    cfg = cfg or _CFG
    if _LM_IMAGEN is None:
        _LM_IMAGEN = crear_landmarker(cfg["modelo"], "imagen", cfg.get("delegado", "CPU"))
    paso = int(cfg.get("ms_entre_imagenes", 100))
    return {"cuadros": [resultado_a_cuadro(_LM_IMAGEN.detect(mp.Image.create_from_file(r)), k * paso)
                        for k, r in enumerate(rutas)]}


def _tarea(item: dict) -> tuple[dict, dict | None, str | None]:
    try:
        if item["tipo"] == "video":
            sec = extraer_video(item["ruta"])
        else:
            sec = extraer_imagenes(item["rutas"])
        return item, sec, None
    except Exception as e:  # noqa: BLE001 - un archivo dañado no detiene la extracción
        return item, None, f"{type(e).__name__}: {str(e)[:200]}"


def probar_delegado(item: dict, cfg: dict, quiero_gpu: bool) -> dict:
    """Corre en un proceso aparte: intenta GPU y CPU con un elemento y mide el tiempo."""
    salida = {}
    for d in (["GPU", "CPU"] if quiero_gpu else ["CPU"]):
        c = dict(cfg, delegado=d)
        try:
            t0 = time.time()
            if item["tipo"] == "video":
                extraer_video(item["ruta"], c)
            else:
                global _LM_IMAGEN
                _LM_IMAGEN = None
                extraer_imagenes(item["rutas"][:3], c)
            salida[d] = {"ok": True, "segundos": round(time.time() - t0, 2)}
        except Exception as e:  # noqa: BLE001
            salida[d] = {"ok": False, "error": str(e)[:200]}
    return salida


# ───────────── Listado de elementos ─────────────
def _orden_natural(s: str):
    return [int(t) if t.isdigit() else t.lower() for t in re.split(r"(\d+)", s)]


def listar_videos(entrada: Path, patron: str | None) -> list[dict]:
    items = []
    for d, _, fs in os.walk(entrada):
        for a in sorted(fs, key=_orden_natural):
            if a.lower().endswith(EXT_VIDEO):
                ruta = Path(d) / a
                rel = ruta.relative_to(entrada).as_posix()
                glosa, persona = etiqueta_y_persona(rel, patron)
                items.append({"tipo": "video", "ruta": str(ruta), "origen": rel, "glosa": glosa, "persona": persona})
    return items


def _prefijo_antes_de_numero(nombre_archivo: str) -> str:
    """Extrae el prefijo anterior al número final del nombre de archivo sin backtracking."""
    base = os.path.splitext(nombre_archivo)[0]
    i = len(base)
    while i > 0 and base[i - 1].isdigit():
        i -= 1
    if 0 < i < len(base):
        pref = base[:i]
        if pref and pref[-1] in "_- .":
            pref = pref[:-1]
        return pref
    return base


def _es_glosa_tecnica(glosa: str) -> bool:
    """Detecta etiquetas técnicas de persona o códigos LSC sin regex con backtracking."""
    u = glosa.upper()
    for prefijo in ("PERSONA", "PER", "P"):
        if u.startswith(prefijo):
            resto = u[len(prefijo):]
            if resto.startswith("_"):
                resto = resto[1:]
            if resto.isdigit():
                return True
    return u.startswith("LSC") and len(u) > 3 and u[3].isdigit()


def listar_secuencias_imagenes(entrada: Path, patron: str | None, max_por_carpeta: int = 12,
                               excluir: str | None = r"(?i)LSC70ANH") -> list[dict]:
    """Una carpeta con pocas imágenes = una seña; con muchas, se agrupan por el prefijo antes del número final."""
    items = []
    for d, _, fs in os.walk(entrada):
        if excluir and re.search(excluir, d):
            continue
        imgs = sorted([a for a in fs if a.lower().endswith(EXT_IMAGEN)], key=_orden_natural)
        if not imgs:
            continue
        grupos: dict[str, list[str]] = {}
        if len(imgs) <= max_por_carpeta:
            grupos[""] = imgs
        else:
            for a in imgs:
                grupos.setdefault(_prefijo_antes_de_numero(a), []).append(a)
        for prefijo, archivos in grupos.items():
            rutas = [str(Path(d) / a) for a in archivos]
            rel = Path(rutas[0]).relative_to(entrada).as_posix()
            glosa, persona = etiqueta_y_persona(rel, patron)
            if prefijo:
                if not re.search(r"[A-Za-zÑñ]", prefijo) or re.search(_PATRON_PERSONA, "/" + prefijo):
                    continue   # grupo sin nombre de seña (solo números o nombre de persona): se omite
                glosa = normalizar_glosa(prefijo)
            if not glosa or _es_glosa_tecnica(glosa):
                continue
            parte = "AN" if re.search(r"(?i)LSC70AN(?!H)", rel) else ("W" if re.search(r"(?i)LSC70W", rel) else "")
            if parte == "AN":
                glosa = normalizar_glosa("DELETREO_" + glosa)
            origen = Path(d).relative_to(entrada).as_posix() + (f"|{prefijo}" if prefijo else "")
            items.append({"tipo": "imagenes", "rutas": rutas, "origen": origen, "glosa": glosa,
                          "persona": persona, "parte": parte})
    return items


def elegir_balanceado(items: list[dict], max_por_sena: int | None) -> list[dict]:
    """Hasta `max_por_sena` por glosa, repartidos entre personas distintas."""
    if not max_por_sena:
        return items
    por_glosa: dict[str, dict[str, list[dict]]] = {}
    for it in items:
        por_glosa.setdefault(it["glosa"], {}).setdefault(it["persona"], []).append(it)
    elegidos = []
    for personas in por_glosa.values():
        colas = list(personas.values())
        tomados = 0
        while tomados < max_por_sena and any(colas):
            for cola in colas:
                if cola and tomados < max_por_sena:
                    elegidos.append(cola.pop(0))
                    tomados += 1
    return elegidos


# ───────────── Programa ─────────────
def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("modo", choices=["videos", "imagenes"])
    ap.add_argument("--entrada", required=True, type=Path)
    ap.add_argument("--dataset", required=True, help="nombre del conjunto: lsc54, lsc70, lsc50...")
    ap.add_argument("--salida", type=Path, default=RAIZ_REPO / "ml" / "data" / "procesados")
    ap.add_argument("--modelos-mp", type=Path, default=RAIZ_REPO / "ml" / "data" / "mediapipe")
    ap.add_argument("--patron", default=None, help="regex con grupos (?P<glosa>...) y (?P<persona>...)")
    ap.add_argument("--max-por-sena", type=int, default=0, help="0 = todos")
    ap.add_argument("--cada", type=int, default=2, help="videos: procesar 1 de cada N cuadros")
    ap.add_argument("--max-cuadros", type=int, default=150)
    ap.add_argument("--ancho-max", type=int, default=960)
    ap.add_argument("--procesos", type=int, default=0, help="0 = todos los núcleos")
    ap.add_argument("--gpu", action="store_true", help="probar el delegado GPU de MediaPipe")
    ap.add_argument("--solo-listar", action="store_true", help="mostrar etiquetas y salir")
    a = ap.parse_args(argv)

    items = listar_videos(a.entrada, a.patron) if a.modo == "videos" else listar_secuencias_imagenes(a.entrada, a.patron)
    items = [it for it in items if it["glosa"]]
    print(f"{len(items)} elementos con etiqueta en {a.entrada}")
    conteo: dict[str, int] = {}
    for it in items:
        conteo[it["glosa"]] = conteo.get(it["glosa"], 0) + 1
    print(f"{len(conteo)} glosas; personas distintas: {len({it['persona'] for it in items})}")
    for it in items[:10]:
        print(f"  {it['origen'][:70]:70s} → {it['glosa']} | persona {it['persona'] or '?'}")
    if a.solo_listar:
        print("Glosas:", ", ".join(f"{g} ({n})" for g, n in sorted(conteo.items())))
        return 0

    items = elegir_balanceado(items, a.max_por_sena)
    destino = a.salida / a.dataset / ARCHIVO
    hechos = origenes_existentes(destino)
    pendientes = [it for it in items if it["origen"] not in hechos]
    print(f"Elegidos {len(items)} | ya extraídos {len(items) - len(pendientes)} | pendientes {len(pendientes)}")
    if not pendientes:
        return 0

    modelo = asegurar_modelo(a.modelos_mp)
    cfg = {"modelo": str(modelo), "cada": a.cada, "max_cuadros": a.max_cuadros, "ancho_max": a.ancho_max}
    with ProcessPoolExecutor(max_workers=1) as ex:
        prueba = ex.submit(probar_delegado, pendientes[0], cfg, a.gpu).result()
    print("Prueba de delegado:", prueba)
    validos = [d for d in ("GPU", "CPU") if prueba.get(d, {}).get("ok")]
    if not validos:
        print("MediaPipe no pudo procesar el elemento de prueba.", file=sys.stderr)
        return 1
    cfg["delegado"] = min(validos, key=lambda d: prueba[d]["segundos"])
    procesos = a.procesos or max(1, min(16, os.cpu_count() or 1))
    if cfg["delegado"] == "GPU":
        procesos = min(procesos, 4)
    print(f"Delegado {cfg['delegado']} con {procesos} procesos")

    try:
        from tqdm.auto import tqdm
    except ImportError:  # pragma: no cover
        def tqdm(x, **_):
            return x
    buffer, errores, t0 = [], 0, time.time()
    with ProcessPoolExecutor(max_workers=procesos, initializer=_iniciar, initargs=(cfg,)) as ex:
        futuros = [ex.submit(_tarea, it) for it in pendientes]
        for fut in tqdm(as_completed(futuros), total=len(futuros)):
            it, sec, err = fut.result()
            if err:
                errores += 1
                if errores <= 5:
                    print("  error:", it["origen"], err)
                continue
            reg = {"glosa": it["glosa"], "persona": it["persona"], "dataset": a.dataset, "origen": it["origen"],
                   "secuencia": sec}
            if it.get("parte"):
                reg["parte"] = it["parte"]
            buffer.append(reg)
            if len(buffer) >= 25:
                anexar_jsonl(destino, buffer)
                buffer = []
    anexar_jsonl(destino, buffer)
    print(f"Listo en {time.time() - t0:.0f} s. Errores: {errores}. Archivo: {destino}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
