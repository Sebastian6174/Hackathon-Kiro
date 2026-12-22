# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 5 a 11. Endpoints de LSC según contracts/openapi.yaml. Solo traduce HTTP ↔ funciones de dominio.
from __future__ import annotations

import asyncio
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Response, WebSocket, WebSocketDisconnect, status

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
    api_http,
    camara_virtual,
    deletrear,
    ensenar,
    frase_llm,
    practicar,
    reconocer,
    repositorio,
    stt_vosk,
    voz,
    voz_local,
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


@router.post("/voz/local", response_class=Response, responses={200: {"content": {"audio/wav": {}}}})
def post_voz_local(peticion: PeticionVoz) -> Response:
    return Response(content=voz_local.sintetizar_local(peticion.texto), media_type="audio/wav")


@router.get("/voz/voces", response_model=list[voz_local.InfoVoz])
def get_voces_disponibles() -> list[voz_local.InfoVoz]:
    return voz_local.listar_voces()


@router.post("/voz/natural", response_class=Response)
async def post_voz_natural(peticion: voz_local.PeticionVozNatural) -> Response:
    audio, tipo = await voz_local.sintetizar_natural_async(peticion.texto, peticion.voz, peticion.velocidad)
    return Response(content=audio, media_type=tipo)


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


@router.post("/api/peticion", response_model=api_http.RespuestaApi)
def post_api_peticion(peticion: api_http.PeticionApi) -> api_http.RespuestaApi:
    return api_http.ejecutar_peticion_api(peticion)


@router.get("/camara-virtual/estado", response_model=camara_virtual.EstadoCamaraVirtual)
def get_estado_camara_virtual() -> camara_virtual.EstadoCamaraVirtual:
    return camara_virtual.obtener_estado()


@router.websocket("/camara-virtual/stream")
async def ws_camara_virtual(
    websocket: WebSocket,
    ancho: int = camara_virtual.ANCHO_DEFECTO,
    alto: int = camara_virtual.ALTO_DEFECTO,
    fps: int = camara_virtual.FPS_DEFECTO,
) -> None:
    """Recibe cuadros JPEG compuestos (webcam + subtítulos en vivo) y los publica en la cámara virtual de Windows."""
    await websocket.accept()
    sesion = camara_virtual.SesionCamaraVirtual(ancho=ancho, alto=alto, fps=fps)
    try:
        dispositivo = await asyncio.to_thread(sesion.abrir)
    except Exception as exc:  # noqa: BLE001
        await websocket.send_json({"tipo": "error", "mensaje": str(exc)})
        await websocket.close()
        return

    await websocket.send_json(
        {
            "tipo": "listo",
            "dispositivo": dispositivo,
            "ancho": sesion.ancho,
            "alto": sesion.alto,
            "fps": sesion.fps,
        }
    )
    try:
        while True:
            mensaje = await websocket.receive()
            if mensaje.get("type") == "websocket.disconnect":
                break
            datos = mensaje.get("bytes")
            if datos:
                # No bloquea el receptor: siempre entrega el cuadro más reciente y descarta atrasados.
                sesion.encolar_jpeg(datos)
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        pass
    finally:
        await asyncio.to_thread(sesion.cerrar)


@router.websocket("/voz/escuchar")
async def ws_escuchar_voz(websocket: WebSocket) -> None:
    """Recibe audio PCM 16 kHz Int16 mono desde el micrófono y devuelve transcripción offline en vivo con Vosk."""
    await websocket.accept()
    try:
        reconocedor = stt_vosk.crear_reconocedor(16000)
    except Exception as exc:  # noqa: BLE001
        await websocket.send_json({"tipo": "error", "mensaje": str(exc)})
        await websocket.close()
        return

    await websocket.send_json({"tipo": "listo", "motor": "vosk-es"})
    ultimo_parcial = ""
    try:
        while True:
            mensaje = await websocket.receive()
            if mensaje.get("type") == "websocket.disconnect":
                break
            datos = mensaje.get("bytes")
            if datos:
                if reconocedor.AcceptWaveform(datos):
                    texto = stt_vosk.extraer_texto(reconocedor.Result(), "text")
                    ultimo_parcial = ""
                    if texto:
                        await websocket.send_json({"tipo": "final", "texto": texto})
                else:
                    parcial = stt_vosk.extraer_texto(reconocedor.PartialResult(), "partial")
                    if parcial and parcial != ultimo_parcial:
                        ultimo_parcial = parcial
                        await websocket.send_json({"tipo": "parcial", "texto": parcial})
            elif mensaje.get("text"):
                if "reiniciar" in mensaje["text"]:
                    reconocedor.Reset()
                    ultimo_parcial = ""
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        pass
