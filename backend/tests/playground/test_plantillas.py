# Persona 3 · Backend Gestos · spec playground-acciones · tarea 3.1
# Pruebas de ejemplo de plantillas.sustituir (requisito 4.5). La propiedad 6 es la tarea 3.2.

from backend.playground.plantillas import sustituir

VARIABLES = {
    "usuario.id": "ana",
    "usuario.nombre": "Ana",
    "gesto.nombre": "AYUDA",
    "fecha": "2025-01-01T10:00:00Z",
}


def test_reemplaza_claves_conocidas() -> None:
    texto = "{{usuario.nombre}} ({{ usuario.id }}) hizo {{gesto.nombre}} el {{fecha}}"
    assert sustituir(texto, VARIABLES) == "Ana (ana) hizo AYUDA el 2025-01-01T10:00:00Z"


def test_clave_desconocida_queda_literal() -> None:
    assert sustituir("Hola {{usuario.clave}}", VARIABLES) == "Hola {{usuario.clave}}"


def test_expresion_python_queda_literal() -> None:
    texto = "{{__import__('os')}}"
    assert sustituir(texto, VARIABLES) == texto


def test_otras_sintaxis_quedan_literales() -> None:
    texto = "{usuario.nombre} {{ usuario.nombre | upper }} {{7*7}} ${usuario.nombre}"
    assert sustituir(texto, VARIABLES) == texto


def test_valor_con_plantilla_no_se_reexpande() -> None:
    variables = {"usuario.nombre": "{{usuario.id}}", "usuario.id": "ana"}
    assert sustituir("{{usuario.nombre}}", variables) == "{{usuario.id}}"


def test_texto_sin_plantillas_no_cambia() -> None:
    assert sustituir("Necesito ayuda, soy sorda", VARIABLES) == "Necesito ayuda, soy sorda"
    assert sustituir("", VARIABLES) == ""
