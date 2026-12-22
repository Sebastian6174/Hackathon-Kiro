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

#[cfg(target_os = "windows")]
#[link(name = "shell32")]
extern "system" {
    fn ShellExecuteW(
        hwnd: *mut std::ffi::c_void,
        lp_operation: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show_cmd: i32,
    ) -> isize;
}

#[cfg(target_os = "windows")]
fn a_utf16_nulo(texto: &str) -> Vec<u16> {
    texto.encode_utf16().chain(std::iter::once(0)).collect()
}

#[cfg(target_os = "windows")]
fn abrir_con_shell_execute(objetivo: &str, parametros: Option<&str>) -> Result<(), String> {
    const SW_SHOWNORMAL: i32 = 1;
    let op = a_utf16_nulo("open");
    let file = a_utf16_nulo(objetivo);
    let params_vec = parametros
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .map(a_utf16_nulo);
    let params_ptr = params_vec.as_ref().map_or(std::ptr::null(), |v| v.as_ptr());
    let res = unsafe {
        ShellExecuteW(
            std::ptr::null_mut(),
            op.as_ptr(),
            file.as_ptr(),
            params_ptr,
            std::ptr::null(),
            SW_SHOWNORMAL,
        )
    };
    if res <= 32 {
        return Err(format!("Windows no pudo abrir «{objetivo}» (código {res})"));
    }
    Ok(())
}

fn es_url_navegador_segura(url: &str) -> bool {
    let limpia = url.trim();
    if !(limpia.starts_with("https://") || limpia.starts_with("http://")) {
        return false;
    }
    if limpia.len() > 2048 {
        return false;
    }
    !limpia
        .chars()
        .any(|c| c.is_control() || c.is_whitespace() || c == '"' || c == '`')
}

fn es_comando_sistema_bloqueado(comando: &str) -> bool {
    let bajo = comando.to_lowercase();
    let prohibidos = [
        "format-volume",
        "clear-disk",
        "initialize-disk",
        "vssadmin delete shadows",
        "bcdedit",
        "set-mppreference",
        "mimikatz",
        "-encodedcommand",
        " -enc ",
        " -ec ",
    ];
    prohibidos.iter().any(|p| bajo.contains(p))
}

#[cfg(target_os = "windows")]
const SCRIPT_CERRAR_APP_POR_NOMBRE: &str = "$q=$env:IRIS_APP_QUERY; if ([string]::IsNullOrWhiteSpace($q)) { Write-Output 0; exit 0 }; $procs = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -notmatch 'senas|powershell|conhost' -and ($_.ProcessName -like \"*$q*\" -or $_.MainWindowTitle -like \"*$q*\" -or $_.Description -like \"*$q*\") }; $n = @($procs).Count; if ($n -gt 0) { $procs | Stop-Process -Force -ErrorAction SilentlyContinue }; Write-Output $n";

#[cfg(target_os = "windows")]
const SCRIPT_ENVIAR_SENDKEYS: &str = "Add-Type -AssemblyName System.Windows.Forms; if (-not [string]::IsNullOrEmpty($env:IRIS_SENDKEYS)) { [System.Windows.Forms.SendKeys]::SendWait($env:IRIS_SENDKEYS) }";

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
        // Usa ShellExecuteW nativo en vez de `cmd /C start` para eliminar inyección de metacaracteres de cmd.exe.
        abrir_con_shell_execute(exe, Some(argumentos.trim()))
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
            if let Ok(salida) = Command::new("powershell")
                .creation_flags(CREATE_NO_WINDOW)
                .env("IRIS_APP_QUERY", filtro_nombre)
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    SCRIPT_CERRAR_APP_POR_NOMBRE,
                ])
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
        .filter(|u| es_url_navegador_segura(u))
        .collect();
    if validas.is_empty() {
        return Err("Agrega al menos una URL válida (https://...)".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(exe) = resolver_navegador(&navegador) {
            let mut partes: Vec<String> = Vec::new();
            if ventana_nueva {
                partes.push(
                    if exe == "firefox" {
                        "-new-window"
                    } else {
                        "--new-window"
                    }
                    .to_string(),
                );
            }
            if incognito {
                partes.push(
                    if exe == "firefox" {
                        "-private-window"
                    } else {
                        "--incognito"
                    }
                    .to_string(),
                );
            }
            for url in &validas {
                partes.push(format!("\"{url}\""));
            }
            let parametros = partes.join(" ");
            abrir_con_shell_execute(exe, Some(&parametros))
                .map_err(|e| format!("No se pudo abrir {navegador}: {e}"))?;
        } else {
            for url in &validas {
                abrir_con_shell_execute(url, None)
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
        let salida = Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .env("IRIS_SENDKEYS", &secuencia)
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                SCRIPT_ENVIAR_SENDKEYS,
            ])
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
    if es_comando_sistema_bloqueado(limpio) {
        return Err("Comando bloqueado por política de seguridad de Iris.".to_string());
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
static TOKEN_SESION: OnceLock<String> = OnceLock::new();

#[cfg(target_os = "windows")]
#[allow(dead_code)]
#[link(name = "bcrypt")]
extern "system" {
    fn BCryptGenRandom(
        h_algorithm: *mut std::ffi::c_void,
        pb_buffer: *mut u8,
        cb_buffer: u32,
        dw_flags: u32,
    ) -> i32;
}

#[allow(dead_code)]
fn generar_token_criptografico() -> String {
    let mut bytes = [0u8; 32];
    #[cfg(target_os = "windows")]
    {
        const BCRYPT_USE_SYSTEM_PREFERRED_RNG: u32 = 0x0000_0002;
        let status = unsafe {
            BCryptGenRandom(
                std::ptr::null_mut(),
                bytes.as_mut_ptr(),
                bytes.len() as u32,
                BCRYPT_USE_SYSTEM_PREFERRED_RNG,
            )
        };
        if status != 0 {
            let ahora = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0);
            let pid = std::process::id() as u128;
            let mut semilla = ahora ^ pid.wrapping_shl(64);
            for b in &mut bytes {
                semilla = semilla
                    .wrapping_mul(6364136223846793005)
                    .wrapping_add(1442695040888963407);
                *b = (semilla >> 56) as u8;
            }
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        use std::io::Read;
        if let Ok(mut f) = std::fs::File::open("/dev/urandom") {
            let _ = f.read_exact(&mut bytes);
        }
    }
    let mut hex = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

#[cfg(not(debug_assertions))]
fn obtener_o_crear_token_sesion() -> &'static str {
    TOKEN_SESION.get_or_init(generar_token_criptografico).as_str()
}

#[cfg(debug_assertions)]
fn obtener_o_crear_token_sesion() -> &'static str {
    TOKEN_SESION
        .get_or_init(|| std::env::var("IRIS_SESSION_TOKEN").unwrap_or_default())
        .as_str()
}

#[tauri::command]
fn obtener_token_sesion() -> String {
    obtener_o_crear_token_sesion().to_string()
}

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

    let token_sesion = obtener_o_crear_token_sesion();
    let mut cmd = Command::new(&ruta_sidecar);
    #[cfg(target_os = "windows")]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd.env("SENAS_PORT", "18765")
        .env("IRIS_SESSION_TOKEN", token_sesion)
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

#[cfg(target_os = "windows")]
#[link(name = "kernel32")]
extern "system" {
    fn GetCurrentProcess() -> *mut std::ffi::c_void;
    fn SetProcessWorkingSetSize(
        h_process: *mut std::ffi::c_void,
        dw_minimum_working_set_size: usize,
        dw_maximum_working_set_size: usize,
    ) -> i32;
}

#[cfg(target_os = "windows")]
fn recortar_memoria_proceso_windows() {
    unsafe {
        let _ = SetProcessWorkingSetSize(GetCurrentProcess(), usize::MAX, usize::MAX);
    }
}

#[cfg(not(target_os = "windows"))]
fn recortar_memoria_proceso_windows() {}

#[cfg(target_os = "windows")]
fn configurar_webview2_ligero() {
    // Reduce la huella de memoria de WebView2 desactivando servicios innecesarios de Edge sin afectar WebGL, cámara ni audio.
    if std::env::var_os("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").is_none() {
        std::env::set_var(
            "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS",
            "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,Translate,OptimizationHints,MediaRouter --disable-background-networking --disable-component-update --disable-sync --js-flags=--max-old-space-size=256",
        );
    }
}

#[cfg(not(target_os = "windows"))]
fn configurar_webview2_ligero() {}

#[tauri::command]
fn ventana_minimizar(window: tauri::Window) -> Result<(), String> {
    let res = window.minimize().map_err(|e| e.to_string());
    recortar_memoria_proceso_windows();
    res
}

#[tauri::command]
fn ventana_alternar_maximizar(window: tauri::Window) -> Result<bool, String> {
    let max = window.is_maximized().map_err(|e| e.to_string())?;
    if max {
        window.unmaximize().map_err(|e| e.to_string())?;
        Ok(false)
    } else {
        window.maximize().map_err(|e| e.to_string())?;
        Ok(true)
    }
}

#[tauri::command]
fn ventana_esta_maximizada(window: tauri::Window) -> Result<bool, String> {
    window.is_maximized().map_err(|e| e.to_string())
}

#[tauri::command]
fn ventana_cerrar(window: tauri::Window) -> Result<(), String> {
    detener_escucha_interna();
    detener_backend_embebido();
    window.close().map_err(|e| e.to_string())
}

#[tauri::command]
fn ventana_iniciar_arrastre(window: tauri::Window) -> Result<(), String> {
    window.start_dragging().map_err(|e| e.to_string())
}

#[cfg(target_os = "windows")]
const SCRIPT_OVERLAY_TEXTO: &str = r#"
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class DpiTextHelper {
    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    public static void EnableHiDpi() {
        try {
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch {}
        }
    }
}

public class NoFocusHudForm : Form {
    public NoFocusHudForm() {
        this.DoubleBuffered = true;
    }
    protected override bool ShowWithoutActivation { get { return true; } }
    protected override CreateParams CreateParams {
        get {
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= 0x08000000 | 0x00000008 | 0x00000080; // WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW
            return cp;
        }
    }
    protected override void OnPaint(PaintEventArgs e) {
        base.OnPaint(e);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (Pen p = new Pen(Color.FromArgb(62, 62, 74), 1)) {
            e.Graphics.DrawRectangle(p, 0, 0, this.Width - 1, this.Height - 1);
        }
    }
}
"@ -ReferencedAssemblies System.Windows.Forms,System.Drawing

[DpiTextHelper]::EnableHiDpi()
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false)

$titulo = if ($env:SENAS_OV_TITULO) { $env:SENAS_OV_TITULO } else { "IRIS" }
$texto = if ($env:SENAS_OV_TEXTO) { $env:SENAS_OV_TEXTO } else { "" }
$ms = 4200
if ($env:SENAS_OV_MS) { [void][int]::TryParse($env:SENAS_OV_MS, [ref]$ms) }
if ($ms -lt 1500) { $ms = 1500 }

$form = New-Object NoFocusHudForm
$g = $form.CreateGraphics()
$scale = [math]::Max(1.0, ($g.DpiX / 96.0))
$g.Dispose()
function S([int]$px) { return [int][math]::Round($px * $scale) }

$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.BackColor = [System.Drawing.Color]::FromArgb(18, 18, 22)
$form.Opacity = 0.97

$ancho = S 540
$alto = S 96
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Size = New-Object System.Drawing.Size($ancho, $alto)
$form.Location = New-Object System.Drawing.Point([int]($area.Left + ($area.Width - $ancho) / 2), [int]($area.Bottom - $alto - (S 32)))

$borde = New-Object System.Windows.Forms.Panel
$borde.Dock = [System.Windows.Forms.DockStyle]::Left
$borde.Width = S 5
$borde.BackColor = [System.Drawing.Color]::FromArgb(215, 255, 63)
$form.Controls.Add($borde)

$lblTit = New-Object System.Windows.Forms.Label
$lblTit.Text = $titulo.ToUpperInvariant()
$lblTit.ForeColor = [System.Drawing.Color]::FromArgb(215, 255, 63)
$lblTit.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Bold)
$lblTit.Location = New-Object System.Drawing.Point((S 22), (S 14))
$lblTit.Size = New-Object System.Drawing.Size(($ancho - (S 38)), (S 18))
$lblTit.UseCompatibleTextRendering = $false
$form.Controls.Add($lblTit)

$lblTxt = New-Object System.Windows.Forms.Label
$lblTxt.Text = $texto
$lblTxt.ForeColor = [System.Drawing.Color]::White
$lblTxt.Font = New-Object System.Drawing.Font("Segoe UI", 12.5, [System.Drawing.FontStyle]::Bold)
$lblTxt.Location = New-Object System.Drawing.Point((S 22), (S 36))
$lblTxt.Size = New-Object System.Drawing.Size(($ancho - (S 38)), (S 46))
$lblTxt.AutoEllipsis = $true
$lblTxt.UseCompatibleTextRendering = $false
$form.Controls.Add($lblTxt)

$cerrar = { $form.Close() }
$form.Add_Click($cerrar)
$lblTit.Add_Click($cerrar)
$lblTxt.Add_Click($cerrar)

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = $ms
$timer.Add_Tick({ $timer.Stop(); $form.Close() })
$timer.Start()

[System.Windows.Forms.Application]::Run($form)
"#;

#[cfg(target_os = "windows")]
const SCRIPT_OVERLAY_CONFIRMAR: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Windows.Forms;

public static class DpiConfirmHelper {
    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    public static void EnableHiDpi() {
        try {
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch {}
        }
    }
}

public class ConfirmTopForm : Form {
    public ConfirmTopForm() {
        this.DoubleBuffered = true;
    }
    protected override CreateParams CreateParams {
        get {
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= 0x00000008 | 0x00000080; // WS_EX_TOPMOST | WS_EX_TOOLWINDOW
            return cp;
        }
    }
    protected override void OnPaint(PaintEventArgs e) {
        base.OnPaint(e);
        e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
        using (Pen p = new Pen(Color.FromArgb(66, 66, 78), 1)) {
            e.Graphics.DrawRectangle(p, 0, 0, this.Width - 1, this.Height - 1);
        }
    }
}
"@ -ReferencedAssemblies System.Windows.Forms,System.Drawing

[DpiConfirmHelper]::EnableHiDpi()
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false)

$titulo = if ($env:SENAS_OV_TITULO) { $env:SENAS_OV_TITULO } else { "Confirmar flujo" }
$detalle = if ($env:SENAS_OV_TEXTO) { $env:SENAS_OV_TEXTO } else { "¿Ejecutar acción?" }
$restantes = 4
if ($env:SENAS_OV_SEGUNDOS) { [void][int]::TryParse($env:SENAS_OV_SEGUNDOS, [ref]$restantes) }
if ($restantes -lt 1) { $restantes = 3 }

$form = New-Object ConfirmTopForm
$g = $form.CreateGraphics()
$scale = [math]::Max(1.0, ($g.DpiX / 96.0))
$g.Dispose()
function S([int]$px) { return [int][math]::Round($px * $scale) }

$form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
$form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
$form.TopMost = $true
$form.ShowInTaskbar = $false
$form.BackColor = [System.Drawing.Color]::FromArgb(18, 18, 22)
$form.Opacity = 0.98
$form.DialogResult = [System.Windows.Forms.DialogResult]::Cancel

$ancho = S 560
$alto = S 132
$area = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Size = New-Object System.Drawing.Size($ancho, $alto)
$form.Location = New-Object System.Drawing.Point([int]($area.Left + ($area.Width - $ancho) / 2), [int]($area.Bottom - $alto - (S 36)))

$borde = New-Object System.Windows.Forms.Panel
$borde.Dock = [System.Windows.Forms.DockStyle]::Left
$borde.Width = S 5
$borde.BackColor = [System.Drawing.Color]::FromArgb(215, 255, 63)
$form.Controls.Add($borde)

$lblTit = New-Object System.Windows.Forms.Label
$lblTit.Text = ("IRIS · " + $titulo).ToUpperInvariant()
$lblTit.ForeColor = [System.Drawing.Color]::FromArgb(215, 255, 63)
$lblTit.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Bold)
$lblTit.Location = New-Object System.Drawing.Point((S 22), (S 14))
$lblTit.Size = New-Object System.Drawing.Size(($ancho - (S 38)), (S 18))
$lblTit.UseCompatibleTextRendering = $false
$form.Controls.Add($lblTit)

$lblMsg = New-Object System.Windows.Forms.Label
$lblMsg.Text = "$detalle · Inicia en $restantes s"
$lblMsg.ForeColor = [System.Drawing.Color]::White
$lblMsg.Font = New-Object System.Drawing.Font("Segoe UI", 11.5, [System.Drawing.FontStyle]::Bold)
$lblMsg.Location = New-Object System.Drawing.Point((S 22), (S 38))
$lblMsg.Size = New-Object System.Drawing.Size(($ancho - (S 38)), (S 28))
$lblMsg.AutoEllipsis = $true
$lblMsg.UseCompatibleTextRendering = $false
$form.Controls.Add($lblMsg)

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 1000

$btnOk = New-Object System.Windows.Forms.Button
$btnOk.Text = "Ejecutar ahora (Enter)"
$btnOk.DialogResult = [System.Windows.Forms.DialogResult]::OK
$btnOk.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
$btnOk.FlatAppearance.BorderSize = 0
$btnOk.BackColor = [System.Drawing.Color]::FromArgb(215, 255, 63)
$btnOk.ForeColor = [System.Drawing.Color]::FromArgb(14, 14, 17)
$btnOk.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$btnOk.Location = New-Object System.Drawing.Point((S 22), (S 78))
$btnOk.Size = New-Object System.Drawing.Size((S 196), (S 36))
$btnOk.Cursor = [System.Windows.Forms.Cursors]::Hand
$btnOk.UseCompatibleTextRendering = $false
$btnOk.Add_Click({ $timer.Stop() })
$form.Controls.Add($btnOk)

$btnCancelar = New-Object System.Windows.Forms.Button
$btnCancelar.Text = "Cancelar (Esc)"
$btnCancelar.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
$btnCancelar.FlatStyle = [System.Windows.Forms.FlatStyle]::Flat
$btnCancelar.FlatAppearance.BorderColor = [System.Drawing.Color]::FromArgb(84, 84, 96)
$btnCancelar.FlatAppearance.BorderSize = 1
$btnCancelar.BackColor = [System.Drawing.Color]::FromArgb(30, 30, 36)
$btnCancelar.ForeColor = [System.Drawing.Color]::White
$btnCancelar.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
$btnCancelar.Location = New-Object System.Drawing.Point((S 228), (S 78))
$btnCancelar.Size = New-Object System.Drawing.Size((S 148), (S 36))
$btnCancelar.Cursor = [System.Windows.Forms.Cursors]::Hand
$btnCancelar.UseCompatibleTextRendering = $false
$btnCancelar.Add_Click({ $timer.Stop() })
$form.Controls.Add($btnCancelar)

$form.AcceptButton = $btnOk
$form.CancelButton = $btnCancelar
$form.KeyPreview = $true
$form.Add_KeyDown({
    if ($_.KeyCode -eq [System.Windows.Forms.Keys]::Escape) {
        $_.Handled = $true
        $timer.Stop()
        $form.DialogResult = [System.Windows.Forms.DialogResult]::Cancel
        $form.Close()
    } elseif ($_.KeyCode -eq [System.Windows.Forms.Keys]::Enter) {
        $_.Handled = $true
        $timer.Stop()
        $form.DialogResult = [System.Windows.Forms.DialogResult]::OK
        $form.Close()
    }
})
$form.Add_Shown({
    $form.Activate()
    [void][DpiConfirmHelper]::SetForegroundWindow($form.Handle)
    $btnOk.Focus()
})

$timer.Add_Tick({
    $script:restantes--
    if ($script:restantes -le 0) {
        $timer.Stop()
        $form.DialogResult = [System.Windows.Forms.DialogResult]::OK
        $form.Close()
    } else {
        $lblMsg.Text = "$detalle · Inicia en $($script:restantes) s"
    }
})
$timer.Start()

$resultado = $form.ShowDialog()
$timer.Stop()
if ($resultado -eq [System.Windows.Forms.DialogResult]::OK) {
    Write-Output "ejecutar"
} else {
    Write-Output "cancelar"
}
"#;

#[tauri::command]
fn mostrar_texto_flotante_windows(
    titulo: String,
    texto: String,
    duracion_ms: Option<u32>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        let ms = duracion_ms.unwrap_or(4200).clamp(1500, 12000);
        Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .env("SENAS_OV_TITULO", titulo)
            .env("SENAS_OV_TEXTO", texto)
            .env("SENAS_OV_MS", ms.to_string())
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-WindowStyle",
                "Hidden",
                "-Command",
                SCRIPT_OVERLAY_TEXTO,
            ])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("No se pudo mostrar el texto flotante: {e}"))?;
        Ok(())
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (titulo, texto, duracion_ms);
        Ok(())
    }
}

#[tauri::command]
async fn confirmar_flotante_windows(
    titulo: String,
    detalle: String,
    segundos: Option<u32>,
) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let seg = segundos.unwrap_or(4).clamp(2, 15);
        tauri::async_runtime::spawn_blocking(move || {
            let salida = Command::new("powershell")
                .creation_flags(CREATE_NO_WINDOW)
                .env("SENAS_OV_TITULO", titulo)
                .env("SENAS_OV_TEXTO", detalle)
                .env("SENAS_OV_SEGUNDOS", seg.to_string())
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    SCRIPT_OVERLAY_CONFIRMAR,
                ])
                .output()
                .map_err(|e| format!("No se pudo mostrar la confirmación flotante: {e}"))?;
            let stdout = String::from_utf8_lossy(&salida.stdout);
            let ultima = stdout
                .lines()
                .rev()
                .map(str::trim)
                .find(|l| !l.is_empty())
                .unwrap_or("cancelar")
                .to_lowercase();
            Ok(ultima == "ejecutar")
        })
        .await
        .map_err(|e| format!("Error en confirmación flotante: {e}"))?
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (titulo, detalle, segundos);
        Ok(true)
    }
}

#[cfg(target_os = "windows")]
mod hotkeys_windows {
    use std::collections::VecDeque;
    use std::sync::atomic::{AtomicU32, Ordering};
    use std::sync::{Mutex, OnceLock};

    const MOD_ALT: u32 = 0x0001;
    const MOD_CONTROL: u32 = 0x0002;
    const MOD_SHIFT: u32 = 0x0004;
    const MOD_NOREPEAT: u32 = 0x4000;
    const WM_HOTKEY: u32 = 0x0312;
    const WM_APP_RECARGAR: u32 = 0x8001;

    #[derive(Clone, Debug)]
    pub struct ConfigHotkeys {
        pub escucha: String,
        pub voz: String,
        pub camara: String,
        pub pulso: String,
    }

    impl Default for ConfigHotkeys {
        fn default() -> Self {
            Self {
                escucha: "Ctrl + Alt + E".to_string(),
                voz: "Ctrl + Alt + V".to_string(),
                camara: "Ctrl + Alt + G".to_string(),
                pulso: "Ctrl + Alt + P".to_string(),
            }
        }
    }

    #[repr(C)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: isize,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: Point,
        lprivate: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterHotKey(hwnd: isize, id: i32, fs_modifiers: u32, vk: u32) -> i32;
        fn UnregisterHotKey(hwnd: isize, id: i32) -> i32;
        fn GetMessageW(lp_msg: *mut Msg, hwnd: isize, w_msg_filter_min: u32, w_msg_filter_max: u32) -> i32;
        fn PostThreadMessageW(id_thread: u32, msg: u32, wparam: usize, lparam: isize) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentThreadId() -> u32;
    }

    static COLA: OnceLock<Mutex<VecDeque<String>>> = OnceLock::new();
    static COLA_PULSO: OnceLock<Mutex<VecDeque<String>>> = OnceLock::new();
    static CONFIG: OnceLock<Mutex<ConfigHotkeys>> = OnceLock::new();
    static HILO_ID: AtomicU32 = AtomicU32::new(0);
    static ESC_ANTERIOR: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

    fn cola() -> &'static Mutex<VecDeque<String>> {
        COLA.get_or_init(|| Mutex::new(VecDeque::new()))
    }

    fn cola_pulso() -> &'static Mutex<VecDeque<String>> {
        COLA_PULSO.get_or_init(|| Mutex::new(VecDeque::new()))
    }

    fn config() -> &'static Mutex<ConfigHotkeys> {
        CONFIG.get_or_init(|| Mutex::new(ConfigHotkeys::default()))
    }

    fn parsear_combinacion(texto: &str) -> Option<(u32, u32)> {
        let mut mods: u32 = MOD_NOREPEAT;
        let mut vk: Option<u32> = None;

        for parte in texto.split('+').map(str::trim).filter(|s| !s.is_empty()) {
            let p = parte.to_lowercase();
            match p.as_str() {
                "ctrl" | "control" => mods |= MOD_CONTROL,
                "alt" => mods |= MOD_ALT,
                "shift" | "mayus" | "mayús" => mods |= MOD_SHIFT,
                "space" | "espacio" => vk = Some(0x20),
                "enter" | "intro" => vk = Some(0x0D),
                "tab" => vk = Some(0x09),
                "esc" | "escape" => vk = Some(0x1B),
                "up" | "arriba" => vk = Some(0x26),
                "down" | "abajo" => vk = Some(0x28),
                "left" | "izquierda" => vk = Some(0x25),
                "right" | "derecha" => vk = Some(0x27),
                f if f.starts_with('f') && f.len() >= 2 && f.len() <= 3 => {
                    if let Ok(num) = f[1..].parse::<u32>() {
                        if (1..=12).contains(&num) {
                            vk = Some(0x6F + num); // F1 = 0x70
                        }
                    }
                }
                s if s.len() == 1 => {
                    let ch = s.chars().next().unwrap().to_ascii_uppercase();
                    if ch.is_ascii_alphanumeric() {
                        vk = Some(ch as u32);
                    }
                }
                _ => {}
            }
        }

        // Exigimos al menos una tecla y al menos un modificador (Ctrl, Alt o Shift) para no secuestrar escritura normal.
        let tecla = vk?;
        if (mods & (MOD_CONTROL | MOD_ALT | MOD_SHIFT)) == 0 {
            return None;
        }
        Some((mods, tecla))
    }

    unsafe fn registrar_todos() {
        let _ = UnregisterHotKey(0, 1);
        let _ = UnregisterHotKey(0, 2);
        let _ = UnregisterHotKey(0, 3);
        let _ = UnregisterHotKey(0, 4);

        let cfg = config().lock().map(|g| g.clone()).unwrap_or_default();
        if let Some((m, k)) = parsear_combinacion(&cfg.escucha) {
            let _ = RegisterHotKey(0, 1, m, k);
        }
        if let Some((m, k)) = parsear_combinacion(&cfg.voz) {
            let _ = RegisterHotKey(0, 2, m, k);
        }
        if let Some((m, k)) = parsear_combinacion(&cfg.camara) {
            let _ = RegisterHotKey(0, 3, m, k);
        }
        if let Some((m, k)) = parsear_combinacion(&cfg.pulso) {
            let _ = RegisterHotKey(0, 4, m, k);
        }
    }

    pub fn iniciar_hilo_hotkeys() {
        std::thread::spawn(|| unsafe {
            let tid = GetCurrentThreadId();
            HILO_ID.store(tid, Ordering::SeqCst);
            registrar_todos();

            let mut msg = Msg {
                hwnd: 0,
                message: 0,
                wparam: 0,
                lparam: 0,
                time: 0,
                pt: Point { x: 0, y: 0 },
                lprivate: 0,
            };

            while GetMessageW(&mut msg, 0, 0, 0) > 0 {
                if msg.message == WM_APP_RECARGAR {
                    registrar_todos();
                } else if msg.message == WM_HOTKEY {
                    if msg.wparam == 4 {
                        if let Ok(mut guard) = cola_pulso().lock() {
                            guard.push_back("alternar_pulso".to_string());
                            while guard.len() > 16 {
                                guard.pop_front();
                            }
                        }
                    } else {
                        let accion = match msg.wparam {
                            1 => Some("alternar_escucha"),
                            2 => Some("alternar_voz"),
                            3 => Some("alternar_camara"),
                            _ => None,
                        };
                        if let Some(a) = accion {
                            if let Ok(mut guard) = cola().lock() {
                                guard.push_back(a.to_string());
                                while guard.len() > 16 {
                                    guard.pop_front();
                                }
                            }
                        }
                    }
                }
            }

            let _ = UnregisterHotKey(0, 1);
            let _ = UnregisterHotKey(0, 2);
            let _ = UnregisterHotKey(0, 3);
            let _ = UnregisterHotKey(0, 4);
        });
    }

    pub fn actualizar_hotkeys(escucha: String, voz: String, camara: String) {
        if let Ok(mut guard) = config().lock() {
            guard.escucha = escucha;
            guard.voz = voz;
            guard.camara = camara;
        }
        let tid = HILO_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_APP_RECARGAR, 0, 0);
            }
        }
    }

    pub fn actualizar_hotkey_pulso(pulso: String) {
        if let Ok(mut guard) = config().lock() {
            guard.pulso = pulso;
        }
        let tid = HILO_ID.load(Ordering::SeqCst);
        if tid != 0 {
            unsafe {
                let _ = PostThreadMessageW(tid, WM_APP_RECARGAR, 0, 0);
            }
        }
    }

    pub fn drenar_eventos() -> Vec<String> {
        if let Ok(mut guard) = cola().lock() {
            guard.drain(..).collect()
        } else {
            Vec::new()
        }
    }

    pub fn encolar_evento_pulso(ev: &str) {
        if let Ok(mut guard) = cola_pulso().lock() {
            guard.push_back(ev.to_string());
            while guard.len() > 16 {
                guard.pop_front();
            }
        }
    }

    pub fn drenar_eventos_pulso() -> Vec<String> {
        let mut salida: Vec<String> = if let Ok(mut guard) = cola_pulso().lock() {
            guard.drain(..).collect()
        } else {
            Vec::new()
        };
        // Detección global no intrusiva de Esc (0x1B) desde cualquier app de Windows sin bloquear Esc en otras ventanas.
        let esc_ahora = unsafe { (GetAsyncKeyState(0x1B) as u16 & 0x8000) != 0 };
        let esc_antes = ESC_ANTERIOR.swap(esc_ahora, Ordering::SeqCst);
        if esc_ahora && !esc_antes {
            salida.push("parar_loto".to_string());
        }
        salida
    }
}

#[tauri::command]
fn configurar_atajos_globales_windows(
    escucha: String,
    voz: String,
    camara: String,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        hotkeys_windows::actualizar_hotkeys(escucha, voz, camara);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (escucha, voz, camara);
        Ok(())
    }
}

#[tauri::command]
fn configurar_atajo_pulso_windows(pulso: String) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        hotkeys_windows::actualizar_hotkey_pulso(pulso);
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = pulso;
        Ok(())
    }
}

#[cfg(target_os = "windows")]
const SCRIPT_PILDORA_LOTO: &str = r#"
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing

Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @"
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Text;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public class LotoPillForm : Form {
    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    [DllImport("kernel32.dll")]
    public static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    public static extern bool SetProcessWorkingSetSize(IntPtr proc, IntPtr min, IntPtr max);

    public string Estado = "escuchando";
    public string Detalle = "Escuchando voz...";
    public string TextoUsuario = "";
    public bool Minimizada = false;
    private double fase = 0.0;
    private int contadorTrim = 0;
    private readonly float escala;
    private readonly System.Windows.Forms.Timer anim;
    private readonly Font fTit;
    private readonly Font fDet;
    private readonly Font fUsr;
    private readonly SolidBrush bBlanco;
    private readonly SolidBrush bSuave;
    private readonly SolidBrush bSub;
    private readonly StringFormat sfTexto;
    private bool mouseEncima = false;
    private int hoverBtn = 0; // 0: ninguno, 1: minimizar, 2: ocultar, 3: expandir

    private static void RecortarMemoria() {
        try {
            GC.Collect(GC.MaxGeneration, GCCollectionMode.Optimized, false);
            SetProcessWorkingSetSize(GetCurrentProcess(), (IntPtr)(-1), (IntPtr)(-1));
        } catch {}
    }

    protected override bool ShowWithoutActivation { get { return true; } }

    protected override CreateParams CreateParams {
        get {
            CreateParams cp = base.CreateParams;
            cp.ExStyle |= 0x08000000 | 0x00000080 | 0x00000008; // NOACTIVATE | TOOLWINDOW | TOPMOST
            return cp;
        }
    }

    public LotoPillForm(string estadoInicial, string detalleInicial, string usuarioInicial, bool minimizadaInicial) {
        try { SetProcessDpiAwarenessContext(new IntPtr(-4)); } catch {}
        this.Estado = string.IsNullOrWhiteSpace(estadoInicial) ? "escuchando" : estadoInicial;
        this.Detalle = string.IsNullOrWhiteSpace(detalleInicial) ? "Escuchando voz..." : detalleInicial;
        this.TextoUsuario = usuarioInicial ?? "";
        this.Minimizada = minimizadaInicial;
        this.DoubleBuffered = true;
        this.FormBorderStyle = FormBorderStyle.None;
        this.ShowInTaskbar = false;
        this.TopMost = true;
        this.StartPosition = FormStartPosition.Manual;
        this.BackColor = Color.FromArgb(14, 16, 18);

        this.fTit = new Font("Segoe UI", 9.6f, FontStyle.Bold);
        this.fDet = new Font("Segoe UI", 9.3f, FontStyle.Regular);
        this.fUsr = new Font("Segoe UI", 8.8f, FontStyle.Regular);
        this.bBlanco = new SolidBrush(Color.White);
        this.bSuave = new SolidBrush(Color.FromArgb(218, 226, 234));
        this.bSub = new SolidBrush(Color.FromArgb(198, 210, 224));
        this.sfTexto = new StringFormat();
        this.sfTexto.Trimming = StringTrimming.EllipsisCharacter;
        this.sfTexto.FormatFlags = StringFormatFlags.NoWrap;

        using (Graphics g = this.CreateGraphics()) {
            this.escala = Math.Max(1.0f, g.DpiX / 96.0f);
        }
        this.AplicarGeometria();
        this.Shown += (s, e) => RecortarMemoria();

        this.anim = new System.Windows.Forms.Timer();
        this.anim.Interval = 65;
        this.anim.Tick += (s, e) => {
            this.fase += (this.Estado == "procesando") ? 0.68 : 0.32;
            this.Invalidate();
            this.contadorTrim++;
            if (this.contadorTrim >= 460) {
                this.contadorTrim = 0;
                RecortarMemoria();
            }
        };
        this.anim.Start();

        // Hilo C# puro para leer actualizaciones desde stdin sin depender del Runspace de PowerShell.
        Thread lector = new Thread(() => {
            try {
                while (true) {
                    string linea = Console.In.ReadLine();
                    if (linea == null || linea == "QUIT") {
                        try {
                            if (!this.IsDisposed && this.IsHandleCreated) {
                                this.BeginInvoke((Action)(() => this.Close()));
                            }
                        } catch {}
                        break;
                    }
                    string[] partes = linea.Split(new char[] { '|' }, 4);
                    string est = partes.Length > 0 ? partes[0] : "";
                    string det = partes.Length > 1 ? partes[1] : "";
                    string usr = partes.Length > 2 ? partes[2] : "";
                    string minStr = partes.Length > 3 ? partes[3] : "";
                    try {
                        if (!this.IsDisposed && this.IsHandleCreated) {
                            this.BeginInvoke((Action)(() => this.ActualizarEstado(est, det, usr, minStr)));
                        }
                    } catch {}
                }
            } catch {}
        });
        lector.IsBackground = true;
        lector.Start();
    }

    private void AplicarGeometria() {
        bool tieneUsuario = !string.IsNullOrWhiteSpace(this.TextoUsuario);
        int baseW = this.Minimizada ? 90 : (tieneUsuario ? 456 : (this.mouseEncima ? 356 : 320));
        int baseH = this.Minimizada ? 24 : (tieneUsuario ? 58 : 48);
        int w = (int)Math.Round(baseW * this.escala);
        int h = (int)Math.Round(baseH * this.escala);
        int margenTop = this.Minimizada ? (int)Math.Round(5 * this.escala) : (int)Math.Round(12 * this.escala);
        if (this.ClientSize.Width != w || this.ClientSize.Height != h) {
            this.ClientSize = new Size(w, h);
            Region anterior = this.Region;
            this.Region = CrearRegionPildora(w, h);
            if (anterior != null) anterior.Dispose();
        }
        Rectangle area = Screen.PrimaryScreen.WorkingArea;
        this.Location = new Point(area.Left + (area.Width - w) / 2, area.Top + margenTop);
    }

    private RectangleF RectBtnMinimizar() {
        float sz = 24 * this.escala;
        float x = this.ClientSize.Width - 58 * this.escala;
        float y = (this.ClientSize.Height - sz) / 2.0f;
        return new RectangleF(x, y, sz, sz);
    }

    private RectangleF RectBtnOcultar() {
        float sz = 24 * this.escala;
        float x = this.ClientSize.Width - 32 * this.escala;
        float y = (this.ClientSize.Height - sz) / 2.0f;
        return new RectangleF(x, y, sz, sz);
    }

    private void EmitirAccion(string accion) {
        try {
            Console.Out.WriteLine(accion);
            Console.Out.Flush();
        } catch {}
    }

    protected override void OnMouseEnter(EventArgs e) {
        base.OnMouseEnter(e);
        if (!this.mouseEncima) {
            this.mouseEncima = true;
            this.AplicarGeometria();
            this.Invalidate();
        }
    }

    protected override void OnMouseMove(MouseEventArgs e) {
        base.OnMouseMove(e);
        bool cambioHover = false;
        if (!this.mouseEncima) {
            this.mouseEncima = true;
            this.AplicarGeometria();
            cambioHover = true;
        }
        int nuevo = 0;
        if (this.Minimizada) {
            nuevo = 3;
        } else if (this.RectBtnMinimizar().Contains(e.Location)) {
            nuevo = 1;
        } else if (this.RectBtnOcultar().Contains(e.Location)) {
            nuevo = 2;
        }
        if (nuevo != this.hoverBtn || cambioHover) {
            this.hoverBtn = nuevo;
            this.Cursor = (nuevo != 0) ? Cursors.Hand : Cursors.Default;
            this.Invalidate();
        }
    }

    protected override void OnMouseLeave(EventArgs e) {
        base.OnMouseLeave(e);
        if (this.mouseEncima || this.hoverBtn != 0) {
            this.mouseEncima = false;
            this.hoverBtn = 0;
            this.Cursor = Cursors.Default;
            this.AplicarGeometria();
            this.Invalidate();
        }
    }

    protected override void OnMouseDown(MouseEventArgs e) {
        base.OnMouseDown(e);
        if (e.Button != MouseButtons.Left) return;
        if (this.Minimizada) {
            this.Minimizada = false;
            this.hoverBtn = 0;
            this.AplicarGeometria();
            this.Invalidate();
            this.EmitirAccion("EXPANDIR");
            return;
        }
        if (this.mouseEncima && this.RectBtnMinimizar().Contains(e.Location)) {
            this.Minimizada = true;
            this.mouseEncima = false;
            this.hoverBtn = 0;
            this.Cursor = Cursors.Default;
            this.AplicarGeometria();
            this.Invalidate();
            this.EmitirAccion("MINIMIZAR");
        } else if (this.mouseEncima && this.RectBtnOcultar().Contains(e.Location)) {
            this.EmitirAccion("OCULTAR");
            this.Close();
        }
    }

    private static Region CrearRegionPildora(int w, int h) {
        using (GraphicsPath p = new GraphicsPath()) {
            int d = h;
            p.AddArc(0, 0, d, d, 90, 180);
            p.AddArc(w - d, 0, d, d, 270, 180);
            p.CloseFigure();
            return new Region(p);
        }
    }

    protected override void Dispose(bool disposing) {
        if (disposing) {
            if (this.anim != null) { this.anim.Stop(); this.anim.Dispose(); }
            if (this.fTit != null) this.fTit.Dispose();
            if (this.fDet != null) this.fDet.Dispose();
            if (this.fUsr != null) this.fUsr.Dispose();
            if (this.bBlanco != null) this.bBlanco.Dispose();
            if (this.bSuave != null) this.bSuave.Dispose();
            if (this.bSub != null) this.bSub.Dispose();
            if (this.sfTexto != null) this.sfTexto.Dispose();
        }
        base.Dispose(disposing);
    }

    public void ActualizarEstado(string nuevoEstado, string nuevoDetalle, string nuevoUsuario, string minStr) {
        bool teniaUsr = !string.IsNullOrWhiteSpace(this.TextoUsuario);
        if (!string.IsNullOrWhiteSpace(nuevoEstado)) this.Estado = nuevoEstado;
        if (!string.IsNullOrWhiteSpace(nuevoDetalle)) this.Detalle = nuevoDetalle;
        this.TextoUsuario = nuevoUsuario ?? "";
        bool tieneUsrAhora = !string.IsNullOrWhiteSpace(this.TextoUsuario);
        bool recalcular = (teniaUsr != tieneUsrAhora);
        if (minStr == "1" || minStr == "0") {
            bool nuevaMin = (minStr == "1");
            if (nuevaMin != this.Minimizada) {
                this.Minimizada = nuevaMin;
                this.hoverBtn = 0;
                recalcular = true;
            }
        }
        if (recalcular) {
            this.AplicarGeometria();
        }
        this.Invalidate();
    }

    private static string RecortarInicioConPuntos(Graphics g, Font f, string texto, float maxW) {
        string completo = "\u00ab" + texto + "\u00bb";
        if (g.MeasureString(completo, f).Width <= maxW) {
            return completo;
        }
        int ini = 0;
        while (ini < texto.Length - 1) {
            ini++;
            string cand = "\u00ab... " + texto.Substring(ini).TrimStart() + "\u00bb";
            if (g.MeasureString(cand, f).Width <= maxW) {
                return cand;
            }
        }
        return "\u00ab... " + texto.Substring(Math.Max(0, texto.Length - 12)) + "\u00bb";
    }

    protected override void OnPaint(PaintEventArgs e) {
        Graphics g = e.Graphics;
        g.SmoothingMode = SmoothingMode.AntiAlias;
        g.TextRenderingHint = TextRenderingHint.ClearTypeGridFit;

        int w = this.ClientSize.Width;
        int h = this.ClientSize.Height;

        Color acento = Color.FromArgb(215, 255, 63); // verde lima escucha
        if (this.Estado == "procesando") acento = Color.FromArgb(56, 189, 248); // azul cian pensando
        else if (this.Estado == "confirmar") acento = Color.FromArgb(251, 191, 36); // ambar
        else if (this.Estado == "error") acento = Color.FromArgb(248, 113, 113); // rojo error

        using (SolidBrush bg = new SolidBrush(this.hoverBtn == 3 ? Color.FromArgb(24, 28, 34) : Color.FromArgb(14, 16, 18))) {
            g.FillRectangle(bg, 0, 0, w, h);
        }

        using (GraphicsPath borde = new GraphicsPath()) {
            float ins = Math.Max(1.0f, 1.15f * this.escala);
            float d = h - ins * 2;
            borde.AddArc(ins, ins, d, d, 90, 180);
            borde.AddArc(w - d - ins, ins, d, d, 270, 180);
            borde.CloseFigure();
            using (Pen pen = new Pen(Color.FromArgb(this.Minimizada ? 175 : 210, acento), Math.Max(1.4f, 1.55f * this.escala))) {
                g.DrawPath(pen, borde);
            }
        }

        float cy = h / 2.0f;

        if (this.Minimizada) {
            // Pestaña compacta: 5 mini-barras animadas + chevron hacia abajo para restaurar
            float x0m = 16 * this.escala;
            float bwm = Math.Max(2.0f, 2.2f * this.escala);
            float gapm = 4.4f * this.escala;
            using (SolidBrush br = new SolidBrush(acento)) {
                for (int i = 0; i < 5; i++) {
                    double amp = (this.Estado == "error" || this.Estado == "confirmar")
                        ? 0.45
                        : (0.25 + 0.75 * (0.5 + 0.5 * Math.Sin(this.fase + i * 0.85)));
                    float bh = (float)((3.5 + 8.0 * amp) * this.escala);
                    g.FillRectangle(br, x0m + i * gapm, cy - bh / 2.0f, bwm, bh);
                }
            }
            float cxCh = w - 22 * this.escala;
            using (Pen pCh = new Pen(Color.FromArgb(215, 224, 234), Math.Max(1.4f, 1.5f * this.escala))) {
                pCh.StartCap = LineCap.Round;
                pCh.EndCap = LineCap.Round;
                g.DrawLine(pCh, cxCh - 4.2f * this.escala, cy - 2.0f * this.escala, cxCh, cy + 2.4f * this.escala);
                g.DrawLine(pCh, cxCh, cy + 2.4f * this.escala, cxCh + 4.2f * this.escala, cy - 2.0f * this.escala);
            }
            return;
        }

        // 5 barras animadas de onda
        float x0 = 20 * this.escala;
        float bw = Math.Max(2.6f, 3.0f * this.escala);
        float gap = 5.8f * this.escala;
        using (SolidBrush br = new SolidBrush(acento)) {
            for (int i = 0; i < 5; i++) {
                double amp = (this.Estado == "error" || this.Estado == "confirmar")
                    ? 0.45
                    : (0.25 + 0.75 * (0.5 + 0.5 * Math.Sin(this.fase + i * 0.85)));
                float bh = (float)((5.0 + 15.0 * amp) * this.escala);
                float bx = x0 + i * gap;
                float by = cy - bh / 2.0f;
                g.FillRectangle(br, bx, by, bw, bh);
            }
        }

        float tx = x0 + 5 * gap + 10 * this.escala;
        float margenDer = this.mouseEncima ? (68 * this.escala) : (18 * this.escala);
        float maxW = Math.Max(40, w - tx - margenDer);
        bool tieneUsuario = !string.IsNullOrWhiteSpace(this.TextoUsuario);

        using (SolidBrush bAcento = new SolidBrush(acento)) {
            string prefijo = "Loto · ";
            SizeF sz = g.MeasureString(prefijo, this.fTit);
            float ty1 = tieneUsuario ? (8.5f * this.escala) : ((h - sz.Height) / 2.0f);
            g.DrawString(prefijo, this.fTit, this.bBlanco, tx, ty1);

            float dx = tx + sz.Width - 3 * this.escala;
            RectangleF rectDet = new RectangleF(dx, ty1, Math.Max(20, w - dx - margenDer), sz.Height + 2);
            Brush brushDet = (this.Estado == "procesando") ? bAcento : this.bSuave;
            g.DrawString(this.Detalle, this.fDet, brushDet, rectDet, this.sfTexto);

            if (tieneUsuario) {
                float ty2 = ty1 + sz.Height + 1.5f * this.escala;
                string textoScroll = RecortarInicioConPuntos(g, this.fUsr, this.TextoUsuario, maxW);
                RectangleF rectUsr = new RectangleF(tx, ty2, maxW, 20 * this.escala);
                g.DrawString(textoScroll, this.fUsr, this.bSub, rectUsr, this.sfTexto);
            }
        }

        // Botones Minimizar (—) y Ocultar (×): solo visibles al pasar el cursor encima
        if (this.mouseEncima) {
            RectangleF rMin = this.RectBtnMinimizar();
            if (this.hoverBtn == 1) {
                using (SolidBrush bHov = new SolidBrush(Color.FromArgb(42, 255, 255, 255))) {
                    g.FillEllipse(bHov, rMin);
                }
            }
            using (Pen pMin = new Pen(this.hoverBtn == 1 ? Color.White : Color.FromArgb(168, 178, 192), Math.Max(1.4f, 1.5f * this.escala))) {
                pMin.StartCap = LineCap.Round;
                pMin.EndCap = LineCap.Round;
                float my = rMin.Top + rMin.Height / 2.0f;
                g.DrawLine(pMin, rMin.Left + 6.5f * this.escala, my, rMin.Right - 6.5f * this.escala, my);
            }

            RectangleF rCls = this.RectBtnOcultar();
            if (this.hoverBtn == 2) {
                using (SolidBrush bHovC = new SolidBrush(Color.FromArgb(72, 239, 68, 68))) {
                    g.FillEllipse(bHovC, rCls);
                }
            }
            using (Pen pCls = new Pen(this.hoverBtn == 2 ? Color.FromArgb(254, 202, 202) : Color.FromArgb(168, 178, 192), Math.Max(1.4f, 1.5f * this.escala))) {
                pCls.StartCap = LineCap.Round;
                pCls.EndCap = LineCap.Round;
                float pad = 7.2f * this.escala;
                g.DrawLine(pCls, rCls.Left + pad, rCls.Top + pad, rCls.Right - pad, rCls.Bottom - pad);
                g.DrawLine(pCls, rCls.Right - pad, rCls.Top + pad, rCls.Left + pad, rCls.Bottom - pad);
            }
        }
    }
}
"@

$estIni = if ($env:LOTO_ESTADO) { $env:LOTO_ESTADO } else { "escuchando" }
$detIni = if ($env:LOTO_DETALLE) { $env:LOTO_DETALLE } else { "Escuchando voz..." }
$usrIni = if ($env:LOTO_USUARIO) { $env:LOTO_USUARIO } else { "" }
$minIni = ($env:LOTO_MINIMIZADA -eq "1")
$form = New-Object LotoPillForm($estIni, $detIni, $usrIni, $minIni)
[System.Windows.Forms.Application]::Run($form)
"#;

static HUD_LOTO: OnceLock<Mutex<Option<Child>>> = OnceLock::new();

fn hud_loto() -> &'static Mutex<Option<Child>> {
    HUD_LOTO.get_or_init(|| Mutex::new(None))
}

fn detener_pildora_loto() {
    use std::io::Write;
    if let Ok(mut guard) = hud_loto().lock() {
        if let Some(mut hijo) = guard.take() {
            if let Some(mut stdin) = hijo.stdin.take() {
                let _ = stdin.write_all(b"QUIT\n");
                let _ = stdin.flush();
            }
            let _ = hijo.kill();
            let _ = hijo.wait();
        }
    }
}

#[tauri::command]
async fn actualizar_pildora_pulso_windows(
    visible: bool,
    estado: String,
    detalle: String,
    texto_usuario: Option<String>,
    minimizada: Option<bool>,
) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::io::Write;

        if !visible {
            detener_pildora_loto();
            return Ok(());
        }

        let det_limpio = detalle.replace(['\r', '\n', '|'], " ").trim().to_string();
        let est_limpio = estado.replace(['\r', '\n', '|'], "").trim().to_string();
        let usr_limpio = texto_usuario
            .unwrap_or_default()
            .replace(['\r', '\n', '|'], " ")
            .trim()
            .to_string();
        let min_flag = if minimizada.unwrap_or(false) { "1" } else { "0" };

        if let Ok(mut guard) = hud_loto().lock() {
            let vivo = if let Some(hijo) = guard.as_mut() {
                matches!(hijo.try_wait(), Ok(None))
            } else {
                false
            };

            if vivo {
                if let Some(hijo) = guard.as_mut() {
                    if let Some(stdin) = hijo.stdin.as_mut() {
                        let linea = format!("{est_limpio}|{det_limpio}|{usr_limpio}|{min_flag}\n");
                        if stdin.write_all(linea.as_bytes()).is_ok() {
                            let _ = stdin.flush();
                            return Ok(());
                        }
                    }
                }
            }

            if let Some(mut viejo) = guard.take() {
                let _ = viejo.kill();
                let _ = viejo.wait();
            }

            let mut hijo = Command::new("powershell")
                .creation_flags(CREATE_NO_WINDOW)
                .env("LOTO_ESTADO", &est_limpio)
                .env("LOTO_DETALLE", &det_limpio)
                .env("LOTO_USUARIO", &usr_limpio)
                .env("LOTO_MINIMIZADA", min_flag)
                .stdin(Stdio::piped())
                .stdout(Stdio::piped())
                .stderr(Stdio::null())
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    SCRIPT_PILDORA_LOTO,
                ])
                .spawn()
                .map_err(|e| format!("No se pudo mostrar la píldora de Loto: {e}"))?;

            if let Some(stdout) = hijo.stdout.take() {
                std::thread::spawn(move || {
                    let lector = BufReader::new(stdout);
                    for linea in lector.lines().map_while(Result::ok) {
                        match linea.trim() {
                            "MINIMIZAR" => hotkeys_windows::encolar_evento_pulso("minimizar_barra_loto"),
                            "EXPANDIR" => hotkeys_windows::encolar_evento_pulso("expandir_barra_loto"),
                            "OCULTAR" => hotkeys_windows::encolar_evento_pulso("ocultar_barra_loto"),
                            _ => {}
                        }
                    }
                });
            }

            *guard = Some(hijo);
        }
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = (visible, estado, detalle, texto_usuario, minimizada);
        Ok(())
    }
}

#[tauri::command]
fn leer_atajos_globales_windows() -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        Ok(hotkeys_windows::drenar_eventos())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

#[tauri::command]
fn leer_eventos_pulso_windows() -> Result<Vec<String>, String> {
    #[cfg(target_os = "windows")]
    {
        Ok(hotkeys_windows::drenar_eventos_pulso())
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(Vec::new())
    }
}

#[tauri::command]
fn obtener_autoinicio_windows() -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        let script = r#"$v = (Get-ItemProperty -Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run' -Name 'SenasVivas' -ErrorAction SilentlyContinue).SenasVivas; if ($v) { Write-Output 'true' } else { Write-Output 'false' }"#;
        let salida = Command::new("powershell")
            .creation_flags(CREATE_NO_WINDOW)
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", script])
            .output()
            .map_err(|e| format!("No se pudo consultar el auto-inicio: {e}"))?;
        Ok(String::from_utf8_lossy(&salida.stdout).trim().eq_ignore_ascii_case("true"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(false)
    }
}

#[tauri::command]
fn configurar_autoinicio_windows(habilitar: bool) -> Result<bool, String> {
    #[cfg(target_os = "windows")]
    {
        if habilitar {
            let exe = std::env::current_exe()
                .map_err(|e| format!("No se pudo ubicar el ejecutable actual: {e}"))?;
            let ruta = exe.to_string_lossy().to_string();
            let valor = format!("\"{ruta}\"");
            let salida = Command::new("powershell")
                .creation_flags(CREATE_NO_WINDOW)
                .env("SENAS_RUN_VAL", valor)
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    "Set-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'SenasVivas' -Value $env:SENAS_RUN_VAL",
                ])
                .output()
                .map_err(|e| format!("No se pudo activar el auto-inicio: {e}"))?;
            if !salida.status.success() {
                return Err("Windows no permitió guardar el auto-inicio.".to_string());
            }
            Ok(true)
        } else {
            let _ = Command::new("powershell")
                .creation_flags(CREATE_NO_WINDOW)
                .args([
                    "-NoProfile",
                    "-NonInteractive",
                    "-WindowStyle",
                    "Hidden",
                    "-Command",
                    "Remove-ItemProperty -Path 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run' -Name 'SenasVivas' -ErrorAction SilentlyContinue",
                ])
                .output();
            Ok(false)
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = habilitar;
        Err("El auto-inicio solo está disponible en Windows.".to_string())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    configurar_webview2_ligero();
    tauri::Builder::default()
        .setup(|_| {
            // En la versión empaquetada (.exe), levanta el backend local embebido sin requerir Docker ni Python.
            iniciar_backend_embebido();
            // Registra los atajos globales de Windows (Ctrl+Alt+E y Ctrl+Alt+V) para activar/pausar escucha desde cualquier app.
            #[cfg(target_os = "windows")]
            hotkeys_windows::iniciar_hilo_hotkeys();
            // Las aplicaciones e íconos de Windows se escanean bajo demanda (al abrir Atajos) para no gastar ~100 MB RAM al iniciar.
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if matches!(event, tauri::WindowEvent::Destroyed) {
                    detener_pildora_loto();
                    detener_escucha_interna();
                    detener_backend_embebido();
                } else if matches!(event, tauri::WindowEvent::Focused(false)) {
                    if window.is_minimized().unwrap_or(false) {
                        recortar_memoria_proceso_windows();
                    }
                }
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
            detener_escucha_voz_windows,
            ventana_minimizar,
            ventana_alternar_maximizar,
            ventana_esta_maximizada,
            ventana_cerrar,
            ventana_iniciar_arrastre,
            mostrar_texto_flotante_windows,
            confirmar_flotante_windows,
            leer_atajos_globales_windows,
            leer_eventos_pulso_windows,
            configurar_atajos_globales_windows,
            configurar_atajo_pulso_windows,
            actualizar_pildora_pulso_windows,
            obtener_autoinicio_windows,
            configurar_autoinicio_windows,
            obtener_token_sesion
        ])
        .run(tauri::generate_context!())
        .expect("error al iniciar la aplicación de escritorio");
}

#[cfg(test)]
mod pruebas_seguridad {
    use super::{
        es_comando_sistema_bloqueado, es_url_navegador_segura, generar_token_criptografico,
    };

    #[test]
    fn token_sesion_es_hex_de_256_bits_y_unico() {
        let t1 = generar_token_criptografico();
        let t2 = generar_token_criptografico();
        assert_eq!(t1.len(), 64);
        assert_eq!(t2.len(), 64);
        assert!(t1.chars().all(|c| c.is_ascii_hexdigit()));
        assert!(t2.chars().all(|c| c.is_ascii_hexdigit()));
        assert_ne!(t1, t2);
    }

    #[test]
    fn url_navegador_rechaza_esquemas_y_metacaracteres_peligrosos() {
        assert!(es_url_navegador_segura("https://console.groq.com/keys"));
        assert!(es_url_navegador_segura("http://localhost:5173/inicio"));
        assert!(!es_url_navegador_segura("javascript:alert(1)"));
        assert!(!es_url_navegador_segura("file:///C:/Windows/win.ini"));
        assert!(!es_url_navegador_segura("https://ejemplo.com\" & calc"));
        assert!(!es_url_navegador_segura("https://ejemplo.com\ncalc"));
        assert!(!es_url_navegador_segura("https://ejemplo.com`whoami`"));
    }

    #[test]
    fn comando_sistema_bloquea_operaciones_destructivas_u_ofuscadas() {
        assert!(es_comando_sistema_bloqueado("Format-Volume -DriveLetter C"));
        assert!(es_comando_sistema_bloqueado("vssadmin delete shadows /all"));
        assert!(es_comando_sistema_bloqueado("powershell -EncodedCommand AAAA"));
        assert!(es_comando_sistema_bloqueado("Set-MpPreference -DisableRealtimeMonitoring $true"));
        assert!(!es_comando_sistema_bloqueado("Get-Date"));
        assert!(!es_comando_sistema_bloqueado("python --version"));
    }
}
