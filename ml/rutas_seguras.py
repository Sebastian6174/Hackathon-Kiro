"""Validación canónica de rutas locales para scripts de ML y carga de modelos."""
from __future__ import annotations

import os
import tempfile
from pathlib import Path

RAIZ_REPO = Path(__file__).resolve().parents[1]


def validar_ruta_local(
    ruta: str | Path,
    base: Path | None = None,
    *,
    extensiones: tuple[str, ...] | None = None,
) -> Path:
    """Resuelve una ruta local y verifica que permanezca dentro de un directorio permitido.

    Evita ataques de Path Traversal (CWE-22) al validar rutas recibidas por CLI o configuración.
    """
    texto = os.fspath(ruta)
    if not texto or "\x00" in texto:
        raise ValueError("Ruta local inválida.")

    resuelta = Path(os.path.realpath(texto))

    if base is not None:
        raices = [Path(os.path.realpath(os.fspath(base)))]
    else:
        raices = [
            Path(os.path.realpath(os.fspath(RAIZ_REPO))),
            Path(os.path.realpath(os.getcwd())),
            Path(os.path.realpath(tempfile.gettempdir())),
        ]

    permitida = False
    for raiz in raices:
        try:
            if resuelta.is_relative_to(raiz):
                permitida = True
                break
        except ValueError:
            continue

    if not permitida:
        raise ValueError(f"Ruta fuera de los directorios permitidos: {ruta}")

    if extensiones is not None:
        ext_norm = tuple(e.lower() for e in extensiones)
        if resuelta.suffix.lower() not in ext_norm:
            raise ValueError(f"Extensión de archivo no permitida: {resuelta.suffix}")

    return resuelta
