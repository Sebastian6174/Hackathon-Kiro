# Persona 3 · Backend Gestos · spec playground-acciones · tarea 8.1
"""Pruebas de ejemplo de la carga de demo "AYUDA" (requisito 7.1)."""
from __future__ import annotations

import json
import sqlite3
from collections.abc import Iterator
from pathlib import Path

import pytest

from backend.core.config import Configuracion
from backend.core.schemas import Cuadro, Secuencia
from backend.playground import demo_ayuda, gestos
from backend.playground.almacen import Almacen
from backend.playground.demo_ayuda import ErrorDemo, cargar_demo_ayuda, leer_grabaciones
from backend.playground.dependencias import FuncionEmbed, Reloj
from backend.playground.modelos import AccionPipeline, AccionTexto, AccionWebhook
from backend.playground.vectores import RepositorioEnMemoria

from .conftest import VERSION_PRUEBA

USUARIO = "demo"
URL = "https://ejemplo.com/avisos"


def _grabaciones(n: int = 5) -> list[Secuencia]:
    return [
        Secuencia(cuadros=[Cuadro(t_ms=i, pose=None, mano_izquierda=None, mano_derecha=None)])
        for i in range(n)
    ]


@pytest.fixture
def almacen() -> Iterator[Almacen]:
    a = Almacen(sqlite3.connect(":memory:", check_same_thread=False))
    yield a
    a.cerrar()


def _cargar(almacen: Almacen, repo: RepositorioEnMemoria, embed: FuncionEmbed, reloj: Reloj, url: str = URL):
    return cargar_demo_ayuda(
        almacen, repo, embed, VERSION_PRUEBA, USUARIO, _grabaciones(), url, reloj=reloj
    )


def test_crea_gesto_ayuda_con_pipeline_texto_y_webhook(almacen, repositorio, embed_falso, reloj) -> None:
    gesto = _cargar(almacen, repositorio, embed_falso, reloj)

    assert gesto.nombre == "AYUDA"
    assert gesto.accion is not None
    pipeline = gesto.accion.accion
    assert isinstance(pipeline, AccionPipeline)
    texto, webhook = pipeline.pasos
    assert isinstance(texto, AccionTexto)
    assert (texto.texto, texto.modo) == ("Necesito ayuda, soy sorda", "pantalla_grande")
    assert isinstance(webhook, AccionWebhook)
    assert (webhook.url, webhook.metodo) == (URL, "POST")
    assert webhook.cuerpo == {"mensaje": "{{usuario.nombre}} necesita ayuda"}
    assert len(repositorio.buscar(embed_falso(_grabaciones()[0]), USUARIO, VERSION_PRUEBA, 50)) == 5


def test_es_idempotente(almacen, repositorio, embed_falso, reloj) -> None:
    primero = _cargar(almacen, repositorio, embed_falso, reloj)
    segundo = _cargar(almacen, repositorio, embed_falso, reloj)

    assert segundo.id == primero.id
    assert segundo.accion is not None and primero.accion is not None
    assert segundo.accion.id == primero.accion.id
    assert [g.id for g in gestos.listar(almacen, USUARIO)] == [primero.id]
    assert len(repositorio.buscar(embed_falso(_grabaciones()[0]), USUARIO, VERSION_PRUEBA, 50)) == 5


def test_reutiliza_gesto_y_actualiza_url(almacen, repositorio, embed_falso, reloj) -> None:
    primero = _cargar(almacen, repositorio, embed_falso, reloj)
    otro = _cargar(almacen, repositorio, embed_falso, reloj, url="https://otro.ejemplo.com/aviso")

    assert otro.id == primero.id
    assert otro.accion is not None
    assert otro.accion.accion.pasos[1].url == "https://otro.ejemplo.com/aviso"
    assert len(repositorio.buscar(embed_falso(_grabaciones()[0]), USUARIO, VERSION_PRUEBA, 50)) == 5


@pytest.mark.parametrize("url", ["", "   "])
def test_error_claro_sin_webhook_demo_url(almacen, repositorio, embed_falso, reloj, url) -> None:
    with pytest.raises(ErrorDemo, match="Falta WEBHOOK_DEMO_URL"):
        _cargar(almacen, repositorio, embed_falso, reloj, url=url)
    assert almacen.listar_gestos(USUARIO) == []


def test_leer_grabaciones_acepta_lista_y_objeto(tmp_path: Path) -> None:
    crudas = [g.model_dump(mode="json") for g in _grabaciones()]
    lista = tmp_path / "lista.json"
    lista.write_text(json.dumps(crudas), encoding="utf-8")
    objeto = tmp_path / "objeto.json"
    objeto.write_text(json.dumps({"grabaciones": crudas}), encoding="utf-8")

    assert leer_grabaciones(lista) == _grabaciones()
    assert leer_grabaciones(objeto) == _grabaciones()


def test_leer_grabaciones_sin_archivo_da_error_claro(tmp_path: Path) -> None:
    with pytest.raises(ErrorDemo, match="No encontramos el archivo"):
        leer_grabaciones(tmp_path / "no_existe.json")


def test_cli_sin_webhook_demo_url_sale_con_error(monkeypatch, capsys) -> None:
    monkeypatch.setattr(demo_ayuda, "obtener_config", lambda: Configuracion(webhook_demo_url=""))
    assert demo_ayuda.main(["--usuario", "demo"]) == 1
    assert "Falta WEBHOOK_DEMO_URL" in capsys.readouterr().err
