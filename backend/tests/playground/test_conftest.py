# Persona 3 · Backend Gestos · spec playground-acciones · tarea 1.6
"""Comprueba que las fixtures del playground se comportan como dice el diseño."""
from __future__ import annotations

import math

from backend.playground import dependencias as dep


def test_embed_falso_es_determinista_y_unitario(embed_falso, hacer_secuencia) -> None:
    a = embed_falso(hacer_secuencia(forma=1))
    assert len(a) == 128
    assert math.isclose(sum(v * v for v in a), 1.0, rel_tol=1e-9)
    assert a == embed_falso(hacer_secuencia(forma=1))
    assert a != embed_falso(hacer_secuencia(forma=2))


def test_reloj_avanza_un_segundo(reloj) -> None:
    assert (reloj() - reloj()).total_seconds() == -1.0


def test_cliente_usa_los_overrides(cliente_playground, tiempos_cortos) -> None:
    overrides = cliente_playground.app.dependency_overrides
    assert overrides[dep.obtener_tiempos]() == tiempos_cortos
    assert tiempos_cortos.webhook_s == 0.05 and tiempos_cortos.pipeline_s == 0.1
    assert overrides[dep.obtener_version]() == "prueba-v1"
