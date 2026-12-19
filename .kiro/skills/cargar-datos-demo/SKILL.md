---
name: cargar-datos-demo
description: Prepara el entorno de la demo de Señas Vivas (Qdrant arriba, colecciones creadas, 20 señas de cita médica validadas, gestos y pipeline AYUDA del playground) y verifica que cada módulo responde. Úsala antes de un ensayo o de la presentación.
---
# Cargar datos de demo

1. Verifica que Qdrant responde en `QDRANT_URL` (`docker compose up -d qdrant` si no).
2. Crea las colecciones `senas_lsc`, `gestos_personales` y `letras_lsc` si no existen.
3. Ejecuta la carga de las 20 señas de cita médica (`backend/lsc/datos_demo.py`) como validadas.
4. Ejecuta la carga del pipeline AYUDA (`backend/playground/demo_ayuda.py`). Confirma que `WEBHOOK_DEMO_URL` apunta a un canal de prueba.
5. Llama a `/reconocer`, `/frase`, `/gestos/reconocer` y `/acciones/historial` con datos de ejemplo y reporta qué responde cada uno.
6. No borres colecciones con datos sin preguntar.
