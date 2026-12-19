# Persona 3 · Backend Gestos · spec playground-acciones · tareas 3.3, 3.4 y 3.5
"""Pruebas de ejemplo de los ejecutores y del despacho por tipo (requisitos 4.1 a 4.5)."""
from __future__ import annotations

import asyncio
import json
import time

import httpx
import pytest
from pydantic import TypeAdapter

from backend.playground import ejecutores
from backend.playground.dependencias import Tiempos
from backend.playground.ejecutores import texto, url, webhook
from backend.playground.ejecutores.base import ContextoEjecucion, Fallo, Salida
from backend.playground.modelos import (
    Accion,
    AccionPipeline,
    AccionTexto,
    AccionUrl,
    AccionWebhook,
    ResultadoPipeline,
    ResultadoTexto,
    ResultadoUrl,
    ResultadoWebhook,
)
from backend.playground.validacion import MENSAJE_RED_PRIVADA, MENSAJE_URL_NO_PERMITIDA
from backend.tests.playground.conftest import ResolvedorFalso, TransporteHttp


@pytest.fixture
def contexto() -> ContextoEjecucion:
    return ContextoEjecucion(usuario_id="ana", tiempos=Tiempos(webhook_s=0.05, pipeline_s=0.1))


@pytest.mark.parametrize("modo", ["pantalla_grande", "voz"])
def test_texto_devuelve_texto_y_modo(contexto: ContextoEjecucion, modo: str) -> None:
    accion = AccionTexto(tipo="texto", texto="Necesito ayuda, soy sorda", modo=modo)
    salida = asyncio.run(texto.ejecutar(accion, contexto))
    assert salida == ResultadoTexto(tipo="texto", texto="Necesito ayuda, soy sorda", modo=modo)


def test_url_segura_se_devuelve(contexto: ContextoEjecucion) -> None:
    accion = AccionUrl(tipo="url", url="https://ejemplo.com/citas?dia=hoy")
    salida = asyncio.run(url.ejecutar(accion, contexto))
    assert salida == ResultadoUrl(tipo="url", url="https://ejemplo.com/citas?dia=hoy")


@pytest.mark.parametrize(
    "direccion",
    [
        "http://ejemplo.com",
        "javascript:alert(1)",
        "file:///etc/passwd",
        "https://localhost/admin",
        "https://192.168.1.10/",
        "https://[::1]/",
        "https://ana@ejemplo.com/",
    ],
)
def test_url_insegura_falla_sin_excepcion(contexto: ContextoEjecucion, direccion: str) -> None:
    # Se construye sin validar para simular una acción guardada antes de una regla nueva.
    accion = AccionUrl.model_construct(tipo="url", url=direccion)
    salida = asyncio.run(url.ejecutar(accion, contexto))
    assert isinstance(salida, Fallo)
    assert salida.mensaje == MENSAJE_URL_NO_PERMITIDA
    assert salida.detalle_historial == MENSAJE_URL_NO_PERMITIDA


# ───────────── webhook (tarea 3.4) ─────────────

URL_AVISO = "https://avisos.ejemplo.com/hook?token=secreto"


def _webhook(**campos: object) -> AccionWebhook:
    datos: dict[str, object] = {"tipo": "webhook", "url": URL_AVISO}
    datos.update(campos)
    return AccionWebhook.model_validate(datos)


def _ejecutar_webhook(
    accion: AccionWebhook,
    transporte: httpx.AsyncBaseTransport,
    resolvedor: ResolvedorFalso,
    tiempos: Tiempos,
) -> Salida:
    async def correr() -> Salida:
        async with httpx.AsyncClient(transport=transporte, follow_redirects=False) as cliente:
            contexto = ContextoEjecucion(
                usuario_id="ana",
                tiempos=tiempos,
                cliente_http=cliente,
                resolvedor=resolvedor,
                variables={"usuario.nombre": "Ana", "usuario.id": "ana"},
            )
            return await webhook.ejecutar(accion, contexto)

    return asyncio.run(correr())


def _sin_datos_internos(fallo: Fallo) -> None:
    for texto_fallo in (fallo.mensaje, fallo.detalle_historial):
        assert "avisos.ejemplo.com" not in texto_fallo
        assert "secreto" not in texto_fallo


def test_webhook_2xx_es_exitoso(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    transporte_http.manejador = lambda _: httpx.Response(201)
    salida = _ejecutar_webhook(_webhook(), transporte_http.transporte, resolvedor, tiempos_cortos)
    assert salida == ResultadoWebhook(tipo="webhook", ok=True, codigo_http=201)
    assert len(transporte_http.peticiones) == 1
    assert transporte_http.peticiones[0].method == "POST"


def test_webhook_500_falla_con_codigo(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    transporte_http.manejador = lambda _: httpx.Response(500, text="Traceback: error interno")
    salida = _ejecutar_webhook(_webhook(), transporte_http.transporte, resolvedor, tiempos_cortos)
    assert isinstance(salida, Fallo)
    assert salida.mensaje == "El servicio del aviso respondió con un error (código 500)"
    assert "Traceback" not in salida.detalle_historial
    _sin_datos_internos(salida)


def test_webhook_redireccion_no_se_sigue(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    transporte_http.manejador = lambda _: httpx.Response(
        302, headers={"Location": "https://127.0.0.1/interno"}
    )
    salida = _ejecutar_webhook(_webhook(), transporte_http.transporte, resolvedor, tiempos_cortos)
    assert isinstance(salida, Fallo)
    assert salida.mensaje == "El servicio del aviso respondió con un error (código 302)"
    assert len(transporte_http.peticiones) == 1


def test_webhook_conexion_rechazada_falla(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    def rechazar(peticion: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("Connection refused", request=peticion)

    transporte_http.manejador = rechazar
    salida = _ejecutar_webhook(_webhook(), transporte_http.transporte, resolvedor, tiempos_cortos)
    assert isinstance(salida, Fallo)
    assert salida.mensaje == "No pudimos contactar el servicio del aviso"
    _sin_datos_internos(salida)


def test_webhook_lento_se_cancela(resolvedor: ResolvedorFalso) -> None:
    async def lento(_: httpx.Request) -> httpx.Response:
        await asyncio.sleep(0.2)
        return httpx.Response(200)

    inicio = time.monotonic()
    salida = _ejecutar_webhook(
        _webhook(), httpx.MockTransport(lento), resolvedor, Tiempos(webhook_s=0.05)
    )
    assert time.monotonic() - inicio < 0.2
    assert isinstance(salida, Fallo)
    assert salida.mensaje == "La acción tardó demasiado y se canceló"


def test_webhook_post_sustituye_variables_en_el_cuerpo(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    accion = _webhook(
        cuerpo={"mensaje": "{{usuario.nombre}} necesita ayuda", "otro": "{{clave.rara}}"}
    )
    salida = _ejecutar_webhook(accion, transporte_http.transporte, resolvedor, tiempos_cortos)
    assert isinstance(salida, ResultadoWebhook)
    peticion = transporte_http.peticiones[0]
    assert peticion.method == "POST"
    assert json.loads(peticion.content) == {
        "mensaje": "Ana necesita ayuda",
        "otro": "{{clave.rara}}",
    }


def test_webhook_get_envia_parametros(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    accion = _webhook(metodo="GET", cuerpo={"quien": "{{usuario.id}}"})
    salida = _ejecutar_webhook(accion, transporte_http.transporte, resolvedor, tiempos_cortos)
    assert salida == ResultadoWebhook(tipo="webhook", ok=True, codigo_http=200)
    peticion = transporte_http.peticiones[0]
    assert peticion.method == "GET"
    assert peticion.url.params["quien"] == "ana"
    assert peticion.content == b""


def test_webhook_ip_resuelta_privada_no_envia_nada(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    resolvedor.tabla["avisos.ejemplo.com"] = ["93.184.216.34", "10.0.0.7"]
    salida = _ejecutar_webhook(_webhook(), transporte_http.transporte, resolvedor, tiempos_cortos)
    assert isinstance(salida, Fallo)
    assert salida.mensaje == MENSAJE_RED_PRIVADA
    assert transporte_http.peticiones == []


# ───────────── pipeline y despacho (tarea 3.5) ─────────────

PASO_TEXTO = {"tipo": "texto", "texto": "Necesito ayuda, soy sorda", "modo": "pantalla_grande"}
PASO_WEBHOOK = {"tipo": "webhook", "url": URL_AVISO}


def _ejecutar_con(
    accion: object,
    transporte: httpx.AsyncBaseTransport,
    resolvedor: ResolvedorFalso,
    tiempos: Tiempos,
) -> Salida:
    async def correr() -> Salida:
        async with httpx.AsyncClient(transport=transporte, follow_redirects=False) as cliente:
            contexto = ContextoEjecucion(
                usuario_id="ana", tiempos=tiempos, cliente_http=cliente, resolvedor=resolvedor
            )
            return await ejecutores.ejecutar(accion, contexto)

    return asyncio.run(correr())


@pytest.mark.parametrize(
    ("datos", "esperado"),
    [
        (PASO_TEXTO, ResultadoTexto(tipo="texto", texto="Necesito ayuda, soy sorda", modo="pantalla_grande")),
        ({"tipo": "url", "url": "https://ejemplo.com/"}, ResultadoUrl(tipo="url", url="https://ejemplo.com/")),
        (PASO_WEBHOOK, ResultadoWebhook(tipo="webhook", ok=True, codigo_http=200)),
        (
            {"tipo": "pipeline", "pasos": [PASO_TEXTO]},
            ResultadoPipeline(
                tipo="pipeline",
                pasos=[ResultadoTexto(tipo="texto", texto="Necesito ayuda, soy sorda", modo="pantalla_grande")],
            ),
        ),
    ],
)
def test_despacho_por_tipo(
    transporte_http: TransporteHttp,
    resolvedor: ResolvedorFalso,
    tiempos_cortos: Tiempos,
    datos: dict[str, object],
    esperado: Salida,
) -> None:
    accion = TypeAdapter(Accion).validate_python(datos)
    salida = _ejecutar_con(accion, transporte_http.transporte, resolvedor, tiempos_cortos)
    assert salida == esperado


def test_despacho_tipo_desconocido_falla_sin_ejecutar(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    accion = AccionTexto.model_construct(tipo="comando", texto="rm", modo="voz")
    salida = _ejecutar_con(accion, transporte_http.transporte, resolvedor, tiempos_cortos)
    assert salida == Fallo(mensaje=ejecutores.MENSAJE_ACCION_NO_PERMITIDA)
    assert transporte_http.peticiones == []


def test_pipeline_exitoso_devuelve_todos_los_pasos(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    accion = AccionPipeline.model_validate({"tipo": "pipeline", "pasos": [PASO_TEXTO, PASO_WEBHOOK]})
    salida = _ejecutar_con(accion, transporte_http.transporte, resolvedor, tiempos_cortos)
    assert isinstance(salida, ResultadoPipeline)
    assert [paso.tipo for paso in salida.pasos] == ["texto", "webhook"]
    assert len(transporte_http.peticiones) == 1


def test_pipeline_se_detiene_en_el_paso_que_falla(
    transporte_http: TransporteHttp, resolvedor: ResolvedorFalso, tiempos_cortos: Tiempos
) -> None:
    respuestas = iter([httpx.Response(200), httpx.Response(500), httpx.Response(200)])
    transporte_http.manejador = lambda _: next(respuestas)
    accion = AccionPipeline.model_validate(
        {"tipo": "pipeline", "pasos": [PASO_WEBHOOK, PASO_WEBHOOK, PASO_WEBHOOK]}
    )
    salida = _ejecutar_con(accion, transporte_http.transporte, resolvedor, tiempos_cortos)
    assert isinstance(salida, Fallo)
    assert salida.mensaje == "El servicio del aviso respondió con un error (código 500)"
    assert "paso 2" in salida.detalle_historial
    assert len(transporte_http.peticiones) == 2


def test_pipeline_lento_se_cancela_con_tiempo_agotado(resolvedor: ResolvedorFalso) -> None:
    peticiones: list[httpx.Request] = []

    async def lento(peticion: httpx.Request) -> httpx.Response:
        peticiones.append(peticion)
        await asyncio.sleep(0.2)
        return httpx.Response(200)

    accion = AccionPipeline.model_validate({"tipo": "pipeline", "pasos": [PASO_WEBHOOK, PASO_TEXTO]})
    inicio = time.monotonic()
    salida = _ejecutar_con(
        accion, httpx.MockTransport(lento), resolvedor, Tiempos(webhook_s=1.0, pipeline_s=0.1)
    )
    assert time.monotonic() - inicio < 0.2
    assert salida == Fallo(mensaje="La acción tardó demasiado y se canceló", detalle="tiempo_agotado")
    assert len(peticiones) == 1
