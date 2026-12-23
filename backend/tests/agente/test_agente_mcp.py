from __future__ import annotations

import json
from collections.abc import Iterator
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.agente import herramientas_pro, llm_proveedores, mcp_cliente, pantalla_windows, motor
from backend.core.config import obtener_config


@pytest.fixture(autouse=True)
def aislar_datos(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    obtener_config.cache_clear()
    yield
    monkeypatch.setattr(llm_proveedores, "_transporte", None)
    motor.reiniciar_parada_global()


def test_crud_servidores_mcp_y_herramientas_para_agente(cliente: TestClient) -> None:
    r = cliente.post(
        "/mcp/servidores",
        json={
            "nombre": "Archivos Locales",
            "transporte": "stdio",
            "comando": "npx",
            "argumentos": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\tmp"],
        },
    )
    assert r.status_code == 201
    srv = r.json()
    assert srv["nombre"] == "Archivos Locales"

    lista = cliente.get("/mcp/servidores").json()
    assert len(lista) == 1
    assert lista[0]["id"] == srv["id"]

    # Simula herramientas descubiertas y comprueba el namespace `mcp__...` para el agente
    mcp_cliente._actualizar_herramientas_cache(
        srv["id"],
        [mcp_cliente.HerramientaMcp(nombre="read_file", descripcion="Lee un archivo", esquema_entrada={"type": "object", "properties": {"path": {"type": "string"}}})],
    )
    defs, mapa = mcp_cliente.herramientas_activas_para_agente()
    assert len(defs) == 1
    nombre_ns = defs[0]["name"]
    assert nombre_ns.startswith("mcp__Archivos_Locales__read_file")
    assert mapa[nombre_ns] == (srv["id"], "read_file")

    r_del = cliente.delete(f"/mcp/servidores/{srv['id']}")
    assert r_del.status_code == 204
    assert cliente.get("/mcp/servidores").json() == []


def test_agente_multi_modelo_con_gemini_y_tool_call(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    turno = {"n": 0}

    def handler(req: httpx.Request) -> httpx.Response:
        turno["n"] += 1
        assert "generativelanguage.googleapis.com" in str(req.url)
        if turno["n"] == 1:
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {"text": "Voy a abrir la página solicitada."},
                                    {"functionCall": {"name": "abrir_url", "args": {"url": "https://example.com"}}},
                                ]
                            }
                        }
                    ]
                },
            )
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "Listo, ya abrí example.com."}]}}]},
        )

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler))
    monkeypatch.setattr(pantalla_windows, "abrir_url_sistema", lambda url: f"Abierta {url}")
    monkeypatch.setattr(pantalla_windows, "tecla_escape_presionada", lambda: False)

    r = cliente.post(
        "/agente/ejecutar",
        json={
            "objetivo": "Abre example.com",
            "proveedor": "gemini",
            "modelo": "gemini-4-hydrogen",
            "api_key": "clave-test",
            "modo_skydive": False,
            "usar_mcp": False,
        },
    )
    assert r.status_code == 200
    datos = r.json()
    assert datos["ok"] is True
    assert "example.com" in datos["respuesta"]
    assert len(datos["pasos"]) == 1
    assert datos["pasos"][0]["herramienta"] == "abrir_url"


def test_agente_multi_modelo_con_claude_y_mcp(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    srv = mcp_cliente.guardar_servidor(
        mcp_cliente.ServidorMcpNuevo(
            nombre="Notas",
            transporte="http",
            url="https://mcp.ejemplo.test/rpc",
        )
    )
    mcp_cliente._actualizar_herramientas_cache(
        srv.id,
        [mcp_cliente.HerramientaMcp(nombre="crear_nota", descripcion="Crea nota", esquema_entrada={"type": "object", "properties": {"titulo": {"type": "string"}}})],
    )

    turno = {"n": 0}

    def handler(req: httpx.Request) -> httpx.Response:
        turno["n"] += 1
        assert "api.anthropic.com/v1/messages" in str(req.url)
        body = json.loads(req.content)
        assert any(t["name"] == "mcp__Notas__crear_nota" for t in body["tools"])
        if turno["n"] == 1:
            return httpx.Response(
                200,
                json={
                    "content": [
                        {"type": "text", "text": "Creando la nota vía MCP."},
                        {"type": "tool_use", "id": "tu_1", "name": "mcp__Notas__crear_nota", "input": {"titulo": "Demo"}},
                    ]
                },
            )
        return httpx.Response(
            200,
            json={"content": [{"type": "text", "text": "Nota «Demo» guardada correctamente."}]},
        )

    async def falso_mcp(servidor_id: str, herramienta: str, argumentos: dict | None = None) -> mcp_cliente.ResultadoMcp:
        assert servidor_id == srv.id
        assert herramienta == "crear_nota"
        assert argumentos == {"titulo": "Demo"}
        return mcp_cliente.ResultadoMcp(ok=True, servidor_id=servidor_id, herramienta=herramienta, texto="Nota creada ID=99")

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler))
    monkeypatch.setattr(mcp_cliente, "ejecutar_herramienta", falso_mcp)
    monkeypatch.setattr(pantalla_windows, "tecla_escape_presionada", lambda: False)

    r = cliente.post(
        "/agente/ejecutar",
        json={
            "objetivo": "Crea una nota llamada Demo",
            "proveedor": "claude",
            "modelo": "claude-sonnet-5-6",
            "api_key": "sk-ant-test",
            "modo_skydive": False,
            "usar_mcp": True,
        },
    )
    assert r.status_code == 200
    datos = r.json()
    assert datos["ok"] is True
    assert "Demo" in datos["respuesta"]
    assert datos["pasos"][0]["herramienta"] == "mcp__Notas__crear_nota"


def test_coordenadas_normalizadas_skydive(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(pantalla_windows, "resolucion_pantalla", lambda: (1920, 1080))
    assert pantalla_windows.normalizada_a_pixeles(0, 0) == (0, 0)
    assert pantalla_windows.normalizada_a_pixeles(500, 500) == (960, 540)
    assert pantalla_windows.normalizada_a_pixeles(1000, 1000) == (1919, 1079)


def test_catalogo_vigente_y_descubrimiento_modelos_en_vivo(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    provs = cliente.get("/agente/proveedores").json()
    mapa = {p["id"]: p for p in provs}
    assert mapa["gemini"]["defecto"] == "gemini-4-hydrogen"
    assert mapa["claude"]["defecto"] == "claude-sonnet-5-6"
    assert mapa["openai"]["defecto"] == "gpt-6.2-sol"
    assert len(mapa["gemini"]["modelos_detalle"]) >= 5

    def handler(req: httpx.Request) -> httpx.Response:
        assert "generativelanguage.googleapis.com/v1beta/models" in str(req.url)
        return httpx.Response(
            200,
            json={
                "models": [
                    {
                        "name": "models/gemini-4-neon",
                        "displayName": "Gemini 4 Neon",
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {
                        "name": "models/gemini-4-ultra-preview",
                        "displayName": "Gemini 4 Ultra Preview",
                        "supportedGenerationMethods": ["generateContent"],
                    },
                    {
                        "name": "models/gemini-embedding-001",
                        "displayName": "Embedding",
                        "supportedGenerationMethods": ["embedContent"],
                    },
                ]
            },
        )

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler))
    res = cliente.post(
        "/agente/modelos",
        json={"proveedor": "gemini", "api_key": "clave-demo"},
    )
    assert res.status_code == 200
    datos = res.json()
    assert datos["origen"] == "api"
    ids = [m["id"] for m in datos["modelos"]]
    assert "gemini-4-hydrogen" in ids
    assert "gemini-4-ultra-preview" in ids
    assert "gemini-embedding-001" not in ids


def test_herramientas_pro_archivos_y_dibujo(tmp_path: Path) -> None:
    arch = tmp_path / "demo.py"
    herramientas_pro.escribir_archivo(str(arch), "def saludo():\n    return 'hola'\n")
    leido = herramientas_pro.leer_archivo(str(arch))
    assert "def saludo()" in leido

    herramientas_pro.editar_archivo(str(arch), "'hola'", "'hola mundo'")
    assert "hola mundo" in arch.read_text(encoding="utf-8")

    busq = herramientas_pro.buscar_en_archivos(str(tmp_path), "hola mundo", ".py")
    assert "demo.py:2" in busq

    pts = herramientas_pro.generar_puntos_figura({"tipo": "circulo", "cx": 500, "cy": 500, "radio": 100})
    assert len(pts) >= 25

    img_out = tmp_path / "carita.png"
    res = herramientas_pro.crear_dibujo_imagen(
        str(img_out),
        ancho=400,
        alto=400,
        fondo="#FFFFFF",
        elementos=[
            {"tipo": "circulo", "cx": 200, "cy": 200, "radio": 120, "relleno": "#FFD93D", "borde": "#111111", "grosor": 4},
            {"tipo": "arco", "cx": 200, "cy": 210, "radio": 65, "angulo_inicio": 20, "angulo_fin": 160, "borde": "#111111", "grosor": 5},
        ],
        abrir_en_paint=False,
    )
    assert "Dibujo PNG creado" in res
    assert img_out.is_file() and img_out.stat().st_size > 500


def test_agente_recibe_ventana_de_contexto_conversacional(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content)
        contents = body["contents"]
        # Debe incluir los turnos previos del historial antes del nuevo objetivo
        assert len(contents) == 3
        assert "calculadora.py" in contents[0]["parts"][0]["text"]
        assert "multiplicación" in contents[2]["parts"][0]["text"]
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "Listo, agregué multiplicación a calculadora.py."}]}}]},
        )

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler))
    monkeypatch.setattr(pantalla_windows, "tecla_escape_presionada", lambda: False)

    r = cliente.post(
        "/agente/ejecutar",
        json={
            "objetivo": "Ahora agrégale multiplicación",
            "proveedor": "gemini",
            "modelo": "gemini-4-hydrogen",
            "api_key": "clave-test",
            "modo_skydive": False,
            "usar_mcp": False,
            "historial": [
                {"rol": "user", "texto": "Crea calculadora.py en el Escritorio"},
                {"rol": "assistant", "texto": "Creé calculadora.py con suma y resta."},
            ],
        },
    )
    assert r.status_code == 200
    assert "calculadora.py" in r.json()["respuesta"]


@pytest.mark.anyio
async def test_agente_ejecuta_flujo_guardado_sin_asociar_comando(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    turno = {"n": 0}
    flujo_llamado: dict[str, str] = {}

    def handler(req: httpx.Request) -> httpx.Response:
        turno["n"] += 1
        body = json.loads(req.content)
        herramientas = [d["name"] for d in body["tools"][0]["functionDeclarations"]]
        assert "ejecutar_flujo_guardado" in herramientas
        if turno["n"] == 1:
            return httpx.Response(
                200,
                json={
                    "candidates": [
                        {
                            "content": {
                                "parts": [
                                    {
                                        "functionCall": {
                                            "name": "ejecutar_flujo_guardado",
                                            "args": {"nombre_o_id": "Modo Estudio"},
                                        }
                                    }
                                ]
                            }
                        }
                    ]
                },
            )
        return httpx.Response(
            200,
            json={"candidates": [{"content": {"parts": [{"text": "Listo, ejecuté tu flujo Modo Estudio."}]}}]},
        )

    async def ejecutar_flujo_falso(flujo_id: str, nombre: str) -> str:
        flujo_llamado["id"] = flujo_id
        flujo_llamado["nombre"] = nombre
        return "Flujo «Modo Estudio» completado (3 pasos)."

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler))
    monkeypatch.setattr(pantalla_windows, "tecla_escape_presionada", lambda: False)

    peticion = motor.PeticionAgente(
        objetivo="Ejecuta mi flujo modo estudio",
        proveedor="gemini",
        modelo="gemini-4-hydrogen",
        api_key="clave-test",
        modo_skydive=False,
        usar_mcp=False,
        flujos_disponibles=[motor.FlujoDisponible(id="flujo-123", nombre="Modo Estudio", pasos=3)],
    )
    res = await motor.ejecutar_agente(peticion, ejecutar_flujo_local=ejecutar_flujo_falso)
    assert res.ok is True
    assert flujo_llamado == {"id": "flujo-123", "nombre": "Modo Estudio"}
    assert "Modo Estudio" in res.respuesta


def test_openai_responses_api_perfiles_y_auto_adaptacion_400(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 1) gpt-6.1-sol usa /v1/responses con reasoning.effort="low" y function_call/output nativos.
    llamadas: list[dict] = []

    def handler_sol(req: httpx.Request) -> httpx.Response:
        assert str(req.url) == "https://api.openai.com/v1/responses"
        body = json.loads(req.content)
        llamadas.append(body)
        if len(llamadas) == 1:
            assert body["reasoning"] == {"effort": "low"}
            assert body["store"] is False
            return httpx.Response(
                200,
                json={
                    "output": [
                        {
                            "type": "function_call",
                            "call_id": "call_1",
                            "name": "abrir_url",
                            "arguments": json.dumps({"url": "https://youtube.com"}),
                        }
                    ]
                },
            )
        assert any(it.get("type") == "function_call_output" and it.get("call_id") == "call_1" for it in body["input"])
        return httpx.Response(
            200,
            json={"output": [{"type": "message", "content": [{"type": "output_text", "text": "YouTube abierto."}]}]},
        )

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler_sol))
    monkeypatch.setattr(pantalla_windows, "abrir_url_sistema", lambda url: f"Abierta {url}")
    monkeypatch.setattr(pantalla_windows, "tecla_escape_presionada", lambda: False)

    r = cliente.post(
        "/agente/ejecutar",
        json={
            "objetivo": "Abre youtube.com",
            "proveedor": "openai",
            "modelo": "gpt-6.1-sol",
            "api_key": "sk-test",
            "modo_skydive": False,
            "usar_mcp": False,
        },
    )
    assert r.status_code == 200
    assert r.json()["ok"] is True
    assert "YouTube" in r.json()["respuesta"]

    # 2) Auto-adaptación ante HTTP 400 de esfuerzo no soportado (ej. gpt-6-luna si cambiara de soporte).
    intentos: list[str] = []

    def handler_400(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content)
        eff = body.get("reasoning", {}).get("effort", "")
        intentos.append(eff)
        if eff == "none":
            return httpx.Response(
                400,
                json={
                    "error": {
                        "message": "Unsupported value: 'reasoning.effort' does not support 'none' with this model. Supported values are: 'low', 'medium', 'high', and 'xhigh'."
                    }
                },
            )
        return httpx.Response(
            200,
            json={"output": [{"type": "message", "content": [{"type": "output_text", "text": "¡Hola!"}]}]},
        )

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler_400))
    r2 = cliente.post(
        "/agente/ejecutar",
        json={
            "objetivo": "Hola",
            "proveedor": "openai",
            "modelo": "gpt-6-luna",
            "api_key": "sk-test",
            "modo_skydive": False,
            "usar_mcp": False,
        },
    )
    assert r2.status_code == 200
    assert r2.json()["ok"] is True
    assert intentos == ["none", "low"]


def test_optimizacion_tokens_saludo_y_memoria_mcp(
    cliente: TestClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    srv = mcp_cliente.guardar_servidor(
        mcp_cliente.ServidorMcpNuevo(nombre="Memoria", transporte="http", url="https://mcp.ejemplo.test/mem")
    )
    mcp_cliente._actualizar_herramientas_cache(
        srv.id,
        [mcp_cliente.HerramientaMcp(nombre="create_entities", descripcion="Guarda entidades en memoria", esquema_entrada={"type": "object", "properties": {"entities": {"type": "array"}}})],
    )

    cuerpos: list[dict] = []

    def handler(req: httpx.Request) -> httpx.Response:
        body = json.loads(req.content)
        cuerpos.append(body)
        return httpx.Response(
            200,
            json={"output": [{"type": "message", "content": [{"type": "output_text", "text": "Listo."}]}]},
        )

    capturas_tomadas = {"n": 0}

    def captura_falsa(*_args, **_kwargs):
        capturas_tomadas["n"] += 1
        raise AssertionError("No debía tomar captura inicial innecesaria")

    monkeypatch.setattr(llm_proveedores, "_transporte", httpx.MockTransport(handler))
    monkeypatch.setattr(pantalla_windows, "capturar_pantalla_jpeg", captura_falsa)
    monkeypatch.setattr(pantalla_windows, "ventana_activa_titulo", lambda: "Iris")
    monkeypatch.setattr(pantalla_windows, "tecla_escape_presionada", lambda: False)

    # 1) Saludo: 0 herramientas y 0 capturas de pantalla.
    r1 = cliente.post(
        "/agente/ejecutar",
        json={
            "objetivo": "Hola Loto",
            "proveedor": "openai",
            "modelo": "gpt-6-luna",
            "api_key": "sk-test",
            "modo_skydive": True,
            "usar_mcp": True,
        },
    )
    assert r1.status_code == 200
    assert "tools" not in cuerpos[0]
    assert capturas_tomadas["n"] == 0

    # 2) Pedido puro de memoria MCP: solo envía herramientas MCP de memoria, sin herramientas de dibujo/código/UI ni captura.
    r2 = cliente.post(
        "/agente/ejecutar",
        json={
            "objetivo": "Guarda en mi memoria que mi proyecto es Iris",
            "proveedor": "openai",
            "modelo": "gpt-6-luna",
            "api_key": "sk-test",
            "modo_skydive": True,
            "usar_mcp": True,
        },
    )
    assert r2.status_code == 200
    nombres_tools = [t["name"] for t in cuerpos[1].get("tools", [])]
    assert nombres_tools == ["mcp__Memoria__create_entities"]
    assert capturas_tomadas["n"] == 0


def test_compactar_esquema_mcp_no_corrompe_tipos_anidados_y_prioriza_playwright() -> None:
    esquema_profundo = {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
            "entities": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string", "description": "Nombre"},
                        "entityType": {"type": "string", "description": "Tipo"},
                        "observations": {
                            "type": "array",
                            "items": {"type": "string"},
                            "description": "Notas",
                        },
                    },
                    "required": ["name", "entityType", "observations"],
                },
            }
        },
        "required": ["entities"],
        "additionalProperties": False,
    }
    compacto = mcp_cliente._compactar_esquema_mcp(esquema_profundo)
    item_props = compacto["properties"]["entities"]["items"]["properties"]
    assert item_props["name"]["type"] == "string"
    assert item_props["entityType"]["type"] == "string"
    assert item_props["observations"]["type"] == "array"
    assert item_props["observations"]["items"]["type"] == "string"
    assert "additionalProperties" not in compacto
    assert "$schema" not in compacto

    # Cuando el usuario pide Playwright con Memoria también activa, solo envía las herramientas esenciales de Playwright.
    defs_mcp = [
        {"name": "mcp__Memoria__create_entities", "description": "[Memoria] Create multiple new entities", "parameters": {"type": "object", "properties": {}}},
        {"name": "mcp__Playwright__browser_close", "description": "[Playwright] Close page", "parameters": {"type": "object", "properties": {}}},
        {"name": "mcp__Playwright__browser_console_messages", "description": "[Playwright] Console", "parameters": {"type": "object", "properties": {}}},
        {"name": "mcp__Playwright__browser_navigate", "description": "[Playwright] Navigate to URL", "parameters": {"type": "object", "properties": {}}},
        {"name": "mcp__Playwright__browser_snapshot", "description": "[Playwright] Accessibility snapshot", "parameters": {"type": "object", "properties": {}}},
        {"name": "mcp__Playwright__browser_click", "description": "[Playwright] Click element", "parameters": {"type": "object", "properties": {}}},
        {"name": "mcp__Playwright__browser_type", "description": "[Playwright] Type text", "parameters": {"type": "object", "properties": {}}},
    ]
    elegidas = motor._seleccionar_herramientas(
        'Usa Playwright para entrar a MercadoLibre, busca "audífonos bluetooth" y dime las 3 mejores opciones por precio',
        [],
        modo_skydive=True,
        defs_mcp=defs_mcp,
        tiene_flujos=False,
    )
    nombres = [h["name"] for h in elegidas]
    assert "mcp__Memoria__create_entities" not in nombres
    assert "mcp__Playwright__browser_navigate" in nombres
    assert "mcp__Playwright__browser_snapshot" in nombres
    assert "mcp__Playwright__browser_click" in nombres
    assert "mcp__Playwright__browser_type" in nombres



