"""Suite de pruebas de seguridad — Fase 3 (OWASP A06/A08/A09 · ISO 27001 A.5.34/A.8.8/A.8.11/A.8.15)."""
from __future__ import annotations

import base64
import io
from collections.abc import Iterator
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from backend import sidecar_entry
from backend.agente import herramientas_pro, pantalla_windows
from backend.core import auditoria, boveda
from backend.core.config import obtener_config


@pytest.fixture(autouse=True)
def aislar_datos(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    obtener_config.cache_clear()
    yield
    obtener_config.cache_clear()


# ───────────── 1. Bitácora de auditoría: redacción de secretos, rotación y protección ─────────────


def test_auditoria_redacta_secretos_y_api_keys_en_cualquier_nivel(tmp_path: Path) -> None:
    falsa_openai = "sk-" + "proj-" + "supersecreto1234567890"
    falsa_gemini = "AIza" + "SySecretKey1234567890"
    falsa_groq = "gsk_" + "claveGroqSecreta12345"
    auditoria.registrar_evento(
        "loto.herramienta",
        "ejecutada",
        {
            "herramienta": "peticion_http",
            "api_key": falsa_openai,
            "cabeceras": {
                "Authorization": "Bearer mi-token-oculto-999",
                "X-Iris-Token": "tok-sesion-privado",
            },
            "nota": f"Clave filtrada {falsa_gemini} y {falsa_groq}",
        },
    )

    ruta = tmp_path / "auditoria_seguridad.jsonl"
    assert ruta.is_file()
    crudo = ruta.read_text(encoding="utf-8")
    assert falsa_openai not in crudo
    assert "mi-token-oculto-999" not in crudo
    assert "tok-sesion-privado" not in crudo
    assert falsa_gemini not in crudo
    assert falsa_groq not in crudo
    assert "[REDACTADO]" in crudo

    # Loto tampoco puede leer ni alterar su propia bitácora de auditoría.
    with pytest.raises(PermissionError):
        herramientas_pro.leer_archivo(str(ruta))
    with pytest.raises(PermissionError):
        herramientas_pro.escribir_archivo(str(ruta), "")


def test_auditoria_rota_automaticamente_al_superar_tamano_maximo(tmp_path: Path) -> None:
    for i in range(12):
        auditoria.registrar_evento(
            "prueba.rotacion",
            "ok",
            {"indice": i, "payload": "x" * 120},
            max_bytes=400,
            max_respaldos=2,
        )

    base = tmp_path / "auditoria_seguridad.jsonl"
    assert base.is_file()
    assert (tmp_path / "auditoria_seguridad.jsonl.1").is_file()
    assert (tmp_path / "auditoria_seguridad.jsonl.2").is_file()
    # Nunca debe crear un tercer respaldo fuera del límite
    assert not (tmp_path / "auditoria_seguridad.jsonl.3").exists()


def test_endpoint_auditoria_y_registro_de_eventos_boveda_y_auth(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("IRIS_SESSION_TOKEN", "token-auditoria-123")

    # Petición sin token -> 401 y evento registrado en auditoría
    assert cliente.get("/senas").status_code == 401

    # Guardar clave en bóveda -> evento registrado sin el valor del secreto
    secreto = "AIza" + "Sy" + "ClaveParaAuditoriaNoDebeSalir1234"
    res_put = cliente.put(
        "/seguridad/claves/modelo/gemini",
        json={"valor": secreto},
        headers={"X-Iris-Token": "token-auditoria-123"},
    )
    assert res_put.status_code == 200
    assert boveda.obtener_secreto("modelo", "gemini") == secreto

    # Consultar bitácora autenticada
    res_aud = cliente.get("/seguridad/auditoria", headers={"X-Iris-Token": "token-auditoria-123"})
    assert res_aud.status_code == 200
    eventos = res_aud.json()
    tipos = {e["tipo"] for e in eventos}
    assert "seguridad.http_rechazado" in tipos
    assert "seguridad.boveda" in tipos
    assert secreto not in str(eventos)


# ───────────── 2. Rotación del log de salida del sidecar ─────────────


def test_escritor_log_rotativo_del_sidecar_limita_tamano(tmp_path: Path) -> None:
    ruta = tmp_path / "backend.log"
    escritor = sidecar_entry._EscritorLogRotativo(ruta, max_bytes=200, max_respaldos=2)
    try:
        for _ in range(16):
            escritor.write("linea de prueba de registro del sidecar de iris\n")
        escritor.flush()
    finally:
        escritor.close()

    assert ruta.is_file()
    assert (tmp_path / "backend.log.1").is_file()
    assert (tmp_path / "backend.log.2").is_file()
    assert not (tmp_path / "backend.log.3").exists()


# ───────────── 3. Privacidad / PII: enmascaramiento de ventanas sensibles ─────────────


@pytest.mark.parametrize(
    "titulo",
    [
        "Bitwarden - Bóveda",
        "1Password",
        "KeePassXC - Contraseñas.kdbx",
        "Nueva pestaña - InPrivate - Microsoft Edge",
        "Google Chrome (Incógnito)",
        "Administrador de credenciales",
    ],
)
def test_detecta_y_enmascara_capturas_de_ventanas_sensibles(
    titulo: str,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    assert pantalla_windows.es_ventana_sensible(titulo) is True
    assert pantalla_windows.es_ventana_sensible("Visual Studio Code - Iris") is False

    monkeypatch.setattr(pantalla_windows, "ventana_activa_titulo", lambda: titulo)
    monkeypatch.setattr(pantalla_windows, "listar_ventanas_visibles", lambda _n=10: [titulo, "Bloc de notas"])
    monkeypatch.setattr(pantalla_windows, "resolucion_pantalla", lambda: (1280, 720))

    cap = pantalla_windows.capturar_pantalla_jpeg(max_ancho=640, calidad=60)
    assert "[protegida]" in cap.ventana_activa
    # La ventana sensible tampoco se expone en el listado de ventanas abiertas
    assert titulo not in cap.ventanas_abiertas
    assert "Bloc de notas" in cap.ventanas_abiertas
    # La imagen generada es un lienzo oscuro neutro válido (sin captura real de mss)
    img = Image.open(io.BytesIO(base64.b64decode(cap.jpeg_b64)))
    assert img.size == (640, 360)
    assert img.getpixel((10, 10))[0] < 30


# ───────────── 4. Cadena de suministro: lockfile y script de auditoría presentes ─────────────


def test_existen_lockfile_fijado_y_script_de_auditoria() -> None:
    raiz = Path(__file__).resolve().parents[3]
    lock = raiz / "backend" / "requirements.lock"
    script = raiz / "scripts" / "auditar_seguridad.ps1"
    assert lock.is_file()
    assert script.is_file()
    contenido_lock = lock.read_text(encoding="utf-8")
    assert "fastapi==" in contenido_lock
    assert "moonshine-voice==" in contenido_lock
