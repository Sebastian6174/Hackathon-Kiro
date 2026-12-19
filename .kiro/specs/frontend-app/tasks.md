# Plan de implementación: frontend-app

> Borrador. TODO (2:00–2:30): regenerar o ajustar con Kiro después de revisar `design.md`.
> Ejecutar las tareas desde aquí con "Start task" para que Kiro las marque.

- [ ] 1. Crear el proyecto Vite React-TS en `frontend/` y servir MediaPipe localmente
  - Copiar `holistic_landmarker.task` y el WASM a `frontend/public/models/`
  - _Requisitos: 1.4_
- [ ] 2. Tipos y mocks desde el contrato
  - [ ] 2.1 `api/types.ts` espejo de `contracts/openapi.yaml`
  - [ ] 2.2 `api/mocks.ts` con respuestas de ejemplo
  - [ ] 2.3 `api/client.ts` con tiempo máximo de 3 s y caída a mocks
  - _Requisitos: 8.1, 8.2_
- [ ] 3. Cámara y puntos clave
  - [ ] 3.1 `useCamera.ts` con manejo de permiso negado
  - [ ] 3.2 `holistic.ts` y `LandmarkOverlay.tsx`
  - _Requisitos: 1.1, 1.2, 1.3_
- [ ] 4. Segmentador por botón y por pausa, con pruebas
  - _Requisitos: 2.1, 2.2, 2.3, 2.4_
- [ ] 5. Layout, tema accesible e Inicio
  - _Requisitos: 9.1, 9.2, 9.3_
- [ ] 6. Página Conversar con glosas, "No conozco esta seña", frase y voz
  - _Requisitos: 3.1, 3.2, 3.3, 3.4, 3.5_
- [ ] 7. Página Enseñar con progreso 1 a 5 y lista por validar
  - _Requisitos: 4.1, 4.2, 4.3_
- [ ] 8. Página Playground: grabar gesto, asociar acción, aviso de 2 s, historial
  - _Requisitos: 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_
- [ ] 9. Página Practicar con video de referencia, puntaje y consejo
  - _Requisitos: 5.1, 5.2_
- [ ] 10. Página Deletreo con confirmación SÍ/NO
  - _Requisitos: 6.1, 6.2, 6.3_
- [ ] 11. Integración con el backend real (punto de control 3:15)
  - _Requisitos: 3.1, 4.2, 7.1_
