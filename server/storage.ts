import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

const REPO_CONFIG_FILE = path.resolve(process.cwd(), 'siged-repo-config.json');

interface RepoConfigFile {
  ruta_repositorio?: string;
}

function resolveInitialRoot(): {
  root: string;
  source: 'variable_entorno' | 'archivo_configuracion' | 'por_defecto';
} {
  if (process.env.SIGED_DATA_DIR && process.env.SIGED_DATA_DIR.trim().length > 0) {
    return {
      root: path.resolve(process.cwd(), process.env.SIGED_DATA_DIR.trim()),
      source: 'variable_entorno',
    };
  }
  if (fs.existsSync(REPO_CONFIG_FILE)) {
    try {
      const raw = JSON.parse(fs.readFileSync(REPO_CONFIG_FILE, 'utf-8')) as RepoConfigFile;
      if (raw.ruta_repositorio && raw.ruta_repositorio.trim().length > 0) {
        return {
          root: path.resolve(raw.ruta_repositorio.trim()),
          source: 'archivo_configuracion',
        };
      }
    } catch {
      // Ignore malformed config and fall back to default relative folder
    }
  }
  return {
    root: path.resolve(process.cwd(), './siged-data'),
    source: 'por_defecto',
  };
}

export interface StoragePaths {
  root: string;
  configSource: 'variable_entorno' | 'archivo_configuracion' | 'por_defecto';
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

function buildPaths(root: string, source: StoragePaths['configSource']): StoragePaths {
  const equiposDir = path.join(root, '01_EQUIPOS');
  const plantillasDir = path.join(root, '02_PLANTILLAS');
  const plantillasExcelDir = path.join(plantillasDir, 'EXCEL');
  const plantillasWordDir = path.join(plantillasDir, 'WORD');
  const plantillasPdfDir = path.join(plantillasDir, 'PDF');
  const generadosDir = path.join(root, '03_DOCUMENTOS_GENERADOS');
  const programasDir = path.join(root, '04_PROGRAMAS');
  const dbDir = path.join(root, '05_BASE_DATOS');
  const dbFile = path.join(dbDir, 'siged.sqlite');
  const historialDir = path.join(root, '06_HISTORIAL');
  const respaldosDir = path.join(root, '07_RESPALDOS');

  return {
    root,
    configSource: source,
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
export const STORAGE_PATHS: StoragePaths = buildPaths(initial.root, initial.source);

export function saveConfiguredRepositoryRoot(newRootInput: string): {
  ruta_raiz: string;
  requiere_reinicio: boolean;
} {
  if (process.env.SIGED_DATA_DIR && process.env.SIGED_DATA_DIR.trim().length > 0) {
    throw new Error(
      'La ubicación del repositorio está fijada por la variable SIGED_DATA_DIR del entorno o lanzador portátil.'
    );
  }
  const resolved = path.resolve(newRootInput.trim());
  fs.mkdirSync(resolved, { recursive: true });
  fs.writeFileSync(
    REPO_CONFIG_FILE,
    JSON.stringify({ ruta_repositorio: resolved }, null, 2),
    'utf-8'
  );
  return {
    ruta_raiz: resolved,
    requiere_reinicio: resolved !== STORAGE_PATHS.root,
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

export function resolveWindowsOperator(headerOperator?: string | string[]): string {
  if (typeof headerOperator === 'string' && headerOperator.trim().length > 0) {
    return headerOperator.trim().slice(0, 80);
  }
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
  return envUser ? `Windows\\${envUser}` : 'Operador Windows Local';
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

export function writeRepositoryBackupFiles(snapshotJson: string): {
  jsonFileName: string;
  sqliteFileName: string;
} {
  ensureStorageDirectories();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const jsonFileName = `SIGED_Respaldo_${stamp}.json`;
  const sqliteFileName = `SIGED_SQLite_${stamp}.sqlite`;

  const jsonPath = resolveConfinedPath(STORAGE_PATHS.respaldosDir, jsonFileName);
  fs.writeFileSync(jsonPath, snapshotJson, 'utf-8');

  if (fs.existsSync(STORAGE_PATHS.dbFile)) {
    const sqlitePath = resolveConfinedPath(STORAGE_PATHS.respaldosDir, sqliteFileName);
    fs.copyFileSync(STORAGE_PATHS.dbFile, sqlitePath);
  }

  return { jsonFileName, sqliteFileName };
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
