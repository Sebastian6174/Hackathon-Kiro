"""Motor del Agente IA Multi-Modelo + Modo Skydive (Computer Use + MCP) con eventos en vivo y parada de emergencia."""
from __future__ import annotations

import asyncio
import json
import threading
from collections.abc import Awaitable, Callable
from typing import Any

from pydantic import BaseModel, Field

from backend.agente import llm_proveedores, mcp_cliente, pantalla_windows
from backend.agente.llm_proveedores import LlamadaHerramienta, MensajeAgente, ProveedorId
from backend.lsc import api_http

_candado_cancel = threading.Lock()
_cancelacion_global = False


def solicitar_parada_global() -> None:
    global _cancelacion_global
    with _candado_cancel:
        _cancelacion_global = True


def reiniciar_parada_global() -> None:
    global _cancelacion_global
    with _candado_cancel:
        _cancelacion_global = False


def _cancelado_globalmente() -> bool:
    with _candado_cancel:
        return _cancelacion_global


class PeticionAgente(BaseModel):
    objetivo: str = Field(..., min_length=1, max_length=2000)
    proveedor: ProveedorId = "gemini"
    modelo: str = "gemini-4-hydrogen"
    api_key: str = ""
    ollama_url: str = "http://127.0.0.1:11434"
    modo_skydive: bool = True
    usar_mcp: bool = True
    confirmar_acciones: bool = False
    max_pasos: int = Field(default=8, ge=1, le=15)


class PasoAgenteResumen(BaseModel):
    tipo: str
    detalle: str
    herramienta: str = ""
    resultado: str = ""


class RespuestaAgente(BaseModel):
    ok: bool
    respuesta: str
    pasos: list[PasoAgenteResumen] = Field(default_factory=list)
    detenido: bool = False


HERRAMIENTAS_SISTEMA: list[dict[str, Any]] = [
    {
        "name": "abrir_url",
        "description": "Abre una dirección web (http:// o https://) en el navegador predeterminado del usuario.",
        "parameters": {
            "type": "object",
            "properties": {"url": {"type": "string", "description": "URL completa a abrir"}},
            "required": ["url"],
        },
    },
    {
        "name": "abrir_aplicacion",
        "description": "Abre una aplicación de Windows por nombre o ruta (ej.: notepad, calc, code, chrome, explorer).",
        "parameters": {
            "type": "object",
            "properties": {
                "nombre_o_ruta": {"type": "string", "description": "Ejecutable o nombre de la aplicación"},
                "argumentos": {"type": "string", "description": "Argumentos opcionales"},
            },
            "required": ["nombre_o_ruta"],
        },
    },
    {
        "name": "ejecutar_comando",
        "description": "Ejecuta un comando corto de PowerShell en Windows y devuelve su salida de texto.",
        "parameters": {
            "type": "object",
            "properties": {"comando": {"type": "string", "description": "Comando PowerShell"}},
            "required": ["comando"],
        },
    },
    {
        "name": "peticion_http",
        "description": "Realiza una petición HTTP GET/POST a una API externa o local y devuelve el texto o campo JSON.",
        "parameters": {
            "type": "object",
            "properties": {
                "metodo": {"type": "string", "description": "GET, POST, PUT, PATCH o DELETE"},
                "url": {"type": "string", "description": "URL de la API"},
                "cuerpo": {"type": "string", "description": "Cuerpo JSON opcional"},
                "extraer": {"type": "string", "description": "Ruta de campo JSON opcional (ej.: data.valor)"},
            },
            "required": ["url"],
        },
    },
]

HERRAMIENTAS_SKYDIVE: list[dict[str, Any]] = [
    {
        "name": "ver_pantalla",
        "description": "Toma una captura actual de la pantalla de Windows y devuelve el título de la ventana activa y ventanas visibles.",
        "parameters": {"type": "object", "properties": {}},
    },
    {
        "name": "clic",
        "description": "Mueve el cursor y hace clic en una posición normalizada de la pantalla (x: 0..1000 izquierda→derecha, y: 0..1000 arriba→abajo).",
        "parameters": {
            "type": "object",
            "properties": {
                "x": {"type": "number", "description": "Coordenada horizontal normalizada 0..1000"},
                "y": {"type": "number", "description": "Coordenada vertical normalizada 0..1000"},
                "boton": {"type": "string", "description": "izquierdo, derecho o medio"},
                "doble": {"type": "boolean", "description": "true para doble clic"},
            },
            "required": ["x", "y"],
        },
    },
    {
        "name": "escribir_texto",
        "description": "Escribe texto Unicode (con tildes y ñ) en el campo que tenga el foco actualmente en Windows.",
        "parameters": {
            "type": "object",
            "properties": {
                "texto": {"type": "string", "description": "Texto a escribir"},
                "presionar_enter": {"type": "boolean", "description": "true para pulsar Enter al final"},
            },
            "required": ["texto"],
        },
    },
    {
        "name": "presionar_teclas",
        "description": "Envía una combinación de teclas en Windows (ej.: Ctrl+L, Ctrl+C, Alt+Tab, Enter, Win+D).",
        "parameters": {
            "type": "object",
            "properties": {"combinacion": {"type": "string", "description": "Combinación separada por +"}},
            "required": ["combinacion"],
        },
    },
    {
        "name": "desplazar",
        "description": "Hace scroll con la rueda del mouse hacia arriba o abajo en la ventana activa.",
        "parameters": {
            "type": "object",
            "properties": {
                "direccion": {"type": "string", "description": "arriba o abajo"},
                "pasos": {"type": "integer", "description": "Cantidad de pasos (1..12)"},
            },
            "required": ["direccion"],
        },
    },
    {
        "name": "esperar",
        "description": "Espera unos segundos mientras abre una aplicación o carga una página web.",
        "parameters": {
            "type": "object",
            "properties": {"segundos": {"type": "number", "description": "Segundos a esperar (0.5..6)"}},
            "required": ["segundos"],
        },
    },
]

HERRAMIENTAS_SENSIBLES = {"ejecutar_comando", "clic", "escribir_texto", "presionar_teclas", "abrir_aplicacion"}


def _prompt_sistema(modo_skydive: bool, num_mcp: int) -> str:
    extra_skydive = (
        "- Tienes control visual activo: puedes ver capturas de pantalla y controlar mouse, teclado y scroll en Windows.\n"
        "- Las coordenadas de `clic(x, y)` van normalizadas de 0 a 1000: (0, 0) esquina superior izquierda, (500, 500) centro, (1000, 1000) inferior derecha.\n"
        "- SÉ MUY RÁPIDO: usa el menor número de pasos posible. `abrir_aplicacion` y `clic` ya te devuelven la captura actualizada; NO llames `esperar` ni `ver_pantalla` si ya ves la app lista.\n"
        "- Puedes encadenar herramientas en el mismo turno cuando sea seguro (ej.: en la pantalla de inicio de Word, `presionar_teclas(\"Enter\")` o `clic` en Documento en blanco y en el mismo turno `escribir_texto`).\n"
        "- Apenas completes lo pedido (ej. ya escribiste el texto), responde en una frase muy breve sin pedir otra captura.\n"
        if modo_skydive
        else "- El control visual está desactivado: usa solo las herramientas de sistema, HTTP y MCP disponibles.\n"
    )
    extra_mcp = (
        f"- Tienes {num_mcp} herramienta(s) MCP externas conectadas (prefijo `mcp__`): úsalas preferiblemente cuando el usuario pida trabajar con archivos, repositorios, navegador o servicios conectados.\n"
        if num_mcp > 0
        else ""
    )
    return (
        "Eres Loto, el asistente de escritorio de Señas Vivas en Windows (accesible por voz, señas y texto).\n"
        "Reglas:\n"
        "- Responde siempre en español claro, directo y muy breve (1 o 2 frases).\n"
        "- Usa herramientas reales para cumplir lo que pide el usuario; no finjas haber ejecutado algo si no llamaste a la herramienta.\n"
        f"{extra_skydive}"
        f"{extra_mcp}"
    )


async def _esperar_cambio_ventana(ventana_previa: str, max_s: float = 1.6) -> str:
    """Espera de forma inteligente hasta que la ventana activa cambie (sin perder tiempo fijo si abre rápido)."""
    inicio = asyncio.get_running_loop().time()
    actual = ventana_previa
    while asyncio.get_running_loop().time() - inicio < max_s:
        await asyncio.sleep(0.18)
        actual = await asyncio.to_thread(pantalla_windows.ventana_activa_titulo)
        if actual and actual != ventana_previa:
            await asyncio.sleep(0.15)
            return actual
    return actual


async def _ejecutar_herramienta_interna(
    llamada: LlamadaHerramienta,
    mapa_mcp: dict[str, tuple[str, str]],
    *,
    modo_visual: bool = True,
    ancho_cap: int = 768,
    calidad_cap: int = 60,
) -> tuple[str, str | None]:
    """Ejecuta una herramienta nativa o MCP. Devuelve (texto_resultado, captura_jpeg_b64_opcional)."""
    nombre = llamada.nombre
    args = llamada.argumentos

    if nombre in mapa_mcp:
        servidor_id, tool_real = mapa_mcp[nombre]
        res = await mcp_cliente.ejecutar_herramienta(servidor_id, tool_real, args)
        return res.texto, None

    if nombre == "ver_pantalla":
        cap = await asyncio.to_thread(pantalla_windows.capturar_pantalla_jpeg, ancho_cap, calidad_cap)
        info = (
            f"Pantalla capturada ({cap.ancho_real}×{cap.alto_real}). "
            f"Ventana activa: «{cap.ventana_activa or 'Escritorio'}». "
            f"Ventanas visibles: {', '.join(cap.ventanas_abiertas[:8]) or 'ninguna'}."
        )
        return info, cap.jpeg_b64

    if nombre == "clic":
        msg = await asyncio.to_thread(
            pantalla_windows.mover_y_clic,
            float(args.get("x", 500)),
            float(args.get("y", 500)),
            str(args.get("boton", "izquierdo")),
            bool(args.get("doble", False)),
        )
        await asyncio.sleep(0.22)
        cap = await asyncio.to_thread(pantalla_windows.capturar_pantalla_jpeg, ancho_cap, calidad_cap)
        return f"{msg} Ventana activa ahora: «{cap.ventana_activa}».", cap.jpeg_b64

    if nombre == "escribir_texto":
        msg = await asyncio.to_thread(
            pantalla_windows.escribir_unicode,
            str(args.get("texto", "")),
            bool(args.get("presionar_enter", False)),
        )
        await asyncio.sleep(0.12)
        return msg, None

    if nombre == "presionar_teclas":
        msg = await asyncio.to_thread(pantalla_windows.enviar_combinacion, str(args.get("combinacion", "")))
        await asyncio.sleep(0.15)
        return msg, None

    if nombre == "desplazar":
        msg = await asyncio.to_thread(
            pantalla_windows.desplazar_rueda,
            str(args.get("direccion", "abajo")),
            int(args.get("pasos", 4)),
        )
        await asyncio.sleep(0.18)
        cap = await asyncio.to_thread(pantalla_windows.capturar_pantalla_jpeg, ancho_cap, calidad_cap)
        return msg, cap.jpeg_b64

    if nombre == "esperar":
        seg = max(0.3, min(5.0, float(args.get("segundos", 1.0))))
        await asyncio.sleep(seg)
        return f"Espera completada ({seg:.1f} s).", None

    if nombre == "abrir_url":
        prev = await asyncio.to_thread(pantalla_windows.ventana_activa_titulo) if modo_visual else ""
        msg = await asyncio.to_thread(pantalla_windows.abrir_url_sistema, str(args.get("url", "")))
        if modo_visual:
            await _esperar_cambio_ventana(prev, 1.2)
            cap = await asyncio.to_thread(pantalla_windows.capturar_pantalla_jpeg, ancho_cap, calidad_cap)
            return f"{msg} Ventana activa: «{cap.ventana_activa}».", cap.jpeg_b64
        await asyncio.sleep(0.3)
        return msg, None

    if nombre == "abrir_aplicacion":
        prev = await asyncio.to_thread(pantalla_windows.ventana_activa_titulo) if modo_visual else ""
        msg = await asyncio.to_thread(
            pantalla_windows.abrir_aplicacion_sistema,
            str(args.get("nombre_o_ruta", "")),
            str(args.get("argumentos", "")),
        )
        if modo_visual:
            await _esperar_cambio_ventana(prev, 1.8)
            cap = await asyncio.to_thread(pantalla_windows.capturar_pantalla_jpeg, ancho_cap, calidad_cap)
            return f"{msg} Ventana activa ahora: «{cap.ventana_activa}».", cap.jpeg_b64
        await asyncio.sleep(0.35)
        return msg, None

    if nombre == "ejecutar_comando":
        msg = await asyncio.to_thread(pantalla_windows.ejecutar_comando_powershell, str(args.get("comando", "")))
        return msg, None

    if nombre == "peticion_http":
        metodo_raw = str(args.get("metodo", "GET")).upper()
        metodo = metodo_raw if metodo_raw in ("GET", "POST", "PUT", "PATCH", "DELETE") else "GET"
        pet = api_http.PeticionApi(
            url=str(args.get("url", "")),
            metodo=metodo,  # type: ignore[arg-type]
            cuerpo=str(args.get("cuerpo", "")),
            extraer=str(args.get("extraer", "")),
        )
        res = await asyncio.to_thread(api_http.ejecutar_peticion_api, pet)
        return f"HTTP {res.estado} ({'OK' if res.ok else 'Error'}): {(res.extraido or res.texto)[:1500]}", None

    return f"Herramienta desconocida: {nombre}", None


async def ejecutar_agente(
    peticion: PeticionAgente,
    *,
    emitir: Callable[[dict[str, Any]], Awaitable[None]] | None = None,
    pedir_confirmacion: Callable[[str, dict[str, Any]], Awaitable[bool]] | None = None,
    esta_cancelado: Callable[[], bool] | None = None,
) -> RespuestaAgente:
    """Ejecuta el bucle del Agente Multi-Modelo (Skydive + MCP) hasta completar el objetivo o cancelar."""
    reiniciar_parada_global()

    async def _enviar(ev: dict[str, Any]) -> None:
        if emitir is not None:
            await emitir(ev)

    def _debe_detener() -> bool:
        if _cancelado_globalmente():
            return True
        if esta_cancelado is not None and esta_cancelado():
            return True
        if peticion.modo_skydive and pantalla_windows.tecla_escape_presionada():
            return True
        return False

    herramientas: list[dict[str, Any]] = list(HERRAMIENTAS_SISTEMA)
    if peticion.modo_skydive:
        herramientas.extend(HERRAMIENTAS_SKYDIVE)

    mapa_mcp: dict[str, tuple[str, str]] = {}
    if peticion.usar_mcp:
        defs_mcp, mapa_mcp = mcp_cliente.herramientas_activas_para_agente()
        herramientas.extend(defs_mcp)

    sistema = _prompt_sistema(peticion.modo_skydive, len(mapa_mcp))
    pasos_resumen: list[PasoAgenteResumen] = []

    ancho_cap = 512 if peticion.proveedor == "ollama" else 768
    calidad_cap = 56 if peticion.proveedor == "ollama" else 60
    imagen_inicial: str | None = None
    contexto_pantalla = ""
    if peticion.modo_skydive:
        try:
            cap = await asyncio.to_thread(pantalla_windows.capturar_pantalla_jpeg, ancho_cap, calidad_cap)
            imagen_inicial = cap.jpeg_b64
            contexto_pantalla = (
                f"\n[Contexto actual de pantalla: {cap.ancho_real}×{cap.alto_real}, "
                f"ventana activa «{cap.ventana_activa or 'Escritorio'}», "
                f"abiertas: {', '.join(cap.ventanas_abiertas[:6])}]"
            )
            await _enviar(
                {
                    "tipo": "captura",
                    "ventana": cap.ventana_activa,
                    "imagen_b64": cap.jpeg_b64,
                }
            )
        except Exception:  # noqa: BLE001
            imagen_inicial = None

    mensajes: list[MensajeAgente] = [
        MensajeAgente(
            rol="user",
            texto=f"{peticion.objetivo}{contexto_pantalla}",
            imagen_b64=imagen_inicial,
        )
    ]

    for paso_num in range(1, peticion.max_pasos + 1):
        if _debe_detener():
            await _enviar({"tipo": "detenido", "mensaje": "Agente detenido por el usuario (parada de emergencia)."})
            return RespuestaAgente(
                ok=False,
                respuesta="Agente detenido por el usuario.",
                pasos=pasos_resumen,
                detenido=True,
            )

        await _enviar(
            {
                "tipo": "pensando",
                "paso": paso_num,
                "proveedor": peticion.proveedor,
                "modelo": peticion.modelo,
            }
        )

        try:
            resp = await llm_proveedores.llamar_modelo(
                proveedor=peticion.proveedor,
                modelo=peticion.modelo,
                api_key=peticion.api_key,
                sistema=sistema,
                mensajes=mensajes,
                herramientas=herramientas,
                ollama_url=peticion.ollama_url,
            )
        except Exception as exc:  # noqa: BLE001
            msg_err = str(exc)
            await _enviar({"tipo": "error", "mensaje": msg_err})
            return RespuestaAgente(ok=False, respuesta=msg_err, pasos=pasos_resumen)

        if resp.texto:
            await _enviar({"tipo": "pensamiento", "texto": resp.texto})

        mensajes.append(MensajeAgente(rol="assistant", texto=resp.texto, llamadas=resp.llamadas))

        # Si el modelo ya no pide herramientas, hemos llegado a la respuesta final.
        if not resp.llamadas:
            final = resp.texto or "Tarea completada."
            await _enviar({"tipo": "respuesta_final", "texto": final})
            return RespuestaAgente(ok=True, respuesta=final, pasos=pasos_resumen)

        for llamada in resp.llamadas:
            if _debe_detener():
                await _enviar({"tipo": "detenido", "mensaje": "Agente detenido antes de ejecutar la acción."})
                return RespuestaAgente(
                    ok=False,
                    respuesta="Agente detenido por el usuario.",
                    pasos=pasos_resumen,
                    detenido=True,
                )

            es_sensible = llamada.nombre in HERRAMIENTAS_SENSIBLES or llamada.nombre.startswith("mcp__")
            await _enviar(
                {
                    "tipo": "herramienta",
                    "id": llamada.id,
                    "nombre": llamada.nombre,
                    "argumentos": llamada.argumentos,
                }
            )

            aprobada = True
            if peticion.confirmar_acciones and es_sensible and pedir_confirmacion is not None:
                aprobada = await pedir_confirmacion(llamada.nombre, llamada.argumentos)

            if not aprobada:
                resultado_txt = "Acción cancelada por el usuario."
                imagen_res = None
            else:
                try:
                    resultado_txt, imagen_res = await _ejecutar_herramienta_interna(
                        llamada,
                        mapa_mcp,
                        modo_visual=peticion.modo_skydive,
                        ancho_cap=ancho_cap,
                        calidad_cap=calidad_cap,
                    )
                except Exception as exc:  # noqa: BLE001
                    resultado_txt = f"Error ejecutando {llamada.nombre}: {exc}"
                    imagen_res = None

            # Conserva solo la captura más reciente en el historial para no reenviar imágenes viejas en cada turno.
            if imagen_res:
                for previo in mensajes:
                    if previo.imagen_b64 is not None:
                        previo.imagen_b64 = None

            pasos_resumen.append(
                PasoAgenteResumen(
                    tipo="herramienta",
                    herramienta=llamada.nombre,
                    detalle=json.dumps(llamada.argumentos, ensure_ascii=False)[:220],
                    resultado=resultado_txt[:320],
                )
            )
            await _enviar(
                {
                    "tipo": "resultado_herramienta",
                    "id": llamada.id,
                    "nombre": llamada.nombre,
                    "resultado": resultado_txt,
                    "imagen_b64": imagen_res,
                }
            )
            mensajes.append(
                MensajeAgente(
                    rol="tool",
                    texto=resultado_txt,
                    imagen_b64=imagen_res,
                    tool_call_id=llamada.id,
                    tool_name=llamada.nombre,
                )
            )

    aviso_limite = "Se alcanzó el máximo de pasos configurados para esta tarea."
    await _enviar({"tipo": "respuesta_final", "texto": aviso_limite})
    return RespuestaAgente(ok=True, respuesta=aviso_limite, pasos=pasos_resumen)
