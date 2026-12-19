# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 9. Carga las señas de demo (cita médica) como validadas desde DATA_DIR/demo/<GLOSA>/<n>.json.
# Uso: python -m backend.lsc.datos_demo --origen LSC70
# Las secuencias vienen de personas sordas (dataset público o colaborador); el equipo no inventa señas.
from __future__ import annotations

import argparse
import logging
from pathlib import Path

from backend.core import qdrant
from backend.core.config import obtener_config
from backend.core.schemas import Secuencia, SenaNueva
from backend.lsc import encoder, ensenar, repositorio

log = logging.getLogger(__name__)
MAX_GRABACIONES = 10


def cargar_demo(carpeta: Path | None = None, origen: str = "LSC70", dominio: str = "cita_medica") -> dict[str, str]:
    """Devuelve {glosa: resultado} con resultado 'cargada', 'ya existía' o el motivo del error."""
    carpeta = carpeta or obtener_config().data_dir / "demo"
    autor = f"dataset:{origen}"
    resultados: dict[str, str] = {}
    for dir_glosa in sorted(p for p in carpeta.iterdir() if p.is_dir()):
        glosa = dir_glosa.name.upper()
        if repositorio.existe_glosa_de_autor(glosa, autor):
            resultados[glosa] = "ya existía"
            continue
        archivos = sorted(dir_glosa.glob("*.json"))[:MAX_GRABACIONES]
        try:
            grabaciones = [Secuencia.model_validate_json(a.read_text(encoding="utf-8")) for a in archivos]
            ensenar.ensenar(
                SenaNueva(glosa=glosa, dominio=dominio, grabaciones=grabaciones),
                autor,
                estado="validada",
                origen=autor,
            )
            resultados[glosa] = "cargada"
        except Exception as exc:  # noqa: BLE001 - se informa por glosa y se sigue con las demás
            resultados[glosa] = getattr(exc, "mensaje", type(exc).__name__)
    return resultados


def main() -> None:
    parser = argparse.ArgumentParser(description="Carga las señas de demo como validadas")
    parser.add_argument("--carpeta", type=Path, default=None)
    parser.add_argument("--origen", default="LSC70", help="Nombre del dataset o colaborador")
    args = parser.parse_args()
    qdrant.crear_colecciones()
    print(f"Codificador: {encoder.cargar_codificador()}")
    for glosa, resultado in cargar_demo(args.carpeta, args.origen).items():
        print(f"{glosa:<20} {resultado}")


if __name__ == "__main__":
    main()
