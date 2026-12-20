# Persona 3 · Backend Gestos · spec playground-acciones · tarea 6.1
"""Registrar, listar y reconocer gestos personales (requisitos 1.1 a 1.4 y 2.1 a 2.3).

Los gestos viven en SQLite (`almacen`) y sus vectores en `gestos_personales` (`vectores`); el
repositorio de vectores no recibe la colección como parámetro, así que nunca se escribe en
`senas_lsc`. Reconocer solo informa el gesto y su acción: nunca ejecuta nada.
"""
from __future__ import annotations

import logging
from datetime import UTC

from backend.core.config import obtener_config
from backend.core.errors import ErrorApi
from backend.core.schemas import Secuencia
from backend.playground import crudos
from backend.playground.almacen import Almacen, NombreDuplicado
from backend.playground.dependencias import FuncionEmbed, Reloj, SecuenciaInvalida
from backend.playground.modelos import (
    Gesto,
    GestoCoincidente,
    GestoNuevo,
    ResultadoGesto,
)
from backend.playground.vectores import RepositorioVectores

log = logging.getLogger(__name__)

MINIMO_GRABACIONES = 5
LIMITE_BUSQUEDA = 10


def _error_secuencia_corta() -> ErrorApi:
    return ErrorApi("secuencia_corta", "El gesto es muy corto o no se ve el cuerpo", 422)


def _embeber(embed: FuncionEmbed, secuencia: Secuencia) -> list[float]:
    try:
        return embed(secuencia)
    except SecuenciaInvalida as exc:
        raise _error_secuencia_corta() from exc


def registrar(
    almacen: Almacen,
    vectores: RepositorioVectores,
    embed: FuncionEmbed,
    version: str,
    usuario_id: str,
    nuevo: GestoNuevo,
    reloj: Reloj,
) -> Gesto:
    """Crea el gesto y guarda un vector por grabación. Si Qdrant falla, no queda nada a medias."""
    if len(nuevo.grabaciones) < MINIMO_GRABACIONES:
        raise ErrorApi("grabaciones_insuficientes", "Graba el gesto al menos 5 veces", 422)

    # Todos los vectores se calculan antes de escribir nada.
    lista_vectores = [_embeber(embed, g) for g in nuevo.grabaciones]

    creado = reloj().astimezone(UTC).isoformat(timespec="microseconds")
    try:
        fila = almacen.crear_gesto(usuario_id, nuevo.nombre.strip(), creado, commit=False)
    except NombreDuplicado as exc:
        raise ErrorApi("gesto_duplicado", "Ya tienes un gesto con ese nombre", 409) from exc

    gesto_id = str(fila["id"])
    try:
        guardar_lote = getattr(vectores, "guardar_varios", None)
        if callable(guardar_lote):
            guardar_lote(lista_vectores, usuario_id, gesto_id, version)
        else:
            for vector in lista_vectores:
                vectores.guardar(vector, usuario_id, gesto_id, version)
    except Exception:
        almacen.rollback()
        try:
            vectores.borrar_gesto(gesto_id)
        except ErrorApi:  # la compensación no debe tapar el error original
            log.warning("No se pudieron borrar los vectores del gesto %s", gesto_id)
        raise

    almacen.commit()
    try:
        crudos.guardar_referencia(gesto_id, nuevo.grabaciones[0])
    except Exception:  # noqa: BLE001 - la referencia visual no debe bloquear el registro
        log.warning("No se pudo guardar la referencia visual del gesto %s", gesto_id)
    return Gesto.model_validate(fila)


def eliminar(
    almacen: Almacen,
    vectores: RepositorioVectores,
    usuario_id: str,
    gesto_id: str,
) -> None:
    """Elimina un gesto del usuario junto con su acción, sus vectores y su referencia visual."""
    if almacen.obtener_gesto(usuario_id, gesto_id) is None:
        raise ErrorApi("gesto_no_encontrado", "No encontramos ese gesto", 404)
    vectores.borrar_gesto(gesto_id)
    almacen.borrar_gesto(usuario_id, gesto_id)
    try:
        crudos.borrar_referencia(gesto_id)
    except Exception:  # noqa: BLE001
        log.warning("No se pudo borrar la referencia visual del gesto %s", gesto_id)


def obtener_referencia(almacen: Almacen, usuario_id: str, gesto_id: str) -> Secuencia:
    """Devuelve la secuencia de puntos clave de referencia de un gesto del usuario."""
    if almacen.obtener_gesto(usuario_id, gesto_id) is None:
        raise ErrorApi("gesto_no_encontrado", "No encontramos ese gesto", 404)
    secuencia = crudos.leer_referencia(gesto_id)
    if secuencia is None:
        raise ErrorApi("referencia_no_disponible", "Este gesto no tiene vista previa guardada todavía", 404)
    return secuencia


def listar(almacen: Almacen, usuario_id: str) -> list[Gesto]:
    """Gestos del usuario con su acción (o null), del más reciente al más antiguo."""
    return [Gesto.model_validate(f) for f in almacen.listar_gestos(usuario_id)]


def reconocer(
    almacen: Almacen,
    vectores: RepositorioVectores,
    embed: FuncionEmbed,
    version: str,
    usuario_id: str,
    secuencia: Secuencia,
    umbral: float | None = None,
) -> ResultadoGesto:
    """Busca solo entre los gestos del usuario. Coincide si la confianza es >= umbral (0,85)."""
    umbral_accion = obtener_config().umbral_accion if umbral is None else umbral
    vector = _embeber(embed, secuencia)
    vecinos = vectores.buscar(vector, usuario_id, version, LIMITE_BUSQUEDA)

    # Confianza de cada gesto = su mejor similitud entre sus grabaciones.
    mejores: dict[str, float] = {}
    for vecino in vecinos:
        gesto_id = str(vecino.payload.get("gesto_id", ""))
        if gesto_id and vecino.similitud > mejores.get(gesto_id, float("-inf")):
            mejores[gesto_id] = vecino.similitud

    for gesto_id, similitud in sorted(mejores.items(), key=lambda par: par[1], reverse=True):
        fila = almacen.obtener_gesto(usuario_id, gesto_id)
        if fila is None:  # vector huérfano o de otro usuario: se descarta
            continue
        confianza = min(1.0, max(0.0, similitud))
        if confianza < umbral_accion:
            break
        gesto = Gesto.model_validate(fila)
        return ResultadoGesto(
            estado="coincidencia",
            umbral=umbral_accion,
            gesto=GestoCoincidente(id=gesto.id, nombre=gesto.nombre, confianza=confianza),
            accion=gesto.accion,
        )
    return ResultadoGesto(estado="sin_coincidencia", umbral=umbral_accion)
