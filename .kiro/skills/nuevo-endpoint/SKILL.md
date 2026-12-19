---
name: nuevo-endpoint
description: Agrega o cambia un endpoint de la API de Señas Vivas siguiendo el flujo contrato primero (openapi.yaml, esquemas Pydantic, router, prueba, tipos y mocks del frontend). Úsala cuando se pida crear, modificar o renombrar un endpoint.
---
# Nuevo endpoint (contrato primero)

1. Lee `contracts/openapi.yaml` y `.kiro/steering/contrato-api.md`. Confirma a qué parte pertenece el endpoint (lsc o playground).
2. Propón el cambio al contrato y espera aprobación. Prefiere agregar campos opcionales antes que romper los existentes.
3. Edita `contracts/openapi.yaml`.
4. Refleja los esquemas en `backend/core/schemas.py` con los mismos nombres de campo.
5. Implementa la ruta en `backend/<parte>/router.py` y la lógica en su módulo; errores con `{codigo, mensaje}` en español.
6. Escribe la prueba en `backend/tests/<parte>/`.
7. Actualiza `frontend/src/api/types.ts` y agrega un ejemplo en `frontend/src/api/mocks.ts`.
8. Avisa al equipo qué cambió y qué persona debe revisarlo.
