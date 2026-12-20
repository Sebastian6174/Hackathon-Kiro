use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader};
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Clone, Debug, Serialize, Deserialize)]
struct AppInstalada {
    id: String,
    nombre: String,
    ruta: String,
    icono: Option<String>,
}

static CACHE_APPS: OnceLock<Mutex<Option<Vec<AppInstalada>>>> = OnceLock::new();

fn cache_apps() -> &'static Mutex<Option<Vec<AppInstalada>>> {
    CACHE_APPS.get_or_init(|| Mutex::new(None))
}

#[cfg(target_os = "windows")]
const SCRIPT_ESCANEAR_APPS: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Drawing
$shell = New-Object -ComObject WScript.Shell
$roots = @(
  "$env:APPDATA\Microsoft\Windows\Start Menu\Programs",
  "$env:PROGRAMDATA\Microsoft\Windows\Start Menu\Programs"
) | Where-Object { Test-Path $_ }

$excluir = 'uninstall|desinstalar|readme|leeme|help|ayuda|manual|documentation|license|licencia|website|web site|changelog|release notes|updater|setup|installer|crash|report|debug|developer command|x64|x86|arm64|command prompt|powershell.*ise|python.*manuals|module docs|idle|administrative tools|herramientas administrativas|windows kits|accessibility|accesibilidad|maintenance|mantenimiento|odbc|registry|regedit|services|event viewer|task scheduler|performance monitor|resource monitor|disk cleanup|defragment|system information|system configuration|recovery'

$vistos = @{}
$apps = New-Object System.Collections.Generic.List[object]

function Extraer-Icono([string]$rutaExe, [string]$iconLoc) {
  try {
    $fuente = $rutaExe
    if ($iconLoc) {
      $parte = ($iconLoc -split ',')[0].Trim().Trim('"')
      if ($parte -and (Test-Path $parte)) { $fuente = $parte }
    }
    $ico = [System.Drawing.Icon]::ExtractAssociatedIcon($fuente)
    if ($null -eq $ico) { return $null }
    $bmp = $ico.ToBitmap()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $b64 = [Convert]::ToBase64String($ms.ToArray())
    $ms.Dispose(); $bmp.Dispose(); $ico.Dispose()
    return "data:image/png;base64,$b64"
  } catch { return $null }
}

function Agregar-App([string]$nombre, [string]$rutaExe, [string]$iconLoc) {
  if (-not $nombre -or -not $rutaExe) { return }
  if (-not (Test-Path $rutaExe)) { return }
  $clave = $rutaExe.ToLowerInvariant()
  if ($vistos.ContainsKey($clave)) { return }
  $vistos[$clave] = $true
  $apps.Add([PSCustomObject]@{
    id = $rutaExe
    nombre = $nombre
    ruta = $rutaExe
    icono = (Extraer-Icono $rutaExe $iconLoc)
  })
}

foreach ($root in $roots) {
  Get-ChildItem -Path $root -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $nombre = [System.IO.Path]::GetFileNameWithoutExtension($_.Name).Trim()
      if (-not $nombre -or $nombre -match $excluir) { return }
      $carpeta = $_.DirectoryName
      if ($carpeta -match 'Administrative Tools|Windows Kits|Accessibility|System Tools|Maintenance|Windows PowerShell|Visual Studio.*Tools') { return }
      $sc = $shell.CreateShortcut($_.FullName)
      $target = $sc.TargetPath
      if (-not $target -or -not $target.EndsWith('.exe', [StringComparison]::OrdinalIgnoreCase)) { return }
      if ($target -match 'unins\d*\.exe$|uninstall|update\.exe$') { return }
      Agregar-App $nombre $target $sc.IconLocation
    } catch {}
  }
}

# Utilidades comunes de Windows siempre disponibles.
$sistema = @(
  @('Explorador de archivos', "$env:WINDIR\explorer.exe"),
  @('Bloc de notas', "$env:WINDIR\System32\notepad.exe"),
  @('Calculadora', "$env:WINDIR\System32\calc.exe"),
  @('Terminal', "$env:LOCALAPPDATA\Microsoft\WindowsApps\wt.exe")
)
foreach ($par in $sistema) {
  Agregar-App $par[0] $par[1] $null
}

$ordenadas = $apps | Sort-Object -Property nombre
if ($ordenadas.Count -eq 0) {
  Write-Output '[]'
} elseif ($ordenadas.Count -eq 1) {
  Write-Output ('[' + ($ordenadas[0] | ConvertTo-Json -Compress) + ']')
} else {
  $ordenadas | ConvertTo-Json -Compress
}
"#;

fn escanear_apps_sistema() -> Result<Vec<AppInstalada>, String> {
    #[cfg(target_os = "windows")]
    {
        let salida = Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                SCRIPT_ESCANEAR_APPS,
            ])
            .output()
            .map_err(|e| format!("No se pudo escanear las aplicaciones de Windows: {e}"))?;

        let crudo = String::from_utf8_lossy(&salida.stdout).trim().to_string();
        if crudo.is_empty() {
            return Ok(Vec::new());
        }
        serde_json::from_str::<Vec<AppInstalada>>(&crudo)
            .map_err(|e| format!("No se pudo leer la lista de aplicaciones: {e}"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

fn obtener_o_escanear_apps(forzar: bool) -> Result<Vec<AppInstalada>, String> {
    if !forzar {
        if let Ok(guard) = cache_apps().lock() {
            if let Some(lista) = guard.as_ref() {
                return Ok(lista.clone());
            }
        }
    }
    let lista = escanear_apps_sistema()?;
    if let Ok(mut guard) = cache_apps().lock() {
        *guard = Some(lista.clone());
    }
    Ok(lista)
}

#[tauri::command]
async fn listar_aplicaciones_windows(forzar: Option<bool>) -> Result<Vec<AppInstalada>, String> {
    let recargar = forzar.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || obtener_o_escanear_apps(recargar))
        .await
        .map_err(|e| format!("Error al listar aplicaciones: {e}"))?
}

fn resolver_ejecutable_app(id: &str) -> &str {
    match id.trim().to_lowercase().as_str() {
        "vscode" | "vs code" | "visual studio code" => "code",
        "chrome" | "google chrome" => "chrome",
        "firefox" | "mozilla firefox" => "firefox",
        "edge" | "microsoft edge" => "msedge",
        "brave" => "brave",
        "spotify" => "spotify",
        "slack" => "slack",
        "terminal" | "windows terminal" => "wt",
        "obsidian" => "obsidian",
        "figma" => "figma",
        "notion" => "notion",
        "discord" => "discord",
        "word" => "winword",
        "excel" => "excel",
        "notepad" | "bloc de notas" => "notepad",
        "calc" | "calculadora" => "calc",
        "explorer" | "archivos" | "explorador" => "explorer",
        otro if !otro.is_empty() => id.trim(),
        _ => "",
    }
}

fn resolver_navegador(id: &str) -> Option<&'static str> {
    match id.trim().to_lowercase().as_str() {
        "chrome" => Some("chrome"),
        "firefox" => Some("firefox"),
        "edge" => Some("msedge"),
        "brave" => Some("brave"),
        _ => None,
    }
}

fn a_sendkeys(combinacion: &str) -> String {
    let limpia = combinacion.trim();
    match limpia {
        "→" => return "{RIGHT}".to_string(),
        "←" => return "{LEFT}".to_string(),
        "↑" => return "{UP}".to_string(),
        "↓" => return "{DOWN}".to_string(),
        _ => {}
    }

    let mut prefijo = String::new();
    let mut tecla = String::new();
    for parte in limpia.split('+').map(|s| s.trim()).filter(|s| !s.is_empty()) {
        match parte.to_lowercase().as_str() {
            "ctrl" | "control" => prefijo.push('^'),
            "alt" => prefijo.push('%'),
            "shift" | "mayus" | "mayús" => prefijo.push('+'),
            "enter" | "intro" => tecla = "{ENTER}".to_string(),
            "tab" => tecla = "{TAB}".to_string(),
            "esc" | "escape" => tecla = "{ESC}".to_string(),
            "space" | "espacio" => tecla = " ".to_string(),
            "backspace" | "borrar" => tecla = "{BACKSPACE}".to_string(),
            "del" | "delete" | "supr" => tecla = "{DELETE}".to_string(),
            "→" | "right" | "derecha" => tecla = "{RIGHT}".to_string(),
            "←" | "left" | "izquierda" => tecla = "{LEFT}".to_string(),
            "↑" | "up" | "arriba" => tecla = "{UP}".to_string(),
            "↓" | "down" | "abajo" => tecla = "{DOWN}".to_string(),
            f if f.starts_with('f') && f.len() <= 3 && f[1..].chars().all(|c| c.is_ascii_digit()) => {
                tecla = format!("{{{}}}", f.to_uppercase());
            }
            otro => {
                tecla = otro.to_lowercase();
            }
        }
    }
    format!("{prefijo}{tecla}")
}

#[tauri::command]
fn ejecutar_aplicacion(aplicacion: String, argumentos: String) -> Result<String, String> {
    let limpio = aplicacion.trim();
    if limpio.is_empty() {
        return Err("Debes indicar una aplicación válida".to_string());
    }

    // Si es una ruta directa a un ejecutable real (.exe), la lanzamos sin pasar por cmd para soportar espacios.
    if Path::new(limpio).is_file() {
        let mut cmd = Command::new(limpio);
        if let Some(dir) = Path::new(limpio).parent() {
            cmd.current_dir(dir);
        }
        for arg in argumentos.split_whitespace() {
            cmd.arg(arg);
        }
        cmd.spawn()
            .map_err(|e| format!("No se pudo abrir «{limpio}»: {e}"))?;
        let nombre = Path::new(limpio)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or(limpio);
        return Ok(format!("Aplicación «{nombre}» abierta"));
    }

    let exe = resolver_ejecutable_app(limpio);
    if exe.is_empty() {
        return Err("Debes indicar una aplicación válida".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let mut cmd = Command::new("cmd");
        cmd.creation_flags(CREATE_NO_WINDOW);
        cmd.arg("/C").arg("start").arg("").arg(exe);
        for arg in argumentos.split_whitespace() {
            cmd.arg(arg);
        }
        cmd.spawn()
            .map_err(|e| format!("No se pudo abrir «{aplicacion}»: {e}"))?;
        Ok(format!("Aplicación «{aplicacion}» abierta"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        let mut cmd = Command::new(exe);
        for arg in argumentos.split_whitespace() {
            cmd.arg(arg);
        }
        cmd.spawn()
            .map_err(|e| format!("No se pudo abrir «{aplicacion}»: {e}"))?;
        Ok(format!("Aplicación «{aplicacion}» abierta"))
    }
}

fn agregar_candidato(lista: &mut Vec<String>, nombre: &str) {
    let limpio = nombre.trim();
    if limpio.is_empty() {
        return;
    }
    let exe = if limpio.to_lowercase().ends_with(".exe") {
        limpio.to_string()
    } else {
        format!("{limpio}.exe")
    };
    let lower = exe.to_lowercase();
    // Nunca matar Update.exe (lanzador Squirrel) ni explorer.exe (barra de tareas).
    if lower == "update.exe" || lower == "explorer.exe" || lower == "cmd.exe" {
        return;
    }
    if !lista.iter().any(|x| x.eq_ignore_ascii_case(&exe)) {
        lista.push(exe);
    }
}

fn mapear_alias_proceso(lista: &mut Vec<String>, texto: &str) {
    let t = texto.trim().to_lowercase();
    match t.as_str() {
        "calc" | "calc.exe" | "calculadora" | "calculator" => {
            agregar_candidato(lista, "CalculatorApp.exe");
            agregar_candidato(lista, "calc.exe");
        }
        "wt" | "wt.exe" | "terminal" | "windows terminal" => {
            agregar_candidato(lista, "WindowsTerminal.exe");
            agregar_candidato(lista, "wt.exe");
        }
        "notepad" | "notepad.exe" | "bloc de notas" => {
            agregar_candidato(lista, "Notepad.exe");
        }
        "discord" | "discord.exe" => agregar_candidato(lista, "Discord.exe"),
        "spotify" | "spotify.exe" => agregar_candidato(lista, "Spotify.exe"),
        "chrome" | "chrome.exe" | "google chrome" => agregar_candidato(lista, "chrome.exe"),
        "edge" | "msedge" | "msedge.exe" | "microsoft edge" => agregar_candidato(lista, "msedge.exe"),
        "firefox" | "firefox.exe" | "mozilla firefox" => agregar_candidato(lista, "firefox.exe"),
        "brave" | "brave.exe" => agregar_candidato(lista, "brave.exe"),
        "vscode" | "vs code" | "visual studio code" | "code" | "code.exe" => agregar_candidato(lista, "Code.exe"),
        "word" | "winword" | "winword.exe" | "microsoft word" => agregar_candidato(lista, "WINWORD.EXE"),
        "excel" | "excel.exe" | "microsoft excel" => agregar_candidato(lista, "EXCEL.EXE"),
        "powerpoint" | "powerpnt" | "powerpnt.exe" => agregar_candidato(lista, "POWERPNT.EXE"),
        "obs" | "obs studio" | "obs64" | "obs64.exe" => {
            agregar_candidato(lista, "obs64.exe");
            agregar_candidato(lista, "obs32.exe");
        }
        "slack" | "slack.exe" => agregar_candidato(lista, "slack.exe"),
        "teams" | "microsoft teams" => {
            agregar_candidato(lista, "ms-teams.exe");
            agregar_candidato(lista, "Teams.exe");
        }
        "telegram" | "telegram.exe" => agregar_candidato(lista, "Telegram.exe"),
        "whatsapp" | "whatsapp.exe" => agregar_candidato(lista, "WhatsApp.exe"),
        _ => {}
    }
}

fn candidatos_procesos(aplicacion: &str, nombre_app: Option<&str>) -> Vec<String> {
    let mut lista: Vec<String> = Vec::new();

    let limpio = aplicacion.trim();
    if !limpio.is_empty() {
        mapear_alias_proceso(&mut lista, limpio);
        if Path::new(limpio).is_file() || limpio.contains('\\') || limpio.contains('/') {
            let ruta = Path::new(limpio);
            if let Some(fname) = ruta.file_name().and_then(|s| s.to_str()) {
                mapear_alias_proceso(&mut lista, fname);
                let fl = fname.to_lowercase();
                if fl == "update.exe" || fl == "launcher.exe" || fl == "stub.exe" {
                    // En apps Electron/Squirrel (Discord, Slack, etc.), la carpeta padre tiene el nombre real.
                    if let Some(padre) = ruta.parent().and_then(|p| p.file_name()).and_then(|s| s.to_str()) {
                        mapear_alias_proceso(&mut lista, padre);
                        agregar_candidato(&mut lista, padre);
                    }
                } else {
                    agregar_candidato(&mut lista, fname);
                }
            }
        } else {
            let resuelto = resolver_ejecutable_app(limpio);
            mapear_alias_proceso(&mut lista, resuelto);
            agregar_candidato(&mut lista, resuelto);
        }
    }

    if let Some(nom) = nombre_app {
        let nom_limpio = nom.trim();
        if !nom_limpio.is_empty() {
            mapear_alias_proceso(&mut lista, nom_limpio);
            let sin_espacios: String = nom_limpio
                .chars()
                .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_')
                .collect();
            if sin_espacios.len() >= 3 {
                agregar_candidato(&mut lista, &sin_espacios);
            }
            if let Some(primera) = nom_limpio.split_whitespace().next() {
                if primera.len() >= 4 {
                    agregar_candidato(&mut lista, primera);
                }
            }
        }
    }

    lista
}

fn es_explorador_archivos(aplicacion: &str, nombre_app: Option<&str>) -> bool {
    let a = aplicacion.trim().to_lowercase();
    let n = nombre_app.unwrap_or("").trim().to_lowercase();
    a.ends_with("explorer.exe") || a == "explorer" || a == "explorador" || n.contains("explorador")
}

#[tauri::command]
fn cerrar_aplicacion(aplicacion: String, nombre_app: Option<String>) -> Result<String, String> {
    let etiqueta = nombre_app
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(aplicacion.trim())
        .to_string();

    if etiqueta.is_empty() {
        return Err("Indica la aplicación a cerrar".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        // Caso especial: cerrar solo ventanas del Explorador de archivos sin matar la barra de tareas.
        if es_explorador_archivos(&aplicacion, nombre_app.as_deref()) {
            let _ = Command::new("powershell")
                .creation_flags(CREATE_NO_WINDOW)
                .args([
                    "-NoProfile",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    "(New-Object -ComObject Shell.Application).Windows() | ForEach-Object { try { $_.Quit() } catch {} }",
                ])
                .output();
            return Ok("Ventanas del Explorador de archivos cerradas".to_string());
        }

        let candidatos = candidatos_procesos(&aplicacion, nombre_app.as_deref());
        let mut cerradas: Vec<String> = Vec::new();
        for imagen in &candidatos {
            if let Ok(salida) = Command::new("taskkill")
                .creation_flags(CREATE_NO_WINDOW)
                .args(["/IM", imagen, "/F", "/T"])
                .output()
            {
                if salida.status.success() {
                    cerradas.push(imagen.clone());
                }
            }
        }

        if !cerradas.is_empty() {
            return Ok(format!("Aplicación «{etiqueta}» cerrada"));
        }

        // Respaldo: buscar procesos abiertos cuyo nombre, título de ventana o descripción coincida con el nombre de la app.
        let filtro_nombre = nombre_app
            .as_deref()
            .map(str::trim)
            .filter(|s| s.len() >= 3)
            .unwrap_or("");
        if !filtro_nombre.is_empty() {
            let escapado = filtro_nombre.replace('\'', "''");
            let script = format!(
                "$q='{escapado}'; $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object {{ $_.ProcessName -notmatch 'senas|powershell|conhost' -and ($_.ProcessName -like \"*$q*\" -or $_.MainWindowTitle -like \"*$q*\" -or $_.Description -like \"*$q*\") }}; $n = @($procs).Count; if ($n -gt 0) {{ $procs | Stop-Process -Force -ErrorAction SilentlyContinue }}; Write-Output $n"
            );
            if let Ok(salida) = Command::new("powershell")
                .creation_flags(CREATE_NO_WINDOW)
                .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
                .output()
            {
                let count: usize = String::from_utf8_lossy(&salida.stdout)
                    .trim()
                    .parse()
                    .unwrap_or(0);
                if count > 0 {
                    return Ok(format!("Aplicación «{etiqueta}» cerrada"));
                }
            }
        }

        Ok(format!("«{etiqueta}» no estaba abierta"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (aplicacion, nombre_app);
        Err("Cerrar aplicaciones solo está implementado en Windows".to_string())
    }
}

#[tauri::command]
fn verificar_app_abierta(aplicacion: String, nombre_app: Option<String>) -> Result<bool, String> {
    let candidatos = candidatos_procesos(&aplicacion, nombre_app.as_deref());
    if candidatos.is_empty() {
        return Ok(false);
    }

    #[cfg(target_os = "windows")]
    {
        let salida = Command::new("tasklist")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["/FO", "CSV", "/NH"])
            .output()
            .map_err(|e| format!("No se pudo verificar aplicaciones abiertas: {e}"))?;
        let texto = String::from_utf8_lossy(&salida.stdout).to_lowercase();
        for imagen in &candidatos {
            let buscado = format!("\"{}\"", imagen.to_lowercase());
            if texto.contains(&buscado) {
                return Ok(true);
            }
        }
        Ok(false)
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = candidatos;
        Ok(false)
    }
}

#[tauri::command]
fn abrir_en_navegador(
    navegador: String,
    urls: Vec<String>,
    ventana_nueva: bool,
    incognito: bool,
) -> Result<String, String> {
    let validas: Vec<String> = urls
        .into_iter()
        .map(|u| u.trim().to_string())
        .filter(|u| u.starts_with("https://") || u.starts_with("http://"))
        .collect();
    if validas.is_empty() {
        return Err("Agrega al menos una URL válida (https://...)".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(exe) = resolver_navegador(&navegador) {
            let mut cmd = Command::new("cmd");
            cmd.creation_flags(CREATE_NO_WINDOW);
            cmd.arg("/C").arg("start").arg("").arg(exe);
            if ventana_nueva {
                cmd.arg(if exe == "firefox" { "-new-window" } else { "--new-window" });
            }
            if incognito {
                cmd.arg(if exe == "firefox" { "-private-window" } else { "--incognito" });
            }
            for url in &validas {
                cmd.arg(url);
            }
            cmd.spawn()
                .map_err(|e| format!("No se pudo abrir {navegador}: {e}"))?;
        } else {
            for url in &validas {
                let mut cmd = Command::new("cmd");
                cmd.creation_flags(CREATE_NO_WINDOW);
                cmd.arg("/C").arg("start").arg("").arg(url);
                cmd.spawn()
                    .map_err(|e| format!("No se pudo abrir la URL: {e}"))?;
            }
        }
        Ok(format!("Abiertas {} página(s)", validas.len()))
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (navegador, ventana_nueva, incognito);
        for url in &validas {
            Command::new("xdg-open")
                .arg(url)
                .spawn()
                .map_err(|e| format!("No se pudo abrir la URL: {e}"))?;
        }
        Ok(format!("Abiertas {} página(s)", validas.len()))
    }
}

#[tauri::command]
fn enviar_atajo_teclado(combinacion: String) -> Result<String, String> {
    let secuencia = a_sendkeys(&combinacion);
    if secuencia.is_empty() {
        return Err("Indica una combinación de teclas válida".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let escapada = secuencia.replace('\'', "''");
        let script = format!(
            "Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('{escapada}')"
        );
        let salida = Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
            .output()
            .map_err(|e| format!("No se pudo enviar el atajo: {e}"))?;
        if !salida.status.success() {
            return Err("No se pudo ejecutar la combinación de teclas".to_string());
        }
        Ok(format!("Atajo «{combinacion}» enviado"))
    }

    #[cfg(not(target_os = "windows"))]
    {
        Err("Los atajos de teclado nativos solo están implementados en Windows".to_string())
    }
}

#[tauri::command]
fn ejecutar_comando_sistema(comando: String) -> Result<String, String> {
    let limpio = comando.trim();
    if limpio.is_empty() {
        return Err("Escribe un comando para ejecutar".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        let salida = Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", limpio])
            .output()
            .map_err(|e| format!("No se pudo ejecutar el comando: {e}"))?;
        let texto = String::from_utf8_lossy(&salida.stdout).trim().to_string();
        if !salida.status.success() {
            let err = String::from_utf8_lossy(&salida.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "El comando terminó con error".to_string()
            } else {
                err
            });
        }
        Ok(if texto.is_empty() {
            "Comando ejecutado correctamente".to_string()
        } else {
            texto
        })
    }

    #[cfg(not(target_os = "windows"))]
    {
        let salida = Command::new("sh")
            .args(["-c", limpio])
            .output()
            .map_err(|e| format!("No se pudo ejecutar el comando: {e}"))?;
        let texto = String::from_utf8_lossy(&salida.stdout).trim().to_string();
        if !salida.status.success() {
            return Err(String::from_utf8_lossy(&salida.stderr).trim().to_string());
        }
        Ok(if texto.is_empty() {
            "Comando ejecutado correctamente".to_string()
        } else {
            texto
        })
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct EventoVozWindows {
    texto: String,
    confianza: f64,
    #[serde(rename = "esComando")]
    es_comando: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
struct RespuestaVozWindows {
    activo: bool,
    motor: String,
    #[serde(rename = "ultimoEstado")]
    ultimo_estado: String,
    eventos: Vec<EventoVozWindows>,
}

struct EstadoEscuchaVoz {
    sesion_id: u64,
    activo: bool,
    motor: String,
    ultimo_estado: String,
    eventos: VecDeque<EventoVozWindows>,
    proceso: Option<Child>,
}

impl Default for EstadoEscuchaVoz {
    fn default() -> Self {
        Self {
            sesion_id: 0,
            activo: false,
            motor: String::new(),
            ultimo_estado: String::new(),
            eventos: VecDeque::new(),
            proceso: None,
        }
    }
}

static ESCUCHA_VOZ: OnceLock<Mutex<EstadoEscuchaVoz>> = OnceLock::new();

fn escucha_voz() -> &'static Mutex<EstadoEscuchaVoz> {
    ESCUCHA_VOZ.get_or_init(|| Mutex::new(EstadoEscuchaVoz::default()))
}

#[cfg(target_os = "windows")]
const SCRIPT_ESCUCHA_VOZ_WINDOWS: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech

function Emitir($obj) {
  [Console]::Out.WriteLine(($obj | ConvertTo-Json -Compress))
  [Console]::Out.Flush()
}

try {
  $instalados = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
  $rec = $instalados | Where-Object { $_.Culture.Name -like 'es-*' } | Select-Object -First 1
  if ($null -eq $rec) { $rec = $instalados | Select-Object -First 1 }
  if ($null -eq $rec) {
    Emitir @{ tipo = 'error'; mensaje = 'No hay un motor de reconocimiento de voz instalado en Windows.' }
    exit 1
  }

  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($rec)

  $lista = New-Object System.Collections.Generic.List[string]
  $vistos = @{}
  if ($env:SENAS_FRASES_JSON) {
    $parsed = $env:SENAS_FRASES_JSON | ConvertFrom-Json
    foreach ($item in @($parsed)) {
      $limpia = ([string]$item).Trim()
      if ($limpia.Length -gt 0) {
        $clave = $limpia.ToLowerInvariant()
        if (-not $vistos.ContainsKey($clave)) {
          $vistos[$clave] = $true
          $lista.Add($limpia)
        }
      }
    }
  }

  if ($lista.Count -gt 0) {
    $choices = New-Object System.Speech.Recognition.Choices
    $choices.Add([string[]]$lista.ToArray())
    $gb = New-Object System.Speech.Recognition.GrammarBuilder($choices)
    $gb.Culture = $rec.Culture
    $gCmd = New-Object System.Speech.Recognition.Grammar($gb)
    $gCmd.Name = 'comandos'
    $gCmd.Priority = 10
    $gCmd.Weight = 0.75
    $engine.LoadGrammar($gCmd)

    $gDict = New-Object System.Speech.Recognition.DictationGrammar
    $gDict.Name = 'dictado'
    $gDict.Priority = 0
    $gDict.Weight = 0.25
    $engine.LoadGrammar($gDict)
  } else {
    $gDict = New-Object System.Speech.Recognition.DictationGrammar
    $gDict.Name = 'dictado'
    $engine.LoadGrammar($gDict)
  }

  $engine.SetInputToDefaultAudioDevice()
  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(450)
  $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(600)

  Emitir @{ tipo = 'listo'; motor = $rec.Culture.Name }

  while ($true) {
    $res = $engine.Recognize([TimeSpan]::FromSeconds(10))
    if ($null -ne $res -and $res.Text) {
      $esCmd = ($null -ne $res.Grammar -and $res.Grammar.Name -eq 'comandos')
      Emitir @{
        tipo = 'reconocido'
        texto = [string]$res.Text
        confianza = [math]::Round([double]$res.Confidence, 3)
        esComando = [bool]$esCmd
      }
    }
  }
} catch {
  Emitir @{ tipo = 'error'; mensaje = $_.Exception.Message }
  exit 1
}
"#;

fn detener_escucha_interna() {
    if let Ok(mut guard) = escucha_voz().lock() {
        guard.sesion_id = guard.sesion_id.wrapping_add(1);
        guard.activo = false;
        if let Some(mut hijo) = guard.proceso.take() {
            let _ = hijo.kill();
            let _ = hijo.wait();
        }
    }
}

#[tauri::command]
fn iniciar_escucha_voz_windows(frases: Vec<String>) -> Result<String, String> {
    detener_escucha_interna();

    #[cfg(target_os = "windows")]
    {
        let frases_json = serde_json::to_string(&frases)
            .map_err(|e| format!("No se pudieron serializar las frases: {e}"))?;

        let mut hijo = Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .env("SENAS_FRASES_JSON", frases_json)
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                SCRIPT_ESCUCHA_VOZ_WINDOWS,
            ])
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("No se pudo iniciar el motor de voz de Windows: {e}"))?;

        let stdout = hijo
            .stdout
            .take()
            .ok_or_else(|| "No se pudo leer la salida del motor de voz.".to_string())?;

        let sesion_id = {
            let mut guard = escucha_voz()
                .lock()
                .map_err(|_| "Error interno al iniciar la escucha de voz.".to_string())?;
            guard.sesion_id = guard.sesion_id.wrapping_add(1);
            let id = guard.sesion_id;
            guard.activo = true;
            guard.motor.clear();
            guard.ultimo_estado = "Iniciando motor de voz de Windows…".to_string();
            guard.eventos.clear();
            guard.proceso = Some(hijo);
            id
        };

        std::thread::spawn(move || {
            let lector = BufReader::new(stdout);
            for linea in lector.lines() {
                let Ok(texto_linea) = linea else { break };
                let limpia = texto_linea.trim();
                if limpia.is_empty() {
                    continue;
                }
                let Ok(valor) = serde_json::from_str::<serde_json::Value>(limpia) else {
                    continue;
                };
                let tipo = valor.get("tipo").and_then(|v| v.as_str()).unwrap_or("");
                if let Ok(mut guard) = escucha_voz().lock() {
                    if guard.sesion_id != sesion_id {
                        break;
                    }
                    match tipo {
                        "listo" => {
                            let motor = valor
                                .get("motor")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Windows")
                                .to_string();
                            guard.motor = motor.clone();
                            guard.ultimo_estado = format!(
                                "Escuchando voz offline ({motor})… di uno de tus comandos."
                            );
                        }
                        "reconocido" => {
                            let texto = valor
                                .get("texto")
                                .and_then(|v| v.as_str())
                                .unwrap_or("")
                                .trim()
                                .to_string();
                            let confianza = valor
                                .get("confianza")
                                .and_then(|v| v.as_f64())
                                .unwrap_or(0.0);
                            let es_comando = valor
                                .get("esComando")
                                .and_then(|v| v.as_bool())
                                .unwrap_or(false);
                            if !texto.is_empty() {
                                guard.eventos.push_back(EventoVozWindows {
                                    texto,
                                    confianza,
                                    es_comando,
                                });
                                while guard.eventos.len() > 24 {
                                    guard.eventos.pop_front();
                                }
                            }
                        }
                        "error" => {
                            let msg = valor
                                .get("mensaje")
                                .and_then(|v| v.as_str())
                                .unwrap_or("Error en el motor de voz de Windows.");
                            guard.ultimo_estado = msg.to_string();
                            guard.activo = false;
                        }
                        _ => {}
                    }
                }
            }
            if let Ok(mut guard) = escucha_voz().lock() {
                if guard.sesion_id == sesion_id {
                    guard.activo = false;
                }
            }
        });

        Ok("Escucha de voz nativa iniciada".to_string())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = frases;
        Err("La escucha de voz nativa solo está implementada en Windows.".to_string())
    }
}

#[tauri::command]
fn leer_eventos_voz_windows() -> Result<RespuestaVozWindows, String> {
    let mut guard = escucha_voz()
        .lock()
        .map_err(|_| "Error interno al leer eventos de voz.".to_string())?;
    let eventos: Vec<EventoVozWindows> = guard.eventos.drain(..).collect();
    Ok(RespuestaVozWindows {
        activo: guard.activo,
        motor: guard.motor.clone(),
        ultimo_estado: guard.ultimo_estado.clone(),
        eventos,
    })
}

#[tauri::command]
fn detener_escucha_voz_windows() -> Result<(), String> {
    detener_escucha_interna();
    Ok(())
}

static PROCESO_BACKEND: OnceLock<Mutex<Option<Child>>> = OnceLock::new();

fn proceso_backend() -> &'static Mutex<Option<Child>> {
    PROCESO_BACKEND.get_or_init(|| Mutex::new(None))
}

#[cfg(not(debug_assertions))]
fn iniciar_backend_embebido() {
    let Ok(exe_actual) = std::env::current_exe() else {
        return;
    };
    let Some(carpeta) = exe_actual.parent() else {
        return;
    };

    let candidatos = [
        carpeta.join("backend").join("senas-vivas-backend.exe"),
        carpeta.join("resources").join("backend").join("senas-vivas-backend.exe"),
        carpeta.join("senas-vivas-backend.exe"),
        carpeta.join("senas-vivas-backend-x86_64-pc-windows-msvc.exe"),
    ];
    let Some(ruta_sidecar) = candidatos.into_iter().find(|p| p.is_file()) else {
        return;
    };

    let mut cmd = Command::new(&ruta_sidecar);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.env("SENAS_PORT", "18765")
        .stdout(Stdio::null())
        .stderr(Stdio::null());

    if let Ok(hijo) = cmd.spawn() {
        if let Ok(mut guard) = proceso_backend().lock() {
            *guard = Some(hijo);
        }
    }
}

#[cfg(debug_assertions)]
fn iniciar_backend_embebido() {}

fn detener_backend_embebido() {
    if let Ok(mut guard) = proceso_backend().lock() {
        if let Some(mut hijo) = guard.take() {
            #[cfg(target_os = "windows")]
            {
                let pid = hijo.id().to_string();
                let _ = Command::new("taskkill")
                    .creation_flags(CREATE_NO_WINDOW)
                    .args(["/PID", &pid, "/T", "/F"])
                    .output();
            }
            let _ = hijo.kill();
            let _ = hijo.wait();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|_| {
            // En la versión empaquetada (.exe), levanta el backend local embebido sin requerir Docker ni Python.
            iniciar_backend_embebido();
            // Precarga la lista de aplicaciones e íconos de Windows en segundo plano al abrir la app.
            std::thread::spawn(|| {
                let _ = obtener_o_escanear_apps(false);
            });
            Ok(())
        })
        .on_window_event(|_window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                detener_escucha_interna();
                detener_backend_embebido();
            }
        })
        .invoke_handler(tauri::generate_handler![
            listar_aplicaciones_windows,
            ejecutar_aplicacion,
            cerrar_aplicacion,
            verificar_app_abierta,
            abrir_en_navegador,
            enviar_atajo_teclado,
            ejecutar_comando_sistema,
            iniciar_escucha_voz_windows,
            leer_eventos_voz_windows,
            detener_escucha_voz_windows
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicación de escritorio");
}
