# Persona 3 · Backend Gestos · spec playground-acciones · tarea 5.3
"""Pruebas de ejemplo de `acciones.asociar` y `acciones.ejecutar` (requisitos 3.1, 5.1, 5.2 y 6.1)."""
from __future__ import annotations

import asyncio
import json
import uuid
from collections.abc import Iterator
from typing import Any

import httpx
import pytest

from backend.core.errors import ErrorApi
from backend.playground import acciones
from backend.playground.almacen import Almacen, abrir_conexion
from backend.playground.dependencias import Reloj, Tiempos
from backend.playground.modelos import PeticionEjecucion, ResultadoEjecucion

from .conftest import ResolvedorFalso, TransporteHttp

USUARIO = "ana"
TEXTO = {"tipo": "texto", "texto": "Necesito ayuda, soy sorda", "modo": "pantalla_grande"}
WEBHOOK = {
    "tipo": "webhook",
    "url": "https://ejemplo.com/avisos",
    "metodo": "POST",
    "cuerpo": {"mensaje": "{{usuario.nombre}} necesita ayuda en {{gesto.nombre}}"},
}


@pytest.fixture
def almacen() -> Iterator[Almacen]:
    a = Almacen(abrir_conexion(":memory:"))
    yield a
    a.cerrar()


def _gesto(almacen: Almacen, usuario: str = USUARIO, nombre: str = "AYUDA") -> str:
    return almacen.crear_gesto(usuario, nombre, "2025-01-01T00:00:00+00:00")["id"]


def _ejecutar(
    almacen: Almacen,
    accion_id: str,
    peticion: PeticionEjecucion | None,
    transporte: TransporteHttp,
    resolvedor: ResolvedorFalso,
    reloj: Reloj,
    tiempos: Tiempos,
    usuario: str = USUARIO,
) -> ResultadoEjecucion:
    async def correr() -> ResultadoEjecucion:
        async with httpx.AsyncClient(transport=transporte.transporte) as cliente:
            return await acciones.ejecutar(
                almacen, usuario, accion_id, peticion,
                cliente_http=cliente, resolvedor=resolvedor, reloj=reloj, tiempos=tiempos,
            )

    return asyncio.run(correr())


@pytest.fixture
def correr(
    almacen: Almacen,
    transporte_http: TransporteHttp,
    resolvedor: ResolvedorFalso,
    reloj: Reloj,
    tiempos_cortos: Tiempos,
) -> Any:
    def _correr(accion_id: str, peticion: PeticionEjecucion | None = None, usuario: str = USUARIO):
        return _ejecutar(
            almacen, accion_id, peticion, transporte_http, resolvedor, reloj, tiempos_cortos, usuario
        )

    return _correr


def _asociar(almacen: Almacen, reloj: Reloj, datos: dict[str, Any]) -> tuple[str, str]:
    gesto_id = _gesto(almacen)
    gesto = acciones.asociar(almacen, USUARIO, gesto_id, datos, reloj)
    assert gesto.accion is not None
    return gesto_id, str(gesto.accion.id)


# ───────────── asociar ─────────────
def test_asociar_devuelve_gesto_con_accion(almacen: Almacen, reloj: Reloj) -> None:
    gesto_id = _gesto(almacen)
    gesto = acciones.asociar(almacen, USUARIO, gesto_id, TEXTO, reloj)
    assert str(gesto.id) == gesto_id
    assert gesto.accion is not None
    assert gesto.accion.accion.model_dump() == TEXTO
    assert gesto.accion.confirmada is False


def test_asociar_gesto_inexistente_o_ajeno_da_404(almacen: Almacen, reloj: Reloj) -> None:
    ajeno = _gesto(almacen, usuario="beto")
    for gesto_id in (str(uuid.uuid4()), ajeno):
        with pytest.raises(ErrorApi) as exc:
            acciones.asociar(almacen, USUARIO, gesto_id, TEXTO, reloj)
        assert exc.value.codigo == "gesto_no_encontrado"
        assert exc.value.estado_http == 404
        assert exc.value.mensaje == "No encontramos ese gesto"


def test_asociar_valida_lista_blanca(almacen: Almacen, reloj: Reloj) -> None:
    gesto_id = _gesto(almacen)
    with pytest.raises(ErrorApi) as exc:
        acciones.asociar(almacen, USUARIO, gesto_id, {"tipo": "comando"}, reloj)
    assert exc.value.codigo == "accion_no_permitida"


# ───────────── ejecutar ─────────────
def test_ejecutar_texto_registra_ejecutada(almacen: Almacen, reloj: Reloj, correr: Any) -> None:
    gesto_id, accion_id = _asociar(almacen, reloj, TEXTO)
    r = correr(accion_id)
    assert r.estado == "ejecutada"
    assert r.mensaje == "Listo"
    assert r.resultado is not None and r.resultado.model_dump() == TEXTO
    filas = almacen.listar_historial(USUARIO)
    assert len(filas) == 1
    assert filas[0]["id"] == str(r.historial_id)
    assert filas[0]["estado"] == "ejecutada"
    assert filas[0]["gesto_id"] == gesto_id
    assert filas[0]["gesto_nombre"] == "AYUDA"


def test_webhook_sin_confirmar_pide_confirmacion(
    almacen: Almacen, reloj: Reloj, correr: Any, transporte_http: TransporteHttp
) -> None:
    _, accion_id = _asociar(almacen, reloj, WEBHOOK)
    r = correr(accion_id, PeticionEjecucion())
    assert r.estado == "requiere_confirmacion"
    assert r.mensaje == "Confirma antes de enviar el aviso"
    assert r.historial_id is None and r.resultado is None
    assert transporte_http.peticiones == []
    assert almacen.listar_historial(USUARIO) == []


def test_webhook_confirmado_ejecuta_y_guarda_confirmada(
    almacen: Almacen, reloj: Reloj, correr: Any, transporte_http: TransporteHttp
) -> None:
    _, accion_id = _asociar(almacen, reloj, WEBHOOK)
    r = correr(accion_id, PeticionEjecucion(confirmado=True, gesto_id=uuid.uuid4()))
    assert r.estado == "ejecutada"
    assert len(transporte_http.peticiones) == 1
    assert json.loads(transporte_http.peticiones[0].content) == {
        "mensaje": "ana necesita ayuda en AYUDA"
    }
    assert almacen.obtener_accion(USUARIO, accion_id)["confirmada"] is True
    # El gesto del historial sale de la acción guardada, no de la petición.
    fila = almacen.listar_historial(USUARIO)[0]
    assert fila["gesto_nombre"] == "AYUDA"
    assert "https://" not in fila["detalle"]
    # La segunda vez ya no pregunta.
    assert correr(accion_id).estado == "ejecutada"


def test_cancelado_registra_y_no_llama_al_transporte(
    almacen: Almacen, reloj: Reloj, correr: Any, transporte_http: TransporteHttp
) -> None:
    _, accion_id = _asociar(almacen, reloj, WEBHOOK)
    r = correr(accion_id, PeticionEjecucion(cancelado=True, confirmado=True))
    assert r.estado == "cancelada"
    assert r.mensaje == "Acción cancelada"
    assert r.resultado is None and r.historial_id is not None
    assert transporte_http.peticiones == []
    assert almacen.obtener_accion(USUARIO, accion_id)["confirmada"] is False
    assert [f["estado"] for f in almacen.listar_historial(USUARIO)] == ["cancelada"]


def test_webhook_con_error_registra_fallida(
    almacen: Almacen, reloj: Reloj, correr: Any, transporte_http: TransporteHttp
) -> None:
    transporte_http.manejador = lambda _: httpx.Response(500)
    _, accion_id = _asociar(almacen, reloj, WEBHOOK)
    r = correr(accion_id, PeticionEjecucion(confirmado=True))
    assert r.estado == "fallida"
    assert r.resultado is None
    assert "500" in r.mensaje
    fila = almacen.listar_historial(USUARIO)[0]
    assert fila["estado"] == "fallida"
    assert fila["detalle"] == r.mensaje
    assert fila["id"] == str(r.historial_id)


def test_ejecutar_accion_inexistente_o_ajena_da_404(
    almacen: Almacen, reloj: Reloj, correr: Any
) -> None:
    _, accion_id = _asociar(almacen, reloj, TEXTO)
    for usuario, ident in (("ana", str(uuid.uuid4())), ("beto", accion_id)):
        with pytest.raises(ErrorApi) as exc:
            correr(ident, usuario=usuario)
        assert exc.value.codigo == "accion_no_encontrada"
        assert exc.value.estado_http == 404
        assert exc.value.mensaje == "No encontramos esa acción"
