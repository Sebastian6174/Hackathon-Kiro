<!-- Persona 3 · Backend Gestos · spec playground-acciones · documentación del módulo -->
# Playground: gestos personales y acciones

Un usuario graba un gesto propio 5 veces, le asocia una acción de una lista blanca y, cuando el gesto se
reconoce, el frontend la ejecuta. Los gestos del playground **no son señas de LSC** y nunca se mezclan con ellas.

- Contrato: [`contracts/openapi.yaml`](../../contracts/openapi.yaml) (etiqueta `playground`).
- Spec: [`.kiro/specs/playground-acciones/`](../../.kiro/specs/playground-acciones/).
- Reglas de seguridad: [`.kiro/steering/seguridad-acciones.md`](../../.kiro/steering/seguridad-acciones.md).

## Cómo correrlo

1. Variables en `.env` (raíz del repositorio, ver `.env.example`):

   | Variable | Para qué | Valor por defecto |
   | --- | --- | --- |
   | `QDRANT_URL` | Vectores de los gestos (colección `gestos_personales`) | `http://localhost:6333` |
   | `DATA_DIR` | Carpeta de `playground.db` (gestos, acciones e historial) | `backend/data` |
   | `UMBRAL_ACCION` | Confianza mínima para reconocer un gesto | `0.85` |
   | `ENCODER_PATH` | Codificador compartido con LSC | `ml/modelos/encoder.pt` |
   | `CORS_ORIGENES` | Orígenes del frontend, separados por comas | `http://localhost:5173` |
   | `WEBHOOK_DEMO_URL` | URL `https` pública del webhook de la demo "AYUDA" | vacío |

2. Encender Qdrant y el backend:

   ```powershell
   docker compose up -d qdrant
   pip install -r backend/requirements.txt
   uvicorn backend.main:app --reload --port 8000
   ```

   `backend/main.py` monta el router del playground automáticamente. Con el backend encendido,
   http://localhost:8000/docs muestra todos los endpoints.

3. Frontend (`frontend/.env`): `VITE_API_URL=http://localhost:8000`, `VITE_MODO_DEMO=false` y un
   `VITE_USUARIO_ID`. Ese valor viaja en el encabezado `X-Usuario-Id`.

4. Pruebas:

   ```powershell
   python -m pytest -q backend/tests/playground
   ruff check backend/playground
   ```

## Demo "AYUDA"

Crea (o reutiliza) el gesto `AYUDA` de un usuario con este pipeline:
1. `texto` en pantalla grande: "Necesito ayuda, soy sorda".
2. `webhook` POST a `WEBHOOK_DEMO_URL` con `{"mensaje": "{{usuario.nombre}} necesita ayuda"}`.

```powershell
python -m backend.playground.demo_ayuda --usuario u_demo
```

- Lee las grabaciones de `backend/data/demo/gesto_ayuda.json`: una lista de 5 a 10 `Secuencia`, o un objeto
  `{"grabaciones": [...]}`. Esa carpeta está en `.gitignore`.
- Es idempotente: si lo corres dos veces no duplica el gesto ni los vectores.
- Sin `WEBHOOK_DEMO_URL` termina con un error claro.
- Si se borró Qdrant pero no `playground.db`, el gesto queda sin vectores: bórralo de la base y vuelve a cargar la demo.

## Endpoints

Todos exigen `X-Usuario-Id`; sin él responden 400 `usuario_requerido`. Cada usuario solo ve lo suyo.

| Método y ruta | Qué hace | Respuesta |
| --- | --- | --- |
| `POST /gestos` | Registra un gesto con `nombre` y 5 a 10 `grabaciones` | 201 `Gesto` (sin acción) |
| `GET /gestos` | Lista los gestos del usuario, del más nuevo al más viejo | `Gesto[]` |
| `POST /gestos/reconocer` | Busca la `Secuencia` entre los gestos del usuario. **No ejecuta nada** | `ResultadoGesto` |
| `PUT /gestos/{id}/accion` | Asocia o reemplaza la acción del gesto | `Gesto` |
| `POST /acciones/{id}/ejecutar` | Ejecuta la acción (con confirmación si aplica) | `ResultadoEjecucion` |
| `GET /acciones/historial?limite=50` | Historial del usuario, del más reciente al más antiguo (1 a 200) | `RegistroHistorial[]` |

### Acciones permitidas

| Tipo | Campos | Qué devuelve al ejecutar | Qué hace el frontend |
| --- | --- | --- | --- |
| `texto` | `texto` (1-500), `modo`: `pantalla_grande` o `voz` | `{tipo, texto, modo}` | Lo muestra grande; con `voz` además lo lee, sin dejar de mostrarlo |
| `url` | `url` (`https` pública) | `{tipo, url}` | Abre la URL en una pestaña nueva |
| `webhook` | `url`, `metodo` (`POST` o `GET`), `cuerpo` (texto por clave) | `{tipo, ok, codigo_http}` | Muestra si el aviso se envió |
| `pipeline` | `pasos`: 1 a 5 de los anteriores (no otro pipeline), `nombre` opcional | `{tipo, pasos: [...]}` | Aplica cada resultado en orden |

En el `cuerpo` del webhook solo se sustituyen `{{usuario.id}}`, `{{usuario.nombre}}`, `{{gesto.nombre}}` y
`{{fecha}}`. Cualquier otra cosa queda literal; nunca se evalúan expresiones.

## Flujo completo desde el frontend

```text
1. Registrar      POST /gestos                 {nombre, grabaciones[5]}      → gesto.id
2. Asociar        PUT  /gestos/{gesto.id}/accion  {tipo: "texto", ...}       → gesto.accion.id
3. Reconocer      POST /gestos/reconocer       {cuadros: [...]}
                  ├─ sin_coincidencia → "No reconocí el gesto", no hacer nada
                  ├─ coincidencia con accion = null → mostrar el nombre del gesto
                  └─ coincidencia con accion → seguir
4. Aviso de 2 s con botón Cancelar (si cancela: ejecutar con {cancelado: true})
5. Ejecutar       POST /acciones/{accion.id}/ejecutar  {gesto_id}
                  ├─ ejecutada → aplicar `resultado` y mostrar `mensaje`
                  ├─ fallida   → mostrar `mensaje` (en español, listo para el usuario)
                  └─ requiere_confirmacion (webhook o pipeline, la primera vez)
                       → preguntar al usuario y repetir con {confirmado: true} o {cancelado: true}
6. Historial      GET  /acciones/historial
```

Una vez confirmada, la acción no vuelve a pedir confirmación. Si se reemplaza la acción del gesto, se pide otra vez.

### Ejemplos

Asociar un pipeline:

```http
PUT /gestos/3f6c1a52-8a1e-4a4b-9a57-1b2c3d4e5f60/accion
X-Usuario-Id: u_demo
Content-Type: application/json

{
  "tipo": "pipeline",
  "pasos": [
    { "tipo": "texto", "texto": "Necesito ayuda, soy sorda", "modo": "pantalla_grande" },
    { "tipo": "webhook", "url": "https://ejemplo.com/avisos", "metodo": "POST",
      "cuerpo": { "mensaje": "{{usuario.nombre}} necesita ayuda" } }
  ]
}
```

Reconocer, con coincidencia:

```json
{
  "estado": "coincidencia",
  "umbral": 0.85,
  "gesto": { "id": "3f6c1a52-...", "nombre": "AYUDA", "confianza": 0.93 },
  "accion": { "id": "9b8c7d6e-...", "confirmada": false, "accion": { "tipo": "pipeline", "pasos": [ ... ] } }
}
```

Sin coincidencia la respuesta trae solo `{"estado": "sin_coincidencia", "umbral": 0.85}`.

Primera ejecución de un webhook o pipeline:

```json
{ "estado": "requiere_confirmacion", "tipo": "pipeline", "mensaje": "Confirma antes de enviar el aviso",
  "historial_id": null, "resultado": null }
```

Después de `{"confirmado": true}`:

```json
{ "estado": "ejecutada", "tipo": "pipeline", "mensaje": "Listo", "historial_id": "5d1c0e9a-...",
  "resultado": { "tipo": "pipeline", "pasos": [
    { "tipo": "texto", "texto": "Necesito ayuda, soy sorda", "modo": "pantalla_grande" },
    { "tipo": "webhook", "ok": true, "codigo_http": 200 } ] } }
```

## Errores

Todos usan `{ "codigo": "...", "mensaje": "..." }`, con el mensaje en español listo para mostrar.

| HTTP | `codigo` | Cuándo |
| --- | --- | --- |
| 400 | `usuario_requerido` | Falta `X-Usuario-Id` |
| 404 | `gesto_no_encontrado` / `accion_no_encontrada` | No existe o es de otro usuario |
| 409 | `gesto_duplicado` | El usuario ya tiene un gesto con ese nombre (sin distinguir mayúsculas ni espacios) |
| 422 | `grabaciones_insuficientes` | Menos de 5 grabaciones |
| 422 | `secuencia_corta` | El gesto es muy corto o no se ve el cuerpo |
| 422 | `accion_no_permitida` | Tipo fuera de la lista blanca |
| 422 | `pipeline_invalido` | Pipeline vacío, con más de 5 pasos o anidado |
| 422 | `url_no_permitida` | URL que no es `https`, `localhost`, IP privada, credenciales en la URL, etc. |
| 422 | `peticion_invalida` | Cualquier otro campo inválido |
| 503 | `almacen_no_disponible` | Qdrant no responde |

Un webhook que falla (código distinto de 2xx, sin conexión o más de 5 s) o un pipeline que pasa de 10 s
**no** es un error HTTP: responde 200 con `estado: "fallida"` y queda en el historial. En un pipeline, el
primer paso que falla detiene los siguientes.

## Seguridad

- Solo cuatro tipos de acción; nada de comandos del sistema, `eval` ni acceso a archivos.
- Las URL se validan al guardar y otra vez al ejecutar. El webhook además resuelve el nombre y rechaza IPs
  privadas, y no sigue redirecciones.
- Reconocer nunca ejecuta; ejecutar siempre es una petición aparte del frontend.
- Los gestos solo se escriben en `gestos_personales`, nunca en `senas_lsc`.

## Archivos

| Archivo | Qué hace |
| --- | --- |
| `router.py` | Los 6 endpoints |
| `gestos.py` | Registrar, listar y reconocer gestos |
| `acciones.py` | Asociar y ejecutar acciones (cancelar → confirmar → ejecutar → historial) |
| `validacion.py` | Lista blanca, límites del pipeline y URLs seguras |
| `ejecutores/` | Un ejecutor por tipo (`texto`, `url`, `webhook`, `pipeline`) y el despacho |
| `plantillas.py` | Sustitución de `{{variables}}` conocidas |
| `confirmacion.py` | Regla de cuándo pedir confirmación |
| `historial.py` | Registrar y listar ejecuciones |
| `almacen.py` | SQLite (`playground.db`) |
| `vectores.py` | Qdrant (`gestos_personales`) y una versión en memoria para pruebas |
| `dependencias.py` | Dependencias inyectables; único archivo que importa `backend.lsc` |
| `demo_ayuda.py` | Carga de la demo "AYUDA" |
