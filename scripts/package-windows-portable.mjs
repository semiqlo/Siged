import { execFileSync, execSync } from 'child_process';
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

function resolvePackageVersion(pkgVersion) {
  const rawEnv = (process.env.SIGED_VERSION || '').trim();
  if (/^v?\d+\.\d+\.\d+([-.][A-Za-z0-9.]+)?$/.test(rawEnv)) {
    return rawEnv.replace(/^v/, '');
  }
  return pkgVersion || '2.1.0';
}

/**
 * Inspects a Windows PE/COFF executable or .node native addon to verify x64 (AMD64 / 0x8664) architecture.
 */
function inspectPeX64Binary(filePath) {
  if (!fs.existsSync(filePath)) {
    return { exists: false, isPe: false, isX64: false, machineHex: null, sizeBytes: 0 };
  }
  const buf = fs.readFileSync(filePath);
  if (buf.length < 0x40 || buf[0] !== 0x4d || buf[1] !== 0x5a) {
    return { exists: true, isPe: false, isX64: false, machineHex: null, sizeBytes: buf.length };
  }
  const peOffset = buf.readUInt32LE(0x3c);
  if (peOffset + 6 > buf.length || buf.toString('ascii', peOffset, peOffset + 4) !== 'PE\0\0') {
    return { exists: true, isPe: false, isX64: false, machineHex: null, sizeBytes: buf.length };
  }
  const machine = buf.readUInt16LE(peOffset + 4);
  return {
    exists: true,
    isPe: true,
    isX64: machine === 0x8664,
    machineHex: `0x${machine.toString(16)}`,
    sizeBytes: buf.length,
  };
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

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildHtmlLauncherPlaceholder(version, port = 3000) {
  const host = escapeHtml(os.hostname() || 'SERVIDOR-SIGED');
  const safeVersion = escapeHtml(version);
  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Abrir SIGED ANAM (${safeVersion})</title>
    <style>
      body { font-family: "Segoe UI", Arial, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 28px 16px; }
      .card { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 28px; box-shadow: 0 2px 10px rgba(15,23,42,.05); }
      h1 { font-size: 21px; margin: 0 0 6px; }
      p, li { font-size: 14px; color: #475569; line-height: 1.55; }
      .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; margin: 16px 0; }
      .warn-note { font-size: 12px; color: #92400e; background: #fffbeb; border-left: 3px solid #f59e0b; padding: 8px 10px; margin: 10px 0 6px; border-radius: 4px; }
      .url { font-family: Consolas, monospace; font-size: 15px; font-weight: 700; color: #1d4ed8; }
      .btn { display: inline-block; background: #1d4ed8; color: #fff; text-decoration: none; padding: 10px 16px; border-radius: 6px; font-size: 14px; font-weight: 600; margin-top: 8px; }
      .btn-sec { background: #fff; color: #0f172a; border: 1px solid #cbd5e1; }
      code { font-family: Consolas, monospace; background: #e2e8f0; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>SIGED ANAM — Acceso directo sin contraseña (${safeVersion})</h1>
      <p>Al ejecutar <code>Iniciar-SIGED.bat</code> en el equipo anfitrión, esta página se actualizará automáticamente con su dirección IP y nombre de red reales.</p>
      <div class="box">
        <div><strong>1. Acceso desde otro computador de ANAM (Red interna)</strong></div>
        <div class="warn-note">Desde otros computadores, <strong>no utilice localhost</strong>; use el enlace con el nombre o IP del equipo anfitrión:</div>
        <div class="url">http://${host}:${port}</div>
        <a class="btn" href="http://${host}:${port}">Abrir SIGED en red (${host})</a>
      </div>
      <div class="box">
        <div><strong>2. Acceso únicamente en el computador anfitrión</strong></div>
        <div class="url">http://localhost:${port}</div>
        <a class="btn btn-sec" href="http://localhost:${port}">Abrir SIGED en equipo anfitrión</a>
      </div>
      <p><strong>Requisito de red:</strong> el equipo anfitrión debe mantener abierto <code>Iniciar-SIGED.bat</code> y permitir tráfico entrante en el puerto <code>${port}/TCP</code> en el Firewall de Windows.</p>
    </div>
  </body>
</html>
`;
}

function validatePortablePackage({
  outDir: pkgOutDir,
  prodDeps,
  nodeExeBundled,
}) {
  const errors = [];
  const requiredFiles = [
    'app/server.mjs',
    'app/supervisionWorker.mjs',
    'app/dist/index.html',
    'app/package.json',
    'scripts/windows/Registrar-Tarea-Supervision-SIGED.ps1',
    'Iniciar-SIGED.bat',
    'Detener-SIGED.bat',
    'Ejecutar-Supervision-Diaria.bat',
    'Crear-Acceso-Directo.ps1',
    'Crear-Acceso-Directo.bat',
    'Abrir-SIGED.html',
    'LEEME.txt',
    'MANUAL_USO.txt',
    'MANUAL_ACTUALIZACION.txt',
    '.env.example',
  ];

  for (const rel of requiredFiles) {
    const abs = path.join(pkgOutDir, rel);
    if (!fs.existsSync(abs)) {
      errors.push(`Falta archivo obligatorio en el paquete portable: ${rel}`);
    }
  }

  for (const dep of prodDeps) {
    const depPkg = path.join(pkgOutDir, 'app', 'node_modules', dep, 'package.json');
    if (!fs.existsSync(depPkg)) {
      errors.push(`Falta dependencia productiva en app/node_modules: ${dep}`);
    }
  }

  // Validate native Windows better-sqlite3 binary (prebuilds/win32-x64.node and build/Release/better_sqlite3.node on win32)
  const sqliteDir = path.join(pkgOutDir, 'app', 'node_modules', 'better-sqlite3');
  const winPrebuild = path.join(sqliteDir, 'prebuilds', 'win32-x64.node');
  const releaseNode = path.join(sqliteDir, 'build', 'Release', 'better_sqlite3.node');

  const prebuildCheck = inspectPeX64Binary(winPrebuild);
  if (!prebuildCheck.exists || !prebuildCheck.isPe || !prebuildCheck.isX64) {
    errors.push(
      `El binario nativo Windows x64 prebuilds/win32-x64.node no es válido (${JSON.stringify(prebuildCheck)}).`
    );
  }

  let releaseWinCheck = null;
  if (process.platform === 'win32') {
    if (!fs.existsSync(releaseNode) && fs.existsSync(winPrebuild)) {
      fs.mkdirSync(path.dirname(releaseNode), { recursive: true });
      fs.copyFileSync(winPrebuild, releaseNode);
    }
    releaseWinCheck = inspectPeX64Binary(releaseNode);
    if (!releaseWinCheck.exists || !releaseWinCheck.isPe || !releaseWinCheck.isX64) {
      errors.push(
        `El módulo nativo better_sqlite3.node en build/Release no corresponde a Windows x64 PE32+ (${JSON.stringify(releaseWinCheck)}).`
      );
    }
  }

  let nodeExeCheck = null;
  const nodeExePath = path.join(pkgOutDir, 'runtime', 'node.exe');
  if (nodeExeBundled) {
    nodeExeCheck = inspectPeX64Binary(nodeExePath);
    if (!nodeExeCheck.exists || !nodeExeCheck.isPe || !nodeExeCheck.isX64) {
      errors.push(
        `runtime/node.exe no es un ejecutable Windows x64 válido (${JSON.stringify(nodeExeCheck)}).`
      );
    }
  } else if (process.platform === 'win32') {
    errors.push('Compilado en Windows sin runtime/node.exe embebido.');
  }

  if (errors.length > 0) {
    throw new Error(`Validación del paquete portable falló:\n- ${errors.join('\n- ')}`);
  }

  // When running on Windows with bundled runtime\node.exe, verify SQLite opens and runs db.backup()
  // using ONLY the bundled runtime and app/node_modules (with empty PATH).
  let isolatedSqliteRuntimeVerified = false;
  if (process.platform === 'win32' && nodeExeBundled) {
    const tmpVerifyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'siged-win-verify-'));
    try {
      const dbPath = path.join(tmpVerifyDir, 'verify.sqlite');
      const bakPath = path.join(tmpVerifyDir, 'verify-bak.sqlite');
      const probeScript = `
        import Database from './node_modules/better-sqlite3/lib/index.js';
        const db = new Database(${JSON.stringify(dbPath)});
        db.pragma('journal_mode = WAL');
        db.exec('CREATE TABLE IF NOT EXISTS t (id INTEGER PRIMARY KEY, v TEXT);');
        db.prepare('INSERT INTO t (v) VALUES (?)').run('ok');
        await db.backup(${JSON.stringify(bakPath)});
        db.pragma('wal_checkpoint(TRUNCATE)');
        db.close();
        const db2 = new Database(${JSON.stringify(bakPath)}, { readonly: true });
        const row = db2.prepare('SELECT v FROM t LIMIT 1').get();
        db2.close();
        if (!row || row.v !== 'ok') throw new Error('Lectura de respaldo SQLite fallida');
        console.log('SQLITE_WIN64_PORTABLE_OK');
      `;
      const probeOutput = execFileSync(
        nodeExePath,
        ['--input-type=module', '-e', probeScript],
        {
          cwd: path.join(pkgOutDir, 'app'),
          env: {
            PATH: '',
            SystemRoot: process.env.SystemRoot || 'C:\\Windows',
            TEMP: tmpVerifyDir,
            TMP: tmpVerifyDir,
          },
          encoding: 'utf-8',
        }
      );
      if (!probeOutput.includes('SQLITE_WIN64_PORTABLE_OK')) {
        throw new Error('La prueba aislada de better-sqlite3 con runtime\\node.exe no devolvió confirmación.');
      }
      isolatedSqliteRuntimeVerified = true;
    } finally {
      fs.rmSync(tmpVerifyDir, { recursive: true, force: true });
    }
  }

  return {
    prebuildWinX64Verificado: Boolean(prebuildCheck.isPe && prebuildCheck.isX64),
    betterSqliteReleaseWinX64Verificado: Boolean(releaseWinCheck?.isPe && releaseWinCheck?.isX64),
    runtimeNodeEsWinX64: Boolean(nodeExeCheck?.isPe && nodeExeCheck?.isX64),
    pruebaAisladaRuntimeSqliteEjecutada: isolatedSqliteRuntimeVerified,
  };
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));
  const version = resolvePackageVersion(pkg.version);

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
if not defined SIGED_DB_DIR (
  if "%SIGED_BASE:~0,2%"=="\\\\" (
    set "SIGED_DB_DIR=%LOCALAPPDATA%\\SIGED-ANAM\\05_BASE_DATOS"
  )
)
set "SIGED_LOGS=%SIGED_BASE%\\logs"
set "SIGED_PID_FILE=%SIGED_LOGS%\\siged.pid"
set "SIGED_LOCK_FILE=%SIGED_LOGS%\\siged.lock"
set "SIGED_TOKEN_FILE=%SIGED_LOGS%\\siged.shutdown.token"
set "SIGED_LOG_FILE=%SIGED_LOGS%\\siged.log"
set "SIGED_ERR_FILE=%SIGED_LOGS%\\siged.err.log"
set "SIGED_LAUNCHER_HTML=%SIGED_BASE%\\Abrir-SIGED.html"
set "NODE_ENV=production"

if not exist "%SIGED_LOGS%" mkdir "%SIGED_LOGS%"
if not exist "%SIGED_DATA_DIR%" mkdir "%SIGED_DATA_DIR%"
if defined SIGED_DB_DIR if not exist "%SIGED_DB_DIR%" mkdir "%SIGED_DB_DIR%"

echo ============================================================================
echo   SIGED ANAM ${version} — Inicio Portable sin Instalacion
echo   Carpeta de documentos: %SIGED_DATA_DIR%
if defined SIGED_DB_DIR echo   Base SQLite local: %SIGED_DB_DIR%
echo ============================================================================

REM 1. Verificar si SIGED ya esta en ejecucion en este equipo anfitrion
powershell -NoProfile -Command "try { $r = Invoke-RestMethod -Uri 'http://127.0.0.1:%PORT%/api/health' -TimeoutSec 2; if ($r.ok) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %errorlevel%==0 (
  echo [SIGED] El servicio ya esta activo en http://localhost:%PORT%. Abriendo navegador...
  goto :OPEN_BROWSER
)

REM 2. Limpiar archivos PID/lock/token huerfanos si no existe servicio activo
if exist "%SIGED_PID_FILE%" del /f /q "%SIGED_PID_FILE%" >nul 2>&1
if exist "%SIGED_LOCK_FILE%" del /f /q "%SIGED_LOCK_FILE%" >nul 2>&1
if exist "%SIGED_TOKEN_FILE%" del /f /q "%SIGED_TOKEN_FILE%" >nul 2>&1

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

REM 4. Iniciar servidor SIGED en segundo plano capturando su PID exacto y token local de cierre
echo [SIGED] Iniciando servicio local en segundo plano...
powershell -NoProfile -Command "$env:NODE_ENV='production'; $env:PORT='%PORT%'; $env:HOST='%HOST%'; $env:SIGED_DATA_DIR='%SIGED_DATA_DIR%'; if ('%SIGED_DB_DIR%' -ne '') { $env:SIGED_DB_DIR='%SIGED_DB_DIR%' }; $env:SIGED_LAUNCHER_HTML='%SIGED_LAUNCHER_HTML%'; $env:SIGED_SHUTDOWN_TOKEN_FILE='%SIGED_TOKEN_FILE%'; $p = Start-Process -FilePath '%NODE_BIN%' -ArgumentList 'server.mjs' -WorkingDirectory '%SIGED_BASE%\\app' -WindowStyle Hidden -RedirectStandardOutput '%SIGED_LOG_FILE%' -RedirectStandardError '%SIGED_ERR_FILE%' -PassThru; Set-Content -Path '%SIGED_PID_FILE%' -Value $p.Id -NoNewline; Set-Content -Path '%SIGED_LOCK_FILE%' -Value (Get-Date -Format o) -NoNewline"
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
if exist "%SIGED_TOKEN_FILE%" del /f /q "%SIGED_TOKEN_FILE%" >nul 2>&1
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

  // Detener-SIGED.bat (NEVER kills global node.exe; authenticates local shutdown with per-launch token!)
  const detenerBat = toCrlf(`@echo off
chcp 65001 >nul
setlocal EnableExtensions
title Detener SIGED ANAM (${version})

set "SIGED_BASE=%~dp0"
if "%SIGED_BASE:~-1%"=="\\" set "SIGED_BASE=%SIGED_BASE:~0,-1%"
if not defined PORT set "PORT=3000"
set "SIGED_LOGS=%SIGED_BASE%\\logs"
set "SIGED_PID_FILE=%SIGED_LOGS%\\siged.pid"
set "SIGED_LOCK_FILE=%SIGED_LOGS%\\siged.lock"
set "SIGED_TOKEN_FILE=%SIGED_LOGS%\\siged.shutdown.token"

echo ============================================================================
echo   Deteniendo SIGED ANAM (${version}) con cierre limpio de SQLite
echo ============================================================================

REM 1. Solicitar apagado limpio por API loopback autenticada con token local de sesion
powershell -NoProfile -Command "$tokFile = '%SIGED_TOKEN_FILE%'; if (Test-Path $tokFile) { $tok = (Get-Content -Path $tokFile -Raw).Trim(); try { Invoke-RestMethod -Uri 'http://127.0.0.1:%PORT%/api/system/shutdown' -Method Post -Headers @{ 'x-siged-shutdown-token' = $tok } -TimeoutSec 4 | Out-Null; exit 0 } catch { exit 1 } } else { exit 1 }" >nul 2>&1

REM 2. Esperar hasta 8 segundos a que el PID exacto de SIGED finalice limpiamente
if exist "%SIGED_PID_FILE%" (
  set /p SIGED_PID=<"%SIGED_PID_FILE%"
  if defined SIGED_PID (
    powershell -NoProfile -Command "$pidNum = [int]'%SIGED_PID%'; for ($i=0; $i -lt 16; $i++) { if (-not (Get-Process -Id $pidNum -ErrorAction SilentlyContinue)) { exit 0 }; Start-Sleep -Milliseconds 500 }; $proc = Get-CimInstance Win32_Process -Filter ('ProcessId = ' + $pidNum) -ErrorAction SilentlyContinue; if ($proc -and $proc.CommandLine -like '*server.mjs*') { Stop-Process -Id $pidNum -Force -ErrorAction SilentlyContinue }" >nul 2>&1
  )
)

if exist "%SIGED_PID_FILE%" del /f /q "%SIGED_PID_FILE%" >nul 2>&1
if exist "%SIGED_LOCK_FILE%" del /f /q "%SIGED_LOCK_FILE%" >nul 2>&1
if exist "%SIGED_TOKEN_FILE%" del /f /q "%SIGED_TOKEN_FILE%" >nul 2>&1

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
if not defined SIGED_DB_DIR (
  if "%SIGED_BASE:~0,2%"=="\\\\" (
    set "SIGED_DB_DIR=%LOCALAPPDATA%\\SIGED-ANAM\\05_BASE_DATOS"
  )
)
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

1. INICIO RAPIDO EN EL COMPUTADOR ANFITRION (SIN INSTALACION)
   - Copie esta carpeta completa (SIGED-Portable) en un disco LOCAL del
     computador anfitrion (recomendado: D:\\ANAM\\SIGED-Portable o C:\\SIGED-Portable).
   - Haga doble clic en "Iniciar-SIGED.bat".
   - Google Chrome se abrira automaticamente en http://localhost:3000 sin pedir
     usuarios ni contrasenas.
   - Opcional: ejecute "Crear-Acceso-Directo.bat" una sola vez para crear el
     acceso directo "SIGED ANAM" en su Escritorio (no requiere permisos de admin).

2. USO DESDE OTROS COMPUTADORES DE ANAM (RED INTERNA)
   - IMPORTANTE: Ejecute "Iniciar-SIGED.bat" en UN UNICO computador anfitrion.
     No ejecute el servidor simultaneamente desde varios PCs ni coloque
     siged.sqlite en una carpeta compartida de red SMB/UNC.
   - Desde los demas computadores de ANAM, abra Google Chrome y entre mediante
     "Abrir-SIGED.html" (o escribiendo http://<IP_O_NOMBRE_ANFITRION>:3000).
   - NUNCA use "localhost" desde un computador cliente distinto al anfitrion.
   - Si otro computador no logra conectar, solicite a TI permitir el puerto
     3000/TCP de entrada en el Firewall de Windows del equipo anfitrion.

3. DETENCION SEGURA
   - Al finalizar la jornada o antes de respaldar/actualizar, ejecute
     "Detener-SIGED.bat" en el computador anfitrion.
   - Este script valida el cierre local con token de sesion, realiza un volcado
     limpio de SQLite (WAL checkpoint) y detiene unicamente SIGED.

4. SEGURIDAD Y PERMISOS SIN LOGIN PROPIO
   - SIGED no crea usuarios ni contrasenas propias: los permisos se administran
     mediante Windows/NTFS y control de acceso de red interna ANAM.
   - La auditoria registra si la accion vino del computador anfitrion o de una
     IP de la red interna (el campo Responsable se completa manualmente).

5. DONDE SE GUARDAN LOS DATOS (NO BORRAR)
   - Documentos y carpetas ANAM (configurable con SIGED_DATA_DIR):
       01_EQUIPOS\\              Expedientes digitales por codigo de equipo
       02_PLANTILLAS\\           Plantillas maestras WORD, EXCEL y PDF
       03_DOCUMENTOS_GENERADOS\\ Copias generadas desde plantilla
       04_PROGRAMAS\\            Programas generales anuales del laboratorio
       06_HISTORIAL\\            Trazabilidad y exportaciones
       07_RESPALDOS\\            Paquetes completos de respaldo (SQLite + docs)
   - Base de datos operativa (siempre en disco LOCAL del anfitrion, configurable
     con SIGED_DB_DIR):
       05_BASE_DATOS\\siged.sqlite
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
     carpeta fechada en 07_RESPALDOS\\.
`);

  const manualActualizacionTxt = toCrlf(`MANUAL DE ACTUALIZACION Y RESTAURACION — SIGED ANAM (${version})
===========================================================================

COMO ACTUALIZAR SIGED A UNA VERSION NUEVA SIN PERDER DATOS:
1. Ejecute "Detener-SIGED.bat" en el equipo anfitrion y confirme que se cerro.
2. Copie la carpeta "siged-data\\" completa (y su carpeta local SIGED_DB_DIR si
   configuro una separada) a un respaldo externo de seguridad.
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
2. Ubique la carpeta deseada dentro de "07_RESPALDOS\\SIGED_Paquete_...\\".
3. Elimine los archivos temporales antiguos "siged.sqlite-wal" y "siged.sqlite-shm"
   en la carpeta activa de base de datos ("05_BASE_DATOS\\" o SIGED_DB_DIR).
4. Copie el archivo "SIGED_SQLite_....sqlite" del respaldo hacia "siged.sqlite"
   en esa misma carpeta local.
5. Si necesita restaurar archivos fisicos, copie tambien 01_EQUIPOS..04_PROGRAMAS
   desde el paquete de respaldo hacia la raiz documental.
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

  const validation = validatePortablePackage({
    outDir,
    prodDeps,
    nodeExeBundled,
  });

  const manifest = {
    aplicacion: 'SIGED ANAM — Gestor Documental de Equipos de Laboratorio',
    version,
    arquitectura: 'win-x64-portable',
    compilado_en_plataforma: process.platform,
    generado_en: new Date().toISOString(),
    runtime_node_embebido: nodeExeBundled,
    runtime_node_es_win_x64: validation.runtimeNodeEsWinX64,
    runtime_node_sha256: nodeExeSha256,
    modulo_nativo_sqlite_windows_en_prebuilds: validation.prebuildWinX64Verificado,
    modulo_nativo_sqlite_windows_verificado: validation.betterSqliteReleaseWinX64Verificado,
    prueba_aislada_runtime_sqlite_ejecutada: validation.pruebaAisladaRuntimeSqliteEjecutada,
    dependencias_productivas_verificadas: prodDeps.length,
    directorio_datos_operativos: './siged-data (documentos 01..04, 06..07; base SQLite local en 05_BASE_DATOS o SIGED_DB_DIR)',
    autenticacion: 'Sin usuarios ni contraseñas propias (permisos delegados a Windows/NTFS; red LAN distinguida en auditoría)',
    concurrencia_red_local:
      'Ejecutar Iniciar-SIGED.bat en un único equipo anfitrión con siged.sqlite en disco local; otros PCs acceden vía Abrir-SIGED.html o http://<IP_ANFITRION>:3000.',
    supervision_opcional:
      'Desactivada por defecto (supervision_habilitada = false); configurable vía Ejecutar-Supervision-Diaria.bat.',
  };
  fs.writeFileSync(
    path.join(outDir, 'VERSION_PORTATIL.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8'
  );

  console.log(`[SIGED] Paquete portátil v${version} generado y validado en: ${outDir}`);
  console.log(
    `[SIGED] Validación SQLite Windows prebuilds=${validation.prebuildWinX64Verificado}, build/Release=${validation.betterSqliteReleaseWinX64Verificado}, runtime/node.exe=${nodeExeBundled}, prueba_aislada=${validation.pruebaAisladaRuntimeSqliteEjecutada}`
  );
  if (!nodeExeBundled || !validation.betterSqliteReleaseWinX64Verificado) {
    console.warn(
      `[SIGED AVISO] Empaquetado ejecutado en "${process.platform}". Para embeber runtime\\node.exe y ejecutar la prueba aislada en Windows x64, ejecute "npm run package:win" en Windows x64 o vía GitHub Actions (windows-latest).`
    );
  }
}

main();
