$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

Write-Host "=== 1/3 Verificando PyInstaller ===" -ForegroundColor Cyan
python -m PyInstaller --version 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "Instalando PyInstaller..." -ForegroundColor Yellow
    python -m pip install --upgrade pyinstaller
    if ($LASTEXITCODE -ne 0) { throw "No se pudo instalar PyInstaller." }
}

Write-Host "=== 2/3 Compilando sidecar del backend (sin Docker ni Python externo) ===" -ForegroundColor Cyan
$carpetaDist = Join-Path $raiz "src-tauri\resources"
New-Item -ItemType Directory -Force -Path $carpetaDist | Out-Null

$nombreSidecar = "senas-vivas-backend"
python -m PyInstaller `
    --noconfirm `
    --clean `
    --onedir `
    --noconsole `
    --name $nombreSidecar `
    --contents-directory "_internal" `
    --distpath $carpetaDist `
    --workpath (Join-Path $raiz "build\pyinstaller") `
    --specpath (Join-Path $raiz "build\pyinstaller") `
    --paths $raiz `
    --add-data "$(Join-Path $raiz 'ml\modelos\encoder.npz');ml\modelos" `
    --add-data "$(Join-Path $raiz 'ml\modelos\letras.npz');ml\modelos" `
    --add-data "$(Join-Path $raiz 'ml\modelos\vosk-model-small-es-0.42');ml\modelos\vosk-model-small-es-0.42" `
    --add-data "$(Join-Path $raiz 'ml\modelos\moonshine-small-streaming-es');ml\modelos\moonshine-small-streaming-es" `
    --add-data "$(Join-Path $raiz 'backend\lsc\prompts\glosas_a_frase.md');backend\lsc\prompts" `
    --collect-binaries "vosk" `
    --collect-binaries "moonshine_voice" `
    --collect-binaries "pyvirtualcam" `
    --hidden-import "vosk" `
    --hidden-import "moonshine_voice" `
    --hidden-import "google_crc32c" `
    --hidden-import "backend.lsc.stt_moonshine" `
    --hidden-import "backend.lsc.stt_nube" `
    --hidden-import "websockets" `
    --hidden-import "edge_tts" `
    --hidden-import "pyvirtualcam" `
    --hidden-import "mcp" `
    --hidden-import "mss" `
    --hidden-import "PIL.Image" `
    --hidden-import "PIL.ImageDraw" `
    --hidden-import "PIL.ImageFont" `
    --hidden-import "win32gui" `
    --hidden-import "win32con" `
    --hidden-import "win32com.client" `
    --hidden-import "pythoncom" `
    --hidden-import "backend.main" `
    --hidden-import "backend.core.auditoria" `
    --hidden-import "backend.core.boveda" `
    --hidden-import "backend.core.memoria" `
    --hidden-import "backend.core.seguridad" `
    --hidden-import "backend.agente.router" `
    --hidden-import "backend.agente.estado_tarea" `
    --hidden-import "backend.agente.herramientas_pro" `
    --hidden-import "backend.agente.seguridad_agente" `
    --hidden-import "backend.playground.router" `
    --hidden-import "uvicorn.logging" `
    --hidden-import "uvicorn.loops.auto" `
    --hidden-import "uvicorn.protocols.http.auto" `
    --hidden-import "uvicorn.protocols.websockets.auto" `
    --hidden-import "uvicorn.lifespan.on" `
    --exclude-module "torch" `
    --exclude-module "sklearn" `
    --exclude-module "scipy" `
    --exclude-module "joblib" `
    --exclude-module "boto3" `
    --exclude-module "botocore" `
    --exclude-module "s3transfer" `
    --exclude-module "matplotlib" `
    --exclude-module "tkinter" `
    --exclude-module "gradio" `
    --exclude-module "pygame" `
    --exclude-module "tensorflow" `
    --exclude-module "tensorboard" `
    --exclude-module "keras" `
    --exclude-module "transformers" `
    --exclude-module "datasets" `
    --exclude-module "accelerate" `
    --exclude-module "diffusers" `
    --exclude-module "pandas" `
    --exclude-module "pyarrow" `
    --exclude-module "polars" `
    --exclude-module "nltk" `
    --exclude-module "spacy" `
    --exclude-module "jax" `
    --exclude-module "flax" `
    --exclude-module "sympy" `
    --exclude-module "triton" `
    --exclude-module "onnx" `
    --exclude-module "onnxruntime" `
    --exclude-module "numba" `
    --exclude-module "llvmlite" `
    --exclude-module "ultralytics" `
    --exclude-module "timm" `
    --exclude-module "huggingface_hub" `
    --exclude-module "tokenizers" `
    --exclude-module "safetensors" `
    --exclude-module "IPython" `
    --exclude-module "jupyter" `
    --exclude-module "notebook" `
    --exclude-module "pytest" `
    --exclude-module "mypy" `
    --exclude-module "ruff" `
    --exclude-module "django" `
    --exclude-module "lxml" `
    --exclude-module "cv2" `
    --exclude-module "torchvision" `
    --exclude-module "torchaudio" `
    backend\sidecar_entry.py

if ($LASTEXITCODE -ne 0) { throw "Falló la compilación del sidecar Python." }

Write-Host "=== 3/3 Compilando instalador NSIS de Iris (.exe) ===" -ForegroundColor Cyan
$env:CARGO_BUILD_JOBS = "2"
npx tauri build --bundles nsis
if ($LASTEXITCODE -ne 0) { throw "Falló la compilación del instalador Tauri." }

$instalador = Get-ChildItem -Path (Join-Path $raiz "src-tauri\target\release\bundle\nsis") -Filter "*.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
if ($instalador) {
    $mb = [math]::Round($instalador.Length / 1MB, 1)
    Write-Host ""
    Write-Host "Instalador generado correctamente ($mb MB):" -ForegroundColor Green
    Write-Host $instalador.FullName -ForegroundColor White
}
