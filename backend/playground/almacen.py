# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.3
"""Almacén SQLite del playground: gestos, acciones e historial.

Devuelve diccionarios simples para no depender de `modelos.py`; las capas
superiores los convierten a los modelos del contrato.
"""
from __future__ import annotations

import json
import sqlite3
import uuid
from typing import Any

ESQUEMA = """
CREATE TABLE IF NOT EXISTS gestos (
  id                 TEXT PRIMARY KEY,
  usuario_id         TEXT NOT NULL,
  nombre             TEXT NOT NULL,
  nombre_normalizado TEXT NOT NULL,
  creado             TEXT NOT NULL,
  UNIQUE (usuario_id, nombre_normalizado)
);
CREATE TABLE IF NOT EXISTS acciones (
  id             TEXT PRIMARY KEY,
  usuario_id     TEXT NOT NULL,
  gesto_id       TEXT NOT NULL UNIQUE REFERENCES gestos(id),
  definicion     TEXT NOT NULL,
  confirmada     INTEGER NOT NULL DEFAULT 0,
  actualizada_en TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS historial (
  id           TEXT PRIMARY KEY,
  usuario_id   TEXT NOT NULL,
  fecha        TEXT NOT NULL,
  accion_id    TEXT NOT NULL,
  gesto_id     TEXT NULL,
  gesto_nombre TEXT NULL,
  tipo         TEXT NOT NULL,
  estado       TEXT NOT NULL CHECK (estado IN ('ejecutada','fallida','cancelada')),
  detalle      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS historial_usuario_fecha ON historial (usuario_id, fecha DESC);
"""

_SELECT_GESTO = """
SELECT g.id, g.usuario_id, g.nombre, g.creado,
       a.id AS accion_id, a.definicion AS definicion, a.confirmada AS confirmada
FROM gestos g
LEFT JOIN acciones a ON a.gesto_id = g.id
"""


class NombreDuplicado(Exception):
    """El usuario ya tiene un gesto con ese nombre normalizado."""


def normalizar_nombre(nombre: str) -> str:
    return nombre.strip().casefold()


def abrir_conexion(ruta: str) -> sqlite3.Connection:
    """Abre una conexión con la configuración que exige el diseño."""
    conexion = sqlite3.connect(ruta, check_same_thread=False)
    conexion.execute("PRAGMA foreign_keys = ON")
    return conexion


def _gesto_desde_fila(fila: sqlite3.Row) -> dict[str, Any]:
    datos = dict(fila)
    accion = None
    if datos["accion_id"] is not None:
        accion = {
            "id": datos["accion_id"],
            "accion": json.loads(datos["definicion"]),
            "confirmada": bool(datos["confirmada"]),
        }
    return {"id": datos["id"], "nombre": datos["nombre"], "accion": accion, "creado": datos["creado"]}


class Almacen:
    def __init__(self, conexion: sqlite3.Connection) -> None:
        self._con = conexion
        self._con.row_factory = sqlite3.Row
        self._con.execute("PRAGMA foreign_keys = ON")
        self._con.executescript(ESQUEMA)
        self._con.commit()

    def commit(self) -> None:
        self._con.commit()

    def rollback(self) -> None:
        self._con.rollback()

    def cerrar(self) -> None:
        self._con.close()

    # ───────────── gestos ─────────────
    def crear_gesto(
        self, usuario_id: str, nombre: str, creado: str, *, commit: bool = True
    ) -> dict[str, Any]:
        """Inserta un gesto. Con commit=False el llamador decide commit o rollback."""
        gesto_id = str(uuid.uuid4())
        try:
            self._con.execute(
                "INSERT INTO gestos (id, usuario_id, nombre, nombre_normalizado, creado) "
                "VALUES (?, ?, ?, ?, ?)",
                (gesto_id, usuario_id, nombre, normalizar_nombre(nombre), creado),
            )
        except sqlite3.IntegrityError as error:
            self._con.rollback()
            raise NombreDuplicado(nombre) from error
        if commit:
            self._con.commit()
        return {"id": gesto_id, "nombre": nombre, "accion": None, "creado": creado}

    def listar_gestos(self, usuario_id: str) -> list[dict[str, Any]]:
        filas = self._con.execute(
            _SELECT_GESTO + " WHERE g.usuario_id = ? ORDER BY g.creado DESC, g.rowid DESC",
            (usuario_id,),
        ).fetchall()
        return [_gesto_desde_fila(f) for f in filas]

    def obtener_gesto(self, usuario_id: str, gesto_id: str) -> dict[str, Any] | None:
        fila = self._con.execute(
            _SELECT_GESTO + " WHERE g.usuario_id = ? AND g.id = ?", (usuario_id, gesto_id)
        ).fetchone()
        return _gesto_desde_fila(fila) if fila else None

    def obtener_gesto_por_nombre(self, usuario_id: str, nombre: str) -> dict[str, Any] | None:
        fila = self._con.execute(
            _SELECT_GESTO + " WHERE g.usuario_id = ? AND g.nombre_normalizado = ?",
            (usuario_id, normalizar_nombre(nombre)),
        ).fetchone()
        return _gesto_desde_fila(fila) if fila else None

    def borrar_gesto(self, usuario_id: str, gesto_id: str) -> None:
        self._con.execute("DELETE FROM acciones WHERE gesto_id = ? AND usuario_id = ?", (gesto_id, usuario_id))
        self._con.execute("DELETE FROM gestos WHERE id = ? AND usuario_id = ?", (gesto_id, usuario_id))
        self._con.commit()

    # ───────────── acciones ─────────────
    def guardar_accion(
        self, usuario_id: str, gesto_id: str, definicion: dict[str, Any], actualizada_en: str
    ) -> dict[str, Any]:
        """Asocia una acción al gesto. Si ya tenía una, conserva el id y reinicia `confirmada`."""
        texto = json.dumps(definicion, ensure_ascii=False)
        existente = self._con.execute(
            "SELECT id FROM acciones WHERE gesto_id = ? AND usuario_id = ?", (gesto_id, usuario_id)
        ).fetchone()
        if existente:
            self._con.execute(
                "UPDATE acciones SET definicion = ?, confirmada = 0, actualizada_en = ? WHERE id = ?",
                (texto, actualizada_en, existente["id"]),
            )
            accion_id = existente["id"]
        else:
            accion_id = str(uuid.uuid4())
            self._con.execute(
                "INSERT INTO acciones (id, usuario_id, gesto_id, definicion, confirmada, actualizada_en) "
                "VALUES (?, ?, ?, ?, 0, ?)",
                (accion_id, usuario_id, gesto_id, texto, actualizada_en),
            )
        self._con.commit()
        return {"id": accion_id, "accion": definicion, "confirmada": False}

    def obtener_accion(self, usuario_id: str, accion_id: str) -> dict[str, Any] | None:
        """Acción del usuario con los datos de su gesto (id y nombre)."""
        fila = self._con.execute(
            "SELECT a.id, a.definicion, a.confirmada, a.gesto_id, g.nombre AS gesto_nombre "
            "FROM acciones a JOIN gestos g ON g.id = a.gesto_id "
            "WHERE a.id = ? AND a.usuario_id = ?",
            (accion_id, usuario_id),
        ).fetchone()
        if fila is None:
            return None
        return {
            "id": fila["id"],
            "accion": json.loads(fila["definicion"]),
            "confirmada": bool(fila["confirmada"]),
            "gesto_id": fila["gesto_id"],
            "gesto_nombre": fila["gesto_nombre"],
        }

    def marcar_confirmada(self, usuario_id: str, accion_id: str) -> None:
        self._con.execute(
            "UPDATE acciones SET confirmada = 1 WHERE id = ? AND usuario_id = ?",
            (accion_id, usuario_id),
        )
        self._con.commit()

    # ───────────── historial ─────────────
    def registrar_historial(
        self,
        usuario_id: str,
        fecha: str,
        accion_id: str,
        gesto_id: str | None,
        gesto_nombre: str | None,
        tipo: str,
        estado: str,
        detalle: str,
    ) -> str:
        registro_id = str(uuid.uuid4())
        self._con.execute(
            "INSERT INTO historial (id, usuario_id, fecha, accion_id, gesto_id, gesto_nombre, "
            "tipo, estado, detalle) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (registro_id, usuario_id, fecha, accion_id, gesto_id, gesto_nombre, tipo, estado, detalle),
        )
        self._con.commit()
        return registro_id

    def listar_historial(self, usuario_id: str, limite: int = 50) -> list[dict[str, Any]]:
        filas = self._con.execute(
            "SELECT id, fecha, accion_id, gesto_id, gesto_nombre, tipo, estado, detalle "
            "FROM historial WHERE usuario_id = ? ORDER BY fecha DESC, rowid DESC LIMIT ?",
            (usuario_id, limite),
        ).fetchall()
        return [dict(f) for f in filas]
