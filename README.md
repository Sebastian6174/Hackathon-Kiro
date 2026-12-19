# Señas Vivas

Herramienta de Lengua de Señas Colombiana (LSC) que la comunidad sorda enseña, que enseña a los oyentes y
que convierte señas en acciones. Proyecto para la Kirothon (AWS SBG Univalle, 19 de diciembre de 2026).

> TODO: una frase del problema (500.000 personas sordas, 72 intérpretes en el RENI) y una captura de la app.

## Módulos
Conversar · Enseñar · Practicar · Deletreo · Playground. Ver `.kiro/steering/product.md`.

## Estructura
| Carpeta | Qué hay | Dueño |
| --- | --- | --- |
| `frontend/` | React + Vite + MediaPipe | Persona 1 |
| `backend/core/`, `backend/lsc/`, `ml/` | Traductor de LSC | Persona 2 |
| `backend/playground/` | Gestos personales y acciones | Persona 3 |
| `contracts/openapi.yaml` | Contrato de la API | Todos |

Reparto y reglas de trabajo: [`docs/marco-de-trabajo.md`](docs/marco-de-trabajo.md).

## Cómo ejecutar
> TODO: completar cuando cada parte funcione.
1. `copy .env.example .env` y completar los valores.
2. `docker compose up -d qdrant`
3. `pip install -r backend/requirements.txt` y `uvicorn backend.main:app --reload --port 8000`
4. `npm --prefix frontend install` y `npm --prefix frontend run dev`

## Ejecutar

**Web**
1. `docker compose up -d qdrant`
2. `uvicorn backend.main:app --reload --port 8000`
3. `npm --prefix frontend install` y `npm --prefix frontend run dev` (http://localhost:5173)

**Escritorio (Windows)**
1. Instala Rust con [rustup](https://rustup.rs) y las *Microsoft C++ Build Tools* (MSVC).
2. `npm install` en la raíz y `npm --prefix frontend install`.
3. `npm run escritorio` (en desarrollo) o `npm run escritorio:compilar` (instalador). El backend y Qdrant deben estar encendidos.

## Playground (gestos personales y acciones)
Cada usuario graba gestos propios (no son señas de LSC) y les asocia una acción. Los gestos son privados:
viven en la colección `gestos_personales` de Qdrant, filtrados por usuario, y sus datos en `DATA_DIR/playground.db` (SQLite).

- **Acciones permitidas:** `texto` (pantalla grande o voz), `url` (el frontend la abre), `webhook` (POST o GET a una URL `https`
  pública) y `pipeline` (hasta 5 de las anteriores en orden).
- **Seguridad:** solo se dispara con confianza de 0,85 o más; `webhook` y `pipeline` piden confirmación la primera vez;
  5 s por webhook y 10 s por pipeline; toda ejecución queda en el historial.
- **Endpoints:** `POST /gestos`, `GET /gestos`, `POST /gestos/reconocer`, `PUT /gestos/{id}/accion`,
  `POST /acciones/{id}/ejecutar` y `GET /acciones/historial`. Todos piden el encabezado `X-Usuario-Id`.

**Correrlo para el frontend**
1. En `.env`: `CORS_ORIGENES=http://localhost:5173` y, para la demo, `WEBHOOK_DEMO_URL=https://...`.
2. `docker compose up -d qdrant` y `uvicorn backend.main:app --reload --port 8000`. El router del playground se monta solo.
3. En `frontend/.env`: `VITE_API_URL=http://localhost:8000`, `VITE_MODO_DEMO=false` y `VITE_USUARIO_ID=u_demo`.
4. Opcional, gesto de demo "AYUDA": `python -m backend.playground.demo_ayuda --usuario u_demo`.

**Flujo en el frontend:** reconocer el gesto → si hay `coincidencia` con acción, aviso de 2 s con opción de cancelar →
`POST /acciones/{accion.id}/ejecutar` → si responde `requiere_confirmacion`, pedir confirmación y repetir con
`confirmado: true` (o `cancelado: true`).

Detalle completo, ejemplos y errores: [`backend/playground/README.md`](backend/playground/README.md).
Documentación interactiva con el backend encendido: http://localhost:8000/docs.

## Cómo usamos Kiro
> TODO: completar con la skill `documentar-uso-kiro` antes de entregar. Solo uso real.

### Specs
Dividimos el proyecto en tres specs, una por persona, que comparten `contracts/openapi.yaml`.
Cada persona cuenta cómo usó Kiro para completar la suya.

#### `frontend-app` (Persona 1 · Frontend)
- TODO: tipo de spec, cómo se escribieron requisitos, diseño y tareas, y cómo se ejecutaron.
- Estado en `tasks.md`: 17 casillas marcadas, ninguna pendiente.

#### `lsc-core` (Persona 2 · Backend Traductor)
- TODO: tipo de spec, cómo se escribieron requisitos, diseño y tareas, y cómo se ejecutaron.
- Estado en `tasks.md`: 15 casillas marcadas y 3 pendientes.

#### `playground-acciones` (Persona 3 · Backend Gestos)
- **Tipo:** spec de funcionalidad con flujo *requirements-first* (requisitos → diseño → tareas).
- **Los tres documentos antes de programar:**
  1. `requirements.md`: 7 requisitos con 20 criterios de aceptación (registrar y reconocer gestos, lista blanca
     de acciones, ejecución, confirmación, historial y demo "AYUDA").
  2. `design.md`: módulos, modelo SQLite, flujo de ejecución, tabla de errores y 9 propiedades de corrección.
  3. `tasks.md`: tareas enlazadas a los requisitos, con checkpoints y pruebas de propiedades marcadas como opcionales.
- **Validación:** revisamos y ajustamos los tres documentos contra el contrato antes de ejecutar. Por ejemplo,
  se agregó el criterio 1.4 (`GET /gestos`) al ver que el frontend necesitaba listar "Mis gestos".
- **Ejecución:** con todo validado usamos *Run all tasks*. Kiro ejecutó cada tarea con un subagente, en paralelo
  cuando las dependencias lo permitían, y los checkpoints corrieron `pytest` y `ruff`.
  Resultado: 19 de 19 tareas obligatorias hechas y 224 pruebas del backend pasando tras el merge con `main`.
- **Apoyos durante la ejecución:** el steering `seguridad-acciones` y el hook `seguridad-playground` revisaron cada
  archivo de `backend/playground/` (lista blanca, URLs `https`, tiempos máximos y nada de `eval` ni `subprocess`).
  La única excepción, la lectura del archivo de la demo, se consultó con la persona antes de aceptarla.
- **Pendiente:** las 17 tareas opcionales (pruebas de propiedades con `hypothesis` y pruebas extra).
### Steering
- TODO: `product`, `tech`, `structure` (siempre), `dominio-lsc` (auto), `contrato-api` y `seguridad-acciones` (fileMatch), `plan-evento` (manual).
### Hooks
- TODO: `pruebas-backend`, `lint-frontend`, `evaluar-modelo`, `contrato-sincronizado`, `seguridad-playground`, `verificar-tarea`, `proteger-comandos`.
### Skills
- TODO: `nuevo-endpoint`, `revisar-accesibilidad-sorda`, `cargar-datos-demo`, `documentar-uso-kiro`.
### MCP
- `power-figma-figma`: servidor MCP remoto (HTTP) en `https://mcp.figma.com/mcp`, registrado por el Power de Figma
  en la configuración de usuario de Kiro (`~/.kiro/settings/mcp.json`). Se autentica con la cuenta de Figma por el navegador (OAuth), así que el archivo no
  guarda claves ni tokens. Lo usamos para leer las pantallas de "Señas Vivas — Pantallas de escritorio".
- TODO: `aws-docs`, `qdrant-memoria` (confirmar cuáles quedaron configurados).
### Powers
- **Figma** (instalado): sirve para pasar las pantallas de escritorio diseñadas en Figma a React. Trae tres guías:
  `implement-design` (diseño a código), `code-connect-components` (enlazar componentes de Figma con código) y
  `create-design-system-rules` (reglas de diseño del proyecto). Flujo previsto para `frontend/src/pages/`:
  1. Copiar el enlace de un frame (no de la página completa) en Figma.
  2. `get_design_context` entrega layout, tipografía, colores y espaciado. `get_screenshot` entrega la imagen de referencia.
  3. Se traduce a los componentes y tokens del proyecto y se valida contra la captura.
  4. Se revisa con la skill `revisar-accesibilidad-sorda`.
  Estado: instalado y registrado en el MCP; falta autenticar la cuenta de Figma antes de la primera implementación.
- TODO: AWS Core, Siteimprove Accessibility (confirmar con el equipo si se instalaron).
### Modos de chat
- TODO: Spec, Supervised, Bug Fix y Plan: cuándo los usamos.

## Créditos y licencias
> TODO: LSC-54, LSC50 (CC BY-NC-ND 4.0), LSC70 y las personas sordas que grabaron y validaron las señas.
