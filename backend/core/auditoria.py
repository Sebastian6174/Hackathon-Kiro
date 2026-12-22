"""Bitácora estructurada de auditoría de seguridad con rotación automática y redacción de secretos.

OWASP A09 (Security Logging & Monitoring) · ISO/IEC 27001 A.8.15 (Logging) · ISO/IEC 25010 (Trazabilidad).
Registra eventos relevantes de seguridad (autenticación rechazada, bloqueos SSRF, acciones de Loto,
cambios en bóveda DPAPI) en `<data_dir>/auditoria_seguridad.jsonl` sin almacenar jamás claves ni tokens.
"""
from __future__ import annotations

import json
import os
import re
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from backend.core.config import obtener_config

_MAX_BYTES_DEFECTO = 2 * 1024 * 1024  # 2 MB por archivo
_MAX_RESPALDOS_DEFECTO = 3
_candado = threading.Lock()

# Nombres de campos cuyos valores deben redactarse siempre en cualquier profundidad del JSON.
_CLAVES_SENSIBLES = frozenset(
    {
        "api_key",
        "apikey",
        "token",
        "access_token",
        "refresh_token",
        "authorization",
        "password",
        "passwd",
        "secret",
        "secreto",
        "clave",
        "cookie",
        "x-iris-token",
        "x-goog-api-key",
        "x-api-key",
    }
)

# Patrones de credenciales frecuentes en texto libre para redacción defensiva.
_PATRONES_SECRETOS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bAIza[0-9A-Za-z_\-]{12,}\b"),
    re.compile(r"\bsk-(?:proj-|ant-|or-v1-)?[0-9A-Za-z_\-]{12,}\b"),
    re.compile(r"\bgsk_[0-9A-Za-z_\-]{12,}\b"),
    re.compile(r"(?i)\bBearer\s+[0-9A-Za-z_\-\.=]{8,}"),
    re.compile(r"(?i)\bToken\s+[0-9A-Za-z_\-\.=]{8,}"),
    re.compile(r"dpapi:[A-Za-z0-9+/=]{12,}"),
)


def redactar_texto(texto: str, limite: int = 240) -> str:
    """Enmascara posibles API keys o tokens incrustados en texto libre y acota longitud."""
    limpio = texto
    for patron in _PATRONES_SECRETOS:
        limpio = patron.sub("[REDACTADO]", limpio)
    if len(limpio) > limite:
        return limpio[:limite].rstrip() + "…"
    return limpio


def sanitizar_datos(valor: Any, *, profundidad: int = 0) -> Any:
    """Elimina recursivamente valores de campos sensibles y redacta secretos embebidos."""
    if profundidad > 5:
        return "…"
    if valor is None or isinstance(valor, (bool, int, float)):
        return valor
    if isinstance(valor, str):
        return redactar_texto(valor)
    if isinstance(valor, dict):
        salida: dict[str, Any] = {}
        for k, v in list(valor.items())[:25]:
            clave_str = str(k)
            if clave_str.strip().lower() in _CLAVES_SENSIBLES:
                salida[clave_str] = "[REDACTADO]"
            else:
                salida[clave_str] = sanitizar_datos(v, profundidad=profundidad + 1)
        return salida
    if isinstance(valor, (list, tuple)):
        return [sanitizar_datos(item, profundidad=profundidad + 1) for item in valor[:20]]
    return redactar_texto(str(valor))


def ruta_archivo_auditoria() -> Path:
    carpeta = obtener_config().data_dir
    carpeta.mkdir(parents=True, exist_ok=True)
    return carpeta / "auditoria_seguridad.jsonl"


def _rotar_si_supera(ruta: Path, max_bytes: int, max_respaldos: int) -> None:
    if not ruta.is_file():
        return
    try:
        if ruta.stat().st_size < max_bytes:
            return
    except OSError:
        return

    for idx in range(max_respaldos, 0, -1):
        origen = ruta if idx == 1 else ruta.with_name(f"{ruta.name}.{idx - 1}")
        destino = ruta.with_name(f"{ruta.name}.{idx}")
        if destino.exists() and idx == max_respaldos:
            try:
                destino.unlink()
            except OSError:
                pass
        if origen.exists():
            try:
                os.replace(origen, destino)
            except OSError:
                pass


def registrar_evento(
    tipo: str,
    resultado: str,
    detalle: dict[str, Any] | None = None,
    *,
    max_bytes: int = _MAX_BYTES_DEFECTO,
    max_respaldos: int = _MAX_RESPALDOS_DEFECTO,
) -> dict[str, Any]:
    """Escribe un evento estructurado en `auditoria_seguridad.jsonl` con rotación automática."""
    entrada = {
        "ts": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "tipo": redactar_texto(tipo, limite=64),
        "resultado": redactar_texto(resultado, limite=32),
        "detalle": sanitizar_datos(detalle or {}),
    }
    linea = json.dumps(entrada, ensure_ascii=False) + "\n"
    with _candado:
        try:
            ruta = ruta_archivo_auditoria()
            _rotar_si_supera(ruta, max_bytes=max_bytes, max_respaldos=max_respaldos)
            with ruta.open("a", encoding="utf-8") as f:
                f.write(linea)
        except OSError:
            pass
    return entrada


def leer_eventos_recientes(limite: int = 80) -> list[dict[str, Any]]:
    """Devuelve los últimos `limite` eventos de auditoría (del más reciente al más antiguo)."""
    tope = max(1, min(300, int(limite)))
    with _candado:
        ruta = ruta_archivo_auditoria()
        if not ruta.is_file():
            return []
        try:
            lineas = ruta.read_text(encoding="utf-8", errors="ignore").splitlines()
        except OSError:
            return []

    salida: list[dict[str, Any]] = []
    for linea in reversed(lineas[-tope:]):
        try:
            dato = json.loads(linea)
            if isinstance(dato, dict):
                salida.append(dato)
        except ValueError:
            continue
    return salida
