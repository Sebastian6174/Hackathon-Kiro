# Implementation Plan: playground-acciones

## Overview
Implementa en Python (FastAPI + Pydantic v2) el diseño de `design.md`: modelos, validación, ejecutores,
confirmación, historial, gestos, router y demo "AYUDA". Las pruebas usan pytest y Hypothesis.

Dueño: Persona 3 (Backend Gestos). Las tareas 1 a 5 no dependen de lsc-core. Cada archivo nuevo empieza
con `# Persona 3 · Backend Gestos · spec playground-acciones` y su número de tarea.

## Tasks

- [x] 1. Base: dependencias, modelos y almacenamiento
  - [x] 1.1 Agregar Hypothesis como dependencia de desarrollo
    - Agregar `hypothesis` a `backend/requirements.txt` y una fila en la tabla de `.kiro/steering/tech.md`
    - Agregar `backend/data/playground.db` a `.gitignore`
    - _Requirements: 3.1, 3.3, 4.5_
  - [x] 1.2 Modelos Pydantic en `backend/playground/modelos.py`
    - Espejo de los esquemas del playground del contrato, heredando de `backend.core.schemas.Modelo`
    - `Accion` como unión discriminada por `tipo`; `GestoNuevo.grabaciones` con máximo 10
    - _Requirements: 3.1, 4.1, 4.2_
  - [x] 1.3 `Almacen` SQLite en `backend/playground/almacen.py`
    - Tablas `gestos` (sin `accion_id`), `acciones` (`gesto_id UNIQUE`, `confirmada`) e `historial`
    - Gestos con `LEFT JOIN` a su acción; reemplazar una acción conserva el `id` y pone `confirmada = 0`
    - Restricción `UNIQUE (usuario_id, nombre_normalizado)`
    - _Requirements: 1.3, 1.4, 6.1_
  - [x] 1.4 Dependencias inyectables en `backend/playground/dependencias.py`
    - `obtener_usuario_id` (400 `usuario_requerido`), `obtener_embed`, `obtener_version`, `obtener_vectores`, `obtener_almacen`, `obtener_cliente_http`, `obtener_resolvedor`, `obtener_reloj`, `obtener_tiempos`
    - Único archivo que importa `backend.lsc.encoder`
    - _Requirements: 1.1, 2.1, 4.3, 4.4_
  - [x] 1.5 `RepositorioVectores`, `RepositorioQdrant` y `RepositorioEnMemoria` en `backend/playground/vectores.py`
    - La colección queda fija en `COLECCION_GESTOS`, con payload `{usuario_id, gesto_id, version_codificador}` y `borrar_gesto`
    - _Requirements: 1.1, 1.2, 2.1_
  - [x] 1.6 Fixtures del playground en `backend/tests/playground/conftest.py`
    - `embed_falso`, `RepositorioEnMemoria`, `MockTransport`, reloj, `Tiempos` cortos y un cliente con `dependency_overrides`
    - _Requirements: 1.1, 4.3, 4.4_
  - [ ]* 1.7 Pruebas de ejemplo de `Almacen` y de las dependencias
    - Falta `X-Usuario-Id` da 400; reemplazar una acción reinicia `confirmada`
    - _Requirements: 1.4, 5.1_

- [ ] 2. Validación de acciones
  - [ ] 2.1 `validar_accion` y `validar_url` en `backend/playground/validacion.py`
    - Códigos `accion_no_permitida`, `pipeline_invalido` y `url_no_permitida`, en ese orden de revisión
    - Con el resolvedor inyectado opcional, se rechaza una IP resuelta que no sea global
    - _Requirements: 3.1, 3.2, 3.3_
  - [ ]* 2.2 Write property test for Property 3: Lista blanca
    - **Property 3: Lista blanca**
    - **Validates: Requirements 3.1**
  - [ ]* 2.3 Write property test for Property 4: Límites del pipeline
    - **Property 4: Límites del pipeline**
    - **Validates: Requirements 3.3**
  - [ ]* 2.4 Write property test for Property 5: URL segura
    - **Property 5: URL segura**
    - **Validates: Requirements 3.2**
  - [ ]* 2.5 Pruebas de casos borde de URL
    - `file:`, `javascript:`, `[::1]`, `0.0.0.0`, credenciales en la URL y DNS hacia una IP privada
    - _Requirements: 3.2_

- [ ] 3. Ejecutores
  - [ ] 3.1 `sustituir` en `backend/playground/plantillas.py`
    - Una sola pasada con `re.sub`; solo claves conocidas; nada de `eval`, `format` ni Jinja
    - _Requirements: 4.5_
  - [ ]* 3.2 Write property test for Property 6: Sustitución segura
    - **Property 6: Sustitución segura**
    - **Validates: Requirements 4.5**
  - [ ] 3.3 Ejecutores de texto y url en `backend/playground/ejecutores/`
    - El ejecutor de url vuelve a validar la URL
    - _Requirements: 4.1, 4.2_
  - [ ] 3.4 Ejecutor de webhook
    - `httpx` sin redirecciones, `asyncio.timeout(tiempos.webhook_s)`, cuerpo como JSON (POST) o como parámetros (GET)
    - Con una respuesta distinta de 2xx o un error de conexión, el resultado es fallido con mensaje en español
    - _Requirements: 4.3, 4.5_
  - [ ] 3.5 Ejecutor de pipeline y despacho por `tipo` en `ejecutores/__init__.py`
    - Pasos en orden; el primer fallo detiene el pipeline; `asyncio.timeout(tiempos.pipeline_s)` da `tiempo_agotado`
    - _Requirements: 4.4_
  - [ ]* 3.6 Pruebas de ejecutores
    - Texto, url, webhook 2xx, 500, conexión rechazada y lento (0,05 s); pipeline que se detiene y que se vence (0,1 s)
    - _Requirements: 4.1, 4.2, 4.3, 4.4_

- [ ] 4. Checkpoint: modelos, validación y ejecutores
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 5. Confirmación, ejecución e historial
  - [ ] 5.1 `necesita_confirmacion` en `backend/playground/confirmacion.py`
    - _Requirements: 5.1, 5.2_
  - [ ] 5.2 `registrar` y `listar` en `backend/playground/historial.py`
    - Orden `fecha DESC` y luego `rowid DESC`; `limite` de 1 a 200
    - _Requirements: 6.1, 6.2_
  - [ ] 5.3 `asociar` y `ejecutar` en `backend/playground/acciones.py`
    - Orden: cancelado, después confirmación, después ejecución; `confirmado = true` guarda `confirmada = 1`
    - Se registra `ejecutada`, `fallida` o `cancelada`; `requiere_confirmacion` no se registra
    - _Requirements: 3.1, 5.1, 5.2, 6.1_
  - [ ]* 5.4 Write property test for Property 7: Sin confirmación no hay ejecución
    - **Property 7: Sin confirmación no hay ejecución**
    - **Validates: Requirements 5.1**
  - [ ]* 5.5 Pruebas de confirmación
    - Con `confirmado=true` se ejecuta; la segunda vez no pregunta; reemplazar la acción vuelve a pedir confirmación
    - _Requirements: 5.2_
  - [ ]* 5.6 Write property test for Property 8: Orden y aislamiento del historial
    - **Property 8: Orden y aislamiento del historial**
    - **Validates: Requirements 6.2**
  - [ ]* 5.7 Pruebas de ejemplo del historial en `test_historial.py`
    - Un registro de cada estado; `cancelado=true` no llama al transporte; `cancelado` gana sobre `confirmado`; texto cancelado
    - _Requirements: 6.1_

- [ ] 6. Gestos personales
  - [ ] 6.1 `registrar`, `listar` y `reconocer` en `backend/playground/gestos.py`
    - `grabaciones_insuficientes`, `secuencia_corta` y `gesto_duplicado`; rollback y `borrar_gesto` si Qdrant falla
    - Reconocer: mejor similitud por gesto, umbral `UMBRAL_ACCION`; nunca ejecuta
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 2.1, 2.2, 2.3_
  - [ ]* 6.2 Write property test for Property 1: Nombre duplicado por usuario
    - **Property 1: Nombre duplicado por usuario**
    - **Validates: Requirements 1.3**
  - [ ]* 6.3 Write property test for Property 2: Aislamiento por usuario
    - **Property 2: Aislamiento por usuario**
    - **Validates: Requirements 2.1**
  - [ ]* 6.4 Write property test for Property 9: Umbral de confianza
    - **Property 9: Umbral de confianza**
    - **Validates: Requirements 2.2, 2.3**
  - [ ]* 6.5 Pruebas de ejemplo de gestos
    - Payload exacto, nunca `senas_lsc`, menos de 5 grabaciones, rollback con Qdrant caído, listar solo del usuario
    - _Requirements: 1.1, 1.2, 1.4_

- [ ] 7. Router e integración
  - [ ] 7.1 Endpoints en `backend/playground/router.py`
    - `POST /gestos`, `GET /gestos`, `POST /gestos/reconocer`, `PUT /gestos/{id}/accion` (cuerpo como `dict`), `POST /acciones/{id}/ejecutar` y `GET /acciones/historial`
    - Exportar `router`, que `backend/main.py` ya monta
    - _Requirements: 1.1, 1.4, 2.1, 3.1, 4.1, 5.1, 6.2_
  - [ ]* 7.2 Pruebas de integración en `test_router.py`
    - Los 6 endpoints con `TestClient` y cada fila de la tabla de errores del diseño
    - _Requirements: 1.3, 2.3, 3.2, 3.3, 4.3, 5.1, 6.2_

- [ ] 8. Demo "AYUDA"
  - [ ] 8.1 `cargar_demo_ayuda` y el comando `python -m backend.playground.demo_ayuda`
    - Idempotente; lee `backend/data/demo/gesto_ayuda.json`; error claro sin `WEBHOOK_DEMO_URL`
    - _Requirements: 7.1_
  - [ ]* 8.2 Pruebas de la demo
    - _Requirements: 7.1_

- [ ] 9. Checkpoint final
  - Ensure all tests pass (`python -m pytest -q backend/tests`) and `ruff check backend/playground`, ask the user if questions arise.

## Notes
- Las tareas con `*` son opcionales (pruebas), pero son las que comprueban las propiedades del diseño.
- Persona 2 es dueña de `backend/core/` y `backend/main.py`; este plan solo los usa.
- Cambios en archivos compartidos (`.gitignore`, `tech.md`, `requirements.txt`) se avisan al equipo.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3", "1.5"] },
    { "id": 1, "tasks": ["1.4", "2.1", "3.1"] },
    { "id": 2, "tasks": ["1.6", "2.2", "2.3", "2.4", "2.5", "3.2", "3.3"] },
    { "id": 3, "tasks": ["1.7", "3.4", "5.1", "5.2"] },
    { "id": 4, "tasks": ["3.5"] },
    { "id": 5, "tasks": ["3.6", "4"] },
    { "id": 6, "tasks": ["5.3", "6.1"] },
    { "id": 7, "tasks": ["5.4", "5.5", "5.6", "5.7", "6.2", "6.3", "6.4", "6.5", "7.1"] },
    { "id": 8, "tasks": ["7.2", "8.1"] },
    { "id": 9, "tasks": ["8.2"] },
    { "id": 10, "tasks": ["9"] }
  ]
}
```
