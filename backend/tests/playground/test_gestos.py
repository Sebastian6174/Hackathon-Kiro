# Persona 3 · Backend Gestos · spec playground-acciones · tarea 6.1
"""Pruebas de ejemplo de registrar, listar y reconocer gestos (sin Qdrant real ni modelo)."""
from __future__ import annotations

import sqlite3
from collections.abc import Iterator

import pytest

from backend.core import qdrant
from backend.core.errors import ErrorApi
from backend.core.qdrant import COLECCION_GESTOS, COLECCION_SENAS
from backend.core.schemas import Cuadro, Secuencia
from backend.playground import gestos
from backend.playground.almacen import Almacen
from backend.playground.dependencias import FuncionEmbed, Reloj, SecuenciaInvalida
from backend.playground.modelos import GestoNuevo
from backend.playground.vectores import RepositorioEnMemoria, RepositorioQdrant

from .conftest import VERSION_PRUEBA

USUARIO = "ana"


def _secuencia(semilla: int) -> Secuencia:
    cuadro = Cuadro(t_ms=semilla, pose=None, mano_izquierda=None, mano_derecha=None)
    return Secuencia(cuadros=[cuadro])


def _nuevo(nombre: str, n: int = 5, base: int = 0) -> GestoNuevo:
    return GestoNuevo(nombre=nombre, grabaciones=[_secuencia(base + i) for i in range(n)])


@pytest.fixture
def almacen() -> Iterator[Almacen]:
    a = Almacen(sqlite3.connect(":memory:", check_same_thread=False))
    yield a
    a.cerrar()


def _registrar(
    almacen: Almacen,
    repo: RepositorioEnMemoria,
    embed: FuncionEmbed,
    reloj: Reloj,
    nuevo: GestoNuevo,
    usuario: str = USUARIO,
):
    return gestos.registrar(almacen, repo, embed, VERSION_PRUEBA, usuario, nuevo, reloj)


# ───────────── registrar ─────────────
def test_registrar_guarda_un_vector_por_grabacion_con_payload_exacto(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    gesto = _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Saludo"))

    assert gesto.nombre == "Saludo"
    assert gesto.accion is None
    payloads = [p for _, p in repositorio._puntos.values()]
    assert len(payloads) == 5
    esperado = {"usuario_id": USUARIO, "gesto_id": str(gesto.id), "version_codificador": VERSION_PRUEBA}
    assert all(p == esperado for p in payloads)


def test_registrar_con_menos_de_5_grabaciones_responde_422(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    with pytest.raises(ErrorApi) as error:
        _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Corto", n=4))

    assert (error.value.codigo, error.value.estado_http) == ("grabaciones_insuficientes", 422)
    assert error.value.mensaje == "Graba el gesto al menos 5 veces"
    assert almacen.listar_gestos(USUARIO) == []


def test_registrar_secuencia_invalida_responde_secuencia_corta_sin_escribir(
    almacen: Almacen, repositorio: RepositorioEnMemoria, reloj: Reloj
) -> None:
    def embed_sin_pose(_: Secuencia) -> list[float]:
        raise SecuenciaInvalida("sin pose")

    with pytest.raises(ErrorApi) as error:
        _registrar(almacen, repositorio, embed_sin_pose, reloj, _nuevo("Nada"))

    assert (error.value.codigo, error.value.estado_http) == ("secuencia_corta", 422)
    assert error.value.mensaje == "El gesto es muy corto o no se ve el cuerpo"
    assert almacen.listar_gestos(USUARIO) == []
    assert repositorio._puntos == {}


def test_registrar_nombre_duplicado_responde_409(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Ayuda"))

    with pytest.raises(ErrorApi) as error:
        _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("  ayuda ", base=10))

    assert (error.value.codigo, error.value.estado_http) == ("gesto_duplicado", 409)
    assert error.value.mensaje == "Ya tienes un gesto con ese nombre"
    assert len(repositorio._puntos) == 5


class RepositorioCaido(RepositorioEnMemoria):
    """Guarda 2 vectores y después falla como `core.qdrant` (503)."""

    def __init__(self) -> None:
        super().__init__()
        self.borrados: list[str] = []

    def guardar(self, vector: list[float], usuario_id: str, gesto_id: str, version: str) -> str:
        if len(self._puntos) >= 2:
            raise ErrorApi("almacen_no_disponible", "El almacén no está disponible", 503)
        return super().guardar(vector, usuario_id, gesto_id, version)

    def borrar_gesto(self, gesto_id: str) -> None:
        self.borrados.append(gesto_id)
        super().borrar_gesto(gesto_id)


def test_registrar_con_qdrant_caido_hace_rollback_y_borra_vectores(
    almacen: Almacen, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    repo = RepositorioCaido()

    with pytest.raises(ErrorApi) as error:
        _registrar(almacen, repo, embed_falso, reloj, _nuevo("Ayuda"))

    assert (error.value.codigo, error.value.estado_http) == ("almacen_no_disponible", 503)
    assert almacen.listar_gestos(USUARIO) == []
    assert len(repo.borrados) == 1
    assert repo._puntos == {}


def test_repositorio_qdrant_solo_escribe_en_gestos_personales(
    almacen: Almacen, embed_falso: FuncionEmbed, reloj: Reloj, monkeypatch: pytest.MonkeyPatch
) -> None:
    colecciones: list[str] = []

    def guardar_varios_falso(coleccion: str, puntos: list[object]) -> list[str]:
        colecciones.extend([coleccion] * len(puntos))
        return ["punto"] * len(puntos)

    monkeypatch.setattr(qdrant, "guardar_varios", guardar_varios_falso)
    gestos.registrar(
        almacen, RepositorioQdrant(), embed_falso, VERSION_PRUEBA, USUARIO, _nuevo("Hola"), reloj
    )

    assert colecciones == [COLECCION_GESTOS] * 5
    assert COLECCION_SENAS not in colecciones


# ───────────── listar ─────────────
def test_listar_devuelve_solo_los_del_usuario_mas_reciente_primero_con_accion(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    primero = _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Uno"))
    segundo = _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Dos", base=10))
    _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Ajeno", base=20), usuario="beto")
    definicion = {"tipo": "texto", "texto": "Hola", "modo": "pantalla_grande"}
    almacen.guardar_accion(USUARIO, str(primero.id), definicion, "2025-01-01T00:00:00+00:00")

    lista = gestos.listar(almacen, USUARIO)

    assert [g.id for g in lista] == [segundo.id, primero.id]
    assert lista[0].accion is None
    assert lista[1].accion is not None
    assert lista[1].accion.accion.model_dump(exclude_none=True) == definicion


# ───────────── reconocer ─────────────
def test_reconocer_coincidencia_devuelve_gesto_y_accion_null(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    gesto = _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Ayuda"))

    resultado = gestos.reconocer(
        almacen, repositorio, embed_falso, VERSION_PRUEBA, USUARIO, _secuencia(2)
    )

    assert resultado.estado == "coincidencia"
    assert resultado.umbral == pytest.approx(0.85)
    assert resultado.gesto is not None
    assert resultado.gesto.id == gesto.id
    assert resultado.gesto.nombre == "Ayuda"
    assert resultado.gesto.confianza == pytest.approx(1.0)
    assert resultado.accion is None


def test_reconocer_sin_coincidencia_no_trae_gesto_ni_accion(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Ayuda"))

    resultado = gestos.reconocer(
        almacen, repositorio, embed_falso, VERSION_PRUEBA, USUARIO, _secuencia(999)
    )

    assert resultado.model_dump(exclude_none=True) == {"estado": "sin_coincidencia", "umbral": 0.85}
    assert almacen.listar_historial(USUARIO) == []


def test_reconocer_no_ve_gestos_de_otro_usuario(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Ayuda"), usuario="beto")

    resultado = gestos.reconocer(
        almacen, repositorio, embed_falso, VERSION_PRUEBA, USUARIO, _secuencia(0)
    )

    assert resultado.estado == "sin_coincidencia"


def test_reconocer_descarta_vectores_sin_gesto_en_sqlite(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed
) -> None:
    repositorio.guardar(embed_falso(_secuencia(0)), USUARIO, "gesto-huerfano", VERSION_PRUEBA)

    resultado = gestos.reconocer(
        almacen, repositorio, embed_falso, VERSION_PRUEBA, USUARIO, _secuencia(0)
    )

    assert resultado.estado == "sin_coincidencia"


def test_reconocer_secuencia_invalida_responde_secuencia_corta(
    almacen: Almacen, repositorio: RepositorioEnMemoria
) -> None:
    def embed_sin_pose(_: Secuencia) -> list[float]:
        raise SecuenciaInvalida("sin pose")

    with pytest.raises(ErrorApi) as error:
        gestos.reconocer(almacen, repositorio, embed_sin_pose, VERSION_PRUEBA, USUARIO, _secuencia(0))

    assert (error.value.codigo, error.value.estado_http) == ("secuencia_corta", 422)


def test_obtener_referencia_y_eliminar_gesto(
    almacen: Almacen, repositorio: RepositorioEnMemoria, embed_falso: FuncionEmbed, reloj: Reloj
) -> None:
    creado = _registrar(almacen, repositorio, embed_falso, reloj, _nuevo("Saludo"))
    ref = gestos.obtener_referencia(almacen, USUARIO, str(creado.id))
    assert len(ref.cuadros) >= 1

    with pytest.raises(ErrorApi) as ajeno:
        gestos.obtener_referencia(almacen, "beto", str(creado.id))
    assert ajeno.value.estado_http == 404

    gestos.eliminar(almacen, repositorio, USUARIO, str(creado.id))
    assert almacen.listar_gestos(USUARIO) == []
    assert repositorio._puntos == {}

    with pytest.raises(ErrorApi) as ya_borrado:
        gestos.eliminar(almacen, repositorio, USUARIO, str(creado.id))
    assert ya_borrado.value.estado_http == 404
