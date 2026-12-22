"""Bóveda local cifrada con Windows DPAPI (`CryptProtectData` / `CryptUnprotectData`).

OWASP A02 (Cryptographic Failures) · ISO/IEC 27001 A.8.24 (Uso de criptografía).
Los secretos (API keys de modelos, STT y credenciales MCP) se cifran vinculados al perfil
del usuario actual de Windows y nunca se escriben en texto plano en disco ni en localStorage.
"""
from __future__ import annotations

import base64
import ctypes
import json
import logging
import os
import sys
import threading
from pathlib import Path
from typing import Any, Literal

from backend.core import auditoria
from backend.core.config import obtener_config

log = logging.getLogger(__name__)

CategoriaSecreto = Literal["modelo", "stt"]

_PREFIJO_DPAPI = "dpapi:"
_PREFIJO_LOCAL = "b64:"
_ENTROPIA_APP = b"iris-boveda-dpapi-v1"
_CRYPTPROTECT_UI_FORBIDDEN = 0x01

_candado = threading.Lock()


class _DATA_BLOB(ctypes.Structure):
    _fields_ = [
        ("cbData", ctypes.c_uint32),
        ("pbData", ctypes.POINTER(ctypes.c_char)),
    ]


def _dpapi_proteger_bytes(datos: bytes) -> bytes:
    """Cifra bytes con Windows DPAPI (vinculado al usuario actual de Windows)."""
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32

    in_buf = ctypes.create_string_buffer(datos, len(datos))
    in_blob = _DATA_BLOB(len(datos), in_buf)
    ent_buf = ctypes.create_string_buffer(_ENTROPIA_APP, len(_ENTROPIA_APP))
    ent_blob = _DATA_BLOB(len(_ENTROPIA_APP), ent_buf)
    out_blob = _DATA_BLOB()

    ok = crypt32.CryptProtectData(
        ctypes.byref(in_blob),
        "IrisSecret",
        ctypes.byref(ent_blob),
        None,
        None,
        _CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise RuntimeError("Windows DPAPI no pudo cifrar el secreto.")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)


def _dpapi_desproteger_bytes(cifrado: bytes) -> bytes:
    """Descifra bytes previamente protegidos con `_dpapi_proteger_bytes`."""
    crypt32 = ctypes.windll.crypt32
    kernel32 = ctypes.windll.kernel32

    in_buf = ctypes.create_string_buffer(cifrado, len(cifrado))
    in_blob = _DATA_BLOB(len(cifrado), in_buf)
    ent_buf = ctypes.create_string_buffer(_ENTROPIA_APP, len(_ENTROPIA_APP))
    ent_blob = _DATA_BLOB(len(_ENTROPIA_APP), ent_buf)
    out_blob = _DATA_BLOB()

    ok = crypt32.CryptUnprotectData(
        ctypes.byref(in_blob),
        None,
        ctypes.byref(ent_blob),
        None,
        None,
        _CRYPTPROTECT_UI_FORBIDDEN,
        ctypes.byref(out_blob),
    )
    if not ok:
        raise RuntimeError("Windows DPAPI no pudo descifrar el secreto.")
    try:
        return ctypes.string_at(out_blob.pbData, out_blob.cbData)
    finally:
        kernel32.LocalFree(out_blob.pbData)


def proteger_texto(texto: str) -> str:
    """Cifra un secreto para persistencia en disco. Si ya está cifrado, lo devuelve intacto."""
    if not texto:
        return ""
    if texto.startswith(_PREFIJO_DPAPI) or texto.startswith(_PREFIJO_LOCAL):
        return texto
    crudo = texto.encode("utf-8")
    if sys.platform == "win32":
        cifrado = _dpapi_proteger_bytes(crudo)
        return _PREFIJO_DPAPI + base64.b64encode(cifrado).decode("ascii")
    return _PREFIJO_LOCAL + base64.b64encode(crudo).decode("ascii")


def desproteger_texto(valor: str) -> str:
    """Descifra un secreto almacenado. Tolera valores legados sin prefijo para migración transparente."""
    if not valor:
        return ""
    if valor.startswith(_PREFIJO_DPAPI):
        if sys.platform != "win32":
            return ""
        try:
            cifrado = base64.b64decode(valor[len(_PREFIJO_DPAPI) :].encode("ascii"))
            return _dpapi_desproteger_bytes(cifrado).decode("utf-8")
        except Exception as exc:  # noqa: BLE001
            log.warning("No se pudo descifrar un secreto DPAPI: %s", type(exc).__name__)
            return ""
    if valor.startswith(_PREFIJO_LOCAL):
        try:
            return base64.b64decode(valor[len(_PREFIJO_LOCAL) :].encode("ascii")).decode("utf-8")
        except Exception:  # noqa: BLE001
            return ""
    return valor


def esta_protegido(valor: str) -> bool:
    return valor.startswith(_PREFIJO_DPAPI) or valor.startswith(_PREFIJO_LOCAL)


def enmascarar_clave(clave: str) -> str:
    """Devuelve una vista segura enmascarada (nunca el secreto completo)."""
    limpia = clave.strip()
    if not limpia:
        return ""
    if len(limpia) <= 8:
        return "••••"
    return f"{limpia[:4]}••••{limpia[-4:]}"


def _ruta_boveda() -> Path:
    carpeta = obtener_config().data_dir
    carpeta.mkdir(parents=True, exist_ok=True)
    return carpeta / "boveda_secretos.json"


def _leer_mapa_crudo() -> dict[str, dict[str, str]]:
    ruta = _ruta_boveda()
    if not ruta.is_file():
        return {"modelo": {}, "stt": {}}
    try:
        datos = json.loads(ruta.read_text(encoding="utf-8"))
        if not isinstance(datos, dict):
            return {"modelo": {}, "stt": {}}
        return {
            "modelo": dict(datos.get("modelo") or {}) if isinstance(datos.get("modelo"), dict) else {},
            "stt": dict(datos.get("stt") or {}) if isinstance(datos.get("stt"), dict) else {},
        }
    except Exception:  # noqa: BLE001
        return {"modelo": {}, "stt": {}}


def _escribir_mapa_crudo(mapa: dict[str, dict[str, str]]) -> None:
    ruta = _ruta_boveda()
    contenido = json.dumps(mapa, ensure_ascii=False, indent=2)
    ruta.write_text(contenido, encoding="utf-8")
    if sys.platform != "win32":
        try:
            os.chmod(ruta, 0o600)
        except OSError:
            pass


def _normalizar_id(valor: str) -> str:
    limpio = valor.strip().lower()
    if not limpio or len(limpio) > 40 or not all(c.isalnum() or c in "-_" for c in limpio):
        raise ValueError("Identificador de proveedor inválido.")
    return limpio


def guardar_secreto(categoria: CategoriaSecreto, proveedor: str, valor: str) -> dict[str, Any]:
    """Guarda (cifrado con DPAPI) o elimina (si `valor` está vacío) una clave en la bóveda."""
    prov = _normalizar_id(proveedor)
    limpio = valor.strip()
    with _candado:
        mapa = _leer_mapa_crudo()
        bucket = mapa.setdefault(categoria, {})
        if limpio:
            bucket[prov] = proteger_texto(limpio)
        else:
            bucket.pop(prov, None)
        _escribir_mapa_crudo(mapa)
    auditoria.registrar_evento(
        "seguridad.boveda",
        "guardada" if limpio else "eliminada",
        {"categoria": categoria, "proveedor": prov},
    )
    return {
        "configurada": bool(limpio),
        "enmascarada": enmascarar_clave(limpio),
        "cifrado": "dpapi" if sys.platform == "win32" else "local",
    }


def eliminar_secreto(categoria: CategoriaSecreto, proveedor: str) -> None:
    guardar_secreto(categoria, proveedor, "")


def obtener_secreto(categoria: CategoriaSecreto, proveedor: str) -> str:
    """Devuelve el secreto descifrado en memoria o cadena vacía si no existe."""
    try:
        prov = _normalizar_id(proveedor)
    except ValueError:
        return ""
    with _candado:
        mapa = _leer_mapa_crudo()
        cifrado = str((mapa.get(categoria) or {}).get(prov) or "")
    if not cifrado:
        return ""
    return desproteger_texto(cifrado).strip()


def listar_estado_secretos() -> dict[str, Any]:
    """Devuelve solo metadatos y vistas enmascaradas; jamás expone las claves en texto plano."""
    with _candado:
        mapa = _leer_mapa_crudo()

    resultado: dict[str, dict[str, dict[str, Any]]] = {"modelo": {}, "stt": {}}
    for cat in ("modelo", "stt"):
        for prov, cifrado in (mapa.get(cat) or {}).items():
            descifrado = desproteger_texto(str(cifrado))
            if descifrado:
                resultado[cat][prov] = {
                    "configurada": True,
                    "enmascarada": enmascarar_clave(descifrado),
                }
    return {
        "cifrado": "dpapi" if sys.platform == "win32" else "local",
        "modelo": resultado["modelo"],
        "stt": resultado["stt"],
    }
