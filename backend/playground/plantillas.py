# Persona 3 · Backend Gestos · spec playground-acciones · tarea 3.1
"""Sustitución segura de variables en plantillas del cuerpo de webhooks (requisito 4.5).

Solo reemplaza claves conocidas presentes en el diccionario, en una sola pasada con
`re.sub`. Nunca usa `eval`, `str.format` ni Jinja.
"""

import re

_PATRON = re.compile(r"\{\{\s*([a-z_]+(?:\.[a-z_]+)?)\s*\}\}")


def sustituir(texto: str, variables: dict[str, str]) -> str:
    """Reemplaza `{{clave}}` por `variables[clave]`; las claves desconocidas quedan literales.

    Al ser una sola pasada, un valor que contenga `{{...}}` no se vuelve a expandir.
    """

    def _reemplazo(coincidencia: re.Match[str]) -> str:
        clave = coincidencia.group(1)
        if clave in variables:
            return variables[clave]
        return coincidencia.group(0)

    return _PATRON.sub(_reemplazo, texto)
