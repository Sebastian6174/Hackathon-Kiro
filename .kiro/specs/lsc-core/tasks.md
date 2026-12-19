# Plan de implementación: lsc-core

Generado desde `design.md`. Las tareas 1 a 3 desbloquean al Playground (`embed` y `core.qdrant`): meta en
`main` antes de las 3:00. Cada archivo nuevo empieza con el comentario de su tarea. Cada tarea termina con
`python -m pytest -q backend/tests` en verde.

- [x] 1. Base compartida (`backend/core/`, `main.py`)
  - [x] 1.1 Configuración
    - `core/config.py`: dataclass congelada `Configuracion` y `obtener_config()` en caché, con las variables de la tabla de configuración del diseño y sus valores por defecto.
    - Completar `.env.example` (sin claves) y `docker-compose.yml` (servicio `qdrant`, imagen `qdrant/qdrant`, puerto 6333, volumen `./qdrant_storage`).
    - Agregar `backend/data/crudos/`, `backend/data/demo/` y `qdrant_storage/` a `.gitignore`.
    - Completar `backend/requirements.txt`.
    - Prueba: los valores por defecto y la lectura desde el entorno (`monkeypatch`).
    - _Requisitos: 1.2, 2.2, 8.2_
  - [x] 1.2 Contrato, esquemas y errores
    - Escribir en `contracts/openapi.yaml` los esquemas comunes (`Punto`, `Cuadro`, `Secuencia`, `Error`) y los de LSC (`ResultadoReconocer`, `SenaNueva`, `Sena`, `ResultadoPractica`, `ResultadoDeletreo`, `PeticionFrase`, `Frase`, `PeticionVoz`) con las rutas de LSC. Avisar al equipo.
    - `core/schemas.py`: modelos Pydantic v2 espejo del contrato. Pose de 33 puntos, manos de 21 y de 1 a 300 cuadros.
    - `core/errors.py`: `ErrorApi(codigo, mensaje, estado_http)` y los manejadores para `ErrorApi`, `RequestValidationError` (422 `peticion_invalida`) y excepciones no previstas (500 `error_interno`).
    - Pruebas: longitudes inválidas rechazadas y formato `{codigo, mensaje}` en español.
    - _Requisitos: 1.4, 4.3_
  - [x] 1.3 Cliente de Qdrant
    - `core/qdrant.py`: cliente único (`:memory:` si `QDRANT_URL=":memory:"`), constantes de colección, `Vecino`, `crear_colecciones` idempotente con índices de payload, `guardar`, `buscar`, `listar`, `obtener`, `actualizar_payload` y filtros por igualdad.
    - Si Qdrant no responde, lanzar `ErrorApi` 503 `almacen_no_disponible`.
    - `test_qdrant.py`: crear dos veces, guardar y buscar con filtros, actualizar payload, distancia = 1 − similitud.
    - _Requisitos: 8.2_
  - [x] 1.4 App FastAPI
    - `main.py`: `lifespan` (crear colecciones sin tumbar la app si Qdrant falla y cargar el codificador), CORS desde `CORS_ORIGENES`, manejadores de error y routers de `lsc` y `playground`.
    - `backend/tests/conftest.py`: `QDRANT_URL=":memory:"`, `DATA_DIR` en `tmp_path`, `TestClient` y generador de secuencias sintéticas con semilla.
    - Prueba: la app arranca y una ruta inexistente responde con el formato de error.
    - _Requisitos: 8.2_

- [x] 2. Normalizador de puntos clave
  - `lsc/normalizer.py`: `cuadro_a_vector` (164 valores), `normalizar` (32 × 164), `normalizar_mano` (63) y `cuadros_con_manos`.
  - Cuerpo centrado en el punto medio de los hombros y escalado por su ancho. Manos relativas a la muñeca y escaladas por muñeca → punto 9. Mano ausente = ceros más marca de presencia. Interpolación de huecos de pose y remuestreo lineal.
  - `test_normalizer.py`: invariancia a traslación y escala, hombros en el origen a distancia 1, mano ausente, remuestreo a 32 y descarte de cuadros sin pose.
  - _Requisitos: 1.1, 8.1_

- [x] 3. Codificador `embed` con plan B
  - `lsc/encoder.py`: `embed(secuencia) -> list[float]` (128 valores, norma 1) y `VERSION_CODIFICADOR`.
  - Plan B `planb-v1`: promedio de 3 tramos (492) → proyección gaussiana fija (semilla 42) → norma L2.
  - Si existe `ENCODER_PATH`: importar `torch`, cargar la GRU de `ml/modelo.py` en CPU con `weights_only=True` y usar la versión `gru-<hash8>`.
  - `ml/modelo.py`: GRU bidireccional de 2 capas, oculto 128, entrada 164, promedio temporal, lineal 256 → 128 y norma L2.
  - `test_encoder.py`: dimensión y norma, determinismo, misma seña más cerca que otra distinta y versión `planb-v1` sin modelo.
  - _Requisitos: 8.1, 8.3_

- [x] 4. Repositorio de señas y crudos
  - `lsc/crudos.py`: guardar y leer `backend/data/crudos/<sena_id>/<n>.json`.
  - `lsc/repositorio.py`: `crear_sena` (prototipo + grabaciones), `buscar_validadas` (filtra tipo, estado y versión actual), `listar`, `obtener`, `validar` con `threading.Lock`, y `existe_glosa_de_autor`.
  - Pruebas: payload completo según la tabla del diseño, con `version_codificador` en cada punto y crudos legibles.
  - _Requisitos: 4.1, 4.2, 5.1, 5.2_

- [x] 5. `POST /reconocer`
  - `lsc/reconocer.py` y su ruta en `lsc/router.py`: 422 `secuencia_corta` con menos de 8 cuadros con manos; top 3 con `confianza = 1 − distancia`; `desconocida` con `candidatos = []` si se pasa el umbral o no hay vecinos.
  - `test_reconocer.py`: orden del top 3, umbral, ignora pendientes, 422 y tiempo < 300 ms con 20 señas en memoria.
  - _Requisitos: 1.1, 1.2, 1.3, 1.4_

- [x] 6. `POST /senas`, `GET /senas` y `POST /senas/{id}/validar`
  - `lsc/ensenar.py`: validar de 5 a 10 grabaciones, cada una con al menos 8 cuadros con manos, patrón de glosa y duplicados del mismo autor (409). Calcular el prototipo renormalizado, guardar y emitir advertencias de grabaciones inconsistentes.
  - Rutas con `X-Usuario-Id` (400 `usuario_requerido` si falta); `GET /senas` con filtros `estado` y `dominio`.
  - `test_ensenar.py`: 5 grabaciones → pendiente con 6 puntos y 5 archivos; 4 → 422; duplicada → 409; listado con estado y validaciones.
  - `test_validar.py`: 404, 403 `autovalidacion`, 409 `validacion_repetida`, 2 validaciones → validada y reconocible.
  - _Requisitos: 4.1, 4.2, 4.3, 4.4, 5.1, 5.2_

- [x] 7. `POST /frase` con Bedrock, caché y respaldo
  - `lsc/prompts/glosas_a_frase.md`: instrucciones y 3 ejemplos.
  - `lsc/frase_llm.py`: caché LRU de 512, Converse con `temperature = 0` y `maxTokens = 80`, `Config(connect_timeout=1, read_timeout=3, retries={"max_attempts": 1})` y validación de salida. Respaldo en minúscula sin guardarlo en caché.
  - `test_frase_llm.py` con `Stubber`, sin red: frase, tiempo agotado → respaldo, repetición → `cache`, salida de varias líneas → respaldo.
  - _Requisitos: 2.1, 2.2, 2.3_

- [x] 8. `POST /voz` con Polly
  - `lsc/voz.py`: voz neural `POLLY_VOICE_ID` (`Mia`, es-MX), caché LRU de 128 y respuesta `audio/mpeg`. Cualquier error → 503 `voz_no_disponible`.
  - `test_voz.py`: audio simulado y error → 503.
  - _Requisitos: 3.1, 3.2_

- [ ] 9. Datos de demo: 20 señas de cita médica
  - `ml/extraer_puntos_lsc70.py` (o grabaciones de un colaborador sordo) → `backend/data/demo/<GLOSA>/<n>.json`. Documentar la fuente y la licencia en `ml/data/README.md`.
  - `lsc/datos_demo.py`: reutiliza `ensenar` con `origen = dataset:<nombre>` y `estado = validada`; idempotente.
  - `test_datos_demo.py`: 2 glosas sintéticas → validadas; segunda ejecución sin duplicados.
  - _Requisitos: 10.1_

- [x] 10. `POST /practicar` con puntaje y diagnóstico
  - [x] 10.1 Puntaje global: `round(100 · clamp(1 − d / (2 · umbral), 0, 1))`; 404 si la seña no existe o no está validada; 422 con intento corto.
    - _Requisitos: 6.1_
  - [x] 10.2 Diagnóstico por parte (`forma_mano`, `movimiento`, `posicion`) contra la grabación más cercana, dividido por la variación entre grabaciones; `null` si el puntaje es ≥ 85; mensaje en español. Se recorta primero si falta tiempo.
    - _Requisitos: 6.2_
  - `test_practicar.py`: intento idéntico ≥ 95 y sin parte; otra forma de mano → `forma_mano`; desplazado → `posicion`.

- [ ] 11. `POST /deletrear` con letras estáticas
  - `ml/train_letters.py`: MLP de scikit-learn sobre `normalizar_mano` con LSC70 → `ml/modelos/letras.joblib`. Anotar `scikit-learn` y `joblib` en `tech.md` y `requirements.txt`.
  - `lsc/deletrear.py`: mano dominante (izquierda espejada), estabilidad de 8 cuadros, confianza ≥ 0,6, muñeca casi quieta, repetición solo tras un cambio o una pausa de 5 cuadros, y `palabra_sugerida`. Sin modelo → 503 `letras_no_disponibles`.
  - `test_deletrear.py` con clasificador falso: estable → 1 letra; repetida sin pausa → 1; con pausa → 2; en movimiento → 0.
  - _Requisitos: 7.1, 7.2_

- [ ] 12. Entrenamiento y evaluación del codificador
  - `ml/episodios.py` y `ml/train_encoder.py`: red prototípica N-way 5-shot sobre puntos normalizados con `backend/lsc/normalizer.py` → `ml/modelos/encoder.pt`.
  - `ml/evaluate.py --signs-held-out 15 --shots 5`: 200 episodios, precisión top 1 con IC 95 % para la GRU y el plan B, y tasa de "desconocida" con el umbral.
  - `lsc/recalcular.py`: recalcula los vectores desde `backend/data/crudos/` cuando cambia `VERSION_CODIFICADOR`.
  - _Requisitos: 9.1, 4.2, 8.1_
