"""Suite de pruebas de seguridad — Fase 2 (OWASP A02/A03/A10 · ISO 27001 A.8.20/A.8.22/A.8.24)."""
from __future__ import annotations

import sys
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.agente import herramientas_pro, llm_proveedores, mcp_cliente
from backend.core import boveda, seguridad
from backend.core.config import obtener_config
from backend.core.errors import ErrorApi
from backend.lsc import stt_moonshine, stt_nube
from backend.lsc.api_http import PeticionApi, ejecutar_peticion_api


@pytest.fixture(autouse=True)
def aislar_boveda(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    obtener_config.cache_clear()
    yield
    obtener_config.cache_clear()


# ───────────── 1. Bóveda cifrada DPAPI para API keys (Modelos y STT) ─────────────


def test_boveda_dpapi_cifra_en_disco_y_nunca_expone_texto_plano(
    cliente: TestClient,
    tmp_path: Path,
) -> None:
    secreto_gemini = "AIza" + "SyDemoClaveUltraSecreta9876"
    secreto_groq = "gsk_" + "demo_clave_voz_super_secreta_4321"

    r1 = cliente.put("/seguridad/claves/modelo/gemini", json={"valor": secreto_gemini})
    assert r1.status_code == 200
    assert r1.json()["configurada"] is True
    assert r1.json()["enmascarada"] == "AIza••••9876"

    r2 = cliente.put("/seguridad/claves/stt/groq", json={"valor": secreto_groq})
    assert r2.status_code == 200
    assert r2.json()["configurada"] is True

    # El archivo en disco NO debe contener ningún secreto en texto plano.
    archivo_boveda = tmp_path / "boveda_secretos.json"
    assert archivo_boveda.is_file()
    crudo = archivo_boveda.read_text(encoding="utf-8")
    assert secreto_gemini not in crudo
    assert secreto_groq not in crudo
    if sys.platform == "win32":
        assert "dpapi:" in crudo

    # GET /seguridad/claves solo devuelve estado enmascarado, jamás los secretos crudos.
    estado = cliente.get("/seguridad/claves").json()
    assert secreto_gemini not in str(estado)
    assert secreto_groq not in str(estado)
    assert estado["modelo"]["gemini"]["configurada"] is True
    assert estado["stt"]["groq"]["configurada"] is True

    # El backend sí resuelve la clave descifrada en memoria para Loto.
    assert llm_proveedores.resolver_clave("gemini", "") == secreto_gemini
    proveedores = cliente.get("/agente/proveedores").json()
    gemini_info = next(p for p in proveedores if p["id"] == "gemini")
    assert gemini_info["tiene_clave_boveda"] is True

    # Loto nunca puede leer el archivo de la bóveda con sus herramientas de archivo.
    with pytest.raises(PermissionError):
        herramientas_pro.leer_archivo(str(archivo_boveda))

    # Borrado limpio de la bóveda
    r_del = cliente.delete("/seguridad/claves/modelo/gemini")
    assert r_del.status_code == 204
    assert boveda.obtener_secreto("modelo", "gemini") == ""


def test_ws_voz_resuelve_clave_stt_desde_boveda_dpapi_sin_enviarla_del_frontend(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    clave_groq_prueba = "gsk_" + "desde_boveda_dpapi_777"
    boveda.guardar_secreto("stt", "groq", clave_groq_prueba)

    class _SesionMinima:
        motor = "moonshine-test"

        def procesar_pcm(self, _d: bytes) -> list[tuple[str, str]]:
            return [("final", "hola boveda")]

        def reiniciar(self) -> None:
            pass

        def cerrar(self) -> None:
            pass

    monkeypatch.setattr(stt_moonshine, "crear_sesion", lambda _sr=16000: _SesionMinima())
    recibida: list[str] = []

    async def falso_http(proveedor: str, api_key: str, _pcm: bytes, frecuencia: int = 16000) -> str:
        assert proveedor == "groq"
        assert frecuencia == 16000
        recibida.append(api_key)
        return "Hola bóveda DPAPI"

    monkeypatch.setattr(stt_nube, "transcribir_audio_http", falso_http)

    with cliente.websocket_connect("/voz/escuchar?proveedor=groq") as ws:
        # El frontend envía api_key vacía; el backend la resuelve de la bóveda DPAPI.
        ws.send_json({"accion": "configurar", "proveedor": "groq", "api_key": ""})
        assert ws.receive_json() == {"tipo": "listo", "motor": "groq-stt"}
        ws.send_bytes(b"\x01\x00" * 4000)
        assert ws.receive_json() == {"tipo": "final", "texto": "Hola bóveda DPAPI"}

    assert recibida == [clave_groq_prueba]


# ───────────── 2. Cifrado transparente de credenciales MCP en disco ─────────────


def test_mcp_cifra_cabeceras_y_entorno_en_disco_con_dpapi(tmp_path: Path) -> None:
    srv = mcp_cliente.guardar_servidor(
        mcp_cliente.ServidorMcpNuevo(
            nombre="Remoto Protegido",
            transporte="http",
            url="https://mcp.ejemplo.test/rpc",
            cabeceras={"Authorization": "Bearer secreto-mcp-bearer-999"},
            entorno={"API_TOKEN": "token-env-mcp-888"},
        )
    )

    archivo_mcp = tmp_path / "mcp_servidores.json"
    crudo = archivo_mcp.read_text(encoding="utf-8")
    assert "secreto-mcp-bearer-999" not in crudo
    assert "token-env-mcp-888" not in crudo
    if sys.platform == "win32":
        assert "dpapi:" in crudo

    # Al cargar en memoria, se descifra transparentemente para ejecutar herramientas.
    cargado = mcp_cliente.obtener_servidor(srv.id)
    assert cargado is not None
    assert cargado.cabeceras["Authorization"] == "Bearer secreto-mcp-bearer-999"
    assert cargado.entorno["API_TOKEN"] == "token-env-mcp-888"


# ───────────── 3. Protección anti-SSRF (IPs internas, metadatos, redirecciones y Ollama) ─────────────


@pytest.mark.parametrize(
    "url_prohibida",
    [
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://127.0.0.1:18765/agente/pantalla",
        "http://localhost:8001/mcp/servidores",
        "http://[::1]:8001/senas",
        "http://10.0.0.1/router",
        "http://192.168.1.1/admin",
        "http://172.16.0.5/interno",
        "http://0.0.0.0:8001/",
    ],
)
def test_ssrf_bloquea_metadatos_loopback_y_red_privada(url_prohibida: str) -> None:
    with pytest.raises(ErrorApi) as exc:
        ejecutar_peticion_api(PeticionApi(url=url_prohibida))
    assert exc.value.codigo == "url_bloqueada_ssrf"
    assert exc.value.estado_http == 400


def test_ssrf_bloquea_credenciales_en_url() -> None:
    with pytest.raises(ErrorApi) as exc:
        ejecutar_peticion_api(PeticionApi(url="https://usuario:clave@ejemplo.test/api"))
    assert exc.value.codigo == "url_invalida"


def test_ssrf_bloquea_redireccion_hacia_localhost_o_metadatos() -> None:
    saltos: list[str] = []

    def handler(req: httpx.Request) -> httpx.Response:
        saltos.append(str(req.url))
        return httpx.Response(302, headers={"Location": "http://127.0.0.1:18765/agente/pantalla"})

    with pytest.raises(ErrorApi) as exc:
        ejecutar_peticion_api(
            PeticionApi(url="https://publico.ejemplo.test/redir"),
            transport=httpx.MockTransport(handler),
        )
    assert exc.value.codigo == "url_bloqueada_ssrf"
    # Jamás llegó a ejecutarse el segundo salto hacia 127.0.0.1
    assert saltos == ["https://publico.ejemplo.test/redir"]


def test_ollama_url_solo_permite_loopback_salvo_opt_in(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("IRIS_PERMITIR_OLLAMA_REMOTO", raising=False)
    assert seguridad.validar_url_ollama("http://127.0.0.1:11434/") == "http://127.0.0.1:11434"
    assert seguridad.validar_url_ollama("http://localhost:11434") == "http://localhost:11434"

    with pytest.raises(ValueError):
        seguridad.validar_url_ollama("http://169.254.169.254:11434")
    with pytest.raises(ValueError):
        seguridad.validar_url_ollama("https://servidor-externo.example")

    monkeypatch.setenv("IRIS_PERMITIR_OLLAMA_REMOTO", "1")
    assert seguridad.validar_url_ollama("https://mi-ollama.lan:11434") == "https://mi-ollama.lan:11434"
