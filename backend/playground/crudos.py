# Referencia de puntos clave de gestos personales en DATA_DIR/crudos_gestos/<gesto_id>.json.
# Permite reproducir la pose de cada gesto guardado en un maniquí animado.
from __future__ import annotations

from pathlib import Path

from backend.core.config import obtener_config
from backend.core.schemas import Secuencia

CARPETA = "crudos_gestos"


def _base() -> Path:
    return obtener_config().data_dir.resolve()


def _ruta_segura(gesto_id: str) -> Path:
    base = _base()
    carpeta = base / CARPETA
    ruta = (carpeta / f"{gesto_id}.json").resolve()
    if not ruta.is_relative_to(carpeta):
        raise ValueError("Ruta de referencia de gesto fuera de la carpeta permitida")
    return ruta


def guardar_referencia(gesto_id: str, secuencia: Secuencia) -> None:
    ruta = _ruta_segura(gesto_id)
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(secuencia.model_dump_json(), encoding="utf-8")


def leer_referencia(gesto_id: str) -> Secuencia | None:
    ruta = _ruta_segura(gesto_id)
    if not ruta.is_file():
        return None
    return Secuencia.model_validate_json(ruta.read_text(encoding="utf-8"))


def borrar_referencia(gesto_id: str) -> None:
    ruta = _ruta_segura(gesto_id)
    if ruta.is_file():
        ruta.unlink()
