"""Adaptador unificado multi-modelo con Visión + Tool Calling para Gemini, Claude, OpenAI, OpenRouter y Ollama."""
from __future__ import annotations

import json
import os
import uuid
from dataclasses import dataclass, field
from typing import Any, Literal

import httpx

from backend.core import boveda, seguridad

ProveedorId = Literal["gemini", "claude", "openai", "openrouter", "ollama"]

# Inyectable en pruebas con httpx.MockTransport
_transporte: httpx.BaseTransport | None = None
_cliente_compartido: httpx.AsyncClient | None = None


def _obtener_cliente_http(timeout_s: float) -> tuple[httpx.AsyncClient, bool]:
    """Reutiliza conexiones TLS keep-alive en producción; crea cliente temporal si hay _transporte de prueba."""
    global _cliente_compartido
    if _transporte is not None:
        return httpx.AsyncClient(timeout=timeout_s, transport=_transporte), True
    if _cliente_compartido is None or _cliente_compartido.is_closed:
        _cliente_compartido = httpx.AsyncClient(
            timeout=httpx.Timeout(timeout_s, connect=10.0),
            limits=httpx.Limits(max_keepalive_connections=8, max_connections=16),
        )
    return _cliente_compartido, False

CATALOGO_PROVEEDORES: list[dict[str, Any]] = [
    {
        "id": "gemini",
        "nombre": "Google Gemini",
        "env_var": "GEMINI_API_KEY",
        "requiere_clave": True,
        "modelos_detalle": [
            {"id": "gemini-4-hydrogen", "etiqueta": "Gemini 4 Hydrogen", "nota": "Rápido y eficiente · recomendado"},
            {"id": "gemini-4-neon", "etiqueta": "Gemini 4 Neon", "nota": "Frontera rápido para agentes"},
            {"id": "gemini-4-argon", "etiqueta": "Gemini 4 Argon", "nota": "Razonamiento eficiente"},
            {"id": "gemini-4-carbon", "etiqueta": "Gemini 4 Carbon", "nota": "Máximo razonamiento y código"},
            {"id": "gemini-3.8-flash", "etiqueta": "Gemini 3.8 Flash", "nota": "Estable para flujos agénticos"},
            {"id": "gemini-3.6-flash", "etiqueta": "Gemini 3.6 Flash", "nota": "Estable multimodal"},
            {"id": "gemini-3.5-flash-lite", "etiqueta": "Gemini 3.5 Flash-Lite", "nota": "Ultrarrápido y económico"},
        ],
        "modelos": [
            "gemini-4-hydrogen",
            "gemini-4-neon",
            "gemini-4-argon",
            "gemini-4-carbon",
            "gemini-3.8-flash",
            "gemini-3.6-flash",
            "gemini-3.5-flash-lite",
        ],
        "defecto": "gemini-4-hydrogen",
        "soporta_vision": True,
    },
    {
        "id": "claude",
        "nombre": "Anthropic Claude",
        "env_var": "ANTHROPIC_API_KEY",
        "requiere_clave": True,
        "modelos_detalle": [
            {"id": "claude-sonnet-5-6", "etiqueta": "Claude Sonnet 5.6", "nota": "Equilibrio velocidad/inteligencia · recomendado"},
            {"id": "claude-opus-5-6", "etiqueta": "Claude Opus 5.6", "nota": "Agentes complejos y código avanzado"},
            {"id": "claude-haiku-5-5", "etiqueta": "Claude Haiku 5.5", "nota": "El más rápido y económico"},
            {"id": "claude-fable-5-2", "etiqueta": "Claude Fable 5.2", "nota": "Razonamiento profundo de largo alcance"},
        ],
        "modelos": [
            "claude-sonnet-5-6",
            "claude-opus-5-6",
            "claude-haiku-5-5",
            "claude-fable-5-2",
        ],
        "defecto": "claude-sonnet-5-6",
        "soporta_vision": True,
    },
    {
        "id": "openai",
        "nombre": "OpenAI",
        "env_var": "OPENAI_API_KEY",
        "requiere_clave": True,
        "modelos_detalle": [
            {"id": "gpt-6.2-sol", "etiqueta": "GPT-6.2 Sol", "nota": "Equilibrio producción y agentes · recomendado"},
            {"id": "gpt-6.3-astra", "etiqueta": "GPT-6.3 Astra", "nota": "Tope de gama multimodal y razonamiento"},
            {"id": "gpt-6.1-terra", "etiqueta": "GPT-6.1 Terra", "nota": "Especializado en Computer Use"},
            {"id": "gpt-6.1-sol", "etiqueta": "GPT-6.1 Sol", "nota": "Alta eficiencia y menor costo"},
            {"id": "gpt-6-luna", "etiqueta": "GPT-6 Luna", "nota": "Ultrarrápido y económico"},
        ],
        "modelos": [
            "gpt-6.2-sol",
            "gpt-6.3-astra",
            "gpt-6.1-terra",
            "gpt-6.1-sol",
            "gpt-6-luna",
        ],
        "defecto": "gpt-6.2-sol",
        "soporta_vision": True,
    },
    {
        "id": "openrouter",
        "nombre": "OpenRouter (200+ modelos)",
        "env_var": "OPENROUTER_API_KEY",
        "requiere_clave": True,
        "modelos_detalle": [
            {"id": "google/gemini-4-neon", "etiqueta": "Gemini 4 Neon", "nota": "Google · frontera rápido"},
            {"id": "google/gemini-3.8-flash", "etiqueta": "Gemini 3.8 Flash", "nota": "Google · estable para agentes"},
            {"id": "anthropic/claude-sonnet-5.6", "etiqueta": "Claude Sonnet 5.6", "nota": "Anthropic · equilibrado"},
            {"id": "anthropic/claude-opus-5.6", "etiqueta": "Claude Opus 5.6", "nota": "Anthropic · agentes complejos"},
            {"id": "openai/gpt-6.3-astra", "etiqueta": "GPT-6.3 Astra", "nota": "OpenAI · tope de gama"},
            {"id": "openai/gpt-6-luna", "etiqueta": "GPT-6 Luna", "nota": "OpenAI · rápido y económico"},
            {"id": "qwen/qwen4-max", "etiqueta": "Qwen 4 Max", "nota": "Alibaba · razonamiento y visión"},
            {"id": "qwen/qwen3.8-flash-next", "etiqueta": "Qwen 3.8 Flash Next", "nota": "Alibaba · rápido"},
        ],
        "modelos": [
            "google/gemini-4-neon",
            "google/gemini-3.8-flash",
            "anthropic/claude-sonnet-5.6",
            "anthropic/claude-opus-5.6",
            "openai/gpt-6.3-astra",
            "openai/gpt-6-luna",
            "qwen/qwen4-max",
            "qwen/qwen3.8-flash-next",
        ],
        "defecto": "google/gemini-4-neon",
        "soporta_vision": True,
    },
    {
        "id": "ollama",
        "nombre": "Ollama (100 % local y gratis)",
        "env_var": "",
        "requiere_clave": False,
        "modelos_detalle": [
            {"id": "gemma4:e4b", "etiqueta": "Gemma 4 E4B", "nota": "Ligero, rápido, visión + herramientas · 4-8 GB VRAM"},
            {"id": "qwen2.5vl:3b", "etiqueta": "Qwen 2.5 VL 3B", "nota": "Muy liviano para ver pantalla rápido · 4 GB VRAM"},
            {"id": "qwen2.5vl:7b", "etiqueta": "Qwen 2.5 VL 7B", "nota": "Buen OCR y lectura de pantalla · 6-8 GB VRAM"},
            {"id": "qwen3:4b", "etiqueta": "Qwen 3 4B", "nota": "Ultrarrápido para comandos y MCP (sin visión)"},
            {"id": "qwen3:8b", "etiqueta": "Qwen 3 8B", "nota": "Rápido en español y herramientas (sin visión)"},
            {"id": "gemma4:12b", "etiqueta": "Gemma 4 12B", "nota": "Visión + herramientas · 12 GB VRAM"},
            {"id": "qwen3.5:9b", "etiqueta": "Qwen 3.5 9B", "nota": "OCR y tool calling local · 10-12 GB VRAM"},
        ],
        "modelos": [
            "gemma4:e4b",
            "qwen2.5vl:3b",
            "qwen2.5vl:7b",
            "qwen3:4b",
            "qwen3:8b",
            "gemma4:12b",
            "qwen3.5:9b",
        ],
        "defecto": "gemma4:e4b",
        "soporta_vision": True,
    },
]


@dataclass
class LlamadaHerramienta:
    id: str
    nombre: str
    argumentos: dict[str, Any] = field(default_factory=dict)
    firma_pensamiento: str | None = None


@dataclass
class RespuestaModelo:
    texto: str
    llamadas: list[LlamadaHerramienta] = field(default_factory=list)


@dataclass
class MensajeAgente:
    """Representación interna agnóstica de proveedor para el historial del agente."""

    rol: Literal["user", "assistant", "tool"]
    texto: str = ""
    imagen_b64: str | None = None
    llamadas: list[LlamadaHerramienta] = field(default_factory=list)
    tool_call_id: str = ""
    tool_name: str = ""


def listar_proveedores_con_estado() -> list[dict[str, Any]]:
    salida: list[dict[str, Any]] = []
    for p in CATALOGO_PROVEEDORES:
        pid = str(p.get("id") or "")
        env_var = str(p.get("env_var") or "")
        tiene_env = bool(env_var and os.environ.get(env_var, "").strip())
        tiene_boveda = bool(pid and pid != "ollama" and boveda.obtener_secreto("modelo", pid))
        salida.append({**p, "tiene_clave_env": tiene_env, "tiene_clave_boveda": tiene_boveda})
    return salida


def resolver_clave(proveedor: ProveedorId, clave_usuario: str) -> str:
    limpia = clave_usuario.strip()
    if limpia:
        return limpia
    if proveedor != "ollama":
        desde_boveda = boveda.obtener_secreto("modelo", proveedor)
        if desde_boveda:
            return desde_boveda
    mapa = {
        "gemini": "GEMINI_API_KEY",
        "claude": "ANTHROPIC_API_KEY",
        "openai": "OPENAI_API_KEY",
        "openrouter": "OPENROUTER_API_KEY",
        "ollama": "",
    }
    var = mapa.get(proveedor, "")
    return os.environ.get(var, "").strip() if var else ""


def _limpiar_esquema_gemini(esquema: Any) -> Any:
    """Gemini rechaza ciertos campos JSON Schema como additionalProperties o $schema."""
    if isinstance(esquema, dict):
        prohibidos = {"$schema", "additionalProperties", "title", "default"}
        out = {k: _limpiar_esquema_gemini(v) for k, v in esquema.items() if k not in prohibidos}
        if out.get("type") == "object" and "properties" not in out:
            out["properties"] = {}
        return out
    if isinstance(esquema, list):
        return [_limpiar_esquema_gemini(x) for x in esquema]
    return esquema


def _thinking_config_gemini(modelo: str) -> dict[str, Any] | None:
    """Minimiza el razonamiento interno en Gemini para lograr latencia de asistente en vivo (~1-2 s)."""
    bajo = modelo.strip().lower()
    if any(bajo.startswith(p) for p in ("gemini-3.6-flash", "gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-3-flash")):
        return {"thinkingLevel": "MINIMAL"}
    if bajo.startswith("gemini-4-") or bajo.startswith("gemini-3.8-flash") or bajo.startswith("gemini-3.1-pro"):
        return {"thinkingLevel": "LOW"}
    if bajo.startswith("gemini-2.5-flash"):
        return {"thinkingBudget": 0}
    return None


async def _llamar_gemini(
    modelo: str,
    clave: str,
    sistema: str,
    mensajes: list[MensajeAgente],
    herramientas: list[dict[str, Any]],
) -> RespuestaModelo:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{modelo}:generateContent?key={clave}"
    contents: list[dict[str, Any]] = []
    for m in mensajes:
        if m.rol == "user":
            parts: list[dict[str, Any]] = []
            if m.texto:
                parts.append({"text": m.texto})
            if m.imagen_b64:
                parts.append({"inlineData": {"mimeType": "image/jpeg", "data": m.imagen_b64}})
            if parts:
                contents.append({"role": "user", "parts": parts})
        elif m.rol == "assistant":
            parts = []
            if m.texto:
                parts.append({"text": m.texto})
            for call in m.llamadas:
                parte_fc: dict[str, Any] = {"functionCall": {"name": call.nombre, "args": call.argumentos}}
                if call.firma_pensamiento:
                    parte_fc["thoughtSignature"] = call.firma_pensamiento
                parts.append(parte_fc)
            if parts:
                contents.append({"role": "model", "parts": parts})
        elif m.rol == "tool":
            parts = [
                {
                    "functionResponse": {
                        "name": m.tool_name,
                        "response": {"result": m.texto},
                    }
                }
            ]
            if m.imagen_b64:
                parts.append({"inlineData": {"mimeType": "image/jpeg", "data": m.imagen_b64}})
            contents.append({"role": "user", "parts": parts})

    gen_cfg: dict[str, Any] = {"temperature": 0.2, "maxOutputTokens": 1024}
    thinking_cfg = _thinking_config_gemini(modelo)
    if thinking_cfg is not None:
        gen_cfg["thinkingConfig"] = thinking_cfg

    cuerpo: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": sistema}]},
        "contents": contents,
        "generationConfig": gen_cfg,
    }
    if herramientas:
        cuerpo["tools"] = [
            {
                "functionDeclarations": [
                    {
                        "name": h["name"],
                        "description": h["description"],
                        "parameters": _limpiar_esquema_gemini(h["parameters"]),
                    }
                    for h in herramientas
                ]
            }
        ]

    http, cerrar = _obtener_cliente_http(45.0)
    try:
        resp = await http.post(url, json=cuerpo, timeout=45.0)
    finally:
        if cerrar:
            await http.aclose()
    if resp.status_code >= 400:
        raise RuntimeError(f"Gemini ({resp.status_code}): {resp.text[:280]}")

    datos = resp.json()
    candidatos = datos.get("candidates") or []
    if not candidatos:
        raise RuntimeError("Gemini no devolvió respuesta.")
    partes = candidatos[0].get("content", {}).get("parts") or []
    textos: list[str] = []
    llamadas: list[LlamadaHerramienta] = []
    for p in partes:
        if isinstance(p.get("text"), str) and p["text"].strip() and not p.get("thought"):
            textos.append(p["text"].strip())
        fc = p.get("functionCall")
        if isinstance(fc, dict) and fc.get("name"):
            args = fc.get("args")
            firma = p.get("thoughtSignature")
            llamadas.append(
                LlamadaHerramienta(
                    id=f"gem-{uuid.uuid4().hex[:8]}",
                    nombre=str(fc["name"]),
                    argumentos=args if isinstance(args, dict) else {},
                    firma_pensamiento=str(firma) if isinstance(firma, str) and firma else None,
                )
            )
    return RespuestaModelo(texto="\n".join(textos).strip(), llamadas=llamadas)


async def _llamar_claude(
    modelo: str,
    clave: str,
    sistema: str,
    mensajes: list[MensajeAgente],
    herramientas: list[dict[str, Any]],
) -> RespuestaModelo:
    url = "https://api.anthropic.com/v1/messages"
    messages: list[dict[str, Any]] = []
    for m in mensajes:
        if m.rol == "user":
            blocks: list[dict[str, Any]] = []
            if m.imagen_b64:
                blocks.append(
                    {
                        "type": "image",
                        "source": {"type": "base64", "media_type": "image/jpeg", "data": m.imagen_b64},
                    }
                )
            if m.texto:
                blocks.append({"type": "text", "text": m.texto})
            messages.append({"role": "user", "content": blocks or [{"type": "text", "text": "Continúa."}]})
        elif m.rol == "assistant":
            blocks = []
            if m.texto:
                blocks.append({"type": "text", "text": m.texto})
            for call in m.llamadas:
                blocks.append({"type": "tool_use", "id": call.id, "name": call.nombre, "input": call.argumentos})
            messages.append({"role": "assistant", "content": blocks})
        elif m.rol == "tool":
            content_tool: list[dict[str, Any]] = [{"type": "text", "text": m.texto or "OK"}]
            if m.imagen_b64:
                content_tool.append(
                    {
                        "type": "image",
                        "source": {"type": "base64", "media_type": "image/jpeg", "data": m.imagen_b64},
                    }
                )
            bloque = {"type": "tool_result", "tool_use_id": m.tool_call_id, "content": content_tool}
            if messages and messages[-1]["role"] == "user" and isinstance(messages[-1]["content"], list):
                messages[-1]["content"].append(bloque)
            else:
                messages.append({"role": "user", "content": [bloque]})

    cuerpo: dict[str, Any] = {
        "model": modelo,
        "max_tokens": 1024,
        "system": sistema,
        "messages": messages,
    }
    if herramientas:
        cuerpo["tools"] = [
            {
                "name": h["name"],
                "description": h["description"],
                "input_schema": h["parameters"],
            }
            for h in herramientas
        ]

    cabeceras = {
        "x-api-key": clave,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
    }
    http, cerrar = _obtener_cliente_http(45.0)
    try:
        resp = await http.post(url, json=cuerpo, headers=cabeceras, timeout=45.0)
    finally:
        if cerrar:
            await http.aclose()
    if resp.status_code >= 400:
        raise RuntimeError(f"Claude ({resp.status_code}): {resp.text[:280]}")

    datos = resp.json()
    textos: list[str] = []
    llamadas: list[LlamadaHerramienta] = []
    for b in datos.get("content") or []:
        if b.get("type") == "text" and isinstance(b.get("text"), str):
            textos.append(b["text"].strip())
        elif b.get("type") == "tool_use":
            inp = b.get("input")
            llamadas.append(
                LlamadaHerramienta(
                    id=str(b.get("id") or f"cld-{uuid.uuid4().hex[:8]}"),
                    nombre=str(b.get("name") or ""),
                    argumentos=inp if isinstance(inp, dict) else {},
                )
            )
    return RespuestaModelo(texto="\n".join(textos).strip(), llamadas=llamadas)


async def _llamar_openai_compatible(
    url: str,
    modelo: str,
    clave: str,
    sistema: str,
    mensajes: list[MensajeAgente],
    herramientas: list[dict[str, Any]],
    cabeceras_extra: dict[str, str] | None = None,
    usar_max_completion_tokens: bool = False,
    max_tokens_limite: int = 2048,
    timeout_s: float = 60.0,
) -> RespuestaModelo:
    messages: list[dict[str, Any]] = [{"role": "system", "content": sistema}]
    for m in mensajes:
        if m.rol == "user":
            if m.imagen_b64:
                content: Any = [
                    {"type": "text", "text": m.texto or "Observa la pantalla."},
                    {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{m.imagen_b64}"}},
                ]
            else:
                content = m.texto
            messages.append({"role": "user", "content": content})
        elif m.rol == "assistant":
            item: dict[str, Any] = {"role": "assistant", "content": m.texto or None}
            if m.llamadas:
                item["tool_calls"] = [
                    {
                        "id": c.id,
                        "type": "function",
                        "function": {
                            "name": c.nombre,
                            "arguments": json.dumps(c.argumentos, ensure_ascii=False),
                        },
                    }
                    for c in m.llamadas
                ]
            messages.append(item)
        elif m.rol == "tool":
            messages.append({"role": "tool", "tool_call_id": m.tool_call_id, "content": m.texto or "OK"})
            if m.imagen_b64:
                messages.append(
                    {
                        "role": "user",
                        "content": [
                            {"type": "text", "text": "Captura actualizada tras la herramienta:"},
                            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{m.imagen_b64}"}},
                        ],
                    }
                )

    cuerpo: dict[str, Any] = {
        "model": modelo,
        "messages": messages,
    }
    if usar_max_completion_tokens:
        cuerpo["max_completion_tokens"] = max_tokens_limite
    else:
        cuerpo["temperature"] = 0.2
        cuerpo["max_tokens"] = max_tokens_limite
    if herramientas:
        cuerpo["tools"] = [
            {
                "type": "function",
                "function": {
                    "name": h["name"],
                    "description": h["description"],
                    "parameters": h["parameters"],
                },
            }
            for h in herramientas
        ]

    cabeceras = {"Content-Type": "application/json", **(cabeceras_extra or {})}
    if clave:
        cabeceras["Authorization"] = f"Bearer {clave}"

    http, cerrar = _obtener_cliente_http(timeout_s)
    try:
        resp = await http.post(url, json=cuerpo, headers=cabeceras, timeout=timeout_s)
    finally:
        if cerrar:
            await http.aclose()
    if resp.status_code >= 400:
        raise RuntimeError(f"Modelo ({resp.status_code}): {resp.text[:280]}")

    datos = resp.json()
    choice = (datos.get("choices") or [{}])[0]
    msg = choice.get("message") or {}
    texto = str(msg.get("content") or "").strip()
    llamadas: list[LlamadaHerramienta] = []
    for tc in msg.get("tool_calls") or []:
        fn = tc.get("function") or {}
        raw_args = fn.get("arguments") or "{}"
        if isinstance(raw_args, str):
            try:
                args = json.loads(raw_args)
            except ValueError:
                args = {}
        elif isinstance(raw_args, dict):
            args = raw_args
        else:
            args = {}
        llamadas.append(
            LlamadaHerramienta(
                id=str(tc.get("id") or f"oai-{uuid.uuid4().hex[:8]}"),
                nombre=str(fn.get("name") or ""),
                argumentos=args if isinstance(args, dict) else {},
            )
        )
    return RespuestaModelo(texto=texto, llamadas=llamadas)


async def llamar_modelo(
    *,
    proveedor: ProveedorId,
    modelo: str,
    api_key: str,
    sistema: str,
    mensajes: list[MensajeAgente],
    herramientas: list[dict[str, Any]],
    ollama_url: str = "http://127.0.0.1:11434",
) -> RespuestaModelo:
    clave = resolver_clave(proveedor, api_key)
    if proveedor != "ollama" and not clave:
        raise RuntimeError(
            f"Falta la API Key de {proveedor}. Pégala en la barra del Agente o configúrala en .env."
        )

    if proveedor == "gemini":
        return await _llamar_gemini(modelo, clave, sistema, mensajes, herramientas)
    if proveedor == "claude":
        return await _llamar_claude(modelo, clave, sistema, mensajes, herramientas)
    if proveedor == "openai":
        return await _llamar_openai_compatible(
            "https://api.openai.com/v1/chat/completions",
            modelo,
            clave,
            sistema,
            mensajes,
            herramientas,
            usar_max_completion_tokens=True,
        )
    if proveedor == "openrouter":
        return await _llamar_openai_compatible(
            "https://openrouter.ai/api/v1/chat/completions",
            modelo,
            clave,
            sistema,
            mensajes,
            herramientas,
            cabeceras_extra={"HTTP-Referer": "https://iris.local", "X-Title": "Iris Loto"},
        )
    base_ollama = seguridad.validar_url_ollama(ollama_url)
    return await _llamar_openai_compatible(
        f"{base_ollama}/v1/chat/completions",
        modelo,
        "",
        sistema,
        mensajes,
        herramientas,
        max_tokens_limite=512,
        timeout_s=120.0,
    )


def _catalogo_de(proveedor: ProveedorId) -> list[dict[str, str]]:
    for p in CATALOGO_PROVEEDORES:
        if p["id"] == proveedor:
            return [dict(item) for item in p.get("modelos_detalle") or []]
    return []


def _fusionar_modelos(
    primarios: list[dict[str, str]],
    respaldo: list[dict[str, str]],
    limite: int = 40,
) -> list[dict[str, str]]:
    vistos: set[str] = set()
    salida: list[dict[str, str]] = []
    for item in [*primarios, *respaldo]:
        mid = str(item.get("id") or "").strip()
        if not mid or mid in vistos:
            continue
        vistos.add(mid)
        salida.append(
            {
                "id": mid,
                "etiqueta": str(item.get("etiqueta") or mid),
                "nota": str(item.get("nota") or ""),
            }
        )
        if len(salida) >= limite:
            break
    return salida


async def descubrir_modelos_proveedor(
    *,
    proveedor: ProveedorId,
    api_key: str = "",
    ollama_url: str = "http://127.0.0.1:11434",
) -> dict[str, Any]:
    """Consulta en vivo los modelos vigentes disponibles en la cuenta/servidor del proveedor."""
    catalogo = _catalogo_de(proveedor)
    clave = resolver_clave(proveedor, api_key)

    if proveedor in ("gemini", "claude", "openai") and not clave:
        return {
            "origen": "catalogo",
            "modelos": catalogo,
            "aviso": "Pega tu API Key para consultar además los modelos activos en tu cuenta.",
        }

    descubiertos: list[dict[str, str]] = []
    try:
        async with httpx.AsyncClient(timeout=12.0, transport=_transporte) as http:
            if proveedor == "gemini":
                resp = await http.get(
                    f"https://generativelanguage.googleapis.com/v1beta/models?key={clave}&pageSize=100"
                )
                resp.raise_for_status()
                excluir = ("embedding", "imagen", "veo", "tts", "live", "aqa", "lyria", "transcribe", "nano-banana", "image")
                for m in resp.json().get("models") or []:
                    metodos = m.get("supportedGenerationMethods") or []
                    if "generateContent" not in metodos:
                        continue
                    mid = str(m.get("name") or "").removeprefix("models/")
                    bajo = mid.lower()
                    if not mid or any(x in bajo for x in excluir):
                        continue
                    if not (bajo.startswith("gemini-") or bajo.startswith("gemma-")):
                        continue
                    descubiertos.append(
                        {
                            "id": mid,
                            "etiqueta": str(m.get("displayName") or mid),
                            "nota": "Disponible en tu API Gemini",
                        }
                    )
                # Prioriza generaciones más nuevas al principio (4 > 3.8 > 3.6 > 3.5 > 3 > 2.5)
                descubiertos.sort(key=lambda x: x["id"], reverse=True)

            elif proveedor == "claude":
                resp = await http.get(
                    "https://api.anthropic.com/v1/models?limit=50",
                    headers={"x-api-key": clave, "anthropic-version": "2023-06-01"},
                )
                resp.raise_for_status()
                for m in resp.json().get("data") or []:
                    mid = str(m.get("id") or "").strip()
                    if not mid:
                        continue
                    descubiertos.append(
                        {
                            "id": mid,
                            "etiqueta": str(m.get("display_name") or mid),
                            "nota": "Disponible en tu API Anthropic",
                        }
                    )

            elif proveedor == "openai":
                resp = await http.get(
                    "https://api.openai.com/v1/models",
                    headers={"Authorization": f"Bearer {clave}"},
                )
                resp.raise_for_status()
                excluir = ("audio", "realtime", "transcribe", "tts", "image", "embedding", "whisper", "dall-e", "moderation", "babbage", "davinci", "search")
                candidatos = []
                for m in resp.json().get("data") or []:
                    mid = str(m.get("id") or "").strip()
                    bajo = mid.lower()
                    if not mid or any(x in bajo for x in excluir):
                        continue
                    if not (bajo.startswith("gpt-") or bajo.startswith("chatgpt-") or bajo.startswith("o3") or bajo.startswith("o4")):
                        continue
                    candidatos.append((int(m.get("created") or 0), mid))
                candidatos.sort(reverse=True)
                for _, mid in candidatos[:30]:
                    descubiertos.append({"id": mid, "etiqueta": mid, "nota": "Disponible en tu API OpenAI"})

            elif proveedor == "openrouter":
                cabeceras = {"Authorization": f"Bearer {clave}"} if clave else {}
                resp = await http.get("https://openrouter.ai/api/v1/models", headers=cabeceras)
                resp.raise_for_status()
                datos = resp.json().get("data") or []
                datos.sort(key=lambda m: int(m.get("created") or 0), reverse=True)
                prefijos = ("google/", "anthropic/", "openai/", "qwen/", "meta-llama/", "deepseek/")
                for m in datos:
                    mid = str(m.get("id") or "").strip()
                    if not mid or not mid.startswith(prefijos):
                        continue
                    descubiertos.append(
                        {
                            "id": mid,
                            "etiqueta": str(m.get("name") or mid),
                            "nota": "Catálogo en vivo OpenRouter",
                        }
                    )
                    if len(descubiertos) >= 32:
                        break

            elif proveedor == "ollama":
                base = seguridad.validar_url_ollama(ollama_url)
                resp = await http.get(f"{base}/api/tags")
                resp.raise_for_status()
                for m in resp.json().get("models") or []:
                    mid = str(m.get("name") or "").strip()
                    if not mid:
                        continue
                    tam = int(m.get("size") or 0)
                    gb = f"{tam / (1024**3):.1f} GB · instalado" if tam > 0 else "Instalado localmente"
                    descubiertos.append({"id": mid, "etiqueta": mid, "nota": gb})
    except Exception as exc:  # noqa: BLE001
        return {
            "origen": "catalogo",
            "modelos": catalogo,
            "aviso": f"No se pudo consultar en vivo ({str(exc)[:110]}). Mostrando catálogo vigente.",
        }

    # En Ollama mostramos primero los modelos instalados localmente; en APIs nube dejamos los curados recomendados arriba + nuevos en vivo.
    fusion = (
        _fusionar_modelos(descubiertos, catalogo, limite=45)
        if proveedor == "ollama"
        else _fusionar_modelos(catalogo, descubiertos, limite=45)
    )
    aviso = (
        f"Se encontraron {len(descubiertos)} modelos activos en {proveedor}."
        if descubiertos
        else "Mostrando catálogo vigente recomendado."
    )
    return {"origen": "api" if descubiertos else "catalogo", "modelos": fusion, "aviso": aviso}
