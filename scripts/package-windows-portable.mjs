import fs from 'fs';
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

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));
  const version = process.env.SIGED_VERSION || pkg.version || '2.0.0';

  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });

  // Copy compiled frontend bundle and server source (operational data stays strictly outside!)
  copyRecursive(path.join(rootDir, 'dist'), path.join(outDir, 'app', 'dist'));
  copyRecursive(path.join(rootDir, 'server'), path.join(outDir, 'app', 'server'));
  copyRecursive(path.join(rootDir, 'src', 'shared'), path.join(outDir, 'app', 'src', 'shared'));
  copyRecursive(path.join(rootDir, 'scripts', 'windows'), path.join(outDir, 'scripts', 'windows'));
  fs.copyFileSync(path.join(rootDir, 'server.ts'), path.join(outDir, 'app', 'server.ts'));
  fs.copyFileSync(path.join(rootDir, 'package.json'), path.join(outDir, 'app', 'package.json'));
  fs.copyFileSync(path.join(rootDir, '.env.example'), path.join(outDir, '.env.example'));

  // Portable Windows launcher preserving external ANAM folder structure
  const launcherBat = `@echo off
setlocal
title SIGED ANAM - Gestor Documental de Equipos (${version})
set "SIGED_BASE=%~dp0"
if not defined SIGED_DATA_DIR set "SIGED_DATA_DIR=%SIGED_BASE%siged-data"
set "NODE_ENV=production"
if not defined PORT set "PORT=3000"
echo ===========================================================================
echo   SIGED ANAM ${version} - Modo Portatil Windows x64 (Sin login propio)
echo   Repositorio ANAM: %SIGED_DATA_DIR%
echo   Acceso local: http://localhost:%PORT%
echo   Acceso multi-PC en red interna: http://^<IP_DEL_ANFITRION^>:%PORT%
echo   Nota: Ejecute este servicio en el PC anfitrion de la carpeta compartida
echo   para evitar corrupcion concurrente de siged.sqlite por SMB.
echo ===========================================================================
cd /d "%SIGED_BASE%app"
start "" "http://localhost:%PORT%"
npx tsx server.ts
pause
`;

  // Optional standalone daily supervision runner (disabled by default unless supervision_habilitada = true)
  const workerBat = `@echo off
setlocal
set "SIGED_BASE=%~dp0"
if not defined SIGED_DATA_DIR set "SIGED_DATA_DIR=%SIGED_BASE%siged-data"
cd /d "%SIGED_BASE%app"
npx tsx server/supervisionWorker.ts
`;

  fs.writeFileSync(path.join(outDir, 'Iniciar-SIGED-Portatil.bat'), launcherBat, 'utf-8');
  fs.writeFileSync(path.join(outDir, 'Ejecutar-Supervision-Diaria.bat'), workerBat, 'utf-8');

  const manifest = {
    aplicacion: 'SIGED ANAM — Gestor Documental de Equipos de Laboratorio',
    version,
    arquitectura: 'win-x64-portable',
    generado_en: new Date().toISOString(),
    directorio_datos_operativos: './siged-data (01_EQUIPOS a 07_RESPALDOS, preservado entre actualizaciones)',
    autenticacion: 'Sin usuarios ni contraseñas propias (permisos delegados a Windows y carpeta compartida)',
    concurrencia_red_local:
      'Ejecutar Iniciar-SIGED-Portatil.bat en el equipo anfitrión y conectar otros PCs vía navegador a http://<IP_ANFITRION>:3000.',
    supervision_opcional:
      'Desactivada por defecto (supervision_habilitada = false); configurable vía Ejecutar-Supervision-Diaria.bat.',
    nota_firma_digital:
      'Preparado para firma Authenticode SHA-256 mediante certificado corporativo configurado en GitHub Actions.',
  };
  fs.writeFileSync(
    path.join(outDir, 'VERSION_PORTATIL.json'),
    JSON.stringify(manifest, null, 2),
    'utf-8'
  );

  console.log(`[SIGED] Paquete portátil Windows x64 generado en: ${outDir}`);
}

main();
