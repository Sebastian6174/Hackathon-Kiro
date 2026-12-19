# Persona 3 · Backend Gestos · spec playground-acciones · tarea 2.1
"""Validación de acciones antes de guardarlas (requisitos 3.1, 3.2 y 3.3).

Orden de revisión: lista blanca (`accion_no_permitida`), forma del pipeline (`pipeline_invalido`),
URLs sin red (`url_no_permitida`) y, al final, el resto del esquema con `TypeAdapter(Accion)`
(`peticion_invalida`). `validar_url` acepta un resolvedor DNS opcional para rechazar hosts que
resuelven a IPs no públicas (lo usa el ejecutor de webhook).
"""
from __future__ import annotations

import ipaddress
import re
from collections.abc import Awaitable, Callable
from typing import Any
from urllib.parse import urlsplit

from pydantic import TypeAdapter, ValidationError

from backend.core.errors import ErrorApi
from backend.playground.modelos import Accion

# Misma firma que `dependencias.Resolvedor`; se repite para no importar dependencias (y el codificador).
Resolvedor = Callable[[str], Awaitable[list[str]]]

TIPOS_PERMITIDOS: frozenset[str] = frozenset({"texto", "url", "webhook", "pipeline"})
TIPOS_CON_URL: frozenset[str] = frozenset({"url", "webhook"})
MAX_PASOS = 5

MENSAJE_ACCION_NO_PERMITIDA = "Ese tipo de acción no está permitido"
MENSAJE_PIPELINE_INVALIDO = "Un pipeline tiene de 1 a 5 pasos y ninguno puede ser otro pipeline"
MENSAJE_URL_NO_PERMITIDA = "La dirección debe usar https y no puede ser local ni privada"
MENSAJE_RED_PRIVADA = "La dirección apunta a una red privada"
MENSAJE_PETICION_INVALIDA = "La petición no tiene el formato esperado"

_ADAPTADOR_ACCION: TypeAdapter[Any] = TypeAdapter(Accion)

# Hosts que parecen IPv4 en notación alternativa (decimal entero, hexadecimal, octal o con menos de
# 4 partes). getaddrinfo los interpreta como IPs, así que si no son una IPv4 estándar se rechazan.
_PARECE_IPV4 = re.compile(r"^(0x[0-9a-f]*|\d+)(\.(0x[0-9a-f]*|\d+)){0,3}\.?$")


def _error_url(mensaje: str = MENSAJE_URL_NO_PERMITIDA) -> ErrorApi:
    return ErrorApi("url_no_permitida", mensaje, 422)


def ip_es_publica(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    """True solo para IPs globales que no son multicast, reservadas ni no especificadas."""
    if isinstance(ip, ipaddress.IPv6Address):
        mapeada = ip.ipv4_mapped or ip.sixtofour
        if mapeada is not None:
            return ip_es_publica(mapeada)
    return not (
        not ip.is_global
        or ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    )


def _leer_ip(texto: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        return ipaddress.ip_address(texto.split("%", 1)[0])
    except ValueError:
        return None


def _host_seguro(url: str) -> str:
    """Revisa la URL sin red y devuelve el host en minúsculas; si no es segura lanza url_no_permitida."""
    if not isinstance(url, str) or not url or any(c.isspace() or ord(c) < 32 for c in url):
        raise _error_url()
    try:
        partes = urlsplit(url)
        partes.port  # noqa: B018 - un puerto inválido lanza ValueError
    except ValueError as exc:
        raise _error_url() from exc
    if partes.scheme.lower() != "https":
        raise _error_url()
    if "@" in partes.netloc or partes.username is not None or partes.password is not None:
        raise _error_url()
    host = (partes.hostname or "").rstrip(".")
    if not host:
        raise _error_url()
    if host == "localhost" or host.endswith((".localhost", ".local")):
        raise _error_url()
    ip = _leer_ip(host)
    if ip is not None:
        if not ip_es_publica(ip):
            raise _error_url()
    elif _PARECE_IPV4.match(host):
        raise _error_url()
    return host


async def validar_url(url: str, resolvedor: Resolvedor | None = None) -> None:
    """Valida una URL de acción. Con `resolvedor`, rechaza si alguna IP resuelta no es pública."""
    host = _host_seguro(url)
    if resolvedor is None or _leer_ip(host) is not None:
        return
    for texto_ip in await resolvedor(host):
        ip = _leer_ip(texto_ip)
        if ip is None or not ip_es_publica(ip):
            raise _error_url(MENSAJE_RED_PRIVADA)


def _tipo(datos: Any) -> Any:
    return datos.get("tipo") if isinstance(datos, dict) else None


def _tipo_permitido(tipo: Any) -> bool:
    return isinstance(tipo, str) and tipo in TIPOS_PERMITIDOS


def validar_accion(datos: dict[str, Any]) -> Any:
    """Convierte el cuerpo de `PUT /gestos/{id}/accion` en una `Accion` validada.

    Devuelve una instancia de `AccionTexto`, `AccionUrl`, `AccionWebhook` o `AccionPipeline`.
    """
    if not isinstance(datos, dict):
        raise ErrorApi("peticion_invalida", MENSAJE_PETICION_INVALIDA, 422)

    # 1. Lista blanca.
    tipo = _tipo(datos)
    if not _tipo_permitido(tipo):
        raise ErrorApi("accion_no_permitida", MENSAJE_ACCION_NO_PERMITIDA, 422)

    # 2. Forma del pipeline.
    pasos: list[Any] = []
    if tipo == "pipeline":
        crudos = datos.get("pasos")
        if isinstance(crudos, list):
            if not 1 <= len(crudos) <= MAX_PASOS or any(_tipo(p) == "pipeline" for p in crudos):
                raise ErrorApi("pipeline_invalido", MENSAJE_PIPELINE_INVALIDO, 422)
            if any(isinstance(p, dict) and not _tipo_permitido(_tipo(p)) for p in crudos):
                raise ErrorApi("accion_no_permitida", MENSAJE_ACCION_NO_PERMITIDA, 422)
            pasos = crudos

    # 3. URLs, también las de los pasos (sin red).
    for elemento in [datos, *pasos]:
        if _tipo(elemento) in TIPOS_CON_URL and isinstance(elemento.get("url"), str):
            _host_seguro(elemento["url"])

    # 4. Resto del esquema.
    try:
        return _ADAPTADOR_ACCION.validate_python(datos)
    except ValidationError as exc:
        raise ErrorApi("peticion_invalida", MENSAJE_PETICION_INVALIDA, 422) from exc
