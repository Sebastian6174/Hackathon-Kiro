# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 4. Puntos clave crudos de cada grabación en DATA_DIR/crudos/<sena_id>/<n>.json.
# Se conservan siempre para recalcular vectores si cambia el codificador.
from __future__ import annotations

import shutil
from pathlib import Path

from backend.core.config import obtener_config
from backend.core.schemas import Secuencia

CARPETA = "crudos"


def _base() -> Path:
    return obtener_config().data_dir.resolve()


def _ruta_segura(relativa: str) -> Path:
    base = _base()
    ruta = (base / relativa).resolve()
    if not ruta.is_relative_to(base / CARPETA):
        raise ValueError("Ruta de crudos fuera de la carpeta permitida")
    return ruta


def guardar_crudo(sena_id: str, n: int, secuencia: Secuencia) -> str:
    """Guarda la secuencia y devuelve la ruta relativa a DATA_DIR (la que va en el payload)."""
    relativa = f"{CARPETA}/{sena_id}/{n}.json"
    ruta = _ruta_segura(relativa)
    ruta.parent.mkdir(parents=True, exist_ok=True)
    ruta.write_text(secuencia.model_dump_json(), encoding="utf-8")
    return relativa


def leer_crudo(relativa: str) -> Secuencia:
    return Secuencia.model_validate_json(_ruta_segura(relativa).read_text(encoding="utf-8"))


def borrar_crudos(sena_id: str) -> None:
    """Borra la carpeta de grabaciones crudas de una seña si existe."""
    carpeta = _ruta_segura(f"{CARPETA}/{sena_id}")
    if carpeta.is_dir():
        shutil.rmtree(carpeta)
