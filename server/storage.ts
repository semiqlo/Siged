import type Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO_CONFIG_FILE = path.resolve(process.cwd(), 'siged-repo-config.json');

interface RepoConfigFile {
  ruta_repositorio?: string;
  ruta_base_datos?: string;
}

export function isUncPath(targetPath: string): boolean {
  const trimmed = targetPath.trim();
  return trimmed.startsWith('\\\\') || trimmed.startsWith('//');
}

function resolveHostLocalFallbackDbDir(): string {
  const cwd = process.cwd();
  if (!isUncPath(cwd)) {
    return path.resolve(cwd, 'siged-local-db');
  }
  if (process.env.LOCALAPPDATA && !isUncPath(process.env.LOCALAPPDATA)) {
    return path.join(process.env.LOCALAPPDATA, 'SIGED-ANAM', '05_BASE_DATOS');
  }
  return path.join(os.tmpdir(), 'SIGED-ANAM', '05_BASE_DATOS');
}

function resolveInitialRoot(): {
  root: string;
  dbDirOverride: string | null;
  source: 'variable_entorno' | 'archivo_configuracion' | 'por_defecto';
  storageWarning: string | null;
} {
  let root: string;
  let source: 'variable_entorno' | 'archivo_configuracion' | 'por_defecto' = 'por_defecto';
  let fileConfig: RepoConfigFile = {};

  if (fs.existsSync(REPO_CONFIG_FILE)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(REPO_CONFIG_FILE, 'utf-8')) as RepoConfigFile;
    } catch {
      fileConfig = {};
    }
  }

  if (process.env.SIGED_DATA_DIR && process.env.SIGED_DATA_DIR.trim().length > 0) {
    const rawDocs = process.env.SIGED_DATA_DIR.trim();
    root = isUncPath(rawDocs) ? rawDocs : path.resolve(process.cwd(), rawDocs);
    source = 'variable_entorno';
  } else if (fileConfig.ruta_repositorio && fileConfig.ruta_repositorio.trim().length > 0) {
    const rawDocs = fileConfig.ruta_repositorio.trim();
    root = isUncPath(rawDocs) ? rawDocs : path.resolve(rawDocs);
    source = 'archivo_configuracion';
  } else {
    root = path.resolve(process.cwd(), './siged-data');
  }

  let dbDirOverride: string | null = null;
  let storageWarning: string | null = null;

  const envDb = process.env.SIGED_DB_DIR?.trim();
  const cfgDb = fileConfig.ruta_base_datos?.trim();

  if (envDb) {
    if (isUncPath(envDb)) {
      throw new Error(
        'Configuración insegura: SIGED_DB_DIR apunta a una ruta de red SMB/UNC. SQLite en modo WAL debe alojarse exclusivamente en un disco local del equipo anfitrión.'
      );
    }
    dbDirOverride = path.resolve(process.cwd(), envDb);
  } else if (cfgDb) {
    if (isUncPath(cfgDb)) {
      dbDirOverride = resolveHostLocalFallbackDbDir();
      storageWarning =
        'Se detectó una ruta SMB/UNC para la base de datos en siged-repo-config.json; SIGED reubicó siged.sqlite automáticamente a disco local del anfitrión para evitar corrupción WAL.';
    } else {
      dbDirOverride = path.resolve(cfgDb);
    }
  } else if (isUncPath(root)) {
    dbDirOverride = resolveHostLocalFallbackDbDir();
    storageWarning =
      'Los documentos están configurados sobre una carpeta de red SMB/UNC; la base SQLite WAL se mantiene automáticamente en disco local del anfitrión.';
  }

  return { root, dbDirOverride, source, storageWarning };
}

export interface StoragePaths {
  root: string;
  configSource: 'variable_entorno' | 'archivo_configuracion' | 'por_defecto';
  storageWarning: string | null;
  equiposDir: string;
  plantillasDir: string;
  plantillasExcelDir: string;
  plantillasWordDir: string;
  plantillasPdfDir: string;
  generadosDir: string;
  programasDir: string;
  dbDir: string;
  dbFile: string;
  historialDir: string;
  respaldosDir: string;
  // Backwards-compatible aliases pointing to the new canonical folders
  templatesMasterDir: string;
  expedientesDir: string;
  backupsDir: string;
  legacyDbFile: string;
  legacyExpedientesDir: string;
  legacyTemplatesDir: string;
}

function buildPaths(
  root: string,
  dbDirOverride: string | null,
  source: StoragePaths['configSource'],
  storageWarning: string | null
): StoragePaths {
  const equiposDir = path.join(root, '01_EQUIPOS');
  const plantillasDir = path.join(root, '02_PLANTILLAS');
  const plantillasExcelDir = path.join(plantillasDir, 'EXCEL');
  const plantillasWordDir = path.join(plantillasDir, 'WORD');
  const plantillasPdfDir = path.join(plantillasDir, 'PDF');
  const generadosDir = path.join(root, '03_DOCUMENTOS_GENERADOS');
  const programasDir = path.join(root, '04_PROGRAMAS');
  const dbDir = dbDirOverride || path.join(root, '05_BASE_DATOS');
  const dbFile = path.join(dbDir, 'siged.sqlite');
  const historialDir = path.join(root, '06_HISTORIAL');
  const respaldosDir = path.join(root, '07_RESPALDOS');

  return {
    root,
    configSource: source,
    storageWarning,
    equiposDir,
    plantillasDir,
    plantillasExcelDir,
    plantillasWordDir,
    plantillasPdfDir,
    generadosDir,
    programasDir,
    dbDir,
    dbFile,
    historialDir,
    respaldosDir,
    templatesMasterDir: plantillasWordDir,
    expedientesDir: equiposDir,
    backupsDir: respaldosDir,
    legacyDbFile: path.join(root, 'db', 'siged.sqlite'),
    legacyExpedientesDir: path.join(root, 'expedientes'),
    legacyTemplatesDir: path.join(root, 'templates', 'master'),
  };
}

const initial = resolveInitialRoot();
export const STORAGE_PATHS: StoragePaths = buildPaths(
  initial.root,
  initial.dbDirOverride,
  initial.source,
  initial.storageWarning
);

export function saveConfiguredRepositoryRoot(
  newRootInput: string,
  newDbDirInput?: string
): {
  ruta_raiz: string;
  ruta_base_datos: string;
  requiere_reinicio: boolean;
  advertencia?: string;
} {
  if (process.env.SIGED_DATA_DIR && process.env.SIGED_DATA_DIR.trim().length > 0) {
    throw new Error(
      'La ubicación del repositorio está fijada por la variable SIGED_DATA_DIR del entorno o lanzador portátil.'
    );
  }
  const trimmedDocs = newRootInput.trim();
  const resolvedDocs = isUncPath(trimmedDocs) ? trimmedDocs : path.resolve(trimmedDocs);

  let resolvedDbDir: string | undefined;
  if (newDbDirInput && newDbDirInput.trim().length > 0) {
    if (isUncPath(newDbDirInput)) {
      throw new Error(
        'La base de datos SQLite en modo WAL no puede ubicarse en una ruta compartida SMB/UNC (\\\\servidor\\...). Especifique una carpeta en disco local del anfitrión.'
      );
    }
    resolvedDbDir = path.resolve(newDbDirInput.trim());
    fs.mkdirSync(resolvedDbDir, { recursive: true });
  } else if (isUncPath(resolvedDocs)) {
    resolvedDbDir = resolveHostLocalFallbackDbDir();
    fs.mkdirSync(resolvedDbDir, { recursive: true });
  }

  fs.mkdirSync(resolvedDocs, { recursive: true });
  const cfgPayload: RepoConfigFile = { ruta_repositorio: resolvedDocs };
  if (resolvedDbDir) {
    cfgPayload.ruta_base_datos = resolvedDbDir;
  }
  fs.writeFileSync(REPO_CONFIG_FILE, JSON.stringify(cfgPayload, null, 2), 'utf-8');

  const effectiveDbDir = resolvedDbDir || path.join(resolvedDocs, '05_BASE_DATOS');
  const requiresRestart = resolvedDocs !== STORAGE_PATHS.root || effectiveDbDir !== STORAGE_PATHS.dbDir;
  const advertencia = isUncPath(resolvedDocs)
    ? `Los documentos se guardarán en "${resolvedDocs}", mientras SQLite permanecerá en disco local del anfitrión ("${effectiveDbDir}") para evitar corrupción WAL.`
    : undefined;

  return {
    ruta_raiz: resolvedDocs,
    ruta_base_datos: effectiveDbDir,
    requiere_reinicio: requiresRestart,
    advertencia,
  };
}

export const ALLOWED_EXTENSIONS = new Set([
  '.docx',
  '.doc',
  '.xlsx',
  '.xls',
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
]);

export const ALLOWED_MIME_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/octet-stream',
]);

export function ensureStorageDirectories(): void {
  if (isUncPath(STORAGE_PATHS.dbFile)) {
    throw new Error(
      'Bloqueado por seguridad de integridad: siged.sqlite en modo WAL no puede abrirse sobre una carpeta compartida SMB/UNC.'
    );
  }
  for (const dir of [
    STORAGE_PATHS.root,
    STORAGE_PATHS.equiposDir,
    STORAGE_PATHS.plantillasDir,
    STORAGE_PATHS.plantillasExcelDir,
    STORAGE_PATHS.plantillasWordDir,
    STORAGE_PATHS.plantillasPdfDir,
    STORAGE_PATHS.generadosDir,
    STORAGE_PATHS.programasDir,
    STORAGE_PATHS.dbDir,
    STORAGE_PATHS.historialDir,
    STORAGE_PATHS.respaldosDir,
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Non-destructive compatibility migration: if a pre-ANAM siged.sqlite exists, copy it safely to 05_BASE_DATOS/
  if (fs.existsSync(STORAGE_PATHS.legacyDbFile) && !fs.existsSync(STORAGE_PATHS.dbFile)) {
    fs.copyFileSync(STORAGE_PATHS.legacyDbFile, STORAGE_PATHS.dbFile);
  }
}

export interface RequestActorContext {
  isLocalHost: boolean;
  clientIp: string;
  hostProcessUser: string;
  auditUser: string;
  auditRole: string;
  uiLabel: string;
  originDescription: string;
  prefillResponsible: string;
}

export function isLoopbackAddress(remoteAddress?: string): boolean {
  const addr = (remoteAddress || '').trim();
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

export function resolveRequestActor(remoteAddress?: string): RequestActorContext {
  const rawAddr = (remoteAddress || '').trim();
  const isLocalHost = isLoopbackAddress(rawAddr);
  const clientIp = rawAddr.startsWith('::ffff:') ? rawAddr.slice(7) : rawAddr || 'desconocida';

  const envUser =
    process.env.USERNAME ||
    process.env.USER ||
    (() => {
      try {
        return os.userInfo().username;
      } catch {
        return '';
      }
    })();
  const hostProcessUser = envUser ? `Windows\\${envUser}` : 'Proceso anfitrión local';

  if (isLocalHost) {
    return {
      isLocalHost: true,
      clientIp: '127.0.0.1',
      hostProcessUser,
      auditUser: `Anfitrión (${hostProcessUser})`,
      auditRole: 'Equipo anfitrión (sin login app)',
      uiLabel: `Anfitrión · ${hostProcessUser}`,
      originDescription: `Equipo anfitrión local (usuario de sistema ${hostProcessUser}; permisos gestionados por Windows)`,
      prefillResponsible: envUser || '',
    };
  }

  return {
    isLocalHost: false,
    clientIp,
    hostProcessUser,
    auditUser: `Red LAN (${clientIp}) [sin login]`,
    auditRole: 'Acceso red local (usuario remoto no verificado)',
    uiLabel: `Red LAN (${clientIp}) · sin login`,
    originDescription: `Acceso por red interna desde ${clientIp} (identidad de usuario remoto no autenticada; proceso servidor en ${hostProcessUser})`,
    prefillResponsible: '',
  };
}

export function sha256Buffer(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function sha256File(filePath: string): string {
  const buf = fs.readFileSync(filePath);
  return sha256Buffer(buf);
}

/**
 * Confinement check ensuring any resolved file path strictly stays inside baseDir.
 */
export function resolveConfinedPath(baseDir: string, relativePath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(resolvedBase, relativePath);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Acceso a ruta fuera del directorio operativo autorizado.');
  }
  return resolvedTarget;
}

/**
 * Resolves a stored document relative path inside the repository (supports 01_EQUIPOS, 03_DOCUMENTOS_GENERADOS, 04_PROGRAMAS, and legacy expedientes/).
 */
export function resolveStoredFilePath(relativePath: string): string {
  const cleanRel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const candidates = [
    resolveConfinedPath(STORAGE_PATHS.root, cleanRel),
    resolveConfinedPath(STORAGE_PATHS.equiposDir, cleanRel),
    resolveConfinedPath(STORAGE_PATHS.generadosDir, cleanRel),
    resolveConfinedPath(STORAGE_PATHS.programasDir, cleanRel),
    resolveConfinedPath(STORAGE_PATHS.legacyExpedientesDir, cleanRel),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export function sanitizeCodeSegment(code: string): string {
  return code.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'EQ_GENERAL';
}

export function sanitizeFilename(originalName: string): string {
  const ext = path.extname(originalName).toLowerCase();
  const base = path
    .basename(originalName, ext)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9_-]/g, '_')
    .slice(0, 60);
  return `${base || 'documento'}${ext}`;
}

export function saveEquipmentDocumentFile(
  equipoCodigo: string,
  originalName: string,
  buffer: Buffer
): {
  relativePath: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
} {
  ensureStorageDirectories();
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error(
      `Extensión no permitida (${ext}). Formatos autorizados: Word (.docx/.doc), Excel (.xlsx/.xls), PDF (.pdf) e imágenes (.png/.jpg/.jpeg/.webp).`
    );
  }
  const safeEquipo = sanitizeCodeSegment(equipoCodigo);
  const equipoDir = resolveConfinedPath(STORAGE_PATHS.equiposDir, safeEquipo);
  fs.mkdirSync(equipoDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const uniqueSuffix = crypto.randomBytes(4).toString('hex');
  const cleanName = sanitizeFilename(originalName);
  const storedFileName = `${stamp}_${uniqueSuffix}_${cleanName}`;
  const fullPath = resolveConfinedPath(equipoDir, storedFileName);

  // Never overwrite an existing historical document
  if (fs.existsSync(fullPath)) {
    throw new Error('Conflicto de nombre de archivo histórico; reintente la operación.');
  }

  fs.writeFileSync(fullPath, buffer);
  const relativePath = path.relative(STORAGE_PATHS.root, fullPath).replace(/\\/g, '/');
  return {
    relativePath,
    extension: ext,
    sizeBytes: buffer.length,
    sha256: sha256Buffer(buffer),
  };
}

export function saveGeneratedDocumentCopy(
  equipoCodigo: string,
  outputFileName: string,
  buffer: Buffer
): {
  relativePathEquipos: string;
  relativePathGenerados: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
} {
  const savedEq = saveEquipmentDocumentFile(equipoCodigo, outputFileName, buffer);
  const safeEquipo = sanitizeCodeSegment(equipoCodigo);
  const genEquipoDir = resolveConfinedPath(STORAGE_PATHS.generadosDir, safeEquipo);
  fs.mkdirSync(genEquipoDir, { recursive: true });
  const genFileName = path.basename(savedEq.relativePath);
  const genFullPath = resolveConfinedPath(genEquipoDir, genFileName);
  fs.writeFileSync(genFullPath, buffer);

  return {
    relativePathEquipos: savedEq.relativePath,
    relativePathGenerados: path.relative(STORAGE_PATHS.root, genFullPath).replace(/\\/g, '/'),
    extension: savedEq.extension,
    sizeBytes: savedEq.sizeBytes,
    sha256: savedEq.sha256,
  };
}

export function saveProgramFile(
  codigoDocumento: string,
  anio: number,
  originalName: string,
  buffer: Buffer
): {
  relativePath: string;
  extension: string;
  sizeBytes: number;
  sha256: string;
} {
  ensureStorageDirectories();
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error('Formato de archivo no permitido para programas generales.');
  }
  const yearDir = resolveConfinedPath(STORAGE_PATHS.programasDir, String(anio));
  fs.mkdirSync(yearDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const uniqueSuffix = crypto.randomBytes(3).toString('hex');
  const cleanName = sanitizeFilename(originalName);
  const storedName = `${sanitizeCodeSegment(codigoDocumento)}_${stamp}_${uniqueSuffix}_${cleanName}`;
  const fullPath = resolveConfinedPath(yearDir, storedName);
  fs.writeFileSync(fullPath, buffer);

  return {
    relativePath: path.relative(STORAGE_PATHS.root, fullPath).replace(/\\/g, '/'),
    extension: ext,
    sizeBytes: buffer.length,
    sha256: sha256Buffer(buffer),
  };
}

function countFilesRecursive(dirPath: string): number {
  if (!fs.existsSync(dirPath)) return 0;
  let total = 0;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) total += countFilesRecursive(full);
    else if (entry.isFile()) total += 1;
  }
  return total;
}

export async function writeRepositoryBackupFiles(
  db: Database.Database,
  snapshotJson: string,
  options: { includeDocuments?: boolean } = { includeDocuments: true }
): Promise<{
  jsonFileName: string;
  sqliteFileName: string;
  paqueteDirName: string | null;
  sqliteSha256: string | null;
  totalArchivosDocumentales: number;
}> {
  ensureStorageDirectories();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonFileName = `SIGED_Respaldo_${stamp}.json`;
  const sqliteFileName = `SIGED_SQLite_${stamp}.sqlite`;

  const jsonPath = resolveConfinedPath(STORAGE_PATHS.respaldosDir, jsonFileName);
  fs.writeFileSync(jsonPath, snapshotJson, 'utf-8');

  const sqlitePath = resolveConfinedPath(STORAGE_PATHS.respaldosDir, sqliteFileName);
  await db.backup(sqlitePath);
  const sqliteSha256 = fs.existsSync(sqlitePath) ? sha256File(sqlitePath) : null;

  let paqueteDirName: string | null = null;
  let totalArchivosDocumentales = 0;

  if (options.includeDocuments !== false) {
    paqueteDirName = `SIGED_Paquete_${stamp}`;
    const pkgDir = resolveConfinedPath(STORAGE_PATHS.respaldosDir, paqueteDirName);
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.copyFileSync(jsonPath, path.join(pkgDir, jsonFileName));
    if (fs.existsSync(sqlitePath)) {
      fs.copyFileSync(sqlitePath, path.join(pkgDir, sqliteFileName));
    }

    const docFolders: Array<[string, string]> = [
      ['01_EQUIPOS', STORAGE_PATHS.equiposDir],
      ['02_PLANTILLAS', STORAGE_PATHS.plantillasDir],
      ['03_DOCUMENTOS_GENERADOS', STORAGE_PATHS.generadosDir],
      ['04_PROGRAMAS', STORAGE_PATHS.programasDir],
    ];
    for (const [folderName, srcDir] of docFolders) {
      if (fs.existsSync(srcDir)) {
        const destDir = path.join(pkgDir, folderName);
        fs.cpSync(srcDir, destDir, { recursive: true, force: true });
        totalArchivosDocumentales += countFilesRecursive(destDir);
      }
    }

    const manifest = {
      generado_en: new Date().toISOString(),
      archivo_sqlite: sqliteFileName,
      sha256_sqlite: sqliteSha256,
      archivo_metadatos: jsonFileName,
      archivos_documentales_respaldados: totalArchivosDocumentales,
      instruccion_restauracion:
        'Para restaurar, detenga SIGED (Detener-SIGED.bat), reemplace 05_BASE_DATOS/siged.sqlite (eliminando -wal y -shm antiguos) y las carpetas 01_EQUIPOS..04_PROGRAMAS desde este paquete.',
    };
    fs.writeFileSync(
      path.join(pkgDir, 'MANIFIESTO_RESPALDO.json'),
      JSON.stringify(manifest, null, 2),
      'utf-8'
    );
  }

  return {
    jsonFileName,
    sqliteFileName,
    paqueteDirName,
    sqliteSha256,
    totalArchivosDocumentales,
  };
}

export function getLanNetworkInfo(port: number): {
  hostname: string;
  ipv4: string[];
  urls: string[];
} {
  const hostname = os.hostname() || 'localhost';
  const interfaces = os.networkInterfaces();
  const ipv4: string[] = [];
  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family === 'IPv4' && !info.internal) {
        ipv4.push(info.address);
      }
    }
  }
  const urls = [`http://localhost:${port}`];
  if (hostname && hostname !== 'localhost') {
    urls.push(`http://${hostname}:${port}`);
  }
  for (const ip of ipv4) {
    urls.push(`http://${ip}:${port}`);
  }
  return { hostname, ipv4, urls: Array.from(new Set(urls)) };
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildNetworkLauncherHtml(params: {
  version: string;
  port: number;
  hostname: string;
  ipv4: string[];
  repositorio: string;
  baseDatos?: string;
}): string {
  const safeVersion = escapeHtmlAttr(params.version);
  const safeHost = escapeHtmlAttr(params.hostname || 'SERVIDOR-SIGED');
  const safeRepo = escapeHtmlAttr(params.repositorio);
  const safeDb = escapeHtmlAttr(params.baseDatos || `${params.repositorio}\\05_BASE_DATOS`);

  const ipUrls = params.ipv4.map((ip) => ({
    ip,
    url: `http://${ip}:${params.port}`,
  }));
  const hostUrl = `http://${params.hostname || 'SERVIDOR-SIGED'}:${params.port}`;
  const localUrl = `http://localhost:${params.port}`;
  const candidateUrls = [
    ...ipUrls.map((x) => ({ label: `IP de red (${x.ip})`, url: x.url })),
    { label: `Nombre de equipo (${params.hostname || 'SERVIDOR-SIGED'})`, url: hostUrl },
    { label: 'Solo equipo anfitrión (localhost)', url: localUrl },
  ];

  const ipButtonsHtml =
    ipUrls.length > 0
      ? ipUrls
          .map(
            (item, idx) =>
              `<a class="btn ${idx === 0 ? 'btn-primary' : 'btn-sec'}" href="${escapeHtmlAttr(item.url)}">Abrir por IP (${escapeHtmlAttr(item.ip)})</a>`
          )
          .join('\n          ')
      : '<span class="muted">No se detectó una IPv4 externa al generar este archivo; use el nombre de equipo.</span>';

  return `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Abrir SIGED ANAM (${safeVersion})</title>
    <style>
      body { font-family: "Segoe UI", Arial, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 28px 16px; }
      .card { max-width: 760px; margin: 0 auto; background: #fff; border: 1px solid #cbd5e1; border-radius: 10px; padding: 28px; box-shadow: 0 2px 10px rgba(15,23,42,.05); }
      h1 { font-size: 21px; margin: 0 0 6px; color: #0f172a; }
      p, li { font-size: 14px; color: #475569; line-height: 1.55; }
      .status { border-radius: 8px; padding: 12px 14px; margin: 16px 0; font-size: 13px; border: 1px solid #cbd5e1; background: #f1f5f9; color: #334155; }
      .status.ok { background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }
      .status.warn { background: #fffbeb; border-color: #fde68a; color: #92400e; }
      .box { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; margin: 16px 0; }
      .box-host { background: #ffffff; border-style: dashed; }
      .url { font-family: Consolas, monospace; font-size: 15px; font-weight: 700; color: #1d4ed8; word-break: break-all; margin: 6px 0; }
      .btn { display: inline-block; text-decoration: none; padding: 10px 16px; border-radius: 6px; font-size: 14px; font-weight: 600; margin-right: 8px; margin-top: 8px; }
      .btn-primary { background: #1d4ed8; color: #fff; border: 1px solid #1d4ed8; }
      .btn-sec { background: #fff; color: #0f172a; border: 1px solid #cbd5e1; }
      .warn-note { font-size: 12px; color: #92400e; background: #fffbeb; border-left: 3px solid #f59e0b; padding: 8px 10px; margin: 10px 0 6px; border-radius: 4px; }
      .muted { font-size: 12px; color: #64748b; }
      code { font-family: Consolas, monospace; background: #e2e8f0; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
      ul { padding-left: 20px; margin: 8px 0 0; }
      h2 { font-size: 15px; margin: 20px 0 6px; color: #1e293b; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>SIGED ANAM — Acceso directo sin contraseña</h1>
      <p>Versión <strong>${safeVersion}</strong> · Equipo anfitrión: <code>${safeHost}</code> · Puerto: <code>${params.port}</code></p>

      <div id="probe-status" class="status">
        Verificando disponibilidad del servidor SIGED en la red interna...
      </div>

      <div class="box">
        <div><strong>1. Acceso desde otro computador de ANAM (Red interna)</strong></div>
        <div class="warn-note">
          Si abre SIGED desde otro computador, <strong>no utilice localhost</strong>. Use el botón de dirección IP o nombre de equipo:
        </div>
        <div class="url">${ipUrls.map((x) => escapeHtmlAttr(x.url)).concat([escapeHtmlAttr(hostUrl)]).join(' &nbsp;|&nbsp; ')}</div>
        <div>
          ${ipButtonsHtml}
          <a class="btn btn-sec" href="${escapeHtmlAttr(hostUrl)}">Abrir por nombre (${safeHost})</a>
        </div>
      </div>

      <div class="box box-host">
        <div><strong>2. Acceso únicamente en el computador anfitrión (donde ejecutó Iniciar-SIGED.bat)</strong></div>
        <div class="url">${escapeHtmlAttr(localUrl)}</div>
        <a class="btn btn-sec" href="${escapeHtmlAttr(localUrl)}">Abrir en este equipo anfitrión</a>
      </div>

      <h2>Requisitos de conectividad para TI (si no abre desde otro computador)</h2>
      <ul>
        <li>El equipo anfitrión <code>${safeHost}</code> debe tener abierto <code>Iniciar-SIGED.bat</code> (instancia única).</li>
        <li>Permitir tráfico entrante en el Firewall de Windows del equipo anfitrión para el puerto <code>${params.port}/TCP</code>.</li>
        <li>Ambos computadores deben pertenecer a la misma red interna o contar con ruteo hacia la IP del anfitrión.</li>
        <li>No abra directamente la base SQLite desde la red; los documentos residen en <code>${safeRepo}</code> y la base SQLite en disco local del anfitrión (<code>${safeDb}</code>).</li>
      </ul>
    </div>

    <script>
      (function () {
        var candidates = ${JSON.stringify(candidateUrls)};
        var box = document.getElementById('probe-status');
        function probe(url) {
          return new Promise(function (resolve) {
            var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
            var timer = setTimeout(function () {
              if (ctrl) ctrl.abort();
              resolve(false);
            }, 1800);
            fetch(url + '/api/health', { mode: 'no-cors', cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
              .then(function () { clearTimeout(timer); resolve(true); })
              .catch(function () { clearTimeout(timer); resolve(false); });
          });
        }
        (async function () {
          for (var i = 0; i < candidates.length; i++) {
            var ok = await probe(candidates[i].url);
            if (ok) {
              box.className = 'status ok';
              box.textContent = '';
              var strong = document.createElement('strong');
              strong.textContent = 'Servidor SIGED disponible';
              box.appendChild(strong);
              box.appendChild(document.createTextNode(' en ' + candidates[i].label + '. '));
              var link = document.createElement('a');
              link.className = 'btn btn-primary';
              link.style.marginLeft = '8px';
              link.style.padding = '6px 12px';
              link.style.fontSize = '13px';
              link.href = candidates[i].url;
              link.textContent = 'Entrar a SIGED ahora';
              box.appendChild(link);
              return;
            }
          }
          box.className = 'status warn';
          box.textContent = '';
          var warnStrong = document.createElement('strong');
          warnStrong.textContent = 'No se detectó respuesta inmediata del servicio. ';
          box.appendChild(warnStrong);
          box.appendChild(document.createTextNode('Asegúrese de que Iniciar-SIGED.bat esté activo en ${safeHost} y que TI haya habilitado el puerto ${params.port}/TCP.'));
        })();
      })();
    </script>
  </body>
</html>
`;
}

export function getMimeFromExtension(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.doc':
      return 'application/msword';
    case '.xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case '.xls':
      return 'application/vnd.ms-excel';
    case '.pdf':
      return 'application/pdf';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.webp':
      return 'image/webp';
    default:
      return 'application/octet-stream';
  }
}
