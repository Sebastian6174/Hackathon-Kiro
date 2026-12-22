"""Controles de seguridad de transporte y acceso local para Iris (OWASP A01/A05/A07 · ISO 27001 A.8.3/A.8.5).

- Autenticación por token criptográfico por sesión (`IRIS_SESSION_TOKEN`) con comparación en tiempo constante.
- Validación estricta de la cabecera `Origin` en WebSockets para bloquear Cross-Site WebSocket Hijacking (CSWSH).
- Negociación del token en WebSockets vía cabecera `X-Iris-Token` o subprotocolo `Sec-WebSocket-Protocol`
  (`iris-v1, iris-auth.<token>`) para que nunca aparezca en URLs ni logs.
- Cabeceras defensivas HTTP en todas las respuestas.
"""
from __future__ import annotations

import hmac
import ipaddress
import logging
import os
import socket
from typing import Awaitable, Callable
from urllib.parse import urlparse

from fastapi import Request, Response, WebSocket
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from backend.core import auditoria
from backend.core.config import obtener_config
from backend.core.errors import ErrorApi

log = logging.getLogger(__name__)

PREFIJO_SUBPROTOCOLO_AUTH = "iris-auth."
SUBPROTOCOLO_BASE = "iris-v1"

# Rutas públicas mínimas que no exponen datos sensibles (salud del sidecar).
_RUTAS_PUBLICAS_HTTP = frozenset({"/salud"})

# Orígenes locales confiables de Iris (Tauri WebView + desarrollo Vite).
_ORIGENES_BASE_CONFIABLES = frozenset(
    {
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    }
)


def token_sesion_activo() -> str:
    """Devuelve el token de sesión actual si `IRIS_SESSION_TOKEN` está configurado en el entorno."""
    return os.environ.get("IRIS_SESSION_TOKEN", "").strip()


def origenes_permitidos() -> set[str]:
    """Combina orígenes configurados en CORS_ORIGENES con los orígenes locales confiables de Tauri/Vite."""
    permitidos = set(_ORIGENES_BASE_CONFIABLES)
    for origen in obtener_config().cors_origenes:
        limpio = origen.strip().rstrip("/").lower()
        if limpio and limpio != "*":
            permitidos.add(limpio)
    return permitidos


def es_token_valido(candidato: str | None) -> bool:
    """Verifica el token con comparación en tiempo constante. Si no hay token configurado, permite paso."""
    esperado = token_sesion_activo()
    if not esperado:
        return True
    if not candidato:
        return False
    return hmac.compare_digest(candidato.strip(), esperado)


def es_origen_permitido(origin: str | None) -> bool:
    """Valida la cabecera `Origin`. Rechaza cualquier sitio web externo o `null`."""
    if origin is None or origin.strip() == "":
        # Clientes no-navegador (pruebas locales o procesos locales) no envían Origin; quedan protegidos por el token.
        return True
    normalizado = origin.strip().rstrip("/").lower()
    if normalizado == "null":
        return False
    return normalizado in origenes_permitidos()


def extraer_token_websocket(websocket: WebSocket) -> tuple[str | None, str | None]:
    """Extrae `(token, subprotocolo_a_negociar)` desde `X-Iris-Token` o `Sec-WebSocket-Protocol`."""
    hdr_token = websocket.headers.get("x-iris-token")
    protocolos_raw = websocket.headers.get("sec-websocket-protocol", "")
    protocolos = [p.strip() for p in protocolos_raw.split(",") if p.strip()]
    subprotocolo = SUBPROTOCOLO_BASE if SUBPROTOCOLO_BASE in protocolos else None

    if hdr_token and hdr_token.strip():
        return hdr_token.strip(), subprotocolo

    for proto in protocolos:
        if proto.startswith(PREFIJO_SUBPROTOCOLO_AUTH):
            token = proto[len(PREFIJO_SUBPROTOCOLO_AUTH) :].strip()
            return (token or None), (subprotocolo or proto)

    return None, subprotocolo


async def validar_y_aceptar_websocket(websocket: WebSocket) -> bool:
    """Valida `Origin` y token de sesión antes de aceptar el WebSocket. Devuelve False si fue rechazado (1008)."""
    origin = websocket.headers.get("origin")
    if not es_origen_permitido(origin):
        log.warning("WebSocket rechazado por Origin no autorizado: %s", origin)
        auditoria.registrar_evento(
            "seguridad.ws_rechazado",
            "bloqueada",
            {"motivo": "origin_no_autorizado", "origin": str(origin or ""), "ruta": websocket.url.path},
        )
        await websocket.close(code=1008)
        return False

    token, subprotocolo = extraer_token_websocket(websocket)
    if not es_token_valido(token):
        log.warning("WebSocket rechazado por token de sesión inválido o ausente.")
        auditoria.registrar_evento(
            "seguridad.ws_rechazado",
            "bloqueada",
            {"motivo": "token_invalido", "ruta": websocket.url.path},
        )
        await websocket.close(code=1008)
        return False

    if subprotocolo:
        await websocket.accept(subprotocol=subprotocolo)
    else:
        await websocket.accept()
    return True


def _aplicar_cabeceras_seguridad(response: Response) -> Response:
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "no-referrer")
    response.headers.setdefault("Cache-Control", "no-store")
    return response


class MiddlewareSeguridadIris(BaseHTTPMiddleware):
    """Exige `X-Iris-Token` cuando `IRIS_SESSION_TOKEN` está activo y agrega cabeceras defensivas HTTP."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        # Preflight CORS y ruta pública de salud no requieren token.
        if request.method != "OPTIONS" and request.url.path not in _RUTAS_PUBLICAS_HTTP:
            if not es_token_valido(request.headers.get("x-iris-token")):
                auditoria.registrar_evento(
                    "seguridad.http_rechazado",
                    "bloqueada",
                    {"metodo": request.method, "ruta": request.url.path},
                )
                resp = JSONResponse(
                    status_code=401,
                    content={
                        "codigo": "no_autorizado",
                        "mensaje": "Token de sesión inválido o ausente",
                    },
                )
                return _aplicar_cabeceras_seguridad(resp)

        response = await call_next(request)
        return _aplicar_cabeceras_seguridad(response)


# ───────────── Protección anti-SSRF (OWASP A10 · ISO 27001 A.8.20 / A.8.22) ─────────────

_HOSTS_METADATOS = frozenset(
    {
        "metadata.google.internal",
        "metadata.goog",
        "169.254.169.254",
        "instance-data",
    }
)

_HOSTS_OLLAMA_LOCAL = frozenset({"127.0.0.1", "localhost", "::1"})


def _ip_es_prohibida(
    ip: ipaddress.IPv4Address | ipaddress.IPv6Address,
    *,
    permitir_privadas: bool,
) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    # Siempre se bloquean direcciones de enlace local (AWS/GCP/Azure metadata 169.254.169.254),
    # direcciones sin especificar (0.0.0.0), multicast y reservadas.
    if ip.is_link_local or ip.is_unspecified or ip.is_multicast or ip.is_reserved:
        return True
    if not permitir_privadas and (ip.is_loopback or ip.is_private):
        return True
    return False


def validar_url_externa_segura(
    url: str,
    *,
    permitir_privadas: bool = False,
    resolver_dns: bool = True,
) -> str:
    """Valida una URL HTTP/HTTPS contra SSRF (metadatos cloud, loopback y redes privadas RFC1918)."""
    limpia = (url or "").strip()
    parsed = urlparse(limpia)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        raise ErrorApi("url_invalida", "La URL debe comenzar con http:// o https:// y tener un host válido.", 400)
    if parsed.username or parsed.password:
        raise ErrorApi("url_invalida", "No se permiten credenciales incrustadas en la URL.", 400)

    host = parsed.hostname.strip().lower().rstrip(".")
    if host in _HOSTS_METADATOS:
        auditoria.registrar_evento("seguridad.ssrf", "bloqueada", {"host": host, "motivo": "metadatos"})
        raise ErrorApi("url_bloqueada_ssrf", "Acceso bloqueado por seguridad: dirección de metadatos no permitida.", 400)

    if not permitir_privadas and (host == "localhost" or host.endswith(".localhost") or host.endswith(".local")):
        auditoria.registrar_evento("seguridad.ssrf", "bloqueada", {"host": host, "motivo": "host_local"})
        raise ErrorApi("url_bloqueada_ssrf", "Acceso bloqueado por seguridad: no se permite apuntar a hosts locales.", 400)

    # 1) Si el host ya es una IP literal, validarla directamente.
    try:
        ip_literal = ipaddress.ip_address(host)
    except ValueError:
        ip_literal = None

    if ip_literal is not None:
        if _ip_es_prohibida(ip_literal, permitir_privadas=permitir_privadas):
            auditoria.registrar_evento("seguridad.ssrf", "bloqueada", {"host": host, "motivo": "ip_interna"})
            raise ErrorApi(
                "url_bloqueada_ssrf",
                "Acceso bloqueado por seguridad: la dirección IP pertenece a red local, privada o metadatos.",
                400,
            )
        return limpia

    # 2) Resolución DNS para prevenir DNS rebinding / alias hacia IPs internas.
    if resolver_dns:
        puerto = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
        try:
            infos = socket.getaddrinfo(host, puerto, type=socket.SOCK_STREAM)
        except OSError:
            # Si DNS falla ahora, dejamos que httpx informe el error de red habitual.
            return limpia
        for info in infos:
            sockaddr = info[4]
            if not sockaddr:
                continue
            try:
                ip_resuelta = ipaddress.ip_address(sockaddr[0])
            except ValueError:
                continue
            if _ip_es_prohibida(ip_resuelta, permitir_privadas=permitir_privadas):
                raise ErrorApi(
                    "url_bloqueada_ssrf",
                    "Acceso bloqueado por seguridad: el dominio resuelve a una IP interna o protegida.",
                    400,
                )

    return limpia


def validar_url_ollama(url: str) -> str:
    """Restringe `ollama_url` a loopback local (`127.0.0.1` / `localhost` / `::1`) salvo opt-in explícito."""
    limpia = (url or "http://127.0.0.1:11434").strip().rstrip("/")
    parsed = urlparse(limpia)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname:
        raise ValueError("La dirección de Ollama debe comenzar con http:// o https://.")
    if parsed.username or parsed.password:
        raise ValueError("No se permiten credenciales incrustadas en la dirección de Ollama.")

    host = parsed.hostname.strip().lower().rstrip(".")
    permitir_remoto = os.environ.get("IRIS_PERMITIR_OLLAMA_REMOTO", "").strip() == "1"
    if not permitir_remoto and host not in _HOSTS_OLLAMA_LOCAL:
        raise ValueError(
            "Por seguridad, Ollama solo puede apuntar a localhost/127.0.0.1 "
            "(define IRIS_PERMITIR_OLLAMA_REMOTO=1 solo si usas un servidor propio confiable)."
        )
    return limpia
