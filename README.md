<p align="center">
  <img src="docs/iris-hero.svg" alt="Iris — Accesibilidad en lengua de señas, automatización y asistente Loto" width="100%" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Plataforma-Windows%2010%2F11-14161B?style=flat-square&logo=windows&logoColor=D7FF3F" alt="Windows" />
  <img src="https://img.shields.io/badge/Frontend-React%2019%20%2B%20Tauri%20v2-14161B?style=flat-square&logo=tauri&logoColor=D7FF3F" alt="React + Tauri" />
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%2B%20Qdrant%20%2B%20Vosk-14161B?style=flat-square&logo=fastapi&logoColor=D7FF3F" alt="FastAPI" />
  <a href="LICENSE">
    <img src="https://img.shields.io/badge/Licencia-MIT%20No%20Comercial-1D2212?style=flat-square&color=D7FF3F&labelColor=14161B" alt="Licencia MIT No Comercial" />
  </a>
</p>

**Iris** es una aplicación de escritorio gratuita para Windows que une accesibilidad en **lengua de señas en tiempo real**, **automatización por gestos y comandos de voz sin conexión a internet**, un **editor visual de flujos** y **Loto**, un asistente visual y por voz capaz de operar aplicaciones, archivos y herramientas externas mediante **MCP**.

---

## Módulos principales

<p align="center">
  <img src="docs/iris-modulos.svg" alt="Módulos principales de Iris" width="100%" />
</p>

- **Traducir y Biblioteca de señas:** Detecta gestos desde la cámara con MediaPipe Holistic, compara secuencias vectoriales en Qdrant, construye frases naturales y permite registrar, editar o eliminar tus propias señas.
- **Modo Videollamada (Meet, Teams y Zoom):** Proyecta una **cámara virtual** con subtítulos superpuestos en tiempo real y enruta la síntesis de voz neural hacia un **micrófono virtual** para que personas sordas o con dificultad del habla puedan participar en llamadas con voz clara.
- **Atajos por gestos y voz 100 % offline:** Ejecuta acciones del sistema al reconocer un gesto o una frase en español usando **Vosk embebido** (sin depender de internet ni paquetes de voz de Windows), con filtro de ruido configurable y confirmación flotante sobre cualquier ventana.
- **Editor visual de Flujos:** Permite diseñar automatizaciones encadenando bloques de aplicaciones, URLs, atajos de teclado, comandos, peticiones HTTP/API, condicionales (*Sí / No*), bucles de repetición y herramientas MCP. Los flujos guardados pueden asociarse a gestos, a comandos de voz o invocarse directamente desde Loto.
- **Asistente Loto:** Asistente por voz y lectura de pantalla compatible con **Google Gemini**, **Anthropic Claude**, **OpenAI**, **OpenRouter** y **Ollama local**. Se activa desde cualquier ventana de Windows mediante atajo global (`Ctrl + Alt + P`), muestra una píldora flotante nativa y puede ejecutar directamente cualquiera de tus Flujos guardados.
- **Ajustes organizados por pestañas:** Búsqueda global de preferencias, gestión centralizada de **Claves API** en caché local, configuración de voces bilingües (español + inglés), filtros de cámara, atajos de teclado y servidores **MCP**.

---

## Arquitectura y tecnologías

<p align="center">
  <img src="docs/iris-arquitectura.svg" alt="Arquitectura técnica de Iris" width="100%" />
</p>

| Capa | Tecnologías | Rol |
| --- | --- | --- |
| **Escritorio nativo** | Tauri v2, Rust, Win32 API / WinForms GDI+ | Ventana sin bordes personalizados, atajos globales en segundo plano, arranque con Windows, píldora flotante TopMost y modales sobre pantalla. |
| **Interfaz** | React 19, TypeScript, Vite, CSS Modules | Vistas de Traducir, Biblioteca, Atajos, Editor visual de Flujos, Loto y Ajustes con pestañas y buscador global. |
| **Visión por cámara** | MediaPipe Holistic, Web Worker + filtros de imagen | Extracción de landmarks de manos y pose con suavizado, ajustes de brillo/contraste/saturación y transmisión de baja latencia a cámara virtual. |
| **Backend local** | Python 3.11+, FastAPI, Uvicorn, Pydantic v2, SQLite | API REST y WebSockets locales (`127.0.0.1:8001`), gestión de señas, flujos, MCP y motor de ejecución de Loto. |
| **Memoria vectorial** | Qdrant (embebido o servidor) | Almacenamiento y búsqueda por similitud de embeddings de señas y gestos personales. |
| **Voz offline y TTS** | Vosk (`vosk-model-small-es-0.42`), Edge Neural TTS | Reconocimiento de voz offline en español con normalización bilingüe y lectura en voz alta con voces neurales ES / ES+EN. |
| **Videollamadas** | `pyvirtualcam` (OBS Virtual Camera), VB-Cable | Salida de video con subtítulos y canal de micrófono virtual para plataformas de reunión. |
| **Automatización e IA** | Proveedores multi-modelo + Cliente MCP (`stdio` / HTTP) | Control visual de pantalla, edición de archivos, dibujo, ejecución controlada de terminal y conexión a servidores MCP externos. |

### Estructura del repositorio

```text
├── frontend/          # Aplicación React + Vite + MediaPipe + pruebas Vitest
├── backend/
│   ├── agente/        # Motor multi-modelo Loto, herramientas de escritorio y cliente MCP
│   ├── core/          # Configuración y conexión a Qdrant
│   ├── lsc/           # Traducción de señas, STT offline (Vosk), TTS neural y cámara virtual
│   └── playground/    # Gestos personales, acciones seguras y SQLite
├── src-tauri/         # Contenedor de escritorio Tauri v2 (Rust), instalador NSIS e iconos
├── scripts/           # Scripts de empaquetado (PyInstaller + compilación de instalador)
├── docs/              # Diagramas vectoriales y documentación
├── LICENSE            # Licencia MIT No Comercial (libre uso sin fines de lucro)
└── README.md
```

---

## Instalación y uso

### Opción 1: Instalador de Windows (recomendado para usuarios)

Si solo deseas usar **Iris** sin instalar Python ni Node.js:

1. Descarga el instalador **`Iris_0.1.0_x64-setup.exe`** desde la sección de *Releases* (o compílalo con la Opción 2).
2. Ejecuta el asistente de instalación y acepta los términos de uso.
3. Al abrir **Iris**, el motor local y el reconocimiento de voz offline (Vosk) se inician automáticamente en segundo plano.

> **Nota para videollamadas:** Si quieres enviar la voz sintetizada y el video con subtítulos a Google Meet, Teams o Zoom, instala [VB-Cable](https://vb-audio.com/Cable/) (para micrófono virtual) y [OBS Studio](https://obsproject.com/) (solo el driver de Cámara Virtual), y actívalos desde **Ajustes → Voz y audio / Cámara**.

---

### Opción 2: Instalación para desarrollo

#### Requisitos previos
- **Windows 10 / 11** (64 bits)
- **Python 3.11+**
- **Node.js 20+** y `npm`
- **Rust** ([rustup.rs](https://rustup.rs)) y *Microsoft C++ Build Tools* (solo si deseas ejecutar o compilar la app de escritorio Tauri)

#### 1. Clonar y configurar variables de entorno
```powershell
git clone <URL_DEL_REPOSITORIO>
cd iris
copy .env.example .env
```

#### 2. Instalar dependencias del backend (Python)
```powershell
pip install -r backend/requirements.txt
```

#### 3. Instalar dependencias del frontend y Tauri
```powershell
npm install
npm --prefix frontend install
```

#### 4. Ejecutar en modo desarrollo

En una terminal, levanta el backend local en el puerto `8001`:
```powershell
python -m uvicorn backend.main:app --reload --port 8001
```

En una segunda terminal, ejecuta la interfaz:
- **En navegador:**
  ```powershell
  npm --prefix frontend run dev
  ```
- **Como app de escritorio (Windows / Tauri):**
  ```powershell
  npm run escritorio
  ```

#### 5. Compilar el instalador `.exe` autocontenido
```powershell
npm run escritorio:compilar
```
El instalador NSIS se genera en `src-tauri/target/release/bundle/nsis/`.

#### 6. Configurar claves API (opcional para Loto en la nube)
Abre **Iris → Ajustes → Claves API** y guarda tus claves para **Gemini**, **Claude**, **OpenAI** o **OpenRouter** (se almacenan únicamente en la caché local de tu equipo). Si prefieres trabajar 100 % local sin claves, instala [Ollama](https://ollama.com/) y selecciona **Ollama** como proveedor en Loto.

---

## Pruebas

```powershell
# Pruebas de backend
python -m pytest backend/tests/ -q

# Pruebas unitarias, lint y build de frontend
npm --prefix frontend test
npm --prefix frontend run lint
npm --prefix frontend run build
```

---

## Estado actual del proyecto

| Área | Estado | Detalle |
| --- | --- | --- |
| **Traducción y registro de señas** | Funcional | Detección en vivo con MediaPipe, almacenamiento vectorial en Qdrant y biblioteca editable. |
| **Modo Videollamada (Cámara + Mic virtual)** | Funcional | Subtítulos sobre cámara virtual y salida de audio hacia dispositivos virtuales (VB-Cable). |
| **Atajos por gestos y voz offline** | Funcional | Reconocimiento en español con Vosk embebido, filtro de ruido y confirmación flotante. |
| **Editor visual de Flujos** | Funcional | Bloques de apps, URLs, teclas, APIs HTTP, condicionales, bucles y herramientas MCP. |
| **Asistente Loto** | Funcional | Multi-modelo (nube + Ollama local), visión de pantalla, píldora flotante nativa, ejecución directa de Flujos y borrado de contexto por voz. |
| **Instalador de escritorio Windows (.exe)** | Funcional | Empaquetado NSIS con backend Python y modelo Vosk embebidos. |
| **Vocabulario base ampliado de LSC** | En progreso | Ampliación continua del diccionario preentrenado y calibración de gestos dinámicos. |
| **Soporte macOS / Linux** | Planificado | Actualmente los módulos de automatización nativa y píldora flotante están orientados a Windows. |

---

## Licencia

Este proyecto se distribuye bajo la licencia **MIT No Comercial (MIT-NC)** — consulta el archivo [`LICENSE`](LICENSE) para el texto completo.

En resumen:
- **Permitido:** usar, copiar, modificar, estudiar, compartir y distribuir el software de forma gratuita manteniendo la atribución y el aviso de licencia.
- **No permitido:** vender el software, cobrar por su uso o distribución, o integrarlo en productos o servicios comerciales con fines de lucro sin autorización escrita previa.
