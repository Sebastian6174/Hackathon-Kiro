---
name: revisar-accesibilidad-sorda
description: Revisa pantallas y componentes React del frontend para personas sordas y oyentes que aprenden LSC (texto visible para todo audio, contraste, estados visuales de cámara y grabación, teclado). Úsala al crear o revisar páginas en frontend/src/pages o componentes.
---
# Revisión de accesibilidad para personas sordas

Revisa y reporta antes de editar:

1. **Nada solo por audio:** todo lo que `speech/speak.ts` lee debe verse en pantalla al mismo tiempo, en letra grande.
2. **Estados visuales:** cámara activa, manos detectadas, grabando y procesando se muestran con ícono y texto, no solo con color.
3. **Contraste:** textos y botones con contraste AA como mínimo.
4. **Teclado:** todos los botones se pueden usar con Tab y Enter; foco visible.
5. **Mensajes:** en español de Colombia, cortos y directos. "No conozco esta seña" en lugar de mensajes técnicos.
6. **Etiquetas:** cada campo de formulario del Playground tiene `<label>`.
7. **Playground:** se indica que los gestos personales no son señas de LSC.

Entrega una lista de hallazgos con archivo y línea, y propón los cambios. Edita solo después de la aprobación.
