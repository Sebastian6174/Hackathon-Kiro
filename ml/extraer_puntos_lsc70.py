# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 9 y 11. Atajo para LSC70: extrae las secuencias de imágenes con HolisticLandmarker.
"""Extrae LSC70 (imágenes en secuencias de 6 cuadros) al formato Secuencia.

    python ml/extraer_puntos_lsc70.py --entrada RUTA_LSC70 [--salida ml/data/procesados]

Las señas del alfabeto (LSC70AN) se guardan con glosa `DELETREO_<letra>`; `ml/train_letters.py` las usa para
el clasificador de letras. Se omite LSC70ANH (manos recortadas a 120 px). Ver `ml/extraer_puntos.py`.
"""
from __future__ import annotations

import sys
from pathlib import Path

RAIZ_REPO = Path(__file__).resolve().parents[1]
if str(RAIZ_REPO) not in sys.path:
    sys.path.insert(0, str(RAIZ_REPO))

from ml.extraer_puntos import main

if __name__ == "__main__":
    raise SystemExit(main(["imagenes", "--dataset", "lsc70", *sys.argv[1:]]))
