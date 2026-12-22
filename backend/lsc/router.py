# Persona 2 · Backend Traductor · spec lsc-core
# Tareas 5 a 11. Endpoints de LSC según contracts/openapi.yaml. Solo traduce HTTP ↔ funciones de dominio.
from __future__ import annotations

import asyncio
import logging
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Header, Response, WebSocket, WebSocketDisconnect, status

from backend.core import boveda, seguridad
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
    stt_moonshine,
    stt_nube,
    stt_vosk,
    voz,
    voz_local,
)

log = logging.getLogger(__name__)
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
    if not await seguridad.validar_y_aceptar_websocket(websocket):
        return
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
async def ws_escuchar_voz(websocket: WebSocket, proveedor: str = "local") -> None:
    """Recibe audio PCM 16 kHz Int16 mono y devuelve transcripción en vivo (nativo local o proveedor API)."""
    if not await seguridad.validar_y_aceptar_websocket(websocket):
        return

    proveedor_activo = (proveedor or "local").strip().lower()
    api_key_stt = ""

    # Si el cliente solicitó un proveedor con API key, espera su trama JSON de configuración (nunca va en la URL).
    if proveedor_activo in {"groq", "deepgram", "openai"}:
        try:
            primer = await asyncio.wait_for(websocket.receive_text(), timeout=2.0)
            import json as _json

            cfg = _json.loads(primer)
            if isinstance(cfg, dict) and cfg.get("accion") == "configurar":
                proveedor_activo = str(cfg.get("proveedor") or proveedor_activo).strip().lower()
                api_key_stt = str(cfg.get("api_key") or "").strip()
        except Exception:  # noqa: BLE001
            proveedor_activo = "local"
            api_key_stt = ""
        if not api_key_stt:
            api_key_stt = boveda.obtener_secreto("stt", proveedor_activo)
        if not api_key_stt:
            proveedor_activo = "local"
    else:
        proveedor_activo = "local"

    # Ruta 1: Deepgram Nova-3 Streaming directo por WebSocket (con respaldo automático a local si falla conexión).
    if proveedor_activo == "deepgram" and api_key_stt:
        puente = stt_nube.PuenteDeepgramStreaming(api_key_stt, frecuencia=16000)
        try:
            await puente.conectar()
        except Exception as exc_dg:  # noqa: BLE001
            log.warning("Deepgram no disponible (%s); cayendo a motor nativo local.", exc_dg)
            await puente.cerrar()
            proveedor_activo = "local"
        else:
            await websocket.send_json({"tipo": "listo", "motor": "deepgram-nova3"})
            ultimo_parcial = ""

            async def _reenviar_deepgram() -> None:
                nonlocal ultimo_parcial
                cola = puente.obtener_cola()
                while True:
                    item = await cola.get()
                    if item is None:
                        break
                    tipo, texto = item
                    if tipo == "final":
                        ultimo_parcial = ""
                        await websocket.send_json({"tipo": "final", "texto": texto})
                    elif tipo == "parcial" and texto != ultimo_parcial:
                        ultimo_parcial = texto
                        await websocket.send_json({"tipo": "parcial", "texto": texto})

            tarea_envio = asyncio.create_task(_reenviar_deepgram())
            try:
                while True:
                    mensaje = await websocket.receive()
                    if mensaje.get("type") == "websocket.disconnect":
                        break
                    datos = mensaje.get("bytes")
                    if datos:
                        await puente.enviar_pcm(datos)
                    elif mensaje.get("text") and "reiniciar" in mensaje["text"]:
                        ultimo_parcial = ""
                        await puente.reiniciar()
            except WebSocketDisconnect:
                pass
            except Exception:  # noqa: BLE001
                pass
            finally:
                await puente.cerrar()
                tarea_envio.cancel()
                try:
                    await tarea_envio
                except (asyncio.CancelledError, Exception):  # noqa: BLE001
                    pass
            return

    # Ruta 2: Nativo local (Moonshine / Vosk) o híbrido (parciales locales en vivo + frase final exacta Groq/OpenAI).
    sesion_moonshine: stt_moonshine.SesionMoonshine | None = None
    reconocedor_vosk = None
    motor = "moonshine-small-es"

    try:
        sesion_moonshine = await asyncio.to_thread(stt_moonshine.crear_sesion, 16000)
        motor = sesion_moonshine.motor
    except Exception as exc_moon:  # noqa: BLE001
        log.warning("Moonshine no disponible (%s); usando respaldo Vosk.", exc_moon)
        try:
            reconocedor_vosk = await asyncio.to_thread(stt_vosk.crear_reconocedor, 16000)
            motor = "vosk-es"
        except Exception as exc_vosk:  # noqa: BLE001
            await websocket.send_json({"tipo": "error", "mensaje": str(exc_vosk)})
            await websocket.close()
            return

    usar_refinado_http = proveedor_activo in {"groq", "openai"} and bool(api_key_stt)
    etiqueta_motor = f"{proveedor_activo}-stt" if usar_refinado_http else motor
    await websocket.send_json({"tipo": "listo", "motor": etiqueta_motor})

    ultimo_parcial = ""
    buffer_pcm = bytearray()
    max_bytes_pcm = 16000 * 2 * 25  # hasta 25 s de audio por segmento

    async def _emitir_final(texto_local: str) -> None:
        nonlocal ultimo_parcial
        ultimo_parcial = ""
        texto_final = texto_local
        if usar_refinado_http and len(buffer_pcm) >= 6400:
            audio_seg = bytes(buffer_pcm)
            buffer_pcm.clear()
            try:
                refinado = await stt_nube.transcribir_audio_http(
                    proveedor_activo,
                    api_key_stt,
                    audio_seg,
                    frecuencia=16000,
                )
                if refinado:
                    texto_final = refinado
            except Exception as exc_cloud:  # noqa: BLE001
                log.warning("STT %s falló (%s); usando transcripción local.", proveedor_activo, exc_cloud)
        else:
            buffer_pcm.clear()
        if texto_final:
            await websocket.send_json({"tipo": "final", "texto": texto_final})

    try:
        while True:
            mensaje = await websocket.receive()
            if mensaje.get("type") == "websocket.disconnect":
                break
            datos = mensaje.get("bytes")
            if datos:
                if usar_refinado_http:
                    buffer_pcm.extend(datos)
                    if len(buffer_pcm) > max_bytes_pcm:
                        del buffer_pcm[: len(buffer_pcm) - max_bytes_pcm]

                if sesion_moonshine is not None:
                    eventos = await asyncio.to_thread(sesion_moonshine.procesar_pcm, datos)
                    for tipo, texto in eventos:
                        if tipo == "final":
                            await _emitir_final(texto)
                        elif tipo == "parcial" and texto != ultimo_parcial:
                            ultimo_parcial = texto
                            await websocket.send_json({"tipo": "parcial", "texto": texto})
                elif reconocedor_vosk is not None:
                    if reconocedor_vosk.AcceptWaveform(datos):
                        texto = stt_vosk.extraer_texto(reconocedor_vosk.Result(), "text")
                        if texto:
                            await _emitir_final(texto)
                        else:
                            buffer_pcm.clear()
                    else:
                        parcial = stt_vosk.extraer_texto(reconocedor_vosk.PartialResult(), "partial")
                        if parcial and parcial != ultimo_parcial:
                            ultimo_parcial = parcial
                            await websocket.send_json({"tipo": "parcial", "texto": parcial})
            elif mensaje.get("text"):
                if "reiniciar" in mensaje["text"]:
                    ultimo_parcial = ""
                    buffer_pcm.clear()
                    if sesion_moonshine is not None:
                        await asyncio.to_thread(sesion_moonshine.reiniciar)
                    elif reconocedor_vosk is not None:
                        reconocedor_vosk.Reset()
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001
        pass
    finally:
        buffer_pcm.clear()
        if sesion_moonshine is not None:
            await asyncio.to_thread(sesion_moonshine.cerrar)
        if reconocedor_vosk is not None:
            reconocedor_vosk = None
            stt_vosk.liberar_sesion()
