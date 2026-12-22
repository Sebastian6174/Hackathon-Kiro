"""Rutas FastAPI para el Cliente MCP (/mcp/*) y el Agente IA / Modo Skydive (/agente/*)."""
from __future__ import annotations

import asyncio
from typing import Any

from fastapi import APIRouter, Response, WebSocket, WebSocketDisconnect, status
from pydantic import BaseModel

from backend.agente import llm_proveedores, mcp_cliente, motor, pantalla_windows
from backend.core import auditoria, boveda, seguridad
from backend.core.errors import ErrorApi

router = APIRouter(tags=["agente-mcp"])


class PeticionModelosProveedor(BaseModel):
    proveedor: llm_proveedores.ProveedorId
    api_key: str = ""
    ollama_url: str = "http://127.0.0.1:11434"


class PeticionGuardarClave(BaseModel):
    valor: str = ""


# ───────────── Bóveda cifrada DPAPI (API keys de modelos y STT) ─────────────
@router.get("/seguridad/claves")
def get_claves_boveda() -> dict[str, Any]:
    return boveda.listar_estado_secretos()


@router.put("/seguridad/claves/{categoria}/{proveedor}")
def put_clave_boveda(
    categoria: boveda.CategoriaSecreto,
    proveedor: str,
    peticion: PeticionGuardarClave,
) -> dict[str, Any]:
    try:
        return boveda.guardar_secreto(categoria, proveedor, peticion.valor)
    except ValueError as exc:
        raise ErrorApi("proveedor_invalido", str(exc), 400) from exc


@router.delete("/seguridad/claves/{categoria}/{proveedor}", status_code=status.HTTP_204_NO_CONTENT)
def delete_clave_boveda(categoria: boveda.CategoriaSecreto, proveedor: str) -> Response:
    try:
        boveda.eliminar_secreto(categoria, proveedor)
    except ValueError as exc:
        raise ErrorApi("proveedor_invalido", str(exc), 400) from exc
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/seguridad/auditoria")
def get_auditoria_seguridad(limite: int = 80) -> list[dict[str, Any]]:
    return auditoria.leer_eventos_recientes(limite=limite)


# ───────────── Fase 1: Cliente MCP ─────────────
@router.get("/mcp/servidores", response_model=list[mcp_cliente.ServidorMcp])
def get_mcp_servidores() -> list[mcp_cliente.ServidorMcp]:
    return mcp_cliente.listar_servidores()


@router.post("/mcp/servidores", response_model=mcp_cliente.ServidorMcp, status_code=status.HTTP_201_CREATED)
def post_mcp_servidor(nuevo: mcp_cliente.ServidorMcpNuevo) -> mcp_cliente.ServidorMcp:
    return mcp_cliente.guardar_servidor(nuevo)


@router.delete("/mcp/servidores/{servidor_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_mcp_servidor(servidor_id: str) -> Response:
    mcp_cliente.eliminar_servidor(servidor_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/mcp/servidores/{servidor_id}/herramientas", response_model=list[mcp_cliente.HerramientaMcp])
async def post_descubrir_mcp(servidor_id: str) -> list[mcp_cliente.HerramientaMcp]:
    return await mcp_cliente.descubrir_herramientas(servidor_id)


@router.post("/mcp/ejecutar", response_model=mcp_cliente.ResultadoMcp)
async def post_ejecutar_mcp(peticion: mcp_cliente.PeticionEjecutarMcp) -> mcp_cliente.ResultadoMcp:
    return await mcp_cliente.ejecutar_herramienta(
        peticion.servidor_id,
        peticion.herramienta,
        peticion.argumentos,
    )


# ───────────── Fases 2 y 3: Agente Multi-Modelo + Modo Skydive ─────────────
@router.get("/agente/proveedores")
def get_proveedores_agente() -> list[dict[str, Any]]:
    return llm_proveedores.listar_proveedores_con_estado()


@router.post("/agente/modelos")
async def post_modelos_agente(peticion: PeticionModelosProveedor) -> dict[str, Any]:
    return await llm_proveedores.descubrir_modelos_proveedor(
        proveedor=peticion.proveedor,
        api_key=peticion.api_key,
        ollama_url=peticion.ollama_url,
    )


@router.get("/agente/pantalla")
async def get_pantalla_agente() -> dict[str, Any]:
    cap = await asyncio.to_thread(pantalla_windows.capturar_pantalla_jpeg, 960, 68)
    return {
        "ancho_real": cap.ancho_real,
        "alto_real": cap.alto_real,
        "ventana_activa": cap.ventana_activa,
        "ventanas_abiertas": cap.ventanas_abiertas,
        "imagen_b64": cap.jpeg_b64,
    }


@router.post("/agente/detener")
def post_detener_agente() -> dict[str, bool]:
    motor.solicitar_parada_global()
    return {"detenido": True}


@router.post("/agente/ejecutar", response_model=motor.RespuestaAgente)
async def post_ejecutar_agente(peticion: motor.PeticionAgente) -> motor.RespuestaAgente:
    # En ejecución directa (desde un Flujo o Atajo) no hay confirmación interactiva WebSocket.
    copia = peticion.model_copy(update={"confirmar_acciones": False})
    return await motor.ejecutar_agente(copia)


@router.websocket("/agente/sesion")
async def ws_sesion_agente(websocket: WebSocket) -> None:
    """Sesión interactiva en vivo: transmite capturas, pensamientos, herramientas, flujos locales y confirmaciones."""
    if not await seguridad.validar_y_aceptar_websocket(websocket):
        return
    cancelado = False
    pendiente_confirm: asyncio.Future[bool] | None = None
    pendiente_flujo: asyncio.Future[str] | None = None

    try:
        inicio = await websocket.receive_json()
        peticion = motor.PeticionAgente.model_validate(inicio)
    except WebSocketDisconnect:
        return
    except Exception as exc:  # noqa: BLE001
        await websocket.send_json({"tipo": "error", "mensaje": f"Configuración inválida: {exc}"})
        await websocket.close()
        return

    async def escuchar_control() -> None:
        nonlocal cancelado, pendiente_confirm, pendiente_flujo
        try:
            while True:
                msg = await websocket.receive_json()
                tipo = str(msg.get("tipo") or "")
                if tipo == "detener":
                    cancelado = True
                    motor.solicitar_parada_global()
                    if pendiente_confirm and not pendiente_confirm.done():
                        pendiente_confirm.set_result(False)
                    if pendiente_flujo and not pendiente_flujo.done():
                        pendiente_flujo.set_result("Ejecución del flujo detenida por el usuario.")
                elif tipo == "confirmacion":
                    if pendiente_confirm and not pendiente_confirm.done():
                        pendiente_confirm.set_result(bool(msg.get("aprobar", False)))
                elif tipo == "resultado_flujo_local":
                    if pendiente_flujo and not pendiente_flujo.done():
                        pendiente_flujo.set_result(str(msg.get("resumen") or "Flujo ejecutado."))
        except WebSocketDisconnect:
            cancelado = True
            if pendiente_confirm and not pendiente_confirm.done():
                pendiente_confirm.set_result(False)
            if pendiente_flujo and not pendiente_flujo.done():
                pendiente_flujo.set_result("Sesión desconectada.")
        except Exception:  # noqa: BLE001
            pass

    async def emitir(evento: dict[str, Any]) -> None:
        if not cancelado:
            try:
                await websocket.send_json(evento)
            except Exception:  # noqa: BLE001
                pass

    async def pedir_confirmacion(nombre: str, argumentos: dict[str, Any]) -> bool:
        nonlocal pendiente_confirm
        if cancelado:
            return False
        bucle = asyncio.get_running_loop()
        pendiente_confirm = bucle.create_future()
        await emitir({"tipo": "pedir_confirmacion", "nombre": nombre, "argumentos": argumentos})
        try:
            return await asyncio.wait_for(pendiente_confirm, timeout=60.0)
        except TimeoutError:
            return False
        finally:
            pendiente_confirm = None

    async def ejecutar_flujo_local(flujo_id: str, nombre: str) -> str:
        nonlocal pendiente_flujo
        if cancelado:
            return "Ejecución cancelada."
        bucle = asyncio.get_running_loop()
        pendiente_flujo = bucle.create_future()
        await emitir({"tipo": "ejecutar_flujo_local", "id": flujo_id, "nombre": nombre})
        try:
            return await asyncio.wait_for(pendiente_flujo, timeout=90.0)
        except TimeoutError:
            return f"El flujo «{nombre}» tardó demasiado en responder."
        finally:
            pendiente_flujo = None

    tarea_control = asyncio.create_task(escuchar_control())
    try:
        await motor.ejecutar_agente(
            peticion,
            emitir=emitir,
            pedir_confirmacion=pedir_confirmacion,
            ejecutar_flujo_local=ejecutar_flujo_local,
            esta_cancelado=lambda: cancelado,
        )
    finally:
        tarea_control.cancel()
        try:
            await websocket.close()
        except Exception:  # noqa: BLE001
            pass
