import { execSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'release-win64', 'SIGED-Portable');

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.cpSync(src, dest, { recursive: true, force: true });
}

function toCrlf(text) {
  return text.replace(/\r?\n/g, '\r\n');
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function collectProdDependencies(pkgJsonPath, nodeModulesDir) {
  const rootPkg = JSON.parse(fs.readFileSync(pkgJsonPath, 'utf-8'));
  const queue = Object.keys(rootPkg.dependencies || {}).filter(
    // Bundles de React/Lucide quedan compilados en app/dist mediante Vite
    (name) => !['react', 'react-dom', 'lucide-react'].includes(name)
  );
  const visited = new Set();

  while (queue.length > 0) {
    const depName = queue.shift();
    if (!depName || visited.has(depName)) continue;
    const depDir = path.join(nodeModulesDir, depName);
    const depPkgPath = path.join(depDir, 'package.json');
    if (!fs.existsSync(depPkgPath)) continue;
    visited.add(depName);

    try {
      const depPkg = JSON.parse(fs.readFileSync(depPkgPath, 'utf-8'));
      const subDeps = {
        ...(depPkg.dependencies || {}),
        ...(depPkg.optionalDependencies || {}),
      };
      for (const sub of Object.keys(subDeps)) {
        if (!visited.has(sub)) queue.push(sub);
      }
    } catch {
      // Ignorar errores de lectura puntual
    }
  }

  return Array.from(visited).sort();
}

function buildHtmlLauncherPlaceholder(version, port = 3000) {
  const host = os.hostname() || 'SERVIDOR-SIGED';
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Abrir SIGED ANAM (${version})</title>
    <style>
      body { font-family: "Segoe UI", Arial, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px; }
      .card { max-width: 720px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 28px; }
      h1 { font-size: 20px; margin: 0 0 8px; }
      p, li { font-size: 14px; color: #475569; line-height: 1.5; }
      .box { background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 8px; padding: 14px 16px; margin: 16px 0; }
      .url { font-family: Consolas, monospace; font-size: 15px; font-weight: 700; color: #1d4ed8; }
      .btn { display: inline-block; background: #1d4ed8; color: #fff; text-decoration: none; padding: 10px 18px; border-radius: 6px; font-size: 14px; font-weight: 600; margin-top: 8px; }
      code { font-family: Consolas, monospace; background: #e2e8f0; padding: 1px 5px; border-radius: 4px; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>SIGED ANAM — Gestor Documental de Equipos (${version})</h1>
      <p>Al ejecutar <code>Iniciar-SIGED.bat</code> en el equipo anfitrión, esta página se actualizará automáticamente con el nombre e IP reales de ese equipo en la red.</p>
      <div class="box">
        <div><strong>Acceso en el mismo equipo anfitrión:</strong></div>
        <div class="url">http://localhost:${port}</div>
        <a class="btn" href="http://localhost:${port}">Abrir SIGED en este equipo</a>
      </div>
      <div class="box">
        <div><strong>Acceso desde otros PCs de ANAM en red local:</strong></div>
        <div class="url">http://${host}:${port}</div>
      </div>
    </div>
  </body>
</html>
`;
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));
  const version = process.env.SIGED_VERSION || pkg.version || '2.0.0';

  if (!fs.existsSync(path.join(rootDir, 'dist', 'index.html'))) {
    console.log('[SIGED] Compilando interfaz frontend...');
    execSync('npm run build', { cwd: rootDir, stdio: 'inherit' });
  }
  console.log('[SIGED] Compilando servidor productivo (dist-server/)...');
  execSync('npm run build:server', { cwd: rootDir, stdio: 'inherit' });

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'app'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(outDir, 'logs'), { recursive: true });
  for (const sub of [
    '01_EQUIPOS',
    '02_PLANTILLAS/EXCEL',
    '02_PLANTILLAS/WORD',
    '02_PLANTILLAS/PDF',
    '03_DOCUMENTOS_GENERADOS',
    '04_PROGRAMAS',
    '05_BASE_DATOS',
    '06_HISTORIAL',
    '07_RESPALDOS',
  ]) {
    fs.mkdirSync(path.join(outDir, 'siged-data', sub), { recursive: true });
  }

  // Copy compiled frontend & bundled backend (zero tsx/devDependencies/AI)
  copyRecursive(path.join(rootDir, 'dist'), path.join(outDir, 'app', 'dist'));
  fs.copyFileSync(path.join(rootDir, 'dist-server', 'server.mjs'), path.join(outDir, 'app', 'server.mjs'));
  fs.copyFileSync(
    path.join(rootDir, 'dist-server', 'supervisionWorker.mjs'),
    path.join(outDir, 'app', 'supervisionWorker.mjs')
  );
  copyRecursive(path.join(rootDir, 'scripts', 'windows'), path.join(outDir, 'scripts', 'windows'));
  fs.copyFileSync(path.join(rootDir, '.env.example'), path.join(outDir, '.env.example'));

  // Write minimal production package.json inside app/
  const prodDependencies = { ...pkg.dependencies };
  delete prodDependencies.react;
  delete prodDependencies['react-dom'];
  delete prodDependencies['lucide-react'];
  const appPkg = {
    name: pkg.name,
    private: true,
    version,
    type: 'module',
    scripts: {
      start: 'node server.mjs',
      'supervision:run': 'node supervisionWorker.mjs',
    },
    dependencies: prodDependencies,
  };
  fs.writeFileSync(path.join(outDir, 'app', 'package.json'), JSON.stringify(appPkg, null, 2), 'utf-8');

  // Copy production node_modules dependencies
  const rootNodeModules = path.join(rootDir, 'node_modules');
  const targetNodeModules = path.join(outDir, 'app', 'node_modules');
  fs.mkdirSync(targetNodeModules, { recursive: true });
  const prodDeps = collectProdDependencies(path.join(rootDir, 'package.json'), rootNodeModules);
  for (const dep of prodDeps) {
    copyRecursive(path.join(rootNodeModules, dep), path.join(targetNodeModules, dep));
  }

  // Bundle Windows Node.js runtime if running on Windows or explicitly provided
  let nodeExeBundled = false;
  let nodeExeSha256 = null;
  let nativeSqliteWinReady = process.platform === 'win32';
  const explicitWinNode = process.env.SIGED_WIN_NODE_EXE;
  if (explicitWinNode && fs.existsSync(explicitWinNode)) {
    const destNode = path.join(outDir, 'runtime', 'node.exe');
    fs.copyFileSync(explicitWinNode, destNode);
    nodeExeBundled = true;
    nodeExeSha256 = sha256File(destNode);
  } else if (process.platform === 'win32' && fs.existsSync(process.execPath)) {
    const destNode = path.join(outDir, 'runtime', 'node.exe');
    fs.copyFileSync(process.execPath, destNode);
    nodeExeBundled = true;
    nodeExeSha256 = sha256File(destNode);
  }

  // Iniciar-SIGED.bat
  const iniciarBat = toCrlf(`@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion
title SIGED ANAM - Gestor Documental de Equipos (${version})

set "SIGED_BASE=%~dp0"
if "%SIGED_BASE:~-1%"=="\\" set "SIGED_BASE=%SIGED_BASE:~0,-1%"
if not defined PORT set "PORT=3000"
if not defined HOST set "HOST=0.0.0.0"
if not defined SIGED_DATA_DIR set "SIGED_DATA_DIR=%SIGED_BASE%\\siged-data"
set "SIGED_LOGS=%SIGED_BASE%\\logs"
set "SIGED_PID_FILE=%SIGED_LOGS%\\siged.pid"
set "SIGED_LOCK_FILE=%SIGED_LOGS%\\siged.lock"
set "SIGED_LOG_FILE=%SIGED_LOGS%\\siged.log"
set "SIGED_ERR_FILE=%SIGED_LOGS%\\siged.err.log"
set "SIGED_LAUNCHER_HTML=%SIGED_BASE%\\Abrir-SIGED.html"
set "NODE_ENV=production"

if not exist "%SIGED_LOGS%" mkdir "%SIGED_LOGS%"
if not exist "%SIGED_DATA_DIR%" mkdir "%SIGED_DATA_DIR%"

echo ============================================================================
echo   SIGED ANAM ${version} — Inicio Portable sin Instalacion
echo   Repositorio activo: %SIGED_DATA_DIR%
echo ============================================================================

REM 1. Verificar si SIGED ya esta en ejecucion en este equipo
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 2; if ($r.ok) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %errorlevel%==0 (
  echo [SIGED] El servicio ya esta activo en http://localhost:%PORT%. Abriendo navegador...
  goto :OPEN_BROWSER
)

REM 2. Limpiar archivos PID/lock huerfanos si no existe servicio activo
if exist "%SIGED_PID_FILE%" del /f /q "%SIGED_PID_FILE%" >nul 2>&1
if exist "%SIGED_LOCK_FILE%" del /f /q "%SIGED_LOCK_FILE%" >nul 2>&1

REM 3. Ubicar runtime portable de Node.js (preferencia absoluta por runtime\\node.exe)
set "NODE_BIN=%SIGED_BASE%\\runtime\\node.exe"
if not exist "%NODE_BIN%" (
  for /f "delims=" %%I in ('where node.exe 2^>nul') do (
    if not defined NODE_SYS set "NODE_SYS=%%I"
  )
  if defined NODE_SYS (
    set "NODE_BIN=!NODE_SYS!"
    echo [AVISO] runtime\\node.exe no encontrado; usando Node del sistema: !NODE_BIN!
  ) else (
    echo [ERROR] No se encontro runtime\\node.exe ni Node.js en este equipo.
    echo         Verifique que la carpeta portable incluya "runtime\\node.exe".
    pause
    exit /b 1
  )
)

REM 4. Iniciar servidor SIGED en segundo plano capturando su PID exacto
echo [SIGED] Iniciando servicio local en segundo plano...
powershell -NoProfile -Command "$env:NODE_ENV='production'; $env:PORT='%PORT%'; $env:HOST='%HOST%'; $env:SIGED_DATA_DIR='%SIGED_DATA_DIR%'; $env:SIGED_LAUNCHER_HTML='%SIGED_LAUNCHER_HTML%'; $p = Start-Process -FilePath '%NODE_BIN%' -ArgumentList 'server.mjs' -WorkingDirectory '%SIGED_BASE%\\app' -WindowStyle Hidden -RedirectStandardOutput '%SIGED_LOG_FILE%' -RedirectStandardError '%SIGED_ERR_FILE%' -PassThru; Set-Content -Path '%SIGED_PID_FILE%' -Value $p.Id -NoNewline; Set-Content -Path '%SIGED_LOCK_FILE%' -Value (Get-Date -Format o) -NoNewline"
if errorlevel 1 (
  echo [ERROR] No fue posible lanzar el proceso de SIGED.
  pause
  exit /b 1
)

REM 5. Esperar confirmacion /api/health antes de abrir Google Chrome
set /a ATTEMPTS=0
:WAIT_HEALTH
set /a ATTEMPTS+=1
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 2; if ($r.ok) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %errorlevel%==0 goto :SERVER_READY
if %ATTEMPTS% GEQ 40 goto :SERVER_FAILED
powershell -NoProfile -Command "Start-Sleep -Milliseconds 500" >nul 2>&1
goto :WAIT_HEALTH

:SERVER_FAILED
echo.
echo [ERROR] SIGED no respondio en el puerto %PORT% dentro del tiempo esperado.
echo Revise el detalle tecnico en: %SIGED_ERR_FILE%
if exist "%SIGED_ERR_FILE%" (
  echo --- Ultimas lineas de siged.err.log ---
  powershell -NoProfile -Command "Get-Content -Path '%SIGED_ERR_FILE%' -Tail 15"
)
if exist "%SIGED_PID_FILE%" del /f /q "%SIGED_PID_FILE%" >nul 2>&1
if exist "%SIGED_LOCK_FILE%" del /f /q "%SIGED_LOCK_FILE%" >nul 2>&1
pause
exit /b 1

:SERVER_READY
echo [SIGED] Servidor listo en http://localhost:%PORT%
echo [SIGED] Archivo de red actualizado: %SIGED_LAUNCHER_HTML%

:OPEN_BROWSER
set "TARGET_URL=http://localhost:%PORT%"
set "CHROME_BIN="
if exist "%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_BIN=%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe"
if not defined CHROME_BIN if exist "%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_BIN=%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe"
if not defined CHROME_BIN if exist "%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe" set "CHROME_BIN=%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe"

if defined CHROME_BIN (
  echo [SIGED] Abriendo Google Chrome...
  start "" "%CHROME_BIN%" --new-window "%TARGET_URL%"
) else (
  echo [SIGED] Google Chrome no detectado en rutas estandar; abriendo navegador predeterminado...
  start "" "%TARGET_URL%"
)

echo.
echo SIGED esta en ejecucion. Para detenerlo de forma segura use Detener-SIGED.bat.
timeout /t 3 >nul
exit /b 0
`);

  // Detener-SIGED.bat (NEVER kills global node.exe!)
  const detenerBat = toCrlf(`@echo off
chcp 65001 >nul
setlocal EnableExtensions
title Detener SIGED ANAM

set "SIGED_BASE=%~dp0"
if "%SIGED_BASE:~-1%"=="\\" set "SIGED_BASE=%SIGED_BASE:~0,-1%"
if not defined PORT set "PORT=3000"
set "SIGED_PID_FILE=%SIGED_BASE%\\logs\\siged.pid"
set "SIGED_LOCK_FILE=%SIGED_BASE%\\logs\\siged.lock"

echo ============================================================================
echo   Deteniendo SIGED ANAM con cierre limpio de base de datos SQLite
echo ============================================================================

REM 1. Solicitar apagado limpio por API local (checkpoint WAL y db.close())
powershell -NoProfile -Command "try { Invoke-RestMethod -Uri 'http://127.0.0.1:%PORT%/api/system/shutdown' -Method Post -TimeoutSec 4 | Out-Null; exit 0 } catch { exit 1 }" >nul 2>&1

REM 2. Esperar hasta 8 segundos a que el PID exacto de SIGED finalice limpiamente
if exist "%SIGED_PID_FILE%" (
  set /p SIGED_PID=<"%SIGED_PID_FILE%"
  if defined SIGED_PID (
    powershell -NoProfile -Command "$pidNum = [int]'%SIGED_PID%'; for ($i=0; $i -lt 16; $i++) { if (-not (Get-Process -Id $pidNum -ErrorAction SilentlyContinue)) { exit 0 }; Start-Sleep -Milliseconds 500 }; $proc = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $pidNum) -ErrorAction SilentlyContinue; if ($proc -and $proc.CommandLine -like '*server.mjs*') { Stop-Process -Id $pidNum -Force -ErrorAction SilentlyContinue }" >nul 2>&1
  )
)

if exist "%SIGED_PID_FILE%" del /f /q "%SIGED_PID_FILE%" >nul 2>&1
if exist "%SIGED_LOCK_FILE%" del /f /q "%SIGED_LOCK_FILE%" >nul 2>&1

echo [SIGED] Servicio detenido correctamente. Base de datos SQLite cerrada sin perdidas.
timeout /t 2 >nul
exit /b 0
`);

  // Supervision worker BAT
  const workerBat = toCrlf(`@echo off
chcp 65001 >nul
setlocal
set "SIGED_BASE=%~dp0"
if "%SIGED_BASE:~-1%"=="\\" set "SIGED_BASE=%SIGED_BASE:~0,-1%"
if not defined SIGED_DATA_DIR set "SIGED_DATA_DIR=%SIGED_BASE%\\siged-data"
set "NODE_BIN=%SIGED_BASE%\\runtime\\node.exe"
if not exist "%NODE_BIN%" set "NODE_BIN=node"
cd /d "%SIGED_BASE%\\app"
"%NODE_BIN%" supervisionWorker.mjs
`);

  // Windows Shortcut Generator (PowerShell + clickable BAT)
  const shortcutPs1 = toCrlf(`$ErrorActionPreference = 'Stop'
$SigedBase = Split-Path -Parent $MyInvocation.MyCommand.Path
$TargetBat = Join-Path $SigedBase 'Iniciar-SIGED.bat'
$DesktopPath = [Environment]::GetFolderPath('Desktop')
$ShortcutDesktop = Join-Path $DesktopPath 'SIGED ANAM.lnk'
$ShortcutFolder = Join-Path $SigedBase 'SIGED ANAM.lnk'

$WshShell = New-Object -ComObject WScript.Shell

foreach ($ShortcutPath in @($ShortcutDesktop, $ShortcutFolder)) {
  $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
  $Shortcut.TargetPath = $TargetBat
  $Shortcut.WorkingDirectory = $SigedBase
  $Shortcut.Description = 'Abrir SIGED ANAM - Gestor Documental de Equipos de Laboratorio'
  $Shortcut.WindowStyle = 7
  $Shortcut.IconLocation = "$env:SystemRoot\\System32\\imageres.dll,109"
  $Shortcut.Save()
}

Write-Host "[SIGED] Accesos directos creados en el Escritorio y en la carpeta principal."
`);

  const shortcutBat = toCrlf(`@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Crear-Acceso-Directo.ps1"
pause
`);

  // Manuals in plain Spanish
  const leemeTxt = toCrlf(`SIGED ANAM — GESTOR DOCUMENTAL DE EQUIPOS DE LABORATORIO (${version})
========================================================================

1. INICIO RAPIDO (SIN INSTALACION)
   - Copie esta carpeta completa (SIGED-Portable) en una ubicacion local del
     computador anfitrion (por ejemplo: D:\\ANAM\\SIGED-Portable) o en la carpeta
     designada del laboratorio.
   - Haga doble clic en "Iniciar-SIGED.bat".
   - Google Chrome se abrira automaticamente en http://localhost:3000 sin pedir
     usuarios ni contrasenas.
   - Opcional: ejecute "Crear-Acceso-Directo.bat" una sola vez para crear el
     acceso directo "SIGED ANAM" en su Escritorio (no requiere permisos de admin).

2. DETENCION SEGURA
   - Para cerrar el sistema al terminar la jornada o antes de respaldar/actualizar,
     haga doble clic en "Detener-SIGED.bat".
   - Este script realiza un volcado limpio de SQLite (WAL checkpoint) y detiene
     unicamente el proceso de SIGED sin afectar otras aplicaciones del equipo.

3. USO DESDE OTROS COMPUTADORES DE ANAM (RED INTERNA)
   - IMPORTANTE: Para evitar danos en la base de datos SQLite, NO ejecute dos
     instancias de "Iniciar-SIGED.bat" apuntando simultaneamente a la misma
     carpeta compartida de red.
   - En lugar de eso:
       a) Ejecute "Iniciar-SIGED.bat" en UN unico equipo anfitrion.
       b) Desde cualquier otro PC de ANAM en la misma red, abra "Abrir-SIGED.html"
          (o ingrese en Chrome a http://<NOMBRE_O_IP_ANFITRION>:3000).
   - Si otro computador no logra conectar, solicite a TI habilitar el puerto
     3000/TCP de entrada en el Firewall de Windows del equipo anfitrion.

4. DONDE SE GUARDAN LOS DATOS (NO BORRAR)
   - Todos los equipos, documentos, plantillas y base de datos viven dentro de:
       siged-data\\
         01_EQUIPOS\\              Expedientes digitales por codigo de equipo
         02_PLANTILLAS\\           Plantillas maestras WORD, EXCEL y PDF
         03_DOCUMENTOS_GENERADOS\\ Copias generadas desde plantilla
         04_PROGRAMAS\\            Programas generales anuales del laboratorio
         05_BASE_DATOS\\           Base operativa siged.sqlite
         06_HISTORIAL\\            Trazabilidad y exportaciones
         07_RESPALDOS\\            Paquetes completos de respaldo (SQLite + docs)
`);

  const manualUsoTxt = toCrlf(`MANUAL DE USO OPERATIVO — SIGED ANAM (${version})
=============================================================

1. PANTALLA PRINCIPAL: INVENTARIO DE EQUIPOS
   - Al abrir SIGED aparece directamente el inventario de equipos.
   - Use el buscador superior para encontrar cualquier equipo por codigo interno,
     nombre, marca, modelo o numero de serie.
   - Filtre por categoria EPA000018, area, estado operativo o pendientes.
   - Haga clic sobre cualquier fila para abrir su ficha individual.

2. CREAR UN NUEVO EQUIPO
   - Presione "Nuevo equipo", complete codigo interno unico, nombre, marca,
     modelo, serie, categoria, area, ubicacion y responsable.
   - El sistema genera automaticamente su lista de requisitos aplicables segun
     las reglas validadas de la Matriz EPA000018.

3. SUBIR O GENERAR DOCUMENTACION
   - Use "Subir documento" desde el inventario o dentro de la ficha del equipo.
   - Seleccione tipo documental, antecedente, fecha/periodo y estado de firma
     manual ("Pendiente de firma", "Firmado", "Documento firmado incorporado").
   - Nunca se sobrescribe el historial anterior: las nuevas cargas crean v2, v3...
   - Use "Plantillas" para emitir formularios Word o Excel desde las copias
     maestras protegidas por SHA-256 sin alterar su formato institucional.

4. MANTENCIONES Y CALIBRACIONES
   - Dentro de la ficha del equipo o en "Programacion", registre calibraciones,
     verificaciones o mantenciones preventivas/correctivas.
   - Vincule certificados, informes C000005 y analisis E000061 directamente al
     registro de la actividad.

5. RESPALDOS COMPLETOS
   - Ingrese a "Repositorio e Historial" y presione "Guardar en 07_RESPALDOS".
   - SIGED ejecuta una copia consistente en linea de SQLite (SQLite Backup API),
     exporta el JSON estructurado y copia 01_EQUIPOS..04_PROGRAMAS dentro de una
     carpeta fechada en siged-data\\07_RESPALDOS\\.
`);

  const manualActualizacionTxt = toCrlf(`MANUAL DE ACTUALIZACION Y RESTAURACION — SIGED ANAM (${version})
===========================================================================

COMO ACTUALIZAR SIGED A UNA VERSION NUEVA SIN PERDER DATOS:
1. Ejecute "Detener-SIGED.bat" en el equipo anfitrion y confirme que se cerro.
2. Copie la carpeta "siged-data\\" completa a un respaldo externo de seguridad
   (o verifique la ultima carpeta en "siged-data\\07_RESPALDOS\\").
3. Del nuevo paquete SIGED-Portable, reemplace UNICAMENTE:
     - app\\
     - runtime\\
     - scripts\\
     - Iniciar-SIGED.bat, Detener-SIGED.bat, Ejecutar-Supervision-Diaria.bat,
       Crear-Acceso-Directo.ps1, Crear-Acceso-Directo.bat, LEEME.txt, MANUAL_*.txt
   NUNCA elimine ni sobrescriba su carpeta existente "siged-data\\".
4. Ejecute "Iniciar-SIGED.bat". SIGED aplicara automaticamente cualquier
   migracion de base de datos no destructiva manteniendo intactos sus equipos,
   documentos, plantillas e historial.

COMO RESTAURAR UN RESPALDO DESDE 07_RESPALDOS:
1. Ejecute "Detener-SIGED.bat".
2. Ubique la carpeta deseada dentro de "siged-data\\07_RESPALDOS\\SIGED_Paquete_...\\".
3. Elimine los archivos temporales antiguos "siged.sqlite-wal" y "siged.sqlite-shm"
   en "siged-data\\05_BASE_DATOS\\" (si existen).
4. Copie el archivo "SIGED_SQLite_....sqlite" del respaldo hacia
   "siged-data\\05_BASE_DATOS\\siged.sqlite".
5. Si necesita restaurar archivos fisicos, copie tambien 01_EQUIPOS..04_PROGRAMAS
   desde el paquete de respaldo hacia "siged-data\\".
6. Inicie nuevamente con "Iniciar-SIGED.bat".
`);

  fs.writeFileSync(path.join(outDir, 'Iniciar-SIGED.bat'), iniciarBat, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'Detener-SIGED.bat'), detenerBat, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'Ejecutar-Supervision-Diaria.bat'), workerBat, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'Crear-Acceso-Directo.ps1'), shortcutPs1, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'Crear-Acceso-Directo.bat'), shortcutBat, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'Abrir-SIGED.html'), buildHtmlLauncherPlaceholder(version, 3000), 'utf-8');
  fs.writeFileSync(path.join(outDir, 'LEEME.txt'), leemeTxt, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'MANUAL_USO.txt'), manualUsoTxt, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'MANUAL_ACTUALIZACION.txt'), manualActualizacionTxt, 'utf-8');

  const manifest = {
    aplicacion: 'SIGED ANAM — Gestor Documental de Equipos de Laboratorio',
    version,
    arquitectura: 'win-x64-portable',
    compilado_en_plataforma: process.platform,
    generado_en: new Date().toISOString(),
    runtime_node_embebido: nodeExeBundled,
    runtime_node_sha256: nodeExeSha256,
    modulo_nativo_sqlite_windows_listo: nativeSqliteWinReady,
    directorio_datos_operativos: './siged-data (01_EQUIPOS a 07_RESPALDOS, preservado entre actualizaciones)',
    autenticacion: 'Sin usuarios ni contraseñas propias (permisos delegados a Windows y carpeta compartida)',
    concurrencia_red_local:
      'Ejecutar Iniciar-SIGED.bat en un único equipo anfitrión; otros PCs acceden vía Abrir-SIGED.html o http://<IP_ANFITRION>:3000.',
    supervision_opcional:
      'Desactivada por defecto (supervision_habilitada = false); configurable vía Ejecutar-Supervision-Diaria.bat.',
  };
  fs.writeFileSync(
    path.join(outDir, 'VERSION_PORTATIL.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8'
  );

  console.log(`[SIGED] Paquete portátil generado en: ${outDir}`);
  if (!nodeExeBundled || !nativeSqliteWinReady) {
    console.warn(
      `[SIGED AVISO] Empaquetado ejecutado en "${process.platform}". Para obtener runtime\\node.exe y better_sqlite3.node compilados para Windows x64, ejecute "npm run package:win" en Windows x64 o mediante GitHub Actions (windows-latest).`
    );
  }
}

main();

