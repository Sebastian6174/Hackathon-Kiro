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

## Cómo usamos Kiro
> TODO: completar con la skill `documentar-uso-kiro` antes de entregar. Solo uso real.

### Specs
- TODO: `frontend-app`, `lsc-core`, `playground-acciones`: tareas completadas y qué se generó con Kiro.
### Steering
- TODO: `product`, `tech`, `structure` (siempre), `dominio-lsc` (auto), `contrato-api` y `seguridad-acciones` (fileMatch), `plan-evento` (manual).
### Hooks
- TODO: `pruebas-backend`, `lint-frontend`, `evaluar-modelo`, `contrato-sincronizado`, `seguridad-playground`, `verificar-tarea`, `proteger-comandos`.
### Skills
- TODO: `nuevo-endpoint`, `revisar-accesibilidad-sorda`, `cargar-datos-demo`, `documentar-uso-kiro`.
### MCP
- TODO: `aws-docs`, `qdrant-memoria`.
### Powers
- TODO: AWS Core, Siteimprove Accessibility.
### Modos de chat
- TODO: Spec, Supervised, Bug Fix y Plan: cuándo los usamos.

## Créditos y licencias
> TODO: LSC-54, LSC50 (CC BY-NC-ND 4.0), LSC70 y las personas sordas que grabaron y validaron las señas.
