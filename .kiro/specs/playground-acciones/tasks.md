# Plan de implementación: playground-acciones

> Borrador. TODO (2:00–2:30): regenerar o ajustar con Kiro después de revisar `design.md`.
> Las tareas 1 a 4 no dependen de lsc-core: empezar por ellas.

- [ ] 1. Modelos de acción con lista blanca (texto, url, webhook, pipeline) y pruebas
  - _Requisitos: 3.1, 3.3_
- [ ] 2. Validación de URLs seguras con pruebas
  - _Requisitos: 3.2_
- [ ] 3. Ejecutores
  - [ ] 3.1 texto y url
  - [ ] 3.2 webhook con `httpx` y tiempo máximo de 5 s
  - [ ] 3.3 pipeline con tiempo máximo de 10 s y sustitución segura de variables
  - _Requisitos: 4.1, 4.2, 4.3, 4.4, 4.5_
- [ ] 4. Confirmación e historial
  - _Requisitos: 5.1, 5.2, 6.1, 6.2_
- [ ] 5. Registrar y reconocer gestos con `embed` y `core.qdrant` (plan B hasta que lsc-core entregue)
  - _Requisitos: 1.1, 1.2, 1.3, 2.1, 2.2, 2.3_
- [ ] 6. Router con los endpoints del contrato
  - _Requisitos: 1.1, 2.1, 3.1, 5.1, 6.2_
- [ ] 7. Pipeline de demo "AYUDA"
  - _Requisitos: 7.1_
