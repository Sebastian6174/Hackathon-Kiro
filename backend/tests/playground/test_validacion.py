# Persona 3 · Backend Gestos · spec playground-acciones · tarea 2.1
# Pruebas de ejemplo de validar_accion y validar_url (requisitos 3.1, 3.2 y 3.3).
from __future__ import annotations

import asyncio

import pytest

from backend.core.errors import ErrorApi
from backend.playground.modelos import AccionPipeline, AccionTexto, AccionWebhook
from backend.playground.validacion import validar_accion, validar_url

TEXTO = {"tipo": "texto", "texto": "Necesito ayuda, soy sorda", "modo": "pantalla_grande"}
WEBHOOK = {"tipo": "webhook", "url": "https://ejemplo.com/avisos", "metodo": "POST",
           "cuerpo": {"mensaje": "{{usuario.nombre}} necesita ayuda"}}


def _codigo(datos: object) -> str:
    with pytest.raises(ErrorApi) as info:
        validar_accion(datos)  # type: ignore[arg-type]
    assert info.value.estado_http == 422
    return info.value.codigo


def test_acepta_texto_y_pipeline_del_contrato() -> None:
    assert isinstance(validar_accion(TEXTO), AccionTexto)
    pipeline = validar_accion({"tipo": "pipeline", "pasos": [TEXTO, WEBHOOK]})
    assert isinstance(pipeline, AccionPipeline)
    assert isinstance(pipeline.pasos[1], AccionWebhook)


@pytest.mark.parametrize("datos", [{}, {"tipo": "shell", "cmd": "ls"}, {"tipo": None}, {"tipo": ["texto"]}])
def test_tipo_fuera_de_lista_blanca(datos: dict) -> None:
    assert _codigo(datos) == "accion_no_permitida"


@pytest.mark.parametrize(
    "pasos",
    [[], [TEXTO] * 6, [TEXTO, {"tipo": "pipeline", "pasos": [TEXTO]}]],
)
def test_pipeline_invalido(pasos: list) -> None:
    assert _codigo({"tipo": "pipeline", "pasos": pasos}) == "pipeline_invalido"


def test_orden_lista_blanca_antes_que_pipeline_y_url() -> None:
    assert _codigo({"tipo": "otro", "url": "http://localhost"}) == "accion_no_permitida"
    malo = {"tipo": "url", "url": "http://localhost"}
    assert _codigo({"tipo": "pipeline", "pasos": [malo] * 6}) == "pipeline_invalido"


@pytest.mark.parametrize(
    "url",
    [
        "http://ejemplo.com",
        "file:///etc/passwd",
        "javascript:alert(1)",
        "https://",
        "https://localhost/x",
        "https://api.localhost",
        "https://impresora.local",
        "https://127.0.0.1",
        "https://10.0.0.5",
        "https://192.168.1.1",
        "https://169.254.169.254/latest",
        "https://0.0.0.0",
        "https://[::1]",
        "https://[::ffff:127.0.0.1]",
        "https://224.0.0.1",
        "https://2130706433",
        "https://usuario:clave@ejemplo.com",
    ],
)
def test_url_no_permitida_en_accion_y_en_pasos(url: str) -> None:
    assert _codigo({"tipo": "url", "url": url}) == "url_no_permitida"
    paso = {"tipo": "webhook", "url": url}
    assert _codigo({"tipo": "pipeline", "pasos": [TEXTO, paso]}) == "url_no_permitida"


def test_otro_error_es_peticion_invalida() -> None:
    assert _codigo({"tipo": "texto", "texto": "", "modo": "voz"}) == "peticion_invalida"
    assert _codigo({**TEXTO, "extra": 1}) == "peticion_invalida"
    assert _codigo(["no", "es", "objeto"]) == "peticion_invalida"


def test_validar_url_acepta_publica_sin_resolvedor() -> None:
    asyncio.run(validar_url("https://ejemplo.com/avisos"))
    asyncio.run(validar_url("https://8.8.8.8/x"))


def test_validar_url_rechaza_ip_resuelta_privada(resolvedor) -> None:  # type: ignore[no-untyped-def]
    resolvedor.tabla["interno.ejemplo.com"] = ["93.184.216.34", "10.1.2.3"]
    with pytest.raises(ErrorApi) as info:
        asyncio.run(validar_url("https://interno.ejemplo.com/hook", resolvedor))
    assert info.value.codigo == "url_no_permitida"
    assert info.value.mensaje == "La dirección apunta a una red privada"


def test_validar_url_acepta_ip_resuelta_publica(resolvedor) -> None:  # type: ignore[no-untyped-def]
    asyncio.run(validar_url("https://ejemplo.com/hook", resolvedor))
