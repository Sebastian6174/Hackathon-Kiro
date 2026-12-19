# Persona 3 · Backend Gestos · spec playground-acciones · tarea 8.1
"""Carga del pipeline de demo "AYUDA" (requisito 7.1).

`cargar_demo_ayuda` registra (o reutiliza) el gesto "AYUDA" del usuario y le asocia un pipeline:
1. texto en pantalla grande "Necesito ayuda, soy sorda";
2. webhook POST a `WEBHOOK_DEMO_URL` con `{"mensaje": "{{usuario.nombre}} necesita ayuda"}`.
Es idempotente: si el gesto ya existe no se guardan vectores otra vez, y si ya tiene exactamente
este pipeline no se toca (se conserva la confirmación).

Comando:  python -m backend.playground.demo_ayuda --usuario demo

Formato de `DATA_DIR/demo/gesto_ayuda.json` (por defecto `backend/data/demo/gesto_ayuda.json`):
un objeto `{"grabaciones": [Secuencia, ...]}` o directamente una lista `[Secuencia, ...]`, con
entre 5 y 10 grabaciones. Cada `Secuencia` sigue el contrato: `{"cuadros": [Cuadro, ...]}`.
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from pydantic import TypeAdapter, ValidationError

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi
from backend.core.schemas import Secuencia
from backend.playground import acciones, gestos
from backend.playground.almacen import Almacen
from backend.playground.dependencias import (
    FuncionEmbed,
    Reloj,
    obtener_almacen,
    obtener_embed,
    obtener_vectores,
    obtener_version,
)
from backend.playground.modelos import Gesto, GestoNuevo
from backend.playground.validacion import validar_accion
from backend.playground.vectores import RepositorioVectores

NOMBRE_GESTO = "AYUDA"
TEXTO_AYUDA = "Necesito ayuda, soy sorda"
MENSAJE_WEBHOOK = "{{usuario.nombre}} necesita ayuda"
ARCHIVO_DEMO = Path("demo") / "gesto_ayuda.json"

_ADAPTADOR_GRABACIONES: TypeAdapter[list[Secuencia]] = TypeAdapter(list[Secuencia])


class ErrorDemo(Exception):
    """Error de la carga de demo, con un mensaje en español para la consola."""


def _reloj_utc() -> datetime:
    return datetime.now(UTC)


def pipeline_ayuda(webhook_url: str) -> dict[str, Any]:
    """Definición del pipeline "AYUDA" tal como se guarda (forma de `PUT /gestos/{id}/accion`)."""
    return {
        "tipo": "pipeline",
        "nombre": NOMBRE_GESTO,
        "pasos": [
            {"tipo": "texto", "texto": TEXTO_AYUDA, "modo": "pantalla_grande"},
            {
                "tipo": "webhook",
                "url": webhook_url,
                "metodo": "POST",
                "cuerpo": {"mensaje": MENSAJE_WEBHOOK},
            },
        ],
    }


def cargar_demo_ayuda(
    almacen: Almacen,
    vectores: RepositorioVectores,
    embed: FuncionEmbed,
    version: str,
    usuario_id: str,
    grabaciones: list[Secuencia],
    webhook_url: str,
    reloj: Reloj = _reloj_utc,
) -> Gesto:
    """Deja el gesto "AYUDA" del usuario con su pipeline. Se puede repetir sin duplicar nada."""
    url = (webhook_url or "").strip()
    if not url:
        raise ErrorDemo(
            "Falta WEBHOOK_DEMO_URL: configúrala en .env con una dirección https para el aviso"
        )

    existente = almacen.obtener_gesto_por_nombre(usuario_id, NOMBRE_GESTO)
    if existente is None:
        gesto = gestos.registrar(
            almacen,
            vectores,
            embed,
            version,
            usuario_id,
            GestoNuevo(nombre=NOMBRE_GESTO, grabaciones=grabaciones),
            reloj,
        )
    else:
        gesto = Gesto.model_validate(existente)

    deseada = validar_accion(pipeline_ayuda(url)).model_dump(mode="json", exclude_none=True)
    if gesto.accion is not None and gesto.accion.accion.model_dump(
        mode="json", exclude_none=True
    ) == deseada:
        return gesto
    return acciones.asociar(almacen, usuario_id, str(gesto.id), deseada, reloj)


def leer_grabaciones(ruta: Path) -> list[Secuencia]:
    """Lee las grabaciones del gesto de demo (lista de Secuencia u objeto con `grabaciones`)."""
    if not ruta.is_file():
        raise ErrorDemo(
            f"No encontramos el archivo de grabaciones {ruta}. "
            "Graba el gesto AYUDA 5 veces y guárdalo ahí (lista de Secuencia o {\"grabaciones\": [...]})"
        )
    try:
        datos = json.loads(ruta.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ErrorDemo(f"No pudimos leer {ruta}: no es un JSON válido") from exc

    crudas = datos.get("grabaciones") if isinstance(datos, dict) else datos
    try:
        return _ADAPTADOR_GRABACIONES.validate_python(crudas)
    except ValidationError as exc:
        raise ErrorDemo(
            f"El archivo {ruta} no tiene el formato esperado: una lista de Secuencia "
            "o un objeto con 'grabaciones'"
        ) from exc


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="python -m backend.playground.demo_ayuda",
        description='Carga el gesto "AYUDA" con su pipeline de demo (texto y webhook).',
    )
    parser.add_argument("--usuario", default="demo", help="Usuario dueño del gesto (por defecto: demo)")
    args = parser.parse_args(argv)

    config = obtener_config()
    try:
        if not config.webhook_demo_url.strip():
            raise ErrorDemo(
                "Falta WEBHOOK_DEMO_URL: configúrala en .env con una dirección https para el aviso"
            )
        grabaciones = leer_grabaciones(config.data_dir / ARCHIVO_DEMO)
        proveedor = obtener_almacen()
        almacen = next(proveedor)
        try:
            gesto = cargar_demo_ayuda(
                almacen,
                obtener_vectores(),
                obtener_embed(),
                obtener_version(),
                args.usuario,
                grabaciones,
                config.webhook_demo_url,
            )
        finally:
            proveedor.close()
    except ErrorDemo as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    except ErrorApi as exc:
        print(f"Error: {exc.mensaje}", file=sys.stderr)
        return 1

    accion_id = gesto.accion.id if gesto.accion else "sin acción"
    print(f'Listo: gesto "{gesto.nombre}" ({gesto.id}) del usuario {args.usuario}, acción {accion_id}')
    return 0


if __name__ == "__main__":
    sys.exit(main())
