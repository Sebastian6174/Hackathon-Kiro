# Persona 3 · Backend Gestos · spec playground-acciones · tarea 3.3
"""Interfaz común de los ejecutores de acciones (requisitos 4.1 a 4.5).

Cada ejecutor es una corrutina `async def ejecutar(accion, contexto) -> Salida`:
- devuelve el `Resultado*` del contrato cuando la acción sale bien;
- devuelve un `Fallo` con el mensaje en español cuando no. Los errores esperados (URL insegura,
  webhook caído, tiempo agotado) nunca llegan al router como excepción.

`acciones.ejecutar` (tarea 5.3) arma el `ContextoEjecucion` con las dependencias inyectadas y
convierte la salida en `ResultadoEjecucion` y en una fila del historial.
"""
from __future__ import annotations

from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any, TypeAlias

from backend.playground.modelos import (
    ResultadoPipeline,
    ResultadoTexto,
    ResultadoUrl,
    ResultadoWebhook,
)
from backend.playground.validacion import Resolvedor

if TYPE_CHECKING:  # solo para tipos: dependencias importa el codificador de backend.lsc
    import httpx

    from backend.playground.dependencias import Tiempos


@dataclass(frozen=True)
class Fallo:
    """Ejecución fallida.

    `mensaje` se muestra en pantalla (`ResultadoEjecucion.mensaje`). `detalle` va al historial
    cuando necesita más contexto (por ejemplo el número del paso o `tiempo_agotado`); si es None,
    el historial usa `mensaje`.
    """

    mensaje: str
    detalle: str | None = None

    @property
    def detalle_historial(self) -> str:
        return self.detalle if self.detalle is not None else self.mensaje


@dataclass(frozen=True)
class ContextoEjecucion:
    """Lo que un ejecutor puede usar. Texto y url no usan nada de esto; webhook y pipeline sí.

    `variables` son las claves conocidas para `plantillas.sustituir` (`usuario.id`,
    `usuario.nombre`, `gesto.nombre`, `fecha`).
    """

    usuario_id: str
    tiempos: Tiempos
    gesto_nombre: str | None = None
    cliente_http: httpx.AsyncClient | None = None
    resolvedor: Resolvedor | None = None
    variables: dict[str, str] = field(default_factory=dict)


ResultadoAccion: TypeAlias = ResultadoTexto | ResultadoUrl | ResultadoWebhook | ResultadoPipeline
Salida: TypeAlias = ResultadoAccion | Fallo
Ejecutor: TypeAlias = Callable[[Any, ContextoEjecucion], Awaitable[Salida]]
