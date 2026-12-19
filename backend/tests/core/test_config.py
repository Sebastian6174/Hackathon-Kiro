# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.1. Valores por defecto y lectura desde el entorno.
from __future__ import annotations

import os
from pathlib import Path

import pytest

from backend.core.config import Configuracion, cargar_config


def test_valores_por_defecto(monkeypatch: pytest.MonkeyPatch) -> None:
    for nombre in ("QDRANT_URL", "DATA_DIR", "ENCODER_PATH", "UMBRAL_DESCONOCIDA", "CORS_ORIGENES",
                   "OPENROUTER_API_KEY", "OPENROUTER_MODEL", "FRASE_TIMEOUT_S"):
        monkeypatch.delenv(nombre, raising=False)
    config = cargar_config()
    assert config == Configuracion()
    assert config.umbral_desconocida == 0.35
    assert config.frase_timeout_s == 3.0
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
    monkeypatch.setenv("OPENROUTER_MODEL", "  ")
    assert cargar_config().openrouter_model == Configuracion().openrouter_model


def test_clave_openrouter_vacia_por_defecto(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("OPENROUTER_API_KEY", raising=False)
    assert cargar_config().openrouter_api_key == ""


def test_lee_variables_openrouter(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("OPENROUTER_API_KEY", "clave-de-prueba")
    monkeypatch.setenv("OPENROUTER_MODEL", "proveedor/modelo")
    monkeypatch.setenv("FRASE_TIMEOUT_S", "2.5")
    config = cargar_config()
    assert config.openrouter_api_key == "clave-de-prueba"
    assert config.openrouter_model == "proveedor/modelo"
    assert config.frase_timeout_s == 2.5


def test_dotenv_no_pisa_el_entorno(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    env = tmp_path / "prueba.env"
    env.write_text("OPENROUTER_MODEL=del-env\nPOLLY_VOICE_ID=DelEnv\n", encoding="utf-8")
    monkeypatch.setattr("backend.core.config.RUTA_ENV", env)
    monkeypatch.setenv("OPENROUTER_MODEL", "del-entorno")
    monkeypatch.setenv("POLLY_VOICE_ID", "x")
    monkeypatch.delenv("POLLY_VOICE_ID")  # que monkeypatch la retire al terminar
    config = cargar_config()
    assert config.openrouter_model == "del-entorno"
    assert config.polly_voice_id == "DelEnv"


def test_aws_profile_vacio_se_quita(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    env = tmp_path / "prueba.env"
    env.write_text("AWS_PROFILE=\n", encoding="utf-8")
    monkeypatch.setattr("backend.core.config.RUTA_ENV", env)
    monkeypatch.setenv("AWS_PROFILE", "x")
    monkeypatch.delenv("AWS_PROFILE")  # que monkeypatch la retire al terminar
    cargar_config()
    assert "AWS_PROFILE" not in os.environ


def test_aws_profile_con_valor_se_conserva(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setattr("backend.core.config.RUTA_ENV", tmp_path / "no-existe.env")
    monkeypatch.setenv("AWS_PROFILE", "senas-vivas")
    cargar_config()
    assert os.environ["AWS_PROFILE"] == "senas-vivas"
