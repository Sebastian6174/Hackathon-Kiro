---
inclusion: fileMatch
fileMatchPattern: ["backend/playground/**", "frontend/src/pages/Playground.tsx"]
---
# Seguridad del motor de acciones

Un gesto mal reconocido no debe poder causar daño. Por eso:

- **Lista blanca:** los únicos tipos son `texto`, `url`, `webhook` y `pipeline`. Cualquier otro tipo se rechaza
  al validar, antes de guardarse.
- **Prohibido en `backend/playground/`:** `subprocess`, `os.system`, `eval`, `exec`, `pickle`, `importlib`
  dinámico y acceso a archivos del sistema. Si una tarea parece necesitarlos, detente y pregunta.
- **URLs y webhooks:** solo `https://`. Se rechazan `localhost`, IPs privadas y esquemas como `file:` o `javascript:`.
- **Confirmación:** `webhook` y `pipeline` piden confirmación la primera vez y muestran un aviso de 2 segundos
  con opción de cancelar.
- **Umbral:** una acción solo se dispara con confianza de 0,85 o más y el gesto sostenido. Conversar puede ser
  más permisivo.
- **Tiempo máximo:** 10 segundos por pipeline y 5 segundos por webhook. Al vencer, se cancela y se registra como fallido.
- **Historial:** toda ejecución (exitosa, fallida o cancelada) queda en el historial visible del usuario.
- **Privacidad:** los gestos personales viven en la colección `gestos_personales`, filtrados por `usuario_id`.
  Nunca se escriben en `senas_lsc`.
- **Plantillas:** en los cuerpos de webhook solo se sustituyen variables conocidas (`{{usuario.nombre}}`);
  nunca se evalúan expresiones.
