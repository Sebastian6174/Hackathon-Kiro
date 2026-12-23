"""Punto de entrada del backend empaquetado (sidecar de escritorio para Señas Vivas).

Arranca FastAPI + Uvicorn en 127.0.0.1 con Qdrant embebido en disco local (%LOCALAPPDATA%\\SenasVivas),
sin requerir Docker ni instalación de Python en el equipo del usuario.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path


def _ruta_recursos() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)  # type: ignore[attr-defined]
    return Path(__file__).resolve().parents[1]


def _directorio_datos_usuario() -> Path:
    base = os.environ.get("LOCALAPPDATA") or os.environ.get("APPDATA")
    if base:
        return Path(base) / "SenasVivas"
    return Path.home() / ".senas-vivas"


def _configurar_entorno() -> int:
    recursos = _ruta_recursos()
    carpeta_usuario = _directorio_datos_usuario()
    carpeta_datos = carpeta_usuario / "data"
    carpeta_qdrant = carpeta_usuario / "qdrant"
    carpeta_datos.mkdir(parents=True, exist_ok=True)
    carpeta_qdrant.mkdir(parents=True, exist_ok=True)

    os.environ.setdefault("AWS_EC2_METADATA_DISABLED", "true")
    os.environ.setdefault("DATA_DIR", str(carpeta_datos))
    os.environ.setdefault("QDRANT_URL", f"local:{carpeta_qdrant}")
    os.environ.setdefault("ENCODER_PATH", str(recursos / "ml" / "modelos" / "encoder.npz"))
    os.environ.setdefault("LETRAS_PATH", str(recursos / "ml" / "modelos" / "letras.npz"))
    os.environ.setdefault("VOSK_MODEL_PATH", str(recursos / "ml" / "modelos" / "vosk-model-small-es-0.42"))
    os.environ.setdefault("MOONSHINE_MODEL_PATH", str(recursos / "ml" / "modelos" / "moonshine-small-streaming-es"))
    esquema_local = "http"
    origenes_locales = ",".join(
        (
            f"{esquema_local}://tauri.localhost",
            "https://tauri.localhost",
            "tauri://localhost",
            f"{esquema_local}://localhost:5173",
            f"{esquema_local}://127.0.0.1:5173",
        )
    )
    os.environ.setdefault("CORS_ORIGENES", origenes_locales)

    puerto_texto = os.environ.get("SENAS_PORT", "18765").strip()
    try:
        return int(puerto_texto)
    except ValueError:
        return 18765


class _EscritorLogRotativo:
    """Reemplazo seguro de stdout/stderr en modo --noconsole con rotación automática (5 MB × 3 respaldos)."""

    def __init__(self, ruta: Path, max_bytes: int = 5 * 1024 * 1024, max_respaldos: int = 3) -> None:
        self._ruta = ruta
        self._max_bytes = max_bytes
        self._max_respaldos = max_respaldos
        self._archivo = self._ruta.open("a", encoding="utf-8", buffering=1)

    def _rotar_si_necesario(self) -> None:
        try:
            self._archivo.flush()
            if self._archivo.tell() < self._max_bytes:
                return
        except OSError:
            return
        try:
            self._archivo.close()
        except OSError:
            pass
        for idx in range(self._max_respaldos, 0, -1):
            origen = self._ruta if idx == 1 else self._ruta.with_name(f"{self._ruta.name}.{idx - 1}")
            destino = self._ruta.with_name(f"{self._ruta.name}.{idx}")
            if destino.exists() and idx == self._max_respaldos:
                try:
                    destino.unlink()
                except OSError:
                    pass
            if origen.exists():
                try:
                    os.replace(origen, destino)
                except OSError:
                    pass
        self._archivo = self._ruta.open("a", encoding="utf-8", buffering=1)

    def write(self, texto: str) -> int:
        if not texto:
            return 0
        self._rotar_si_necesario()
        return self._archivo.write(texto)

    def flush(self) -> None:
        try:
            self._archivo.flush()
        except OSError:
            pass

    def close(self) -> None:
        try:
            self._archivo.close()
        except OSError:
            pass


def _preparar_salida_log(carpeta_usuario: Path) -> None:
    """En binarios --noconsole de Windows, sys.stdout/sys.stderr son None y rompen logging/uvicorn."""
    carpeta_usuario.mkdir(parents=True, exist_ok=True)
    ruta_log = carpeta_usuario / "backend.log"
    if sys.stdout is None or sys.stderr is None:
        escritor = _EscritorLogRotativo(ruta_log)
        if sys.stdout is None:
            sys.stdout = escritor  # type: ignore[assignment]
        if sys.stderr is None:
            sys.stderr = escritor  # type: ignore[assignment]


def main() -> None:
    carpeta_usuario = _directorio_datos_usuario()
    _preparar_salida_log(carpeta_usuario)
    try:
        puerto = _configurar_entorno()
        import uvicorn

        from backend.main import app

        uvicorn.run(
            app,
            host="127.0.0.1",
            port=puerto,
            log_config=None,
            access_log=False,
        )
    except Exception:
        import traceback

        with (carpeta_usuario / "backend.log").open("a", encoding="utf-8") as f:
            traceback.print_exc(file=f)
        raise


if __name__ == "__main__":
    main()
