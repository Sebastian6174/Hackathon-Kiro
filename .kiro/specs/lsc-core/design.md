# Diseño: lsc-core

> TODO (2:00–2:30): pedir a Kiro que complete este diseño a partir de `requirements.md` y revisarlo antes de generar `tasks.md`.

## Resumen
API FastAPI con routers por módulo. El codificador y la normalización son los mismos en entrenamiento (`ml/`) e inferencia.

## Arquitectura
```
POST /reconocer ─► normalizer ─► encoder.embed ─► repositorio.buscar(senas_lsc, validada) ─► umbral ─► respuesta
POST /frase     ─► frase_llm (Bedrock Converse, caché, respaldo)
POST /voz       ─► voz (Polly)
POST /senas     ─► normalizer ─► embed ×5 ─► prototipo = promedio ─► repositorio.guardar(pendiente)
POST /practicar ─► embed ─► distancia al prototipo ─► diagnóstico por parte
POST /deletrear ─► mano normalizada ─► clasificador de letras ─► segmentación por estabilidad
```

## Componentes
| Archivo | Responsabilidad |
| --- | --- |
| `core/config.py` | Variables de entorno y umbrales |
| `core/qdrant.py` | Cliente, colecciones (`senas_lsc`, `gestos_personales`, `letras_lsc`), guardar y buscar |
| `core/schemas.py` | Modelos Pydantic del contrato |
| `core/errors.py` | Formato de error `{codigo, mensaje}` |
| `lsc/normalizer.py` | Normalización compartida con `ml/` |
| `lsc/encoder.py` | `embed` con codificador entrenado o plan B |
| `lsc/repositorio.py` | Prototipos, estados y validaciones sobre Qdrant |
| `lsc/reconocer.py`, `ensenar.py`, `practicar.py`, `deletrear.py` | Lógica de cada módulo |
| `lsc/frase_llm.py`, `voz.py` | Bedrock y Polly |
| `lsc/router.py` | Endpoints |

## Decisiones
- Qdrant: vectores de 128, distancia coseno. Payload según la propuesta (`glosa`, `tipo`, `estado`, `dominio`, `autor_id`, `validaciones`, `version_codificador`, `creado`).
- Los puntos clave crudos se guardan siempre (TODO: dónde: payload de Qdrant o archivo JSON en `backend/data/`).
- Confianza = 1 − distancia coseno.
- TODO: modelo de Bedrock (Nova Lite o Claude Haiku) y prompt de glosas a frase.
- TODO: diagnóstico de Practicar: comparar por separado manos, trayectoria de muñecas y posición respecto al torso.

## Manejo de errores
- TODO: Qdrant caído, Bedrock lento (3 s), secuencia vacía, glosa duplicada.

## Pruebas
- TODO: `pytest` con fixtures de secuencias en `backend/tests/lsc/`; `normalizer` con casos conocidos; umbral de desconocida.
