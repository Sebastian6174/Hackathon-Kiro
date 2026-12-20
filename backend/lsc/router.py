# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 5 a 11. Endpoints de LSC según contracts/openapi.yaml. Solo traduce HTTP ↔ funciones de dominio.
from __future__ import annotations

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Response, status

from backend.core.errors import ErrorApi
from backend.core.schemas import (
    EstadoSena,
    Frase,
    PeticionFrase,
    PeticionPractica,
    PeticionVoz,
    ResultadoDeletreo,
    ResultadoPractica,
    ResultadoReconocer,
    Secuencia,
    Sena,
    SenaCreada,
    SenaNueva,
)
from backend.lsc import (
    deletrear,
    ensenar,
    frase_llm,
    practicar,
    reconocer,
    repositorio,
    voz,
)

router = APIRouter(tags=["lsc"])


def _usuario(valor: str | None) -> str:
    valor = (valor or "").strip()
    if not valor or len(valor) > 64:
        raise ErrorApi("usuario_requerido", "Falta el identificador de usuario", 400)
    return valor


UsuarioId = Annotated[str | None, Header(alias="X-Usuario-Id")]


@router.post("/reconocer", response_model=ResultadoReconocer)
def post_reconocer(secuencia: Secuencia) -> ResultadoReconocer:
    return reconocer.reconocer(secuencia)


@router.post("/frase", response_model=Frase)
def post_frase(peticion: PeticionFrase) -> Frase:
    return frase_llm.formar_frase(peticion.glosas)


@router.post("/voz", response_class=Response, responses={200: {"content": {"audio/mpeg": {}}}})
def post_voz(peticion: PeticionVoz) -> Response:
    return Response(content=voz.sintetizar(peticion.texto), media_type="audio/mpeg")


@router.post("/senas", response_model=SenaCreada, status_code=status.HTTP_201_CREATED)
def post_senas(nueva: SenaNueva, x_usuario_id: UsuarioId = None) -> SenaCreada:
    # La validación comunitaria quedó para trabajo futuro: la seña es reconocible desde que se guarda.
    return ensenar.ensenar(nueva, _usuario(x_usuario_id), estado="validada")


@router.get("/senas", response_model=list[Sena])
def get_senas(estado: EstadoSena | None = None, dominio: str | None = None) -> list[Sena]:
    return repositorio.listar_senas(estado, dominio)


@router.delete("/senas/{id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_sena(id: UUID) -> Response:
    repositorio.eliminar_sena(str(id))
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# Trabajo futuro (validación comunitaria). Se conserva por el contrato; el frontend ya no lo usa.
@router.post("/senas/{id}/validar", response_model=Sena)
def post_validar(id: UUID, x_usuario_id: UsuarioId = None) -> Sena:
    return repositorio.validar(str(id), _usuario(x_usuario_id))


@router.post("/practicar", response_model=ResultadoPractica)
def post_practicar(peticion: PeticionPractica) -> ResultadoPractica:
    return practicar.practicar(peticion)


@router.post("/deletrear", response_model=ResultadoDeletreo)
def post_deletrear(secuencia: Secuencia) -> ResultadoDeletreo:
    return deletrear.deletrear(secuencia)


@router.get("/senas/{id}/referencia", response_model=Secuencia)
def get_referencia(id: UUID) -> Secuencia:
    if repositorio.obtener_sena(str(id)) is None:
        raise ErrorApi("sena_no_encontrada", "No encontramos esa seña", 404)
    grabaciones = repositorio.grabaciones_crudas(str(id))
    if not grabaciones:
        raise ErrorApi("sena_no_encontrada", "No encontramos esa seña", 404)
    return grabaciones[0]
