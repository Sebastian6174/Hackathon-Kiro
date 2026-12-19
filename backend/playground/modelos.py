# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.2
# Modelos Pydantic espejo de los esquemas del playground de contracts/openapi.yaml (mismos nombres de campo).
# Heredan de Modelo (extra="forbid"), igual que el additionalProperties: false del contrato.
from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from backend.core.schemas import Modelo, Secuencia

# UrlSegura: aquí solo se limita el largo. El esquema https, localhost e IPs privadas se revisan en
# validacion.py para responder url_no_permitida en vez del genérico peticion_invalida.
UrlSegura = Annotated[str, Field(max_length=2000)]


# ───────────── Acciones (lista blanca) ─────────────
class AccionTexto(Modelo):
    tipo: Literal["texto"]
    texto: Annotated[str, Field(min_length=1, max_length=500)]
    modo: Literal["pantalla_grande", "voz"]


class AccionUrl(Modelo):
    tipo: Literal["url"]
    url: UrlSegura


class AccionWebhook(Modelo):
    tipo: Literal["webhook"]
    url: UrlSegura
    metodo: Literal["POST", "GET"] = "POST"
    cuerpo: dict[str, Annotated[str, Field(max_length=500)]] | None = None


# Un paso de pipeline no puede ser otro pipeline.
PasoPipeline = Annotated[
    AccionTexto | AccionUrl | AccionWebhook,
    Field(discriminator="tipo"),
]


class AccionPipeline(Modelo):
    tipo: Literal["pipeline"]
    nombre: Annotated[str, Field(max_length=40)] | None = None
    pasos: Annotated[list[PasoPipeline], Field(min_length=1, max_length=5)]


Accion = Annotated[
    AccionTexto | AccionUrl | AccionWebhook | AccionPipeline,
    Field(discriminator="tipo"),
]


class AccionGuardada(Modelo):
    id: UUID
    accion: Accion
    confirmada: bool


# ───────────── Gestos ─────────────
class GestoNuevo(Modelo):
    nombre: Annotated[str, Field(min_length=1, max_length=40)]
    # El mínimo de 5 se revisa en gestos.registrar para responder grabaciones_insuficientes.
    grabaciones: Annotated[list[Secuencia], Field(max_length=10)]


class Gesto(Modelo):
    id: UUID
    nombre: str
    accion: AccionGuardada | None
    creado: datetime


class GestoCoincidente(Modelo):
    id: UUID
    nombre: str
    confianza: Annotated[float, Field(ge=0, le=1)]


class ResultadoGesto(Modelo):
    estado: Literal["coincidencia", "sin_coincidencia"]
    umbral: float
    gesto: GestoCoincidente | None = None
    accion: AccionGuardada | None = None


# ───────────── Ejecución ─────────────
class PeticionEjecucion(Modelo):
    confirmado: bool = False
    cancelado: bool = False
    gesto_id: UUID | None = None


class ResultadoTexto(Modelo):
    tipo: Literal["texto"]
    texto: str
    modo: Literal["pantalla_grande", "voz"]


class ResultadoUrl(Modelo):
    tipo: Literal["url"]
    url: str


class ResultadoWebhook(Modelo):
    tipo: Literal["webhook"]
    ok: bool
    codigo_http: int | None = None


PasoResultado = Annotated[
    ResultadoTexto | ResultadoUrl | ResultadoWebhook,
    Field(discriminator="tipo"),
]


class ResultadoPipeline(Modelo):
    tipo: Literal["pipeline"]
    pasos: list[PasoResultado]


class ResultadoEjecucion(Modelo):
    estado: Literal["ejecutada", "requiere_confirmacion", "fallida", "cancelada"]
    tipo: Literal["texto", "url", "webhook", "pipeline"]
    mensaje: str
    historial_id: UUID | None
    resultado: (
        Annotated[
            ResultadoTexto | ResultadoUrl | ResultadoWebhook | ResultadoPipeline,
            Field(discriminator="tipo"),
        ]
        | None
    )


class RegistroHistorial(Modelo):
    id: UUID
    fecha: datetime
    accion_id: UUID
    gesto_id: UUID | None = None
    gesto_nombre: str | None = None
    tipo: Literal["texto", "url", "webhook", "pipeline"]
    estado: Literal["ejecutada", "fallida", "cancelada"]
    detalle: str
