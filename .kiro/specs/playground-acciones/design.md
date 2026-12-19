# Diseño: playground-acciones

Dueño: Persona 3 (Backend Gestos). Carpeta: `backend/playground/`.
Requisitos: `requirements.md`. Contrato (fuente de verdad, no se copia aquí):
#[[file:contracts/openapi.yaml]]

## Overview
Router FastAPI propio (`backend/playground/router.py`) que `backend/main.py` ya monta si existe.
Gestos, acciones e historial viven en SQLite; Qdrant (`gestos_personales`) solo guarda vectores.
Las acciones pasan por una lista blanca (texto, url, webhook, pipeline) con un ejecutor por tipo.
Todo lo externo (embed, vectores, SQLite, HTTP, DNS, reloj, tiempos máximos) entra por dependencias
de FastAPI, así las pruebas corren sin red, sin modelo y sin Qdrant real.

## Decisiones
| Tema | Decisión |
| --- | --- |
| Contrato | El de lsc-core (`main`, commit `103cf3b`). Este diseño usa sus nombres: `AccionGuardada`, `ResultadoGesto`, `PeticionEjecucion`, `ResultadoEjecucion`, `RegistroHistorial` |
| Almacenamiento | SQLite en `{DATA_DIR}/playground.db` (`DATA_DIR` ya existe en `core.config`, por defecto `backend/data`). `sqlite3` es de la biblioteca estándar |
| Qdrant | Solo vectores en `gestos_personales`, payload exacto `{usuario_id, gesto_id, version_codificador}` |
| Usuario | Encabezado `X-Usuario-Id` obligatorio; si falta, 400 `usuario_requerido` |
| Confirmación | Con estado: webhook y pipeline piden confirmación la primera vez (`AccionGuardada.confirmada`) |
| Nombre duplicado | Se valida en SQLite con `UNIQUE (usuario_id, nombre_normalizado)` |
| Fronteras | `backend/lsc` solo se importa dentro de `dependencias.py` (`encoder.embed`, `encoder.version_codificador`) |
| Errores | `ErrorApi(codigo, mensaje, estado_http)` de `backend/core/errors.py`; los manejadores ya están en `main.py` |
| `embed` plan B | Mientras no haya GRU, `encoder.embed` usa el plan B con la misma firma; el playground no cambia |

## Architecture

```mermaid
flowchart LR
  FE[Frontend] -->|X-Usuario-Id| R[router.py]
  R --> G[gestos.py]
  R --> A[acciones.py]
  R --> H[historial.py]
  A --> V[validacion.py]
  A --> E[ejecutores/*]
  E --> P[plantillas.py]
  A --> H
  G --> AL[(almacen.py · SQLite)]
  A --> AL
  H --> AL
  G --> VE[vectores.py]
  VE --> Q[(core.qdrant · gestos_personales)]
  D{{dependencias.py}} -.inyecta.-> G & A & E & VE
  D -.solo aquí.-> ENC[backend.lsc.encoder]
```

## Components and Interfaces
Cada archivo nuevo empieza con `# Persona 3 · Backend Gestos · spec playground-acciones` y su tarea.

| Archivo | Responsabilidad |
| --- | --- |
| `dependencias.py` | `obtener_usuario_id`, `obtener_embed`, `obtener_version`, `obtener_vectores`, `obtener_almacen`, `obtener_cliente_http`, `obtener_resolvedor`, `obtener_reloj`, `obtener_tiempos` |
| `modelos.py` | Pydantic espejo de los esquemas del playground del contrato, mismos nombres de campo |
| `validacion.py` | `validar_accion(datos) -> Accion` y `validar_url(url, resolvedor=None)` con códigos específicos |
| `almacen.py` | `Almacen`: tablas, gestos, acciones e historial sobre una conexión `sqlite3` |
| `vectores.py` | `RepositorioVectores` (Protocol), `RepositorioQdrant` y `RepositorioEnMemoria` (pruebas) |
| `gestos.py` | `registrar`, `listar`, `reconocer` |
| `acciones.py` | `asociar` y `ejecutar` (cancelación, confirmación, despacho, historial) |
| `confirmacion.py` | `necesita_confirmacion(tipo, confirmada, confirmado) -> bool` |
| `plantillas.py` | `sustituir(texto, variables) -> str` |
| `ejecutores/` | `texto.py`, `url.py`, `webhook.py`, `pipeline.py`; `__init__.py` despacha por `tipo` |
| `historial.py` | `registrar` y `listar` |
| `demo_ayuda.py` | `cargar_demo_ayuda(...)` y `python -m backend.playground.demo_ayuda` |
| `router.py` | `router = APIRouter(tags=["playground"])` con los 6 endpoints del contrato |

### Firmas inyectadas
```python
FuncionEmbed = Callable[[Secuencia], list[float]]   # misma firma que backend.lsc.encoder.embed

class RepositorioVectores(Protocol):
    def guardar(self, vector: list[float], usuario_id: str, gesto_id: str, version: str) -> str: ...
    def buscar(self, vector: list[float], usuario_id: str, version: str, limite: int) -> list[Vecino]: ...
    def borrar_gesto(self, gesto_id: str) -> None: ...   # compensación si falla el registro

Resolvedor = Callable[[str], Awaitable[list[str]]]  # host -> IPs
Reloj = Callable[[], datetime]                      # UTC

@dataclass(frozen=True)
class Tiempos:
    webhook_s: float = 5.0
    pipeline_s: float = 10.0
```

`RepositorioQdrant` usa `core.qdrant.guardar/buscar` siempre con `COLECCION_GESTOS`; la colección no
es un parámetro, así que no hay forma de escribir en `senas_lsc` (requisito 1.2). `borrar_gesto` usa el
cliente de `core.qdrant` con un filtro por `gesto_id`.

| Dependencia | Producción | Pruebas (`app.dependency_overrides`) |
| --- | --- | --- |
| `obtener_embed` | `backend.lsc.encoder.embed` | `embed_falso`: 128 floats deterministas con norma 1 |
| `obtener_version` | `backend.lsc.encoder.version_codificador()` | `"prueba-v1"` |
| `obtener_vectores` | `RepositorioQdrant()` | `RepositorioEnMemoria` (coseno en Python) |
| `obtener_almacen` | `Almacen(sqlite3.connect(DATA_DIR / "playground.db"))` por petición | igual, con `DATA_DIR` temporal del `conftest` |
| `obtener_cliente_http` | `httpx.AsyncClient(follow_redirects=False)` | `httpx.AsyncClient(transport=httpx.MockTransport(...))` |
| `obtener_resolvedor` | `asyncio.to_thread(socket.getaddrinfo, ...)` | diccionario host → IPs |
| `obtener_reloj` | `datetime.now(UTC)` | reloj que avanza 1 s por llamada |
| `obtener_tiempos` | `Tiempos()` | `Tiempos(webhook_s=0.05, pipeline_s=0.1)` |

## Data Models

### SQLite (`{DATA_DIR}/playground.db`)
```sql
CREATE TABLE IF NOT EXISTS gestos (
  id                 TEXT PRIMARY KEY,        -- uuid4
  usuario_id         TEXT NOT NULL,
  nombre             TEXT NOT NULL,
  nombre_normalizado TEXT NOT NULL,           -- strip + casefold
  creado             TEXT NOT NULL,           -- ISO 8601 UTC
  UNIQUE (usuario_id, nombre_normalizado)     -- requisito 1.3
);
CREATE TABLE IF NOT EXISTS acciones (
  id             TEXT PRIMARY KEY,            -- uuid4, el de /acciones/{id}/ejecutar
  usuario_id     TEXT NOT NULL,
  gesto_id       TEXT NOT NULL UNIQUE REFERENCES gestos(id),
  definicion     TEXT NOT NULL,               -- JSON de Accion ya validado
  confirmada     INTEGER NOT NULL DEFAULT 0,  -- AccionGuardada.confirmada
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
```

- La tabla `gestos` no tiene `accion_id`. `Gesto.accion` (un `AccionGuardada` o `null`) sale de un
  `LEFT JOIN acciones ON acciones.gesto_id = gestos.id`. Como `gesto_id` es `UNIQUE`, cada gesto tiene
  como máximo una acción.
- **Acción reemplazada:** `PUT /gestos/{id}/accion` sobre un gesto con acción conserva el `id`,
  cambia `definicion` y pone `confirmada = 0`. El contenido nuevo necesita un consentimiento nuevo.
- `gesto_nombre` se copia al historial, así el registro sigue legible aunque el gesto cambie.
- La conexión usa `check_same_thread=False` y `PRAGMA foreign_keys = ON`, y se abre y cierra en
  cada petición (la dependencia hace `yield`).
- `backend/data/playground.db` se agrega a `.gitignore` (archivo compartido, hay que avisar).

### Qdrant (`gestos_personales`, 128 dimensiones, coseno)
- Cada grabación es un punto (id uuid4). Un gesto tiene de 5 a 10 puntos, según el contrato.
- El payload es exactamente `{usuario_id, gesto_id, version_codificador}`.
- `buscar` filtra siempre por `usuario_id` y `version_codificador`.

### Modelos Pydantic (`modelos.py`)
Mismos nombres que el contrato: `AccionTexto`, `AccionUrl`, `AccionWebhook`, `PasoPipeline`,
`AccionPipeline`, `Accion` (unión discriminada por `tipo`), `AccionGuardada`, `GestoNuevo`, `Gesto`,
`ResultadoGesto`, `GestoCoincidente`, `PeticionEjecucion`, `ResultadoTexto`, `ResultadoUrl`,
`ResultadoWebhook`, `ResultadoPipeline`, `ResultadoEjecucion` y `RegistroHistorial`.
`Secuencia` se importa de `backend.core.schemas`. Heredan de `backend.core.schemas.Modelo`, que tiene
`extra="forbid"`, igual que el `additionalProperties: false` del contrato.

`GestoNuevo.grabaciones` solo limita el máximo a 10 en Pydantic. El mínimo de 5 se revisa en
`gestos.registrar`, para responder `grabaciones_insuficientes` en vez del genérico
`peticion_invalida` (el mismo patrón que usa `SenaNueva` en lsc-core).

## Flujos

### Registrar (`POST /gestos`, requisitos 1.1 a 1.3)
1. Si hay menos de 5 grabaciones, se responde 422 `grabaciones_insuficientes`.
2. Se calcula `embed` de cada grabación antes de escribir nada. Si `embed` lanza
   `SecuenciaInvalida`, se responde 422 `secuencia_corta`.
3. Se inserta el gesto en SQLite dentro de una transacción. Si se viola `UNIQUE`, se responde 409
   `gesto_duplicado`.
4. Se guardan los vectores en Qdrant. Si Qdrant falla (`ErrorApi` 503 `almacen_no_disponible` que
   lanza `core.qdrant`), se hace rollback en SQLite, se llama a `borrar_gesto` y se propaga el 503.
5. Se hace commit y se responde 201 con `Gesto` (`accion: null`).

### Listar (`GET /gestos`, requisito 1.4)
Devuelve los gestos del usuario con su acción, ordenados por `creado` descendente.

### Reconocer (`POST /gestos/reconocer`, requisitos 2.1 a 2.3)
1. Se calcula `embed(secuencia)` y se busca con `limite=10`, filtrado por usuario y versión.
2. Se descartan los `gesto_id` que no existen en SQLite para ese usuario. La confianza de un gesto es
   su mejor similitud y se toma el gesto con mayor confianza.
3. Si `confianza >= UMBRAL_ACCION` (0,85), la respuesta es `{estado: coincidencia, umbral, gesto:
   {id, nombre, confianza}, accion}`, y `accion` es `null` si el gesto no tiene acción.
4. Si no, la respuesta es `{estado: sin_coincidencia, umbral}`. Este endpoint nunca ejecuta nada.

### Asociar (`PUT /gestos/{id}/accion`, requisitos 3.1 a 3.3)
El router recibe el cuerpo como `dict` (`Body()`) y llama a `validacion.validar_accion`, que:
1. Rechaza un `tipo` ausente o fuera de la lista blanca con 422 `accion_no_permitida`.
2. Rechaza con 422 `pipeline_invalido` un pipeline con 0 pasos, más de 5 pasos o un paso de tipo
   `pipeline`.
3. Revisa cada URL, incluidas las de los pasos, sin red. Rechaza con 422 `url_no_permitida`:
   - un esquema distinto de `https`;
   - un host vacío, `localhost`, `*.localhost` o `*.local`;
   - una IP literal (v4 o v6) privada, de loopback, link-local, multicast, reservada o no
     especificada;
   - credenciales en la URL (`usuario@host`).

   Esto cubre también `file:` y `javascript:`.
4. Valida el resto con `TypeAdapter(Accion)`. Cualquier otro error da 422 `peticion_invalida`.

Si el gesto no existe o es de otro usuario, la respuesta es 404 `gesto_no_encontrado`. Si todo está
bien, se responde 200 con `Gesto`.

### Ejecutar (`POST /acciones/{id}/ejecutar`, requisitos 4, 5 y 6.1)

```mermaid
sequenceDiagram
  participant FE as Frontend
  participant A as acciones.ejecutar
  participant E as ejecutor
  participant H as historial
  FE->>A: PeticionEjecucion {confirmado?, cancelado?, gesto_id?}
  A->>A: cargar acción del usuario (404 accion_no_encontrada)
  alt cancelado = true
    A->>H: registrar cancelada
    A-->>FE: estado cancelada, historial_id, resultado null
  else webhook/pipeline, confirmada = false y confirmado != true
    A-->>FE: requiere_confirmacion, historial_id null (sin historial)
  else
    A->>A: si confirmado = true, guardar confirmada = 1
    A->>E: ejecutar(accion, contexto, tiempos)
    E-->>A: resultado o fallo
    A->>H: registrar ejecutada o fallida
    A-->>FE: ejecutada o fallida
  end
```

- **Orden:** `cancelado` gana sobre `confirmado`. Texto y url nunca piden confirmación.
- **Gesto del historial:** se toma de la acción guardada, la fuente confiable. El `gesto_id` de la
  petición se acepta por compatibilidad con el contrato, pero no cambia el registro.
- **Mensajes:** `mensaje` siempre va en español y se puede mostrar en pantalla. Ejemplos: "Listo",
  "Confirma antes de enviar el aviso", "Acción cancelada" y los mensajes de fallo de la tabla de
  errores.

### Ejecutores (requisitos 4.1 a 4.5)
- **Texto:** devuelve `ResultadoTexto {tipo, texto, modo}`. El frontend lo muestra siempre en
  pantalla, también en modo `voz`.
- **Url:** se vuelve a validar y se devuelve `ResultadoUrl` para que el frontend la abra.
- **Webhook:**
  1. `validar_url` con el resolvedor inyectado: si alguna IP resuelta no es pública, falla con
     `url_no_permitida`. Los riesgos de DNS rebinding se reducen (no se eliminan) con
     `follow_redirects=False`; para el MVP es aceptable.
  2. `cuerpo` es un objeto `{clave: plantilla}`. Cada valor pasa por `plantillas.sustituir`.
  3. POST envía el cuerpo como JSON y GET lo envía como parámetros de consulta.
  4. Se usa `asyncio.timeout(tiempos.webhook_s)`, con el mismo valor como `timeout` de httpx.
  5. Con una respuesta 2xx se devuelve `ResultadoWebhook {ok: true, codigo_http}`. Con cualquier
     otro código, la ejecución queda `fallida`.
- **Pipeline:** ejecuta los pasos en orden, todos dentro de `asyncio.timeout(tiempos.pipeline_s)`.
  - El primer paso que falla detiene el pipeline y la ejecución queda `fallida`; el `detalle` dice
    el número del paso.
  - Si se vence el tiempo, se cancela la tarea, la ejecución queda `fallida` y el `detalle` es
    `tiempo_agotado`.
  - Si todo sale bien, se devuelve `ResultadoPipeline {tipo, pasos}`.
- **Plantillas:** la expresión regular `\{\{\s*([a-z_]+(?:\.[a-z_]+)?)\s*\}\}` reemplaza solo las
  claves que están en el diccionario: `usuario.id`, `usuario.nombre` (igual a `X-Usuario-Id` en el
  MVP), `gesto.nombre` y `fecha`. Una clave desconocida queda literal.
  - Se usa una sola pasada con `re.sub` y función de reemplazo, así un valor que contenga `{{...}}`
    no se vuelve a expandir.
  - Nunca se usa `eval`, `str.format` ni Jinja.

### Historial (requisitos 6.1 y 6.2)
- Se registra una fila por cada resultado `ejecutada`, `fallida` o `cancelada`.
- `requiere_confirmacion` no se registra, porque no se ejecutó nada.
- `GET /acciones/historial?limite=` devuelve un arreglo de `RegistroHistorial` del usuario, ordenado
  por `fecha DESC` y después por `rowid DESC`. `limite` va de 1 a 200 y por defecto es 50.
- `detalle` siempre va en español: el resumen del resultado o el motivo de la falla.

### Demo "AYUDA" (requisito 7.1)
`cargar_demo_ayuda(almacen, vectores, embed, version, usuario_id, grabaciones, webhook_url)`:
1. Si `webhook_url` está vacía, falla con un mensaje claro: "Falta WEBHOOK_DEMO_URL".
2. Registra (o reutiliza) el gesto "AYUDA" del usuario.
3. Le asocia este pipeline: un paso de texto `pantalla_grande` con "Necesito ayuda, soy sorda" y un
   webhook POST a `webhook_url` con `{mensaje: "{{usuario.nombre}} necesita ayuda"}`.

Es idempotente. El comando `python -m backend.playground.demo_ayuda --usuario demo` lee las
grabaciones de `backend/data/demo/gesto_ayuda.json`, que ya está en `.gitignore`.

## Error Handling
Todas las respuestas de error usan `Error {codigo, mensaje}` en español, con `ErrorApi`.

| Caso | Endpoint | HTTP | `codigo` | `mensaje` |
| --- | --- | --- | --- | --- |
| Falta `X-Usuario-Id` o está vacío | todos | 400 | `usuario_requerido` | Falta el identificador de usuario |
| Cuerpo con formato inválido | todos | 422 | `peticion_invalida` | (lo pone el manejador de `core.errors`) |
| Menos de 5 grabaciones | `POST /gestos` | 422 | `grabaciones_insuficientes` | Graba el gesto al menos 5 veces |
| Secuencia sin pose | `POST /gestos`, `/gestos/reconocer` | 422 | `secuencia_corta` | El gesto es muy corto o no se ve el cuerpo |
| Nombre duplicado | `POST /gestos` | 409 | `gesto_duplicado` | Ya tienes un gesto con ese nombre |
| Qdrant no responde | `POST /gestos`, `/gestos/reconocer` | 503 | `almacen_no_disponible` | (lo pone `core.qdrant`) |
| Gesto inexistente o de otro usuario | `PUT /gestos/{id}/accion` | 404 | `gesto_no_encontrado` | No encontramos ese gesto |
| Tipo fuera de la lista blanca | `PUT /gestos/{id}/accion` | 422 | `accion_no_permitida` | Ese tipo de acción no está permitido |
| URL insegura | `PUT /gestos/{id}/accion` | 422 | `url_no_permitida` | La dirección debe usar https y no puede ser local ni privada |
| Pipeline anidado, vacío o de más de 5 pasos | `PUT /gestos/{id}/accion` | 422 | `pipeline_invalido` | Un pipeline tiene de 1 a 5 pasos y ninguno puede ser otro pipeline |
| Acción inexistente o de otro usuario | `POST /acciones/{id}/ejecutar` | 404 | `accion_no_encontrada` | No encontramos esa acción |
| Gesto sin acción | `POST /gestos/reconocer` | 200 | (no es error) | `coincidencia` con `accion: null`; el frontend muestra "Este gesto no tiene una acción" |
| Webhook caído (conexión o DNS) | `POST /acciones/{id}/ejecutar` | 200 | `estado: fallida` | No pudimos contactar el servicio del aviso |
| Webhook responde algo distinto de 2xx | `POST /acciones/{id}/ejecutar` | 200 | `estado: fallida` | El servicio del aviso respondió con un error (código N) |
| URL que resuelve a una IP privada | `POST /acciones/{id}/ejecutar` | 200 | `estado: fallida` | La dirección apunta a una red privada |
| Tiempo agotado (5 s webhook, 10 s pipeline) | `POST /acciones/{id}/ejecutar` | 200 | `estado: fallida` | La acción tardó demasiado y se canceló |

- **Fallos de ejecución:** responden 200 con `ResultadoEjecucion` (`resultado: null`), porque el
  contrato no tiene `codigo` en ese esquema. El motivo va en `mensaje` y en el `detalle` del
  historial, y siempre se registra.
- **Mismo 404 para todo:** un recurso de otro usuario responde 404, igual que uno inexistente, para
  no revelar que existe.
- **Nada interno en los mensajes:** nunca se incluyen la URL completa del webhook, trazas ni cuerpos
  de respuesta.

## Testing Strategy
- `pytest` en `backend/tests/playground/`, sin red, sin modelo y con Qdrant reemplazado por
  `RepositorioEnMemoria`.
- SQLite usa el `DATA_DIR` temporal que ya pone `conftest.entorno_aislado`.
- Los webhooks se simulan con `httpx.MockTransport` (viene con `httpx`). Los tiempos máximos se
  prueban con `Tiempos(webhook_s=0.05, pipeline_s=0.1)` y transportes que esperan 0,2 s.
- Las propiedades usan **Hypothesis**, una dependencia nueva de desarrollo. Hay que anotarla en
  `tech.md` y en `backend/requirements.txt`. Cada propiedad corre con `@settings(max_examples=100)` y
  lleva la etiqueta `# Feature: playground-acciones, Property N: ...`.

| Archivo | Tipo | Qué prueba | Requisitos |
| --- | --- | --- | --- |
| `test_modelos.py` | propiedad y ejemplos | Propiedades 3 y 4; ejemplo válido de cada tipo | 3.1, 3.3 |
| `test_validacion.py` | propiedad y casos borde | Propiedad 5; `file:`, `javascript:`, `[::1]`, `0.0.0.0`, credenciales en la URL, DNS hacia una IP privada | 3.2 |
| `test_plantillas.py` | propiedad | Propiedad 6; `{{__import__('os')}}` queda literal | 4.5 |
| `test_ejecutores.py` | ejemplos y casos borde | Texto, url, webhook 2xx, 500, conexión rechazada y lento; pipeline que se detiene y que se vence | 4.1 a 4.4 |
| `test_confirmacion.py` | propiedad y ejemplos | Propiedad 7; con `confirmado=true` ejecuta y deja `confirmada`; la segunda vez no pregunta; reemplazar la acción vuelve a pedir confirmación | 5.1, 5.2 |
| `test_historial.py` | propiedad y ejemplos | Propiedad 8; un registro `ejecutada`, uno `fallida` y uno `cancelada`; `cancelado=true` no llama al transporte; `cancelado` gana sobre `confirmado`; texto cancelado | 6.1, 6.2 |
| `test_gestos.py` | propiedad y ejemplos | Propiedades 1 y 2; payload exacto; nunca `senas_lsc`; menos de 5 grabaciones; Qdrant caído hace rollback; listar | 1.1 a 1.4, 2.1 |
| `test_umbral.py` | propiedad | Propiedad 9 | 2.2, 2.3 |
| `test_router.py` | integración | Los 6 endpoints con `TestClient` y `dependency_overrides`; cada fila de la tabla de errores | todos |
| `test_demo_ayuda.py` | ejemplo | Pipeline "AYUDA" con texto y webhook; idempotente; error claro sin `WEBHOOK_DEMO_URL` | 7.1 |

## Correctness Properties

### Property 1: Nombre duplicado por usuario
Para todo usuario `u`, todo nombre `n` y toda variante
`n'` que solo cambia mayúsculas o espacios al inicio o al final, registrar `n` y después `n'` para
`u` responde 409 `gesto_duplicado`. Registrar `n'` para otro usuario `v` siempre funciona.
**Validates: Requirements 1.3**

### Property 2: Aislamiento por usuario
Para todo conjunto de gestos de varios usuarios y toda
secuencia consultada por `u`, si el resultado es `coincidencia`, `gesto.id` pertenece a `u`. Además,
el repositorio se llama siempre con `usuario_id = u`.
**Validates: Requirements 2.1**

### Property 3: Lista blanca
Para todo objeto cuyo `tipo` no esté en `{texto, url, webhook,
pipeline}` (incluido un `tipo` ausente), `validar_accion` lanza 422 `accion_no_permitida`.
**Validates: Requirements 3.1**

### Property 4: Límites del pipeline
Para toda lista de pasos válidos de tamaño `n` en la que
algunos pasos pueden ser `pipeline`, `validar_accion` acepta el pipeline si y solo si
`1 <= n <= 5` y ningún paso es `pipeline`. En otro caso lanza 422 `pipeline_invalido`.
**Validates: Requirements 3.3**

### Property 5: URL segura
Para toda URL generada:
- `validar_url` la rechaza si el esquema no es `https`, si el host es `localhost`, `*.localhost` o
  `*.local`, o si el host es una IP literal no global (privada, de loopback, link-local o no
  especificada, en v4 o v6).
- La acepta si el esquema es `https` y el host es un nombre de dominio público o una IP global.
**Validates: Requirements 3.2**

### Property 6: Sustitución segura
Para todo texto `t` y todo diccionario de variables conocidas
`d`, `sustituir(t, d)` es igual a reemplazar cada `{{k}}` con `k` en `d` por `d[k]` en una sola pasada.
Todo `{{x}}` con `x` fuera de `d` queda literal, y si `t` no contiene claves conocidas,
`sustituir(t, d) == t`.
**Validates: Requirements 4.5**

### Property 7: Sin confirmación no hay ejecución
Para toda acción webhook o pipeline con
`confirmada = false` y toda petición sin `confirmado = true` ni `cancelado = true`:
- la respuesta es `requiere_confirmacion` con `historial_id = null`;
- el transporte HTTP simulado recibe 0 peticiones;
- el historial no cambia.
**Validates: Requirements 5.1**

### Property 8: Orden y aislamiento del historial
Para toda secuencia de ejecuciones de varios
usuarios, con fechas de un reloj inyectado, y todo `limite` entre 1 y 200, `GET /acciones/historial`
para `u` devuelve exactamente las primeras `limite` ejecuciones de `u`, ordenadas de la más reciente
a la más antigua.
**Validates: Requirements 6.2**

### Property 9: Umbral de confianza
Para toda similitud `s` en [0, 1] que devuelva un repositorio
falso para un gesto del usuario:
- el estado es `coincidencia` si y solo si `s >= 0,85`;
- cuando es `sin_coincidencia`, la respuesta no trae `gesto` ni `accion` y no se crea ningún registro
  en el historial.
**Validates: Requirements 2.2, 2.3**
