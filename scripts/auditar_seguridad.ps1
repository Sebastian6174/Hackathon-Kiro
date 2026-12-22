# Script de verificación continua de seguridad de Iris (OWASP Top 10 + ISO 27001 + ISO 25010).
# Ejecutar antes de compilar un nuevo instalador .exe.
$ErrorActionPreference = "Stop"

$raiz = Split-Path -Parent $PSScriptRoot
Set-Location $raiz

Write-Host "=== 1/4 Verificando higiene de repositorio (.env no rastreado y CSP activa) ===" -ForegroundColor Cyan
$envRastreado = git ls-files .env 2>$null
if ($envRastreado) {
    throw "ERROR CRÍTICO: el archivo .env está rastreado en git."
}
$tauriConf = Get-Content -Raw -Encoding UTF8 "src-tauri/tauri.conf.json" | ConvertFrom-Json
$csp = $tauriConf.app.security.csp
if (-not ($csp -is [string]) -or ($csp -notmatch "default-src 'self'") -or ($csp -notmatch "object-src 'none'")) {
    throw "Falló verificación de CSP en src-tauri/tauri.conf.json."
}
Write-Host "CSP estricta verificada OK" -ForegroundColor Green

Write-Host "=== 2/4 Ejecutando suites de pruebas de seguridad Backend (Fases 1, 2 y 3) ===" -ForegroundColor Cyan
python -m pytest backend/tests/core/test_seguridad_fase1.py backend/tests/core/test_seguridad_fase2.py backend/tests/core/test_seguridad_fase3.py -q
if ($LASTEXITCODE -ne 0) { throw "Fallaron las pruebas de seguridad del backend." }

Write-Host "=== 3/4 Ejecutando pruebas de seguridad Frontend y npm audit (producción) ===" -ForegroundColor Cyan
npm --prefix frontend test -- src/api/seguridad.test.ts
if ($LASTEXITCODE -ne 0) { throw "Fallaron las pruebas de seguridad del frontend." }
npm --prefix frontend audit --omit=dev --audit-level=high
if ($LASTEXITCODE -ne 0) { throw "Se detectaron vulnerabilidades HIGH/CRITICAL en dependencias de producción npm." }

Write-Host "=== 4/4 Ejecutando pruebas de seguridad Rust/Tauri ===" -ForegroundColor Cyan
$env:CARGO_BUILD_JOBS = "2"
cargo test --manifest-path src-tauri/Cargo.toml --lib pruebas_seguridad
if ($LASTEXITCODE -ne 0) { throw "Fallaron las pruebas de seguridad en Rust." }

Write-Host ""
Write-Host "Auditoría automatizada de seguridad Iris: TODO EN VERDE." -ForegroundColor Green
