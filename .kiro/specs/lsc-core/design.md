# Diseño: lsc-core

Dueño: Persona 2 (Backend Traductor). Fuente: `requirements.md` de esta spec, steering `tech.md`,
`structure.md`, `dominio-lsc.md` y `contrato-api.md`.

## Resumen
API FastAPI (Python 3.11, Pydantic v2) con un router para LSC. Cada seña llega como una secuencia de puntos
clave crudos de MediaPipe. El backend la normaliza en `lsc/normalizer.py`, la convierte en un vector de 128
con `lsc/encoder.embed` y la compara por distancia coseno con prototipos guardados en Qdrant. Bedrock
convierte glosas en frase y Polly la lee. La misma normalización y el mismo codificador se usan en
entrenamiento (`ml/`) e inferencia.

## Arquitectura
```
                  ┌──────────────────────────── backend/main.py (FastAPI, lifespan) ────────────────────────────┐
HTTP ───────────► │ lsc/router.py                                                                                │
                  │   POST /reconocer ─► reconocer ─► normalizer ─► encoder.embed ─► repositorio.buscar_validadas │
                  │                                                    └─► umbral 0,35 ─► top 3 | "desconocida"  │
                  │   POST /senas     ─► ensenar ─► normalizer ─► embed ×5 ─► prototipo ─► repositorio.crear      │
                  │   GET  /senas     ─► repositorio.listar                                                       │
                  │   POST /senas/{id}/validar ─► repositorio.validar (2 validadores ≠ autor ─► validada)        │
                  │   POST /practicar ─► practicar ─► embed + comparación por partes con las grabaciones         │
                  │   POST /deletrear ─► deletrear ─► mano normalizada ─► MLP de letras ─► estabilidad           │
                  │   POST /frase     ─► frase_llm ─► caché ─► Bedrock Converse (3 s) ─► respaldo                 │
                  │   POST /voz       ─► voz ─► Polly ─► audio/mpeg | 503                                         │
                  │                                                                                              │
                  │ core/qdrant.py ◄── lsc/repositorio.py        core/qdrant.py ◄── playground/ (gestos_personales)│
                  │ lsc/encoder.embed ◄──────────────────────── playground/gestos.py                             │
                  └──────────────────────────────────────────────────────────────────────────────────────────────┘
                         │                                   │
                         ▼                                   ▼
                  Qdrant (Docker, 6333)            backend/data/crudos/  (puntos clave crudos, JSON)
```

## Componentes
| Archivo | Responsabilidad | Requisitos |
| --- | --- | --- |
| `core/config.py` | `Configuracion` (dataclass congelada) leída de variables de entorno; `obtener_config()` en caché | 1.2, 8.2 |
| `core/schemas.py` | Modelos Pydantic espejo de `contracts/openapi.yaml` | todos |
| `core/errors.py` | `ErrorApi(codigo, mensaje, estado_http)` y manejadores que responden `{codigo, mensaje}` | todos |
| `core/qdrant.py` | Cliente único, creación de colecciones, `guardar`, `buscar`, `listar`, `obtener`, `actualizar_payload` | 8.2 |
| `lsc/normalizer.py` | Normalización y remuestreo. Único lugar; `ml/` lo importa | 1.1, 8.1 |
| `lsc/encoder.py` | `embed(secuencia)`, `VERSION_CODIFICADOR`, carga de la GRU o plan B | 8.1, 8.3 |
| `lsc/repositorio.py` | Señas, grabaciones, prototipos, estados y validaciones sobre `senas_lsc` | 4, 5 |
| `lsc/crudos.py` | Guardar y leer puntos clave crudos en `backend/data/crudos/` | 4.2 |
| `lsc/reconocer.py` | Top 3 y decisión "desconocida" | 1 |
| `lsc/ensenar.py` | Validar 5 grabaciones, calcular prototipo, crear la seña (validada desde `POST /senas`) | 4 |
| `lsc/practicar.py` | Puntaje 0–100 y parte que más difiere | 6 |
| `lsc/deletrear.py` | Clasificación por cuadro y segmentación por estabilidad | 7 |
| `lsc/frase_llm.py` + `lsc/prompts/glosas_a_frase.md` | Bedrock Converse, caché y respaldo | 2 |
| `lsc/voz.py` | Polly | 3 |
| `lsc/datos_demo.py` | Carga de las 20 señas de cita médica como validadas | 10 |
| `lsc/recalcular.py` | Recalcula vectores desde crudos cuando cambia el codificador | 4.2 |
| `lsc/router.py` | Endpoints; solo traduce HTTP ↔ funciones de dominio | todos |
| `main.py` | App, CORS, manejadores de error, `lifespan`, monta routers de `lsc` y `playground` | 8.2 |
| `ml/modelo.py`, `ml/train_encoder.py`, `ml/train_letters.py`, `ml/evaluate.py` | Entrenamiento y evaluación | 9 |

## Interfaces compartidas con el playground (Requisito 8)
Estas firmas no cambian sin avisar al equipo.

```python
# backend/lsc/encoder.py
VERSION_CODIFICADOR: str                       # "planb-v1" o "gru-<8 primeros del sha256 del .pt>"
def embed(secuencia: Secuencia) -> list[float]  # 128 floats, norma L2 = 1 (±1e-6)

# backend/core/qdrant.py
COLECCION_SENAS = "senas_lsc"
COLECCION_GESTOS = "gestos_personales"
DIMENSION = 128

@dataclass(frozen=True)
class Vecino:
    id: str
    similitud: float          # coseno de Qdrant, 1 = idéntico
    payload: dict[str, Any]
    @property
    def distancia(self) -> float: return 1.0 - self.similitud

def crear_colecciones() -> None                                    # idempotente
def guardar(coleccion: str, vector: list[float], payload: dict[str, Any], id: str | None = None) -> str
def buscar(coleccion: str, vector: list[float], filtros: dict[str, Any] | None = None, limite: int = 3) -> list[Vecino]
def listar(coleccion: str, filtros: dict[str, Any] | None = None, limite: int = 1000) -> list[Vecino]
def obtener(coleccion: str, id: str) -> Vecino | None
def actualizar_payload(coleccion: str, ids: list[str], payload: dict[str, Any]) -> None
```

- `filtros` es igualdad campo a campo (`{"tipo": "prototipo", "estado": "validada"}`), traducido a
  `models.Filter(must=[FieldCondition(..., match=MatchValue(...))])`.
- `QDRANT_URL=":memory:"` usa `QdrantClient(":memory:")`; así corren las pruebas sin Docker.
- `crear_colecciones` crea índices de payload para `tipo`, `estado`, `glosa`, `sena_id`, `usuario_id` y
  `version_codificador`.
- No se crea `letras_lsc` en el MVP: las letras usan un clasificador, no búsqueda de vecinos.

## Modelo de datos

### Entrada: secuencia de puntos clave (contrato)
```
Punto     {x: float, y: float, z: float, visibilidad?: float}       coordenadas normalizadas de MediaPipe (0–1)
Cuadro    {t_ms: int, pose: Punto[33] | null, mano_izquierda: Punto[21] | null, mano_derecha: Punto[21] | null}
Secuencia {cuadros: Cuadro[]}                                       1 a 300 cuadros (≈10 s a 30 fps)
```
Pydantic valida las longitudes exactas (33 y 21). Los puntos de la cara de `pose` (0–10) se ignoran.

### Colección `senas_lsc` (128, coseno)
Dos tipos de punto, unidos por `sena_id`:

| Campo | `tipo = "prototipo"` | `tipo = "grabacion"` |
| --- | --- | --- |
| vector | promedio de los 5 vectores, renormalizado | `embed` de la grabación |
| `sena_id` | uuid de la seña (= id del punto) | uuid de la seña |
| `glosa` | `DOLOR` | `DOLOR` |
| `dominio` | `cita_medica` | `cita_medica` |
| `estado` | `pendiente` \| `validada` | copia del prototipo (para filtrar) |
| `autor_id` | id del autor | id del autor |
| `validadores` | lista de ids distintos al autor | — |
| `validaciones` | `len(validadores)` | — |
| `version_codificador` | versión con que se calculó | versión con que se calculó |
| `ruta_crudos` | — | `crudos/<sena_id>/<n>.json` |
| `origen` | `comunidad` \| `dataset:<nombre>` | igual |
| `creado` | ISO 8601 UTC | ISO 8601 UTC |

### Puntos clave crudos
- **Decisión:** se guardan en `backend/data/crudos/<sena_id>/<n>.json` (la `Secuencia` tal como llegó), no en
  el payload de Qdrant. Una grabación pesa ≈ 50–100 KB; en el payload volvería lenta cada búsqueda y cada
  `listar`. Los archivos permiten recalcular vectores sin depender de Qdrant.
- `backend/data/crudos/` va en `.gitignore`: son datos del cuerpo de personas reales.

### Identidad del usuario (MVP)
Encabezado `X-Usuario-Id` (texto, 1–64 caracteres), igual que en playground-acciones. Sin autenticación real
en el MVP; se documenta como límite conocido.

## Normalización (`lsc/normalizer.py`)
Funciones puras sobre `numpy`, sin estado:

```python
T_FIJO = 32
def cuadro_a_vector(cuadro: Cuadro) -> np.ndarray | None        # (164,) o None si no hay pose
def normalizar(secuencia: Secuencia, t: int = T_FIJO) -> np.ndarray  # (t, 164) float32
def normalizar_mano(mano: list[Punto]) -> np.ndarray             # (63,) para deletreo
def cuadros_con_manos(secuencia: Secuencia) -> int
```

Por cuadro (164 valores):
1. **Cuerpo (36):** puntos de pose 11–22 (hombros, codos, muñecas y dedos de la pose). Origen = punto medio de
   los hombros 11 y 12; escala = distancia entre hombros (si es < 1e-6 se descarta el cuadro).
2. **Manos (2 × 63):** cada mano relativa a su muñeca (punto 0) y escalada por la distancia muñeca → base del
   dedo medio (punto 9). Mano ausente = ceros.
3. **Presencia (2):** 1 si la mano izquierda o derecha está presente, 0 si no.

Secuencia: se descartan cuadros sin pose, se interpolan linealmente huecos de pose, y se remuestrea a 32
cuadros por interpolación lineal sobre el índice de cuadro. Se usan `x, y, z`; `visibilidad` no entra.

La posición de las manos respecto al torso queda en las muñecas de la pose; la forma queda en las manos
relativas. Esa separación es la que usa el diagnóstico de Practicar.

## Codificador (`lsc/encoder.py`)
- **Plan B (`planb-v1`):** se parte la secuencia normalizada en 3 tramos iguales; se promedia cada tramo
  (3 × 164 = 492, guarda algo del movimiento) y se proyecta a 128 con una matriz gaussiana fija
  (semilla 42, generada en el import). Luego norma L2 = 1. Misma firma que la GRU.
- **GRU (`gru-<hash>`):** si existe `ENCODER_PATH`, se carga con `torch.load` (CPU, `weights_only=True`) en el
  `lifespan`. Arquitectura en `ml/modelo.py`: GRU bidireccional de 2 capas, oculto 128, entrada 164;
  promedio temporal → lineal 256→128 → norma L2. Entrenada como red prototípica (episodios N-way 5-shot)
  con puntos extraídos de LSC-54/LSC70.
- `torch` solo se importa si hay `ENCODER_PATH`; sin él, el backend corre sin PyTorch.
- `VERSION_CODIFICADOR` se guarda en cada vector. `buscar_validadas` filtra por la versión actual; si
  cambió, `python -m backend.lsc.recalcular` vuelve a calcular todo desde `backend/data/crudos/`.

## Flujos por endpoint

### `POST /reconocer` (Requisito 1)
Entrada `Secuencia`. Salida `ResultadoReconocer`:
```
{estado: "reconocida" | "desconocida", candidatos: [{sena_id, glosa, confianza}], umbral: 0.35}
```
1. `cuadros_con_manos < 8` → 422 `secuencia_corta`.
2. `embed` → `buscar(senas_lsc, filtros={tipo: prototipo, estado: validada, version_codificador: actual}, limite=3)`.
3. Sin vecinos o `distancia(top1) > UMBRAL_DESCONOCIDA` → `estado = "desconocida"` y `candidatos = []`.
   No se devuelven candidatos para no invitar a adivinar.
4. Si no, `candidatos` = top 3 con `confianza = 1 − distancia`, redondeada a 3 decimales.

Presupuesto de 300 ms: normalización < 5 ms, plan B < 1 ms, GRU en CPU ≈ 10–20 ms, Qdrant local < 10 ms.
El modelo se carga en el `lifespan`, nunca en la primera petición. Endpoint `def` (no `async`), así FastAPI
lo corre en el pool de hilos.

### `POST /senas`, `GET /senas`, `POST /senas/{id}/validar` (Requisitos 4 y 5)
`POST /senas` con `X-Usuario-Id`, entrada `{glosa, dominio = "cita_medica", grabaciones: Secuencia[5..10]}`:
1. Menos de 5 grabaciones → 422 `grabaciones_insuficientes` ("Se necesitan 5 grabaciones de la seña").
2. Cada grabación con < 8 cuadros con manos → 422 `grabacion_corta` indicando cuál (1-based).
3. `glosa` se pasa a mayúsculas y debe cumplir `^[A-ZÁÉÍÓÚÜÑ0-9_-]{1,40}$` → si no, 422 `glosa_invalida`.
4. Misma glosa del mismo autor ya existente → 409 `sena_duplicada`. Misma glosa de otro autor se permite:
   la LSC tiene variaciones regionales y cada variante tiene su prototipo.
5. Se guardan los crudos, un punto `grabacion` por grabación y el `prototipo` con `estado = validada`
   (la validación comunitaria quedó para trabajo futuro; `ensenar` aún acepta `estado = pendiente`).
6. Si una grabación queda a distancia > umbral de su propio prototipo, se agrega una advertencia en
   español en `advertencias` (no se rechaza).

Respuesta 201: `{id, glosa, dominio, estado, validaciones, advertencias: string[]}`.

`GET /senas?estado=&dominio=` → lista de `{id, glosa, dominio, estado, validaciones, autor_id, creado}`
leída de los prototipos.

`POST /senas/{id}/validar` con `X-Usuario-Id` (trabajo futuro: se conserva, pero hoy ninguna seña nace pendiente):
- Seña inexistente → 404 `sena_no_encontrada`.
- Validador = autor → 403 `autovalidacion` ("No puedes validar tu propia seña").
- Validador ya en `validadores` → 409 `validacion_repetida`.
- Seña ya validada → 200 sin cambios.
- Si no, se agrega a `validadores`; con 2 validadores el prototipo y sus grabaciones pasan a `validada`.
- Un `threading.Lock` en `repositorio` evita dos validaciones simultáneas que se pisen (un solo proceso).

### `POST /frase` (Requisito 2)
Entrada `{glosas: string[1..20]}` (cada una con el mismo patrón de glosa). Salida
`{frase, origen: "bedrock" | "cache" | "respaldo"}`.
1. Clave = tupla de glosas en mayúscula. Si está en la caché LRU (512 entradas, en memoria) → `origen = cache`.
2. Bedrock Converse con `BEDROCK_MODEL_ID` (por defecto `us.amazon.nova-lite-v1:0`: el más barato y rápido
   para una frase corta), `system` = `prompts/glosas_a_frase.md`, `temperature = 0`, `maxTokens = 80`.
3. Cliente `boto3` con `Config(connect_timeout=1, read_timeout=3, retries={"max_attempts": 1})`.
4. Respuesta vacía, de más de 200 caracteres o con saltos de línea → se trata como falla.
5. Falla o tiempo agotado → `" ".join(glosas).lower()` con `origen = respaldo`. El respaldo no se guarda en
   caché, para reintentar Bedrock la próxima vez.

El prompt pide: frase corta en español de Colombia, sin agregar información que no esté en las glosas, sin
comillas, y trae 3 ejemplos (`YO DOLOR CABEZA` → "Me duele la cabeza", etc.). Las glosas validadas por la
expresión regular reducen la inyección de instrucciones.

### `POST /voz` (Requisito 3)
Entrada `{texto: string[1..300]}`. Salida `audio/mpeg`.
- Polly `synthesize_speech` con `Engine = neural`, `VoiceId = POLLY_VOICE_ID` (por defecto `Mia`,
  `LanguageCode = es-MX`). Polly no tiene voz `es-CO`; `es-MX` es la variante latinoamericana más cercana.
- Caché LRU de 128 textos.
- Cualquier error de Polly o de credenciales → 503 `voz_no_disponible`; el frontend usa `speechSynthesis`.
  El texto siempre se muestra en pantalla (lo garantiza el frontend).

### `POST /practicar` (Requisito 6)
Entrada `{sena_id, intento: Secuencia}`. Salida:
```
{puntaje: 0..100, parte_a_mejorar: "forma_mano" | "movimiento" | "posicion" | null,
 partes: {forma_mano: 0..100, movimiento: 0..100, posicion: 0..100}, mensaje: string}
```
1. Seña inexistente o no validada → 404 `sena_no_encontrada`. Intento corto → 422 `secuencia_corta`.
2. **Puntaje global:** `d` = distancia coseno entre `embed(intento)` y el prototipo.
   `puntaje = round(100 · clamp(1 − d / (2 · UMBRAL_DESCONOCIDA), 0, 1))`. Así `d = 0` → 100,
   `d = 0,35` (el umbral) → 50, `d ≥ 0,70` → 0.
3. **Diagnóstico por parte:** se normalizan el intento y las 5 grabaciones crudas (32 cuadros) y se compara
   con la grabación más cercana:
   - `forma_mano`: distancia media de las manos relativas a la muñeca (126 valores).
   - `posicion`: distancia entre el lugar medio de las muñecas respecto al torso.
   - `movimiento`: distancia media de la trayectoria de las muñecas restado ese lugar medio, para separar
     "dónde" de "cómo se mueve".
   Cada distancia se divide por la variación entre las 5 grabaciones del autor para esa parte (`razon`).
   `parte = 100 · clamp(1 − (razon − 1) / 3, 0, 1)`. `parte_a_mejorar` = la de mayor `razon`, o `null` si
   `puntaje ≥ 85`.
4. `mensaje` en español, por ejemplo "Revisa la forma de la mano".

Recorte si falta tiempo (plan del evento): dejar solo `puntaje` y `parte_a_mejorar = null`.

### `POST /deletrear` (Requisito 7)
Entrada `Secuencia`. Salida
`{letras: [{letra, confianza, t_inicio_ms, t_fin_ms}], palabra_sugerida: string}`.
1. Por cuadro se toma la mano dominante (la derecha si está; si no, la izquierda espejada en `x`).
2. `normalizar_mano` (63) → MLP de scikit-learn cargado de `LETRAS_PATH` (`predict_proba`).
3. Se emite una letra cuando la misma clase gana durante `CUADROS_ESTABLES` (8) cuadros seguidos, con
   confianza media ≥ 0,6 y desplazamiento de la muñeca < 0,05 del tamaño de la mano por cuadro.
4. Para repetir la misma letra hace falta un cambio de clase o ≥ 5 cuadros sin mano.
5. `palabra_sugerida` = letras unidas, con la primera en mayúscula. Corrección con diccionario fuera del MVP.
6. Solo letras estáticas (sin J, Ñ, Z, LL, RR, que llevan movimiento).
7. Sin modelo de letras → 503 `letras_no_disponibles`.

### Datos de demo (Requisito 10)
`python -m backend.lsc.datos_demo` lee `backend/data/demo/<GLOSA>/<n>.json` (5 secuencias por glosa, 20
glosas de cita médica) y llama a la misma lógica de `ensenar`, con `autor_id = "dataset:<nombre>"`,
`origen = "dataset:<nombre>"` y `estado = validada`. Es idempotente: si la glosa ya existe con ese origen,
la salta.

Las secuencias salen de grabaciones de personas sordas de un dataset público (LSC-54/LSC70) con
`ml/extraer_puntos_lsc70.py`, o de un colaborador sordo. El equipo no inventa señas. Si la licencia del
dataset no permite redistribuir datos derivados, `backend/data/demo/` no se sube y se genera localmente.

### Evaluación (Requisito 9)
`python ml/evaluate.py --signs-held-out 15 --shots 5`:
- Separa 15 señas que el codificador no vio en entrenamiento.
- 200 episodios: 5 ejemplos de soporte por seña para el prototipo, el resto como consulta.
- Reporta precisión top 1 media e intervalo de confianza del 95 % para la GRU y para el plan B
  (puntos normalizados sin codificador), y la tasa de "desconocida" con el umbral actual.
- Usa `backend/lsc/normalizer.py` y la misma clase de `ml/modelo.py` que carga el backend.

## Configuración (`.env`)
| Variable | Por defecto | Uso |
| --- | --- | --- |
| `QDRANT_URL` | `http://localhost:6333` | `:memory:` en pruebas |
| `AWS_REGION` | `us-east-1` | Bedrock y Polly |
| `AWS_PROFILE` | (vacío) | Perfil local; nunca claves en `.env` del repo |
| `BEDROCK_MODEL_ID` | `us.amazon.nova-lite-v1:0` | Glosas a frase |
| `BEDROCK_TIMEOUT_S` | `3` | Requisito 2.2 |
| `POLLY_VOICE_ID` | `Mia` | Voz neural es-MX |
| `UMBRAL_DESCONOCIDA` | `0.35` | Requisito 1.2 |
| `ENCODER_PATH` | `ml/modelos/encoder.pt` | Si no existe, plan B |
| `LETRAS_PATH` | `ml/modelos/letras.joblib` | Clasificador de letras |
| `CUADROS_ESTABLES` | `8` | Deletreo |
| `DATA_DIR` | `backend/data` | Crudos y demo |
| `CORS_ORIGENES` | `http://localhost:5173` | Vite |

## Manejo de errores
Todas las respuestas de error usan `{codigo, mensaje}` con el mensaje en español. Los manejadores de
`main.py` convierten `ErrorApi`, `RequestValidationError` (422 `peticion_invalida`) y cualquier excepción no
prevista (500 `error_interno`, sin detalles internos en el mensaje).

| Caso | HTTP | `codigo` | Mensaje |
| --- | --- | --- | --- |
| Menos de 8 cuadros con manos | 422 | `secuencia_corta` | "La seña es muy corta o no se ven las manos" |
| Más de 300 cuadros o longitudes de puntos erróneas | 422 | `peticion_invalida` | "La petición no tiene el formato esperado" |
| Menos de 5 grabaciones | 422 | `grabaciones_insuficientes` | "Se necesitan 5 grabaciones de la seña" |
| Glosa con caracteres no permitidos | 422 | `glosa_invalida` | "La glosa solo puede tener letras, números, guion o guion bajo" |
| Glosa repetida del mismo autor | 409 | `sena_duplicada` | "Ya enseñaste esta seña" |
| Seña inexistente | 404 | `sena_no_encontrada` | "No encontramos esa seña" |
| Autor valida su seña | 403 | `autovalidacion` | "No puedes validar tu propia seña" |
| Validación repetida | 409 | `validacion_repetida` | "Ya validaste esta seña" |
| Falta `X-Usuario-Id` | 400 | `usuario_requerido` | "Falta el identificador de usuario" |
| Qdrant caído | 503 | `almacen_no_disponible` | "El vocabulario no está disponible en este momento" |
| Bedrock lento (> 3 s) o con error | 200 | — | Respaldo, `origen = respaldo` |
| Polly con error | 503 | `voz_no_disponible` | "La voz no está disponible; usa la del navegador" |
| Sin modelo de letras | 503 | `letras_no_disponibles` | "El deletreo no está disponible en este momento" |

Si Qdrant no responde al arrancar, el `lifespan` registra el error y la app arranca igual; los endpoints que
lo necesitan responden 503 y `/frase` y `/voz` siguen funcionando.

## Seguridad y privacidad
- Nunca se recibe ni se guarda video: el contrato solo acepta puntos clave.
- Los logs no incluyen puntos clave, textos de usuario completos ni credenciales.
- Credenciales de AWS por la cadena estándar de `boto3` (perfil o rol), nunca en código ni en `.kiro/`.
- Límites de tamaño: 300 cuadros por secuencia, 10 grabaciones, 20 glosas, 300 caracteres de texto.
- `backend/data/crudos/` y `backend/data/demo/` fuera del repo cuando contengan datos de personas.
- Límite conocido del MVP: `X-Usuario-Id` no verifica que el validador sea una persona sorda.

## Dependencias
Ya previstas en `tech.md`: `fastapi`, `uvicorn[standard]`, `pydantic>=2`, `qdrant-client`, `numpy`, `boto3`,
`httpx`, `torch` (CPU, opcional), `pytest`, `ruff`.
Nuevas, a anotar en `tech.md` y `backend/requirements.txt`: `scikit-learn` y `joblib` (clasificador de
letras; `tech.md` ya permite scikit-learn para letras).

## Pruebas (`backend/tests/lsc/`)
- **Fixtures (`conftest.py`):** generador de secuencias sintéticas con semilla (pose y manos con forma y
  trayectoria controladas), `QDRANT_URL=":memory:"`, `TestClient` de FastAPI, `DATA_DIR` en `tmp_path`.
  A las 3:15 se suma la secuencia real que entrega el frontend en `backend/tests/fixtures/`.
- `test_normalizer.py`: traslación y escala no cambian el resultado; hombros en el origen y a distancia 1;
  mano ausente = ceros y presencia 0; remuestreo a 32 cuadros; cuadros sin pose descartados.
- `test_encoder.py`: 128 valores, norma 1; determinista; misma seña más cerca que señas distintas;
  `VERSION_CODIFICADOR` = `planb-v1` sin `ENCODER_PATH`.
- `test_qdrant.py`: crear colecciones dos veces no falla; `guardar` + `buscar` con filtros; `actualizar_payload`.
- `test_reconocer.py`: top 3 ordenado; desconocida por encima del umbral con `candidatos = []`; ignora
  señas pendientes; 422 con menos de 8 cuadros con manos; tiempo < 300 ms con 20 señas en memoria.
- `test_ensenar.py`: 5 grabaciones → pendiente, 6 puntos en Qdrant y 5 archivos crudos; 4 grabaciones → 422;
  duplicada del mismo autor → 409; `version_codificador` en cada punto.
- `test_validar.py`: autor → 403; repetida → 409; segunda validación distinta → validada y reconocible.
- `test_frase_llm.py`: Bedrock simulado (`botocore.stub.Stubber`) responde frase; `ReadTimeoutError` →
  respaldo; segunda llamada igual → `cache`; salida de varias líneas → respaldo. Sin red.
- `test_voz.py`: Polly simulado devuelve audio; error → 503.
- `test_practicar.py`: intento idéntico → ≥ 95 y `parte_a_mejorar = null`; mano con otra forma →
  `forma_mano`; mismo gesto desplazado → `posicion`.
- `test_deletrear.py`: clasificador falso; 8 cuadros estables → 1 letra; letra repetida sin pausa → 1 letra;
  con pausa → 2; mano en movimiento → ninguna.
- `test_datos_demo.py`: carga de 2 glosas sintéticas → validadas; segunda ejecución no duplica.

## Trazabilidad
| Requisito | Dónde se cumple | Prueba |
| --- | --- | --- |
| 1.1–1.4 | `reconocer.py`, `normalizer.py`, `repositorio.buscar_validadas` | `test_reconocer.py` |
| 2.1–2.3 | `frase_llm.py` | `test_frase_llm.py` |
| 3.1–3.2 | `voz.py` | `test_voz.py` |
| 4.1–4.4 | `ensenar.py`, `repositorio.py`, `crudos.py` | `test_ensenar.py` |
| 5.1–5.2 | `repositorio.validar` | `test_validar.py` |
| 6.1–6.2 | `practicar.py` | `test_practicar.py` |
| 7.1–7.2 | `deletrear.py` | `test_deletrear.py` |
| 8.1–8.3 | `encoder.py`, `core/qdrant.py` | `test_encoder.py`, `test_qdrant.py` |
| 9.1 | `ml/evaluate.py` | ejecución manual (hook `evaluar-modelo`) |
| 10.1 | `datos_demo.py` | `test_datos_demo.py` |

## Pendiente para el contrato
`contracts/openapi.yaml` aún tiene solo TODO. Este diseño propone los esquemas `ResultadoReconocer`,
`SenaNueva`, `Sena`, `ResultadoPractica`, `ResultadoDeletreo`, `PeticionFrase`, `Frase` y `PeticionVoz` con los
campos de arriba. Se escriben en el contrato (avisando al equipo) antes de la tarea 1.2.
