# Persona 3 · Backend Gestos · spec playground-acciones · tarea 5.1
"""Decide si una acción debe pedir confirmación antes de ejecutarse (Requisitos 5.1 y 5.2)."""

TIPOS_CON_CONFIRMACION: frozenset[str] = frozenset({"webhook", "pipeline"})


def necesita_confirmacion(tipo: str, confirmada: bool, confirmado: bool) -> bool:
    """True solo para webhook o pipeline sin confirmación previa ni confirmación en esta petición.

    Texto y url nunca piden confirmación.
    """
    if tipo not in TIPOS_CON_CONFIRMACION:
        return False
    return not confirmada and confirmado is not True
