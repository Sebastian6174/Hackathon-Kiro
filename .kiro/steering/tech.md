---
inclusion: always
---
# Stack técnico

| Capa | Tecnología | Notas |
| --- | --- | --- |
| Frontend | React + Vite + TypeScript estricto | Carpeta `frontend/` |
| Puntos clave | `@mediapipe/tasks-vision` ^1.5.0 (HolisticLandmarker; respaldo HandLandmarker + PoseLandmarker) en el navegador | Modelos y WASM servidos localmente desde `frontend/public/models`, sin CDN. `npm run modelos` los deja en su sitio |
| Backend | Python 3.11 + FastAPI + Pydantic v2 | Carpeta `backend/` |
| ML | PyTorch. Codificador GRU, vectores de 128 dimensiones, distancia coseno | Carpeta `ml/` |
| Letras | MLP pequeño (PyTorch o scikit-learn) entrenado con LSC70 | |
| Vectores | Qdrant con `qdrant-client` | Docker en la demo (`docker-compose.yml`) |
| LLM | Amazon Bedrock (API Converse) con `boto3` | Glosas a frase en español |
| Voz | Amazon Polly con `boto3`; respaldo: `speechSynthesis` del navegador | |
| Webhooks | `httpx` con tiempo máximo | Solo desde el playground |
| Pruebas | `pytest` en el backend, `vitest` en el frontend | |
| Pruebas de propiedades | `hypothesis` en el backend (solo desarrollo) | |
| Lint | `ruff` en Python, `eslint` en TypeScript | |
| Interfaz | `react-router-dom`, `framer-motion`, `@fontsource/inter`, `@fontsource/archivo` | Rutas, animaciones y tipografías servidas localmente (sin CDN). Estilos con CSS Modules, sin Tailwind |
| Cámara | `navigator.mediaDevices` (getUserMedia) | Cámara del dispositivo con selector. El video no sale de la ventana |

## Reglas
- El frontend envía al backend solo puntos clave crudos de MediaPipe, nunca imágenes ni video.
- La normalización de puntos clave vive en un solo lugar: `backend/lsc/normalizer.py`. `ml/` la importa
  para que entrenamiento e inferencia usen exactamente la misma transformación.
- Todo endpoint sigue el contrato: #[[file:contracts/openapi.yaml]]
- Configuración por variables de entorno (`.env`, ver `.env.example`). Nunca claves en el código, en los logs ni en `.kiro/`.
- Las credenciales de AWS solo las usa el backend; el frontend nunca llama a Bedrock ni a Polly.
- Cada función nueva lleva su prueba.
- No agregar dependencias nuevas sin anotarlas en esta tabla y en `backend/requirements.txt` o `frontend/package.json`.

## Comandos
- Qdrant: `docker compose up -d qdrant`
- Backend: `uvicorn backend.main:app --reload --port 8000`
- Frontend: `npm --prefix frontend run dev`
- Pruebas backend: `python -m pytest -q backend/tests`
- Pruebas frontend: `npm --prefix frontend run test`
- Evaluación del modelo: `python ml/evaluate.py --signs-held-out 15 --shots 5`
