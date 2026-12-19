# Plan de implementación: lsc-core

> Borrador. TODO (2:00–2:30): regenerar o ajustar con Kiro después de revisar `design.md`.
> Las tareas 1 a 3 son las que desbloquean al Playground: terminarlas primero.

- [ ] 1. Base compartida
  - [ ] 1.1 `core/config.py` y `.env.example`
  - [ ] 1.2 `core/schemas.py` desde el contrato y `core/errors.py`
  - [ ] 1.3 `core/qdrant.py`: crear colecciones, guardar y buscar con filtros
  - [ ] 1.4 `main.py` montando los routers de `lsc` y `playground`
  - _Requisitos: 8.2_
- [ ] 2. Normalizador de puntos clave con pruebas (centrar en el torso, escalar por hombros, manos relativas a la muñeca)
  - _Requisitos: 1.1, 8.1_
- [ ] 3. `encoder.embed` con plan B; cargar el codificador entrenado si existe
  - _Requisitos: 8.1, 8.3_
- [ ] 4. Repositorio de prototipos: guardar grabaciones, prototipo, estados y validaciones
  - _Requisitos: 4.1, 4.2, 5.1, 5.2_
- [ ] 5. `POST /reconocer` con top 3 y umbral "desconocida"
  - _Requisitos: 1.1, 1.2, 1.3, 1.4_
- [ ] 6. `POST /senas`, `GET /senas` y `POST /senas/{id}/validar`
  - _Requisitos: 4.1, 4.3, 4.4, 5.1, 5.2_
- [ ] 7. `POST /frase` con Bedrock, caché y respaldo
  - _Requisitos: 2.1, 2.2, 2.3_
- [ ] 8. `POST /voz` con Polly
  - _Requisitos: 3.1, 3.2_
- [ ] 9. Carga de las 20 señas de cita médica
  - _Requisitos: 10.1_
- [ ] 10. `POST /practicar` con puntaje y diagnóstico
  - _Requisitos: 6.1, 6.2_
- [ ] 11. `POST /deletrear` con letras estáticas
  - _Requisitos: 7.1, 7.2_
- [ ] 12. `ml/evaluate.py` con precisión 5-shot sobre 15 señas no vistas
  - _Requisitos: 9.1_
