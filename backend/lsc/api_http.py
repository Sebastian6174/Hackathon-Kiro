"""Ejecutor genérico de peticiones HTTP/Webhook sin restricciones de CORS para flujos y atajos."""
from __future__ import annotations

import json
import re
from typing import Any, Literal
from urllib.parse import urljoin

import httpx
from pydantic import BaseModel, Field

from backend.core import seguridad
from backend.core.errors import ErrorApi

MetodoHttp = Literal["GET", "POST", "PUT", "PATCH", "DELETE"]

_MAX_CARACTERES_RESPUESTA = 4000
_PATRON_INDICE = re.compile(r"^([^\[\]]+)\[(\d+)\]$")


class PeticionApi(BaseModel):
    url: str = Field(..., min_length=1, max_length=2048)
    metodo: MetodoHttp = "GET"
    cabeceras: dict[str, str] = Field(default_factory=dict)
    cuerpo: str = ""
    extraer: str = ""
    timeout_s: float = Field(default=10.0, ge=1.0, le=25.0)
    permitir_red_local: bool = False


class RespuestaApi(BaseModel):
    ok: bool
    estado: int
    texto: str
    extraido: str


def _truncar(texto: str, limite: int = _MAX_CARACTERES_RESPUESTA) -> str:
    if len(texto) <= limite:
        return texto
    return texto[:limite].rstrip() + "…"


def _formatear_valor(valor: Any) -> str:
    if valor is None:
        return ""
    if isinstance(valor, str):
        return valor
    if isinstance(valor, (int, float, bool)):
        return str(valor)
    return json.dumps(valor, ensure_ascii=False)


def extraer_ruta_json(datos: Any, ruta: str) -> str | None:
    """Navega una ruta separada por puntos o índices (ej.: 'data.items.0.nombre' o 'items[0].nombre')."""
    actual = datos
    segmentos = [s.strip() for s in ruta.strip().split(".") if s.strip()]
    if not segmentos:
        return _formatear_valor(actual)

    for seg in segmentos:
        coincidencia = _PATRON_INDICE.match(seg)
        if coincidencia:
            clave, idx_str = coincidencia.group(1), coincidencia.group(2)
            if not isinstance(actual, dict) or clave not in actual:
                return None
            actual = actual[clave]
            idx = int(idx_str)
            if not isinstance(actual, list) or idx < 0 or idx >= len(actual):
                return None
            actual = actual[idx]
            continue

        if isinstance(actual, dict) and seg in actual:
            actual = actual[seg]
        elif isinstance(actual, list) and seg.isdigit():
            idx = int(seg)
            if 0 <= idx < len(actual):
                actual = actual[idx]
            else:
                return None
        else:
            return None

    return _formatear_valor(actual)


def _validar_url(url: str, *, permitir_privadas: bool = False, resolver_dns: bool = True) -> str:
    return seguridad.validar_url_externa_segura(
        url,
        permitir_privadas=permitir_privadas,
        resolver_dns=resolver_dns,
    )


def ejecutar_peticion_api(
    peticion: PeticionApi,
    *,
    transport: httpx.BaseTransport | None = None,
) -> RespuestaApi:
    resolver_dns = transport is None
    url = _validar_url(
        peticion.url,
        permitir_privadas=peticion.permitir_red_local,
        resolver_dns=resolver_dns,
    )
    cabeceras_dict = {
        str(k).strip(): str(v)
        for k, v in peticion.cabeceras.items()
        if str(k).strip()
    }
    claves_lower = {k.lower() for k in cabeceras_dict}

    try:
        headers_http = httpx.Headers(cabeceras_dict, encoding="utf-8")
    except (UnicodeError, ValueError) as exc:
        return RespuestaApi(
            ok=False,
            estado=0,
            texto=f"Cabecera HTTP inválida: {exc}",
            extraido="",
        )

    kwargs: dict[str, Any] = {"headers": headers_http}
    cuerpo = peticion.cuerpo
    if peticion.metodo in ("POST", "PUT", "PATCH", "DELETE") and cuerpo.strip() != "":
        try:
            datos_json = json.loads(cuerpo)
            if "content-type" not in claves_lower:
                kwargs["json"] = datos_json
            else:
                kwargs["content"] = cuerpo.encode("utf-8")
        except ValueError:
            kwargs["content"] = cuerpo.encode("utf-8")

    try:
        with httpx.Client(
            timeout=peticion.timeout_s,
            follow_redirects=False,
            transport=transport,
        ) as cliente:
            url_actual = url
            metodo_actual: str = peticion.metodo
            kwargs_actual = dict(kwargs)
            resp: httpx.Response | None = None
            for _ in range(4):
                resp = cliente.request(metodo_actual, url_actual, **kwargs_actual)
                if resp.status_code in (301, 302, 303, 307, 308):
                    destino = resp.headers.get("location", "").strip()
                    if not destino:
                        break
                    siguiente = urljoin(url_actual, destino)
                    url_actual = _validar_url(
                        siguiente,
                        permitir_privadas=peticion.permitir_red_local,
                        resolver_dns=resolver_dns,
                    )
                    if resp.status_code == 303:
                        metodo_actual = "GET"
                        kwargs_actual.pop("json", None)
                        kwargs_actual.pop("content", None)
                    continue
                break
            assert resp is not None
    except ErrorApi:
        raise
    except httpx.TimeoutException:
        return RespuestaApi(
            ok=False,
            estado=0,
            texto="La API tardó demasiado en responder (tiempo agotado).",
            extraido="",
        )
    except (httpx.HTTPError, UnicodeError, ValueError) as exc:
        return RespuestaApi(
            ok=False,
            estado=0,
            texto=f"No se pudo conectar con la API: {exc}",
            extraido="",
        )

    texto_crudo = resp.text or ""
    extraido = ""
    ruta = peticion.extraer.strip()
    if ruta:
        try:
            datos = resp.json()
            valor = extraer_ruta_json(datos, ruta)
            if valor is not None:
                extraido = _truncar(valor)
        except ValueError:
            extraido = ""

    texto_final = _truncar(texto_crudo.strip())
    if not extraido:
        extraido = texto_final

    return RespuestaApi(
        ok=200 <= resp.status_code < 300,
        estado=resp.status_code,
        texto=texto_final,
        extraido=extraido,
    )
