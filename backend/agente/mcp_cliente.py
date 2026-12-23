"""Cliente MCP (Model Context Protocol) con soporte stdio (local) y Streamable HTTP / SSE / JSON-RPC remoto."""
from __future__ import annotations

import asyncio
import json
import logging
import os
import re
import shutil
import threading
import uuid
from contextlib import asynccontextmanager
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Any, Literal

import httpx
from pydantic import BaseModel, Field

from backend.core import boveda
from backend.core.config import obtener_config
from backend.core.errors import ErrorApi

log = logging.getLogger(__name__)

_candado_archivo = threading.Lock()


class HerramientaMcp(BaseModel):
    nombre: str
    descripcion: str = ""
    esquema_entrada: dict[str, Any] = Field(default_factory=dict)


class ServidorMcp(BaseModel):
    id: str
    nombre: str
    transporte: Literal["stdio", "http"] = "stdio"
    activo: bool = True
    comando: str = ""
    argumentos: list[str] = Field(default_factory=list)
    entorno: dict[str, str] = Field(default_factory=dict)
    url: str = ""
    cabeceras: dict[str, str] = Field(default_factory=dict)
    herramientas: list[HerramientaMcp] = Field(default_factory=list)


class ServidorMcpNuevo(BaseModel):
    id: str | None = None
    nombre: str = Field(..., min_length=1, max_length=60)
    transporte: Literal["stdio", "http"] = "stdio"
    activo: bool = True
    comando: str = ""
    argumentos: list[str] = Field(default_factory=list)
    entorno: dict[str, str] = Field(default_factory=dict)
    url: str = ""
    cabeceras: dict[str, str] = Field(default_factory=dict)


class PeticionEjecutarMcp(BaseModel):
    servidor_id: str = Field(..., min_length=1)
    herramienta: str = Field(..., min_length=1)
    argumentos: dict[str, Any] = Field(default_factory=dict)


class ResultadoMcp(BaseModel):
    ok: bool
    servidor_id: str
    herramienta: str
    texto: str
    es_error: bool = False


def _ruta_archivo() -> Path:
    carpeta = obtener_config().data_dir
    carpeta.mkdir(parents=True, exist_ok=True)
    return carpeta / "mcp_servidores.json"


def _descifrar_dict(mapa: dict[str, str]) -> dict[str, str]:
    return {k: boveda.desproteger_texto(str(v)) for k, v in mapa.items()}


def _cifrar_dict(mapa: dict[str, str]) -> dict[str, str]:
    return {k: boveda.proteger_texto(str(v)) for k, v in mapa.items()}


def _cargar_todos() -> list[ServidorMcp]:
    ruta = _ruta_archivo()
    with _candado_archivo:
        if not ruta.exists():
            return []
        try:
            crudo = json.loads(ruta.read_text(encoding="utf-8"))
            if not isinstance(crudo, list):
                return []
            servidores: list[ServidorMcp] = []
            for item in crudo:
                srv = ServidorMcp.model_validate(item)
                srv.entorno = _descifrar_dict(srv.entorno)
                srv.cabeceras = _descifrar_dict(srv.cabeceras)
                servidores.append(srv)
            return servidores
        except Exception as exc:  # noqa: BLE001
            log.warning("No se pudo leer mcp_servidores.json: %s", exc)
            return []


def _guardar_todos(lista: list[ServidorMcp]) -> None:
    ruta = _ruta_archivo()
    with _candado_archivo:
        datos: list[dict[str, Any]] = []
        for s in lista:
            d = s.model_dump()
            d["entorno"] = _cifrar_dict(s.entorno)
            d["cabeceras"] = _cifrar_dict(s.cabeceras)
            datos.append(d)
        ruta.write_text(json.dumps(datos, ensure_ascii=False, indent=2), encoding="utf-8")


def listar_servidores() -> list[ServidorMcp]:
    return _cargar_todos()


def obtener_servidor(servidor_id: str) -> ServidorMcp | None:
    return next((s for s in _cargar_todos() if s.id == servidor_id), None)


def guardar_servidor(nuevo: ServidorMcpNuevo) -> ServidorMcp:
    if nuevo.transporte == "stdio" and not nuevo.comando.strip():
        raise ErrorApi("mcp_invalido", "Un servidor MCP local (stdio) necesita un comando (ej.: npx, uvx o python).", 400)
    if nuevo.transporte == "http":
        url = nuevo.url.strip()
        if not (url.startswith("http://") or url.startswith("https://")):
            raise ErrorApi("mcp_invalido", "La URL del servidor MCP HTTP debe comenzar con http:// o https://.", 400)

    lista = _cargar_todos()
    sid = (nuevo.id or "").strip() or f"mcp-{uuid.uuid4().hex[:8]}"
    previo = next((s for s in lista if s.id == sid), None)
    registro = ServidorMcp(
        id=sid,
        nombre=nuevo.nombre.strip(),
        transporte=nuevo.transporte,
        activo=nuevo.activo,
        comando=nuevo.comando.strip(),
        argumentos=[a for a in nuevo.argumentos if str(a).strip() != ""],
        entorno={str(k).strip(): str(v) for k, v in nuevo.entorno.items() if str(k).strip()},
        url=nuevo.url.strip(),
        cabeceras={str(k).strip(): str(v) for k, v in nuevo.cabeceras.items() if str(k).strip()},
        herramientas=previo.herramientas if previo else [],
    )
    actualizada = [registro if s.id == sid else s for s in lista]
    if previo is None:
        actualizada.append(registro)
    _guardar_todos(actualizada)
    return registro


def eliminar_servidor(servidor_id: str) -> None:
    lista = _cargar_todos()
    nueva = [s for s in lista if s.id != servidor_id]
    if len(nueva) == len(lista):
        raise ErrorApi("mcp_no_encontrado", "No encontramos ese servidor MCP.", 404)
    _guardar_todos(nueva)


def _actualizar_herramientas_cache(servidor_id: str, herramientas: list[HerramientaMcp]) -> None:
    lista = _cargar_todos()
    cambio = False
    for s in lista:
        if s.id == servidor_id:
            s.herramientas = herramientas
            cambio = True
            break
    if cambio:
        _guardar_todos(lista)


def _extraer_texto_contenido(resultado: Any) -> tuple[str, bool]:
    """Convierte el resultado de MCP CallToolResult a texto plano legible."""
    es_error = bool(getattr(resultado, "isError", False))
    bloques = getattr(resultado, "content", None)
    if isinstance(bloques, list):
        partes: list[str] = []
        for b in bloques:
            txt = getattr(b, "text", None)
            if isinstance(txt, str) and txt.strip():
                partes.append(txt.strip())
            elif isinstance(b, dict) and isinstance(b.get("text"), str):
                partes.append(b["text"].strip())
            else:
                try:
                    partes.append(json.dumps(b.model_dump() if hasattr(b, "model_dump") else b, ensure_ascii=False))
                except Exception:  # noqa: BLE001
                    partes.append(str(b))
        texto = "\n".join(partes).strip()
        if texto:
            return texto[:4000], es_error
    estructurado = getattr(resultado, "structuredContent", None)
    if estructurado is not None:
        return json.dumps(estructurado, ensure_ascii=False)[:4000], es_error
    return str(resultado)[:4000], es_error


@asynccontextmanager
async def _abrir_sesion_mcp(srv: ServidorMcp) -> AsyncIterator[Any]:
    """Abre una ClientSession MCP oficial sobre stdio o Streamable HTTP."""
    from mcp import ClientSession, StdioServerParameters

    if srv.transporte == "stdio":
        from mcp.client.stdio import stdio_client

        env = os.environ.copy()
        env.update(srv.entorno)
        comando_resuelto = shutil.which(srv.comando) or srv.comando
        params = StdioServerParameters(command=comando_resuelto, args=srv.argumentos, env=env)
        async with stdio_client(params) as (read_stream, write_stream):
            async with ClientSession(read_stream, write_stream) as session:
                await asyncio.wait_for(session.initialize(), timeout=40.0)
                yield session
        return

    # Transporte HTTP (Streamable HTTP de MCP 2.x con respaldo SSE/JSON-RPC).
    headers = dict(srv.cabeceras) if srv.cabeceras else None
    try:
        from mcp.client.streamable_http import streamable_http_client

        async with httpx.AsyncClient(headers=headers, timeout=20.0) as http_client:
            async with streamable_http_client(srv.url, http_client=http_client) as streams:
                read_stream, write_stream = streams[0], streams[1]
                async with ClientSession(read_stream, write_stream) as session:
                    await asyncio.wait_for(session.initialize(), timeout=15.0)
                    yield session
        return
    except ImportError:
        pass
    except Exception as exc_stream:  # noqa: BLE001
        log.debug("streamable_http_client falló (%s), intentando SSE/JSON-RPC", exc_stream)

    try:
        from mcp.client.sse import sse_client

        async with sse_client(srv.url, headers=headers) as (read_stream, write_stream):
            async with ClientSession(read_stream, write_stream) as session:
                await asyncio.wait_for(session.initialize(), timeout=15.0)
                yield session
        return
    except Exception as exc_sse:  # noqa: BLE001
        raise RuntimeError(f"No se pudo conectar al servidor MCP HTTP ({srv.url}): {exc_sse}") from exc_sse


async def _jsonrpc_http_directo(
    srv: ServidorMcp,
    metodo: str,
    params: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Respaldo ligero JSON-RPC 2.0 sobre POST HTTP para servidores MCP simples sin streaming."""
    cabeceras = {
        "Content-Type": "application/json",
        "Accept": "application/json, text/event-stream",
        **srv.cabeceras,
    }
    payload = {"jsonrpc": "2.0", "id": 1, "method": metodo, "params": params or {}}
    async with httpx.AsyncClient(timeout=15.0, follow_redirects=True) as cliente:
        resp = await cliente.post(srv.url, json=payload, headers=cabeceras)
        resp.raise_for_status()
        datos = resp.json()
    if isinstance(datos, dict) and "error" in datos:
        raise RuntimeError(str(datos["error"]))
    return datos.get("result", {}) if isinstance(datos, dict) else {}


async def descubrir_herramientas(servidor_id: str) -> list[HerramientaMcp]:
    srv = obtener_servidor(servidor_id)
    if srv is None:
        raise ErrorApi("mcp_no_encontrado", "No encontramos ese servidor MCP.", 404)

    herramientas: list[HerramientaMcp] = []
    try:
        async with _abrir_sesion_mcp(srv) as session:
            resp = await asyncio.wait_for(session.list_tools(), timeout=15.0)
            for t in getattr(resp, "tools", []) or []:
                # SDK MCP 1.x usa `inputSchema`; el 2.x usa `input_schema`.
                esquema = getattr(t, "input_schema", None) or getattr(t, "inputSchema", None) or {}
                if not isinstance(esquema, dict) and hasattr(esquema, "model_dump"):
                    esquema = esquema.model_dump(exclude_none=True)
                herramientas.append(
                    HerramientaMcp(
                        nombre=str(getattr(t, "name", "")),
                        descripcion=str(getattr(t, "description", "") or ""),
                        esquema_entrada=esquema if isinstance(esquema, dict) else {},
                    )
                )
    except Exception as exc:  # noqa: BLE001
        if srv.transporte == "http":
            try:
                res = await _jsonrpc_http_directo(srv, "tools/list")
                for t in res.get("tools", []) or []:
                    herramientas.append(
                        HerramientaMcp(
                            nombre=str(t.get("name", "")),
                            descripcion=str(t.get("description", "") or ""),
                            esquema_entrada=t.get("inputSchema") or {},
                        )
                    )
            except Exception as exc_rpc:  # noqa: BLE001
                raise ErrorApi(
                    "mcp_error_conexion",
                    f"No se pudo conectar con «{srv.nombre}»: {exc_rpc}",
                    502,
                ) from exc_rpc
        else:
            raise ErrorApi(
                "mcp_error_conexion",
                f"No se pudo iniciar el servidor MCP «{srv.nombre}»: {exc}",
                502,
            ) from exc

    _actualizar_herramientas_cache(servidor_id, herramientas)
    return herramientas


async def ejecutar_herramienta(
    servidor_id: str,
    herramienta: str,
    argumentos: dict[str, Any] | None = None,
) -> ResultadoMcp:
    srv = obtener_servidor(servidor_id)
    if srv is None:
        raise ErrorApi("mcp_no_encontrado", "No encontramos ese servidor MCP.", 404)

    args = argumentos or {}
    try:
        async with _abrir_sesion_mcp(srv) as session:
            res = await asyncio.wait_for(session.call_tool(herramienta, args), timeout=30.0)
            texto, es_error = _extraer_texto_contenido(res)
            return ResultadoMcp(
                ok=not es_error,
                servidor_id=servidor_id,
                herramienta=herramienta,
                texto=texto or "Herramienta ejecutada.",
                es_error=es_error,
            )
    except Exception as exc:  # noqa: BLE001
        if srv.transporte == "http":
            try:
                res = await _jsonrpc_http_directo(
                    srv,
                    "tools/call",
                    {"name": herramienta, "arguments": args},
                )
                bloques = res.get("content") if isinstance(res, dict) else None
                if isinstance(bloques, list):
                    txt = "\n".join(str(b.get("text", b)) for b in bloques if isinstance(b, dict))
                else:
                    txt = json.dumps(res, ensure_ascii=False)
                es_err = bool(res.get("isError", False)) if isinstance(res, dict) else False
                return ResultadoMcp(
                    ok=not es_err,
                    servidor_id=servidor_id,
                    herramienta=herramienta,
                    texto=txt[:6000] or "Herramienta ejecutada.",
                    es_error=es_err,
                )
            except Exception as exc_rpc:  # noqa: BLE001
                return ResultadoMcp(
                    ok=False,
                    servidor_id=servidor_id,
                    herramienta=herramienta,
                    texto=f"Error ejecutando herramienta MCP: {exc_rpc}",
                    es_error=True,
                )
        return ResultadoMcp(
            ok=False,
            servidor_id=servidor_id,
            herramienta=herramienta,
            texto=f"Error ejecutando herramienta MCP: {exc}",
            es_error=True,
        )


def slug_mcp(texto: str) -> str:
    limpio = re.sub(r"[^a-zA-Z0-9_]+", "_", texto.strip())
    return limpio.strip("_")[:24] or "srv"


def _compactar_esquema_mcp(esquema: Any, profundidad: int = 0) -> Any:
    """Elimina metadatos verbosos de JSON Schema MCP sin corromper tipos ni objetos anidados."""
    # Los valores primitivos ("string", "integer", etc.) siempre se devuelven intactos en cualquier profundidad.
    if not isinstance(esquema, (dict, list)):
        return esquema
    if profundidad > 12:
        return {"type": "string"} if isinstance(esquema, dict) and esquema.get("type") == "string" else {"type": "object", "properties": {}}
    if isinstance(esquema, dict):
        omitir = {"$schema", "additionalProperties", "title", "default", "examples"}
        out: dict[str, Any] = {}
        for k, v in esquema.items():
            if k in omitir:
                continue
            if k == "description" and isinstance(v, str):
                limpia = re.sub(r"\s+", " ", v).strip()
                out[k] = limpia[:64] if profundidad > 0 else limpia[:96]
            else:
                out[k] = _compactar_esquema_mcp(v, profundidad + 1)
        if out.get("type") == "object" and "properties" not in out:
            out["properties"] = {}
        if out.get("type") == "array":
            items = out.get("items")
            if not isinstance(items, dict) or not items:
                out["items"] = {"type": "string"}
        # Garantiza que `type` nunca quede como dict vacío o inválido.
        if "type" in out and not isinstance(out["type"], (str, list)):
            out["type"] = "string"
        return out
    return [_compactar_esquema_mcp(x, profundidad + 1) for x in esquema]


def herramientas_activas_para_agente() -> tuple[list[dict[str, Any]], dict[str, tuple[str, str]]]:
    """
    Devuelve:
    - definiciones de herramientas MCP compactas listas para enviar a cualquier LLM
    - mapa `nombre_espaciado -> (servidor_id, nombre_herramienta_real)`
    """
    defs: list[dict[str, Any]] = []
    mapa: dict[str, tuple[str, str]] = {}
    for srv in listar_servidores():
        if not srv.activo:
            continue
        prefijo = slug_mcp(srv.nombre)
        for h in srv.herramientas:
            nombre_unico = f"mcp__{prefijo}__{slug_mcp(h.nombre)}"[:64]
            if nombre_unico in mapa:
                nombre_unico = f"{nombre_unico[:58]}_{srv.id[-4:]}"
            esquema_base = (
                h.esquema_entrada
                if isinstance(h.esquema_entrada, dict) and h.esquema_entrada.get("type") == "object"
                else {"type": "object", "properties": {}}
            )
            desc = re.sub(r"\s+", " ", (h.descripcion or h.nombre)).strip()[:96]
            defs.append(
                {
                    "name": nombre_unico,
                    "description": f"[{srv.nombre}] {desc}",
                    "parameters": _compactar_esquema_mcp(esquema_base),
                }
            )
            mapa[nombre_unico] = (srv.id, h.nombre)
    return defs, mapa


async def asegurar_herramientas_activas() -> tuple[list[dict[str, Any]], dict[str, tuple[str, str]]]:
    """Descubre automáticamente las herramientas de cualquier servidor MCP activo sin caché previa."""
    for srv in listar_servidores():
        # Re-descubre si no hay herramientas o si alguna quedó con esquema vacío (caché antigua sin parámetros).
        sin_esquema = any(not h.esquema_entrada for h in srv.herramientas)
        if srv.activo and (not srv.herramientas or sin_esquema):
            try:
                await descubrir_herramientas(srv.id)
            except Exception as exc:  # noqa: BLE001
                log.warning("Auto-descubrimiento MCP falló para «%s»: %s", srv.nombre, exc)
    return herramientas_activas_para_agente()
