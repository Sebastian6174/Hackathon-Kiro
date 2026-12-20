# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.1. Configuración leída de variables de entorno (ver .env.example).
from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

RUTA_ENV = Path(__file__).resolve().parents[2] / ".env"


def _texto(nombre: str, defecto: str) -> str:
    valor = os.environ.get(nombre, "").strip()
    return valor or defecto


def _numero(nombre: str, defecto: float) -> float:
    valor = os.environ.get(nombre, "").strip()
    return float(valor) if valor else defecto


def _entero(nombre: str, defecto: int) -> int:
    valor = os.environ.get(nombre, "").strip()
    return int(valor) if valor else defecto


@dataclass(frozen=True)
class Configuracion:
    qdrant_url: str = "http://localhost:6333"
    aws_region: str = "us-east-1"
    openrouter_api_key: str = ""
    openrouter_model: str = "google/gemini-2.0-flash-001"
    frase_timeout_s: float = 3.0
    polly_voice_id: str = "Mia"
    umbral_desconocida: float = 0.35
    umbral_accion: float = 0.85
    encoder_path: Path = Path("ml/modelos/encoder.pt")
    letras_path: Path = Path("ml/modelos/letras.joblib")
    vosk_model_path: Path = Path("ml/modelos/vosk-model-small-es-0.42")
    cuadros_estables: int = 8
    data_dir: Path = Path("backend/data")
    cors_origenes: tuple[str, ...] = field(default=("http://localhost:5173",))
    webhook_demo_url: str = ""


def cargar_config() -> Configuracion:
    """Lee la configuración del entorno sin caché (útil en pruebas)."""
    load_dotenv(RUTA_ENV, override=False)
    # `AWS_PROFILE=` vacío en el .env hace que boto3 busque un perfil llamado "" (ProfileNotFound).
    # Vacío significa "sin perfil": se quita para que boto3 use su cadena de credenciales normal.
    if os.environ.get("AWS_PROFILE", None) == "":
        del os.environ["AWS_PROFILE"]
    base = Configuracion()
    origenes = _texto("CORS_ORIGENES", ",".join(base.cors_origenes))
    return Configuracion(
        qdrant_url=_texto("QDRANT_URL", base.qdrant_url),
        aws_region=_texto("AWS_REGION", base.aws_region),
        openrouter_api_key=_texto("OPENROUTER_API_KEY", ""),
        openrouter_model=_texto("OPENROUTER_MODEL", base.openrouter_model),
        frase_timeout_s=_numero("FRASE_TIMEOUT_S", base.frase_timeout_s),
        polly_voice_id=_texto("POLLY_VOICE_ID", base.polly_voice_id),
        umbral_desconocida=_numero("UMBRAL_DESCONOCIDA", base.umbral_desconocida),
        umbral_accion=_numero("UMBRAL_ACCION", base.umbral_accion),
        encoder_path=Path(_texto("ENCODER_PATH", str(base.encoder_path))),
        letras_path=Path(_texto("LETRAS_PATH", str(base.letras_path))),
        vosk_model_path=Path(_texto("VOSK_MODEL_PATH", str(base.vosk_model_path))),
        cuadros_estables=_entero("CUADROS_ESTABLES", base.cuadros_estables),
        data_dir=Path(_texto("DATA_DIR", str(base.data_dir))),
        cors_origenes=tuple(o.strip() for o in origenes.split(",") if o.strip()),
        webhook_demo_url=_texto("WEBHOOK_DEMO_URL", base.webhook_demo_url),
    )


@lru_cache(maxsize=1)
def obtener_config() -> Configuracion:
    return cargar_config()
