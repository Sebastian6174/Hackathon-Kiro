# Persona 3 · Backend Gestos · spec playground-acciones · tarea 5.1
# Pruebas de ejemplo de necesita_confirmacion. La propiedad 7 va en la tarea 5.4.
import pytest

from backend.playground.confirmacion import necesita_confirmacion


@pytest.mark.parametrize("tipo", ["webhook", "pipeline"])
def test_primera_vez_sin_confirmado_pide_confirmacion(tipo: str) -> None:
    assert necesita_confirmacion(tipo, confirmada=False, confirmado=False) is True


@pytest.mark.parametrize("tipo", ["webhook", "pipeline"])
def test_con_confirmado_no_pide_confirmacion(tipo: str) -> None:
    assert necesita_confirmacion(tipo, confirmada=False, confirmado=True) is False


@pytest.mark.parametrize("tipo", ["webhook", "pipeline"])
@pytest.mark.parametrize("confirmado", [True, False])
def test_ya_confirmada_no_vuelve_a_preguntar(tipo: str, confirmado: bool) -> None:
    assert necesita_confirmacion(tipo, confirmada=True, confirmado=confirmado) is False


@pytest.mark.parametrize("tipo", ["texto", "url"])
@pytest.mark.parametrize("confirmada", [True, False])
@pytest.mark.parametrize("confirmado", [True, False])
def test_texto_y_url_nunca_piden_confirmacion(
    tipo: str, confirmada: bool, confirmado: bool
) -> None:
    assert necesita_confirmacion(tipo, confirmada, confirmado) is False
