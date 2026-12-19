# Compartido · lo cambia cualquiera avisando al equipo
# Lo ejecuta el hook proteger-comandos (PreToolUse). Mientras esté vacío, deja pasar todo.
# TODO: leer el JSON de stdin con el comando que el agente va a ejecutar.
# TODO: salir con código 2 y un motivo en stderr si el comando contiene borrado recursivo,
# git push --force, git reset --hard o toca ml/data/.
