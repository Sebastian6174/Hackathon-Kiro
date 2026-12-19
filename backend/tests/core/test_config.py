# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.1. Valores por defecto y lectura desde el entorno.
from __future__ import annotations

from pathlib import Path

import pytest

from backend.core.config import Configuracion, cargar_config


def test_valores_por_defecto(monkeypatch: pytest.MonkeyPatch) -> None:
    for nombre in ("QDRANT_URL", "DATA_DIR", "ENCODER_PATH", "UMBRAL_DESCONOCIDA", "CORS_ORIGENES"):
        monkeypatch.delenv(nombre, raising=False)
    config = cargar_config()
    assert config == Configuracion()
    assert config.umbral_desconocida == 0.35
    assert config.bedrock_timeout_s == 3.0
    assert config.cors_origenes == ("http://localhost:5173",)


def test_lee_del_entorno(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("UMBRAL_DESCONOCIDA", "0.4")
    monkeypatch.setenv("CUADROS_ESTABLES", "10")
    monkeypatch.setenv("ENCODER_PATH", "otro/modelo.pt")
    monkeypatch.setenv("CORS_ORIGENES", "http://a.test, http://b.test")
    config = cargar_config()
    assert config.umbral_desconocida == 0.4
    assert config.cuadros_estables == 10
    assert config.encoder_path == Path("otro/modelo.pt")
    assert config.cors_origenes == ("http://a.test", "http://b.test")


def test_variable_vacia_usa_defecto(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("BEDROCK_MODEL_ID", "  ")
    assert cargar_config().bedrock_model_id == "us.amazon.nova-lite-v1:0"
