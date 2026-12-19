# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 12. Recalcula los vectores de senas_lsc desde los crudos cuando cambia el codificador.
# Uso: python -m backend.lsc.recalcular
from __future__ import annotations

from collections import defaultdict

import numpy as np

from backend.core import qdrant
from backend.lsc import crudos, encoder
from backend.lsc.normalizer import normalizar

C = qdrant.COLECCION_SENAS


def recalcular() -> int:
    """Devuelve cuántas señas se recalcularon. Solo toca las que tienen otra versión."""
    version = encoder.version_codificador()
    por_sena: dict[str, list[np.ndarray]] = defaultdict(list)
    for punto in qdrant.listar(C, {"tipo": "grabacion"}, limite=100_000):
        if punto.payload.get("version_codificador") == version:
            continue
        vector = encoder.embed_normalizado(normalizar(crudos.leer_crudo(punto.payload["ruta_crudos"])))
        qdrant.guardar(C, vector.tolist(), {**punto.payload, "version_codificador": version}, id=punto.id)
        por_sena[punto.payload["sena_id"]].append(vector)
    for sena_id, vectores in por_sena.items():
        prototipo = qdrant.obtener(C, sena_id)
        if prototipo is None:
            continue
        promedio = np.mean(np.stack(vectores), axis=0)
        promedio /= np.linalg.norm(promedio)
        qdrant.guardar(C, promedio.tolist(), {**prototipo.payload, "version_codificador": version}, id=sena_id)
    return len(por_sena)


def main() -> None:
    qdrant.crear_colecciones()
    print(f"Codificador: {encoder.cargar_codificador()}")
    print(f"Señas recalculadas: {recalcular()}")


if __name__ == "__main__":
    main()
