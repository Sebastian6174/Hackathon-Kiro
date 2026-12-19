# Persona 2 · Backend Traductor · spec lsc-core
# Tarea 1.2. Modelos Pydantic espejo de contracts/openapi.yaml (mismos nombres de campo).
# Los esquemas del playground (Accion, Gesto, ...) viven en backend/playground/modelos.py.
from __future__ import annotations

from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

PATRON_GLOSA = r"^[A-ZÁÉÍÓÚÜÑ0-9_-]{1,40}$"
MAX_CUADROS = 300


class Modelo(BaseModel):
    model_config = ConfigDict(extra="forbid")


# ───────────── Comunes ─────────────
class Error(Modelo):
    codigo: str
    mensaje: str


class Punto(Modelo):
    x: float
    y: float
    z: float
    visibilidad: Annotated[float, Field(ge=0, le=1)] | None = None


Pose = Annotated[list[Punto], Field(min_length=33, max_length=33)]
Mano = Annotated[list[Punto], Field(min_length=21, max_length=21)]


class Cuadro(Modelo):
    t_ms: Annotated[int, Field(ge=0)]
    pose: Pose | None
    mano_izquierda: Mano | None
    mano_derecha: Mano | None


class Secuencia(Modelo):
    cuadros: Annotated[list[Cuadro], Field(min_length=1, max_length=MAX_CUADROS)]


def _a_mayusculas(valor: object) -> object:
    return valor.strip().upper() if isinstance(valor, str) else valor


Glosa = Annotated[str, StringConstraints(pattern=PATRON_GLOSA)]


# ───────────── lsc-core ─────────────
class Candidato(Modelo):
    sena_id: UUID
    glosa: str
    confianza: Annotated[float, Field(ge=0, le=1)]


class ResultadoReconocer(Modelo):
    estado: Literal["reconocida", "desconocida"]
    candidatos: Annotated[list[Candidato], Field(max_length=3)]
    umbral: float


class PeticionFrase(Modelo):
    glosas: Annotated[list[Glosa], Field(min_length=1, max_length=20)]

    @field_validator("glosas", mode="before")
    @classmethod
    def _normalizar(cls, valor: object) -> object:
        return [_a_mayusculas(g) for g in valor] if isinstance(valor, list) else valor


class Frase(Modelo):
    frase: str
    origen: Literal["openrouter", "cache", "respaldo"]


class PeticionVoz(Modelo):
    texto: Annotated[str, Field(min_length=1, max_length=300)]


EstadoSena = Literal["pendiente", "validada"]


class SenaNueva(Modelo):
    glosa: str
    dominio: str = "cita_medica"
    # Los límites 5..10 y la glosa se validan en lsc/ensenar.py para responder códigos específicos
    # (grabaciones_insuficientes, glosa_invalida) en lugar del genérico peticion_invalida.
    grabaciones: Annotated[list[Secuencia], Field(max_length=10)]

    @field_validator("glosa", mode="before")
    @classmethod
    def _normalizar(cls, valor: object) -> object:
        return _a_mayusculas(valor)


class Sena(Modelo):
    id: UUID
    glosa: str
    dominio: str
    estado: EstadoSena
    validaciones: Annotated[int, Field(ge=0)]
    autor_id: str
    creado: datetime


class SenaCreada(Sena):
    advertencias: list[str]


class PeticionPractica(Modelo):
    sena_id: UUID
    intento: Secuencia


ParteSena = Literal["forma_mano", "movimiento", "posicion"]


class PartesPractica(Modelo):
    forma_mano: Annotated[int, Field(ge=0, le=100)]
    movimiento: Annotated[int, Field(ge=0, le=100)]
    posicion: Annotated[int, Field(ge=0, le=100)]


class ResultadoPractica(Modelo):
    puntaje: Annotated[int, Field(ge=0, le=100)]
    parte_a_mejorar: ParteSena | None
    partes: PartesPractica
    mensaje: str


class Letra(Modelo):
    letra: Annotated[str, Field(min_length=1, max_length=2)]
    confianza: Annotated[float, Field(ge=0, le=1)]
    t_inicio_ms: Annotated[int, Field(ge=0)]
    t_fin_ms: Annotated[int, Field(ge=0)]


class ResultadoDeletreo(Modelo):
    letras: list[Letra]
    palabra_sugerida: str
