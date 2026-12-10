import Database from 'better-sqlite3';
import fs from 'fs';
import type {
  ActivityStatus,
  ActivityType,
  ApplicabilityRule,
  AuditLogEntry,
  ChecklistItem,
  DocumentaryControlStatus,
  DocumentAntecedentKind,
  DocumentRecord,
  DocumentRelation,
  DocumentType,
  Equipment,
  EquipmentCategory,
  LaboratoryProgram,
  MatrixValidationStatus,
  ScheduledActivity,
  SchedulingKind,
  SignatureStatus,
  SystemSettings,
  TemplateFieldDefinition,
  TemplateFormat,
  TemplateValidationStatus,
  WordTemplate,
} from '../src/shared/types.js';
import {
  ensureDefaultMasterTemplates,
  generateDocumentFromMasterTemplate,
  resolveMasterTemplateFilePath,
} from './docxEngine.js';
import {
  ensureStorageDirectories,
  saveEquipmentDocumentFile,
  sha256File,
  STORAGE_PATHS,
} from './storage.js';

let dbInstance: Database.Database | null = null;

export function suggestIdentificationForm(categoria: EquipmentCategory, area: string): string {
  if (area.toLowerCase().includes('logística') || area.toLowerCase().includes('muestreo')) {
    return 'E000023 — Registro de Equipos Logística y Muestreo';
  }
  if (categoria === 'Patrones físicos') {
    return 'E000077 — Registro de Patrones de Laboratorio';
  }
  if (categoria === 'Instrumentos de medición') {
    return 'E000002 — Registro de equipos (e Inventario E000076)';
  }
  return 'E000002 — Registro de equipos';
}

export const SIGED_VERSION = '2.1.0';

export function getDb(): Database.Database {
  if (dbInstance) return dbInstance;
  ensureStorageDirectories();
  const db = new Database(STORAGE_PATHS.dbFile);
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  initSchema(db);
  runNonDestructiveMigrations(db);
  seedCatalogsAndTemplates(db);
  dbInstance = db;
  return db;
}

export function closeDb(): void {
  if (!dbInstance) return;
  try {
    dbInstance.pragma('wal_checkpoint(TRUNCATE)');
  } catch {
    // Ignorar error de checkpoint si la conexión ya estaba cerrándose
  }
  try {
    dbInstance.close();
  } finally {
    dbInstance = null;
  }
}

function initSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS areas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nombre TEXT NOT NULL UNIQUE,
      responsable_area TEXT NOT NULL DEFAULT '',
      activo INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS document_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL UNIQUE,
      descripcion TEXT NOT NULL DEFAULT '',
      requiere_vencimiento INTEGER NOT NULL DEFAULT 0,
      es_registro_general INTEGER NOT NULL DEFAULT 0,
      norma_referencia TEXT NOT NULL DEFAULT 'EPA000018 Rev. 26',
      activo INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo_interno TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL,
      marca TEXT NOT NULL,
      modelo TEXT NOT NULL,
      numero_serie TEXT NOT NULL,
      categoria_equipo TEXT NOT NULL DEFAULT 'Instrumentos de medición',
      area TEXT NOT NULL,
      ubicacion TEXT NOT NULL,
      responsable TEXT NOT NULL,
      responsable_email TEXT NOT NULL DEFAULT '',
      fecha_ingreso TEXT NOT NULL,
      estado_operativo TEXT NOT NULL CHECK(estado_operativo IN ('Operativo', 'En calibración', 'En mantención', 'Fuera de servicio', 'Dado de baja')),
      observaciones TEXT NOT NULL DEFAULT '',
      es_demo INTEGER NOT NULL DEFAULT 0,
      creado_en TEXT NOT NULL DEFAULT (datetime('now')),
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      grupo_documental_id TEXT NOT NULL,
      equipo_id INTEGER NOT NULL REFERENCES equipment(id),
      tipo_documental_id INTEGER NOT NULL REFERENCES document_types(id),
      tipo_antecedente TEXT NOT NULL DEFAULT 'Otro antecedente',
      periodo_documento TEXT,
      titulo TEXT NOT NULL,
      nombre_archivo_original TEXT NOT NULL,
      ruta_relativa TEXT NOT NULL,
      extension TEXT NOT NULL,
      tamano_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      fecha_emision TEXT,
      fecha_vencimiento TEXT,
      numero_certificado TEXT,
      revision TEXT NOT NULL DEFAULT 'Rev. 01',
      version_numero INTEGER NOT NULL DEFAULT 1,
      es_vigente INTEGER NOT NULL DEFAULT 1,
      responsable TEXT NOT NULL,
      estado_revision TEXT NOT NULL CHECK(estado_revision IN ('Pendiente', 'Recibido', 'En revisión', 'Validado', 'Rechazado')),
      observaciones_revision TEXT NOT NULL DEFAULT '',
      origen TEXT NOT NULL DEFAULT 'Carga manual',
      plantilla_codigo TEXT,
      actividad_relacionada_id INTEGER,
      requiere_firma INTEGER NOT NULL DEFAULT 0,
      estado_firma TEXT NOT NULL DEFAULT 'Pendiente de firma',
      firmado_por TEXT,
      fecha_firma TEXT,
      es_programa_general INTEGER NOT NULL DEFAULT 0,
      es_demo INTEGER NOT NULL DEFAULT 0,
      fecha_incorporacion TEXT NOT NULL DEFAULT (datetime('now')),
      incorporado_por TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS document_relations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      documento_id INTEGER NOT NULL REFERENCES documents(id),
      actividad_id INTEGER REFERENCES activities(id),
      documento_relacionado_id INTEGER REFERENCES documents(id),
      tipo_relacion TEXT NOT NULL DEFAULT 'Antecedente asociado',
      nota TEXT NOT NULL DEFAULT '',
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS applicability_rules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo_documento TEXT NOT NULL,
      nombre_documento TEXT NOT NULL,
      categoria_equipo TEXT NOT NULL,
      area_aplicacion TEXT NOT NULL DEFAULT 'Todas',
      condicion_aplicabilidad TEXT NOT NULL,
      frecuencia_texto TEXT NOT NULL DEFAULT 'Pendiente de validación',
      frecuencia_dias INTEGER,
      base_normativa TEXT NOT NULL DEFAULT 'EPA000018 Rev. 26',
      plantilla_disponible INTEGER NOT NULL DEFAULT 0,
      estado_validacion TEXT NOT NULL DEFAULT 'Pendiente de validación',
      regla_activa INTEGER NOT NULL DEFAULT 0,
      referencia_fuente TEXT NOT NULL DEFAULT '',
      observaciones TEXT NOT NULL DEFAULT '',
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(codigo_documento, categoria_equipo, area_aplicacion)
    );

    CREATE TABLE IF NOT EXISTS checklist_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipo_id INTEGER NOT NULL REFERENCES equipment(id),
      tipo_documental_id INTEGER NOT NULL REFERENCES document_types(id),
      aplicabilidad TEXT NOT NULL CHECK(aplicabilidad IN ('Obligatorio', 'Condicional', 'Opcional', 'No aplica')),
      estado_documental TEXT NOT NULL CHECK(estado_documental IN ('Pendiente', 'Recibido', 'En revisión', 'Validado', 'No aplica')),
      regla_validada INTEGER NOT NULL DEFAULT 0,
      referencia_documental TEXT NOT NULL DEFAULT '',
      observacion TEXT NOT NULL DEFAULT '',
      actualizado_en TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(equipo_id, tipo_documental_id)
    );

    CREATE TABLE IF NOT EXISTS activities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipo_id INTEGER NOT NULL REFERENCES equipment(id),
      tipo TEXT NOT NULL CHECK(tipo IN ('Calibración', 'Verificación', 'Mantención preventiva', 'Mantención correctiva', 'Otro procedimiento')),
      modalidad_programacion TEXT NOT NULL DEFAULT 'Fecha de vencimiento',
      periodo_objetivo TEXT,
      titulo TEXT NOT NULL,
      responsable TEXT NOT NULL,
      proveedor_o_ejecutor TEXT NOT NULL DEFAULT '',
      fecha_programada TEXT NOT NULL,
      fecha_ejecucion_real TEXT,
      estado TEXT NOT NULL CHECK(estado IN ('Programada', 'Completada', 'Cancelada')),
      frecuencia_validada INTEGER NOT NULL DEFAULT 0,
      frecuencia_dias INTEGER,
      base_documental_frecuencia TEXT NOT NULL DEFAULT 'Pendiente de validación documental',
      numero_certificado_informe TEXT,
      documento_evidencia_id INTEGER REFERENCES documents(id),
      antecedentes_requeridos_json TEXT NOT NULL DEFAULT '[]',
      observaciones TEXT NOT NULL DEFAULT '',
      es_demo INTEGER NOT NULL DEFAULT 0,
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS word_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo_documental TEXT NOT NULL UNIQUE,
      nombre TEXT NOT NULL,
      formato TEXT NOT NULL DEFAULT 'WORD',
      estado_validacion TEXT NOT NULL DEFAULT 'Pendiente de validación',
      hoja_excel TEXT,
      revision_institucional TEXT NOT NULL,
      fecha_revision TEXT NOT NULL,
      referencia_validacion TEXT NOT NULL DEFAULT '',
      tipo_documental_id INTEGER NOT NULL REFERENCES document_types(id),
      nombre_archivo_maestro TEXT NOT NULL,
      sha256_maestro TEXT NOT NULL,
      campos_json TEXT NOT NULL,
      elementos_protegidos_json TEXT NOT NULL,
      limitaciones_json TEXT NOT NULL,
      activo INTEGER NOT NULL DEFAULT 1,
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS laboratory_programs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      codigo_documento TEXT NOT NULL,
      nombre TEXT NOT NULL,
      anio INTEGER NOT NULL,
      periodo TEXT NOT NULL DEFAULT 'Anual',
      nombre_archivo_original TEXT NOT NULL,
      ruta_relativa TEXT NOT NULL,
      extension TEXT NOT NULL,
      tamano_bytes INTEGER NOT NULL,
      sha256 TEXT NOT NULL,
      fecha_emision TEXT NOT NULL,
      estado_firma TEXT NOT NULL DEFAULT 'Pendiente de firma',
      observaciones TEXT NOT NULL DEFAULT '',
      incorporado_por TEXT NOT NULL,
      creado_en TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      usuario TEXT NOT NULL,
      rol_usuario TEXT NOT NULL,
      fecha_hora TEXT NOT NULL DEFAULT (datetime('now')),
      operacion TEXT NOT NULL,
      entidad TEXT NOT NULL,
      elemento_afectado TEXT NOT NULL,
      detalle TEXT NOT NULL
    );

    CREATE TRIGGER IF NOT EXISTS prevent_audit_delete
    BEFORE DELETE ON audit_log
    BEGIN
      SELECT RAISE(ABORT, 'Los registros históricos de auditoría no pueden ser eliminados sin procedimiento administrativo autorizado.');
    END;

    CREATE TRIGGER IF NOT EXISTS prevent_audit_update
    BEFORE UPDATE ON audit_log
    BEGIN
      SELECT RAISE(ABORT, 'Los registros históricos de auditoría son inmutables.');
    END;

    CREATE TABLE IF NOT EXISTS notification_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      fecha_envio TEXT NOT NULL DEFAULT (datetime('now')),
      fecha_corte TEXT NOT NULL,
      destinatario_email TEXT NOT NULL,
      destinatario_nombre TEXT NOT NULL,
      asunto TEXT NOT NULL,
      canal TEXT NOT NULL,
      estado_envio TEXT NOT NULL,
      total_items INTEGER NOT NULL DEFAULT 0,
      digest_hash TEXT NOT NULL,
      cuerpo_resumen TEXT NOT NULL,
      detalle_resultado TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
}

function getTableColumns(db: Database.Database, table: string): Set<string> {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

function runNonDestructiveMigrations(db: Database.Database): void {
  const eqCols = getTableColumns(db, 'equipment');
  if (!eqCols.has('responsable_email')) {
    db.exec("ALTER TABLE equipment ADD COLUMN responsable_email TEXT NOT NULL DEFAULT ''");
  }
  if (!eqCols.has('es_demo')) {
    db.exec('ALTER TABLE equipment ADD COLUMN es_demo INTEGER NOT NULL DEFAULT 0');
  }
  if (!eqCols.has('categoria_equipo')) {
    db.exec("ALTER TABLE equipment ADD COLUMN categoria_equipo TEXT NOT NULL DEFAULT 'Instrumentos de medición'");
  }

  const dtCols = getTableColumns(db, 'document_types');
  if (!dtCols.has('es_registro_general')) {
    db.exec('ALTER TABLE document_types ADD COLUMN es_registro_general INTEGER NOT NULL DEFAULT 0');
  }
  if (!dtCols.has('norma_referencia')) {
    db.exec("ALTER TABLE document_types ADD COLUMN norma_referencia TEXT NOT NULL DEFAULT 'EPA000018 Rev. 26'");
  }

  const docCols = getTableColumns(db, 'documents');
  if (!docCols.has('actividad_relacionada_id')) {
    db.exec('ALTER TABLE documents ADD COLUMN actividad_relacionada_id INTEGER');
  }
  if (!docCols.has('requiere_firma')) {
    db.exec('ALTER TABLE documents ADD COLUMN requiere_firma INTEGER NOT NULL DEFAULT 0');
  }
  if (!docCols.has('firmado_por')) {
    db.exec('ALTER TABLE documents ADD COLUMN firmado_por TEXT');
  }
  if (!docCols.has('fecha_firma')) {
    db.exec('ALTER TABLE documents ADD COLUMN fecha_firma TEXT');
  }
  if (!docCols.has('es_demo')) {
    db.exec('ALTER TABLE documents ADD COLUMN es_demo INTEGER NOT NULL DEFAULT 0');
  }
  if (!docCols.has('tipo_antecedente')) {
    db.exec("ALTER TABLE documents ADD COLUMN tipo_antecedente TEXT NOT NULL DEFAULT 'Otro antecedente'");
  }
  if (!docCols.has('periodo_documento')) {
    db.exec('ALTER TABLE documents ADD COLUMN periodo_documento TEXT');
  }
  if (!docCols.has('estado_firma')) {
    db.exec("ALTER TABLE documents ADD COLUMN estado_firma TEXT NOT NULL DEFAULT 'Pendiente de firma'");
  }
  if (!docCols.has('es_programa_general')) {
    db.exec('ALTER TABLE documents ADD COLUMN es_programa_general INTEGER NOT NULL DEFAULT 0');
  }

  const actCols = getTableColumns(db, 'activities');
  if (!actCols.has('es_demo')) {
    db.exec('ALTER TABLE activities ADD COLUMN es_demo INTEGER NOT NULL DEFAULT 0');
  }
  if (!actCols.has('modalidad_programacion')) {
    db.exec("ALTER TABLE activities ADD COLUMN modalidad_programacion TEXT NOT NULL DEFAULT 'Fecha de vencimiento'");
  }
  if (!actCols.has('periodo_objetivo')) {
    db.exec('ALTER TABLE activities ADD COLUMN periodo_objetivo TEXT');
  }
  if (!actCols.has('antecedentes_requeridos_json')) {
    db.exec("ALTER TABLE activities ADD COLUMN antecedentes_requeridos_json TEXT NOT NULL DEFAULT '[]'");
  }

  const tplCols = getTableColumns(db, 'word_templates');
  if (!tplCols.has('formato')) {
    db.exec("ALTER TABLE word_templates ADD COLUMN formato TEXT NOT NULL DEFAULT 'WORD'");
  }
  if (!tplCols.has('estado_validacion')) {
    db.exec("ALTER TABLE word_templates ADD COLUMN estado_validacion TEXT NOT NULL DEFAULT 'Pendiente de validación'");
  }
  if (!tplCols.has('hoja_excel')) {
    db.exec('ALTER TABLE word_templates ADD COLUMN hoja_excel TEXT');
  }
  if (!tplCols.has('referencia_validacion')) {
    db.exec("ALTER TABLE word_templates ADD COLUMN referencia_validacion TEXT NOT NULL DEFAULT ''");
  }
  const ruleCols = getTableColumns(db, 'applicability_rules');
  if (!ruleCols.has('referencia_fuente')) {
    db.exec("ALTER TABLE applicability_rules ADD COLUMN referencia_fuente TEXT NOT NULL DEFAULT ''");
  }

  // Ensure supervision automatic email sending stays disabled by default on ANAM evolution unless explicitly enabled
  const anamV2Applied = db.prepare("SELECT value FROM settings WHERE key = 'anam_epa18_v2_applied'").get();
  if (!anamV2Applied) {
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('supervision_habilitada', 'false')").run();
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('version_sistema', SIGED_VERSION);
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('anam_epa18_v2_applied', '1')").run();
  } else {
    db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)').run('version_sistema', SIGED_VERSION);
  }

  const generatedTemplateEvidenceMigration = db
    .prepare("SELECT value FROM settings WHERE key = 'generated_template_source_validation_v1'")
    .get();
  if (!generatedTemplateEvidenceMigration) {
    db.transaction(() => {
      db.prepare(`
        UPDATE word_templates
        SET estado_validacion = 'Pendiente de validación'
        WHERE nombre_archivo_maestro IN (
          'E000001_Recepcion_Verificacion_Equipos_Base.docx',
          'FOR-LAB-01_Ficha_Tecnica_Equipo_Rev04.docx'
        )
      `).run();
      db.prepare(`
        INSERT OR IGNORE INTO settings (key, value)
        VALUES ('generated_template_source_validation_v1', '1')
      `).run();
    })();
  }
}

function addDaysIso(baseDate: Date, days: number): string {
  const d = new Date(baseDate.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function seedCatalogsAndTemplates(db: Database.Database): void {
  const upsertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  upsertSetting.run('nombre_organizacion', 'ANAM — Laboratorio de Ensayos y Metrología');
  upsertSetting.run('laboratorio_unidad', 'Control de Equipos · EPA000018 Rev. 26');
  upsertSetting.run('umbrales_alerta_dias', JSON.stringify([30, 15, 7, 1]));
  upsertSetting.run('politica_codigos_unicos', 'true');
  upsertSetting.run('integracion_outlook_estado', 'Modelo preparado para alertas locales (envío automático desactivado por defecto)');
  upsertSetting.run('supervision_habilitada', 'false');
  upsertSetting.run('supervision_hora_diaria', '08:00');
  upsertSetting.run('supervision_destinatarios_respaldo', 'calidad@anam.local');
  upsertSetting.run('version_sistema', SIGED_VERSION);

  // Seed laboratory areas including Logística y Muestreo
  const insertArea = db.prepare('INSERT OR IGNORE INTO areas (nombre, responsable_area) VALUES (?, ?)');
  for (const areaName of [
    'Metrología y Masas',
    'Cromatografía Instrumental',
    'Físico-Química',
    'Microbiología',
    'Logística y Muestreo',
    'Aseguramiento de Calidad',
  ]) {
    insertArea.run(areaName, '');
  }

  // Seed ALL 35 EPA000018 Rev. 26 Annexes + base operational document types (non-destructive)
  const epaDocumentTypes: Array<[string, string, string, number, number, string]> = [
    ['E000001', 'Recepción y verificación equipos', 'Registro de recepción, instalación o verificación tras mantención o traslado.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000002', 'Registro de equipos', 'Ficha de identificación general de equipos e instrumentos del laboratorio (§6.1.5).', 0, 0, 'EPA000018 Rev. 26 §6.1.5'],
    ['E000003', 'Ficha técnica de mantención', 'Registro técnico de mantención preventiva o correctiva de equipos.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000004', 'Programa de calibraciones y verificaciones', 'Programa anual de calibraciones y verificaciones (emisión hasta marzo).', 1, 1, 'EPA000018 Rev. 26 (04_PROGRAMAS)'],
    ['E000005', 'Solicitud de compra de material volumétrico', 'Gestión de adquisición de material volumétrico certificado o clase A.', 0, 1, 'EPA000018 Rev. 26'],
    ['E000006', 'Certificado de verificación material volumétrico', 'Verificación/calibración de material volumétrico y microjeringas.', 1, 0, 'EPA000018 Rev. 26'],
    ['E000007', 'Evaluación de estado de material volumétrico', 'Evaluación periódica o por evento de condición del material volumétrico.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000008', 'Verificación de balanzas', 'Registro periódico de verificación de balanzas analíticas y granatarias.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000009', 'Control diario de refrigeradores y congeladores', 'Registro diario de temperatura por período para equipos de frío.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000010', 'Control diario de estufas', 'Registro diario de temperatura de estufas de secado o incubación.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000011', 'Control diario de temperatura ambiental', 'Registro periódico de condiciones ambientales de laboratorio.', 0, 1, 'EPA000018 Rev. 26'],
    ['E000012', 'Control de campana de extracción', 'Verificación y control de campana de extracción.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000013', 'Registro de verificación de tiempo', 'Verificación de cronómetros e instrumentos de medición de tiempo.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000014', 'Registro de verificación de pHmetro', 'Control de calibración/verificación de pHmetros.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000015', 'Registro de verificación de conductivímetro', 'Control de verificación de conductivímetros.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000016', 'Registro de verificación de densímetro', 'Verificación de densímetros de laboratorio.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000017', 'Registro de verificación de termómetro', 'Verificación interna de termómetros y termocuplas.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000018', 'Programa de mantención y calibración de equipos de Cromatografía', 'Programa específico del área de Cromatografía.', 1, 1, 'EPA000018 Rev. 26 (04_PROGRAMAS)'],
    ['E000019', 'Planilla de control de equipos de digestión', 'Control operativo de bloques o sistemas de digestión.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000020', 'Calibración de fotómetro de llama', 'Registro de calibración de fotómetro de llama.', 1, 0, 'EPA000018 Rev. 26'],
    ['E000021', 'Verificación de micropipetas', 'Registro de verificación gravimétrica de micropipetas.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000022', 'Revisión de centrífuga', 'Control periódico de velocidad, tiempo o estado de centrífugas.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000023', 'Registro de Equipos Logística y Muestreo', 'Registro específico para equipos de terreno, logística y muestreo (§6.1.5).', 0, 0, 'EPA000018 Rev. 26 §6.1.5'],
    ['E000025', 'Verificación de tamices', 'Control dimensional y estado de mallas/tamices.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000031', 'Calibración de polarímetro', 'Registro de calibración/ajuste de polarímetro.', 1, 0, 'EPA000018 Rev. 26'],
    ['E000032', 'Programa de Mantención y calibración de equipos', 'Programa general anual de mantención y calibración (emisión hasta marzo).', 1, 1, 'EPA000018 Rev. 26 (04_PROGRAMAS)'],
    ['E000033', 'Verificación de horno mufla', 'Control térmico de hornos mufla.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000034', 'Verificación de baños termorregulados', 'Control de estabilidad térmica en baños termorregulados.', 0, 0, 'EPA000018 Rev. 26'],
    ['E000044', 'Programa de Calibración de equipos de cromatografía', 'Programa anual de calibraciones de cromatografía.', 1, 1, 'EPA000018 Rev. 26 (04_PROGRAMAS)'],
    ['C000123', 'Programa de Verificación mensual de equipos y patrones de referencia', 'Programa general de verificaciones mensuales.', 0, 1, 'EPA000018 Rev. 26 (04_PROGRAMAS)'],
    ['E000061', 'Análisis de datos provenientes de calibración de instrumentos de medición y patrones', 'Revisión anual de deriva/incertidumbre de certificados de calibración.', 1, 0, 'EPA000018 Rev. 26'],
    ['C000005', 'Informe de Revisión de Certificados de Calibración o Verificación Externa', 'Evaluación técnica de aceptación tras recepción de certificado externo.', 0, 0, 'EPA000018 Rev. 26'],
    ['FEQS000018', 'Planilla para el control de la calibración de material volumétrico (Rev.1)', 'Seguimiento de calibración de material volumétrico.', 1, 1, 'EPA000018 Rev. 26'],
    ['E000077', 'Registro de Patrones de Laboratorio', 'Identificación específica de patrones físicos de referencia (§6.1.5).', 0, 0, 'EPA000018 Rev. 26 §6.1.5'],
    ['E000076', 'Inventario de Instrumentos', 'Inventario maestro consolidado de instrumentos del laboratorio (§6.1.5).', 0, 1, 'EPA000018 Rev. 26 §6.1.5'],
    // Base complementary categories preserved for backward compatibility
    ['CERT-CAL', 'Certificado de calibración externa', 'Certificado emitido por laboratorio acreditado o proveedor técnico.', 1, 0, 'Complementario / Proveedor'],
    ['FT-EQ', 'Ficha técnica / Manual de fabricante', 'Manual o ficha técnica original del fabricante.', 0, 0, 'Complementario / Fabricante'],
    ['REG-VER', 'Registro de verificación interna', 'Verificación intermedia complementaria.', 1, 0, 'Complementario'],
    ['INF-MP', 'Informe de mantención proveedor', 'Informe o certificado de mantención emitido por proveedor.', 1, 0, 'Complementario / Proveedor'],
    ['FOTO-EQ', 'Fotografía del equipo / placa de serie', 'Registro fotográfico de identificación y estado físico.', 0, 0, 'Complementario'],
  ];

  const insertDocType = db.prepare(`
    INSERT OR IGNORE INTO document_types (
      codigo, nombre, descripcion, requiere_vencimiento, es_registro_general, norma_referencia
    ) VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const row of epaDocumentTypes) {
    insertDocType.run(...row);
  }

  // Seed Master Applicability Matrix (EPA000018 Rev. 26)
  // No controlled source copy is distributed with this repository. Seed all
  // applicability rules as pending/inactive; activate only after an authorized
  // reviewer records the exact source reference in the matrix.
  const matrixSeed: Array<[string, string, string, string, string, string, number | null, string, number, MatrixValidationStatus, number, string]> = [
    ['E000002', 'Registro de equipos', 'Instrumentos de medición', 'Todas', 'Alta inicial del instrumento (excepto Logística y Muestreo)', 'Pendiente de validación', null, 'EPA000018 §6.1.5', 1, 'Pendiente de validación', 0, 'Validar requisito contra la copia controlada del procedimiento y anexos.'],
    ['E000002', 'Registro de equipos', 'Equipos de servicios generales', 'Todas', 'Alta inicial del equipo (excepto Logística y Muestreo)', 'Pendiente de validación', null, 'EPA000018 §6.1.5', 1, 'Pendiente de validación', 0, 'Validar requisito contra la copia controlada del procedimiento y anexos.'],
    ['E000023', 'Registro de Equipos Logística y Muestreo', 'Todos', 'Logística y Muestreo', 'Aplica únicamente a equipos asignados al área Logística y Muestreo', 'Por alta / actualización', null, 'EPA000018 §6.1.5', 0, 'Condicional', 1, 'Reemplaza o complementa a E000002 en Logística y Muestreo.'],
    ['E000077', 'Registro de Patrones de Laboratorio', 'Patrones físicos', 'Todas', 'Aplica a todo patrón físico de referencia', 'Por alta / actualización', null, 'EPA000018 §6.1.5', 0, 'Obligatorio', 1, 'Registro específico de patrones físicos (§6.1.5).'],
    ['E000076', 'Inventario de Instrumentos', 'Instrumentos de medición', 'Todas', 'Consolidado general de inventario de instrumentos', 'Por actualización de inventario', null, 'EPA000018 §6.1.5', 0, 'Condicional', 1, 'Registro general del inventario.'],
    ['E000001', 'Recepción y verificación equipos', 'Todos', 'Todas', 'Alta inicial, post-mantención mayor, reparación o traslado', 'Por evento', null, 'EPA000018', 1, 'Condicional', 1, 'Exigible tras ingreso, reparación o traslado.'],
    ['E000003', 'Ficha técnica de mantención', 'Todos', 'Todas', 'Cuando el equipo ejecute mantención preventiva o correctiva', 'Por evento o programa', null, 'EPA000018', 1, 'Condicional', 1, 'Debe vincularse a actividades de mantención.'],
    ['CERT-CAL', 'Certificado de calibración externa', 'Patrones físicos', 'Todas', 'Masas certificadas, termómetros y termocuplas patrones', 'Anual (validada)', 365, 'EPA000018', 0, 'Obligatorio', 1, 'Calibración externa anual documentada para patrones físicos.'],
    ['E000006', 'Certificado de verificación material volumétrico', 'Material volumétrico', 'Todas', 'Material volumétrico y microjeringas de cromatografía', 'Anual (validada)', 365, 'EPA000018', 0, 'Condicional', 1, 'Periodicidad anual validada para microjeringas/material volumétrico aplicable.'],
    ['FEQS000018', 'Planilla para el control de la calibración de material volumétrico (Rev.1)', 'Material volumétrico', 'Todas', 'Control consolidado del material volumétrico', 'Anual (validada)', 365, 'EPA000018', 0, 'Condicional', 1, 'Registro general de seguimiento en 04_PROGRAMAS o expediente.'],
    ['E000061', 'Análisis de datos provenientes de calibración de instrumentos de medición y patrones', 'Instrumentos de medición', 'Todas', 'Cuando el instrumento posea certificados de calibración', 'Revisión anual (validada)', 365, 'EPA000018', 0, 'Condicional', 1, 'Revisión anual obligatoria de deriva metrológica.'],
    ['E000061', 'Análisis de datos provenientes de calibración de instrumentos de medición y patrones', 'Patrones físicos', 'Todas', 'Patrones físicos calibrados externamente', 'Revisión anual (validada)', 365, 'EPA000018', 0, 'Obligatorio', 1, 'Revisión anual obligatoria para patrones físicos.'],
    ['C000005', 'Informe de Revisión de Certificados de Calibración o Verificación Externa', 'Todos', 'Todas', 'Cada vez que se incorpore un certificado externo de calibración o verificación', 'Por evento', null, 'EPA000018', 0, 'Condicional', 1, 'Debe asociarse al certificado externo cargado.'],
    ['E000004', 'Programa de calibraciones y verificaciones', 'Programa general', 'Todas', 'Programa maestro de laboratorio (emitir a más tardar en marzo)', 'Anual (hasta marzo)', 365, 'EPA000018 (04_PROGRAMAS)', 0, 'Obligatorio', 1, 'Programa general archivado en 04_PROGRAMAS.'],
    ['E000032', 'Programa de Mantención y calibración de equipos', 'Programa general', 'Todas', 'Programa general anual de mantención (emitir a más tardar en marzo)', 'Anual (hasta marzo)', 365, 'EPA000018 (04_PROGRAMAS)', 0, 'Obligatorio', 1, 'Programa general archivado en 04_PROGRAMAS.'],
    ['E000018', 'Programa de mantención y calibración de equipos de Cromatografía', 'Programa general', 'Cromatografía Instrumental', 'Programa específico del área de Cromatografía', 'Anual (hasta marzo)', 365, 'EPA000018 (04_PROGRAMAS)', 0, 'Condicional', 1, 'Aplica al área de Cromatografía.'],
    ['E000044', 'Programa de Calibración de equipos de cromatografía', 'Programa general', 'Cromatografía Instrumental', 'Programa de calibración para Cromatografía', 'Anual (hasta marzo)', 365, 'EPA000018 (04_PROGRAMAS)', 0, 'Condicional', 1, 'Aplica al área de Cromatografía.'],
    ['C000123', 'Programa de Verificación mensual de equipos y patrones de referencia', 'Programa general', 'Todas', 'Planificación de verificaciones mensuales de equipos y patrones', 'Mensual (plan anual)', 30, 'EPA000018 (04_PROGRAMAS)', 0, 'Condicional', 1, 'Programa general archivado en 04_PROGRAMAS.'],
    // Caliper corrosividad explicit 2-year rule
    ['CERT-CAL', 'Calibración pie de metro (corrosividad en acero)', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a pie de metro para ensayo de corrosividad en acero', 'Cada 2 años (validada)', 730, 'EPA000018', 0, 'Condicional', 1, 'Frecuencia bienal documentada exclusivamente para pie de metro de corrosividad.'],
    // Pending validation specific checklists (NEVER invented as mandatory!)
    ['E000005', 'Solicitud de compra de material volumétrico', 'Material volumétrico', 'Todas', 'Según necesidad de compra', 'Por evento', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'No aplica automáticamente a cada equipo individual.'],
    ['E000007', 'Evaluación de estado de material volumétrico', 'Material volumétrico', 'Todas', 'Evaluación de aptitud de material volumétrico', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Definir frecuencia documental antes de activar regla automática.'],
    ['E000008', 'Verificación de balanzas', 'Instrumentos de medición', 'Todas', 'Aplica exclusivamente a balanzas', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia específica según instructivo de balanzas.'],
    ['E000009', 'Control diario de refrigeradores y congeladores', 'Equipos de servicios generales', 'Todas', 'Aplica únicamente a refrigeradores y congeladores (registro por período)', 'Registro periódico (pendiente validar frecuencia exacta)', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Registro por período (diario/mensual) a validar por el área.'],
    ['E000010', 'Control diario de estufas', 'Equipos de servicios generales', 'Todas', 'Aplica únicamente a estufas (registro por período)', 'Registro periódico (pendiente validar)', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar aplicabilidad por tipo de estufa.'],
    ['E000011', 'Control diario de temperatura ambiental', 'Programa general', 'Todas', 'Control ambiental por sala/área', 'Registro periódico (pendiente validar)', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Registro general de sala.'],
    ['E000012', 'Control de campana de extracción', 'Equipos de servicios generales', 'Todas', 'Aplica únicamente a campanas de extracción', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000013', 'Registro de verificación de tiempo', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a cronómetros y temporizadores', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000014', 'Registro de verificación de pHmetro', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a pHmetros', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000015', 'Registro de verificación de conductivímetro', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a conductivímetros', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000016', 'Registro de verificación de densímetro', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a densímetros', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000017', 'Registro de verificación de termómetro', 'Instrumentos de medición', 'Todas', 'Aplica a termómetros de trabajo', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000019', 'Planilla de control de equipos de digestión', 'Equipos de servicios generales', 'Todas', 'Aplica únicamente a equipos de digestión', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000020', 'Calibración de fotómetro de llama', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a fotómetros de llama', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000021', 'Verificación de micropipetas', 'Material volumétrico', 'Todas', 'Aplica únicamente a micropipetas', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000022', 'Revisión de centrífuga', 'Equipos de servicios generales', 'Todas', 'Aplica únicamente a centrífugas', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000025', 'Verificación de tamices', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a tamices', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000031', 'Calibración de polarímetro', 'Instrumentos de medición', 'Todas', 'Aplica únicamente a polarímetros', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000033', 'Verificación de horno mufla', 'Equipos de servicios generales', 'Todas', 'Aplica únicamente a hornos mufla', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
    ['E000034', 'Verificación de baños termorregulados', 'Equipos de servicios generales', 'Todas', 'Aplica únicamente a baños termorregulados', 'Pendiente de validación', null, 'EPA000018', 0, 'Pendiente de validación', 0, 'Validar frecuencia documental.'],
  ];

  // The repository does not include the controlled institutional procedure.
  // Keep every seeded applicability decision visible but inactive until its
  // exact source has been checked and recorded by an authorized reviewer.
  for (const rule of matrixSeed) {
    rule[5] = 'Pendiente de validación';
    rule[6] = null;
    rule[9] = 'Pendiente de validación';
    rule[10] = 0;
    if (!rule[11].includes('Fuente institucional pendiente de cotejo')) {
      rule[11] += ' Fuente institucional pendiente de cotejo.';
    }
  }

  const insertRule = db.prepare(`
    INSERT OR IGNORE INTO applicability_rules (
      codigo_documento, nombre_documento, categoria_equipo, area_aplicacion,
      condicion_aplicabilidad, frecuencia_texto, frecuencia_dias, base_normativa,
      plantilla_disponible, estado_validacion, regla_activa, observaciones
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const r of matrixSeed) {
    insertRule.run(...r);
  }

  // Ensure default master templates exist on disk and in DB
  const defaultTemplates = ensureDefaultMasterTemplates();
  const findType = db.prepare('SELECT id FROM document_types WHERE codigo = ?');
  const insertTpl = db.prepare(`
    INSERT OR IGNORE INTO word_templates (
      codigo_documental, nombre, formato, estado_validacion, hoja_excel,
      revision_institucional, fecha_revision, tipo_documental_id,
      nombre_archivo_maestro, sha256_maestro, campos_json,
      elementos_protegidos_json, limitaciones_json
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const tpl of defaultTemplates) {
    const dt = findType.get(tpl.tipo_documental_codigo) as { id: number } | undefined;
    if (!dt) continue;
    insertTpl.run(
      tpl.codigo_documental,
      tpl.nombre,
      tpl.formato,
      tpl.estado_validacion,
      tpl.hoja_excel,
      tpl.revision_institucional,
      tpl.fecha_revision,
      dt.id,
      tpl.nombre_archivo_maestro,
      tpl.sha256_maestro,
      JSON.stringify(tpl.campos),
      JSON.stringify(tpl.elementos_protegidos),
      JSON.stringify(tpl.limitaciones_conocidas)
    );
  }
}

/**
 * Generates initial checklist items strictly from ACTIVE & VALIDATED EPA000018 applicability rules
 * matching the equipment's category & area (never dumping all 35 documents automatically).
 */
export function generateEquipmentChecklistFromMatrix(
  db: Database.Database,
  equipmentId: number,
  categoria: EquipmentCategory,
  area: string
): void {
  const docTypes = db.prepare('SELECT id, codigo FROM document_types WHERE activo = 1').all() as Array<{
    id: number;
    codigo: string;
  }>;
  const typeIdByCode = new Map(docTypes.map((d) => [d.codigo, d.id]));

  const rules = db
    .prepare(`
      SELECT * FROM applicability_rules
      WHERE regla_activa = 1
        AND length(trim(referencia_fuente)) >= 12
        AND estado_validacion IN ('Obligatorio', 'Condicional', 'Opcional')
        AND categoria_equipo != 'Programa general'
        AND (categoria_equipo = 'Todos' OR categoria_equipo = ?)
        AND (area_aplicacion = 'Todas' OR lower(area_aplicacion) = lower(?))
    `)
    .all(categoria, area) as Array<{
    codigo_documento: string;
    condicion_aplicabilidad: string;
    base_normativa: string;
    estado_validacion: 'Obligatorio' | 'Condicional' | 'Opcional';
  }>;

  const insertChk = db.prepare(`
    INSERT OR IGNORE INTO checklist_items (
      equipo_id, tipo_documental_id, aplicabilidad, estado_documental,
      regla_validada, referencia_documental, observacion
    ) VALUES (?, ?, ?, 'Pendiente', 1, ?, ?)
  `);

  for (const rule of rules) {
    // §6.1.5: If equipment is in Logística y Muestreo, E000023 applies instead of generic E000002
    if (
      rule.codigo_documento === 'E000002' &&
      area.toLowerCase().includes('logística')
    ) {
      continue;
    }
    const dtId = typeIdByCode.get(rule.codigo_documento);
    if (!dtId) continue;
    insertChk.run(
      equipmentId,
      dtId,
      rule.estado_validacion,
      rule.base_normativa,
      rule.condicion_aplicabilidad
    );
  }
}

/**
 * Explicitly loads clearly tagged demonstration data (es_demo = 1) ONLY when requested.
 */
export function loadDemoData(db: Database.Database, actorName: string, actorRole: string): { created: number } {
  const existingDemo = (db.prepare('SELECT COUNT(*) as c FROM equipment WHERE es_demo = 1').get() as { c: number }).c;
  if (existingDemo > 0) {
    return { created: 0 };
  }

  const today = new Date();
  const demoEquipments: Array<{
    codigo: string;
    nombre: string;
    marca: string;
    modelo: string;
    serie: string;
    categoria: EquipmentCategory;
    area: string;
    ubicacion: string;
    responsable: string;
    email: string;
    fechaIngreso: string;
    estado: Equipment['estado_operativo'];
    obs: string;
  }> = [
    {
      codigo: 'EQ-DEMO-001',
      nombre: '[DEMO] Balanza Analítica de Precisión',
      marca: 'Mettler Toledo',
      modelo: 'XSR205',
      serie: 'DEMO-SN-001',
      categoria: 'Instrumentos de medición',
      area: 'Metrología y Masas',
      ubicacion: 'Sala Balanzas (Ejemplo)',
      responsable: 'Responsable Demo Metrología',
      email: 'demo.metrologia@anam.local',
      fechaIngreso: '2024-04-12',
      estado: 'Operativo',
      obs: 'Registro de demostración para pruebas funcionales.',
    },
    {
      codigo: 'EQ-DEMO-002',
      nombre: '[DEMO] Juego de Masas Patrón Clase E2',
      marca: 'Kern & Sohn',
      modelo: '312-09',
      serie: 'DEMO-SN-002',
      categoria: 'Patrones físicos',
      area: 'Metrología y Masas',
      ubicacion: 'Gabinete Patrones (Ejemplo)',
      responsable: 'Responsable Demo Metrología',
      email: 'demo.metrologia@anam.local',
      fechaIngreso: '2024-09-03',
      estado: 'En calibración',
      obs: 'Patrón físico de demostración con calibración anual.',
    },
    {
      codigo: 'EQ-DEMO-003',
      nombre: '[DEMO] Autoclave Vertical',
      marca: 'Tuttnauer',
      modelo: '3870ELV',
      serie: 'DEMO-SN-003',
      categoria: 'Equipos de servicios generales',
      area: 'Microbiología',
      ubicacion: 'Zona Esterilización (Ejemplo)',
      responsable: 'Responsable Demo Microbiología',
      email: 'demo.microbiologia@anam.local',
      fechaIngreso: '2023-07-14',
      estado: 'En mantención',
      obs: 'Equipo de servicio general de demostración.',
    },
  ];

  const allTypes = db.prepare('SELECT * FROM document_types ORDER BY id ASC').all() as DocumentType[];
  const typeByCode = new Map(allTypes.map((t) => [t.codigo, t]));
  const tplFicha = db.prepare('SELECT * FROM word_templates WHERE codigo_documental = ?').get('FOR-LAB-01') as
    | { nombre_archivo_maestro: string; sha256_maestro: string; formato: TemplateFormat }
    | undefined;

  const insertEq = db.prepare(`
    INSERT INTO equipment (
      codigo_interno, nombre, marca, modelo, numero_serie, categoria_equipo, area, ubicacion,
      responsable, responsable_email, fecha_ingreso, estado_operativo, observaciones, es_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  const insertDoc = db.prepare(`
    INSERT INTO documents (
      grupo_documental_id, equipo_id, tipo_documental_id, tipo_antecedente, titulo,
      nombre_archivo_original, ruta_relativa, extension, tamano_bytes, sha256,
      fecha_emision, fecha_vencimiento, numero_certificado, revision, version_numero,
      es_vigente, responsable, estado_revision, observaciones_revision,
      origen, plantilla_codigo, requiere_firma, estado_firma, es_demo, incorporado_por
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `);

  const insertAct = db.prepare(`
    INSERT INTO activities (
      equipo_id, tipo, modalidad_programacion, titulo, responsable, proveedor_o_ejecutor,
      fecha_programada, estado, frecuencia_validada, frecuencia_dias,
      base_documental_frecuencia, antecedentes_requeridos_json, observaciones, es_demo
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Programada', ?, ?, ?, ?, ?, 1)
  `);

  const tx = db.transaction(() => {
    let created = 0;
    const eqIds: number[] = [];

    for (const eq of demoEquipments) {
      const exists = db.prepare('SELECT id FROM equipment WHERE codigo_interno = ?').get(eq.codigo);
      if (exists) continue;
      const info = insertEq.run(
        eq.codigo,
        eq.nombre,
        eq.marca,
        eq.modelo,
        eq.serie,
        eq.categoria,
        eq.area,
        eq.ubicacion,
        eq.responsable,
        eq.email,
        eq.fechaIngreso,
        eq.estado,
        eq.obs
      );
      const eqId = Number(info.lastInsertRowid);
      eqIds.push(eqId);
      created += 1;

      generateEquipmentChecklistFromMatrix(db, eqId, eq.categoria, eq.area);

      const ftType = typeByCode.get('E000002') || typeByCode.get('FT-EQ');
      if (tplFicha && ftType) {
        const gen = generateDocumentFromMasterTemplate({
          formato: tplFicha.formato,
          masterFileName: tplFicha.nombre_archivo_maestro,
          expectedSha256: tplFicha.sha256_maestro,
          data: {
            codigo_interno: eq.codigo,
            nombre_equipo: eq.nombre,
            marca_modelo: `${eq.marca} ${eq.modelo}`,
            numero_serie: eq.serie,
            area: eq.area,
            ubicacion: eq.ubicacion,
            responsable: eq.responsable,
            fecha_ingreso: eq.fechaIngreso,
            estado_operativo: eq.estado,
            rango_medicion: 'Valor de demostración',
            resolucion_nominal: 'Valor de demostración',
            fecha_emision: addDaysIso(today, -30),
            elaborado_por: eq.responsable,
            aprobado_por: 'Revisor Demo',
            observaciones_tecnicas: eq.obs,
          },
        });
        const saved = saveEquipmentDocumentFile(eq.codigo, `DEMO_${eq.codigo}_Registro.docx`, gen.buffer);
        insertDoc.run(
          `GRP-DEMO-${eq.codigo}`,
          eqId,
          ftType.id,
          'Otro antecedente',
          `[DEMO] Registro de equipo — ${eq.codigo}`,
          `DEMO_${eq.codigo}_Registro.docx`,
          saved.relativePath,
          saved.extension,
          saved.sizeBytes,
          saved.sha256,
          addDaysIso(today, -30),
          null,
          `DEMO-${eq.codigo}`,
          'Rev. 01',
          1,
          eq.responsable,
          eqId === eqIds[0] ? 'Validado' : 'En revisión',
          'Documento de demostración.',
          'Generado desde plantilla',
          'FOR-LAB-01',
          eqId === eqIds[0] ? 0 : 1,
          eqId === eqIds[0] ? 'Documento firmado incorporado' : 'Pendiente de firma',
          actorName
        );
      }
    }

    if (eqIds[1]) {
      insertAct.run(
        eqIds[1],
        'Calibración',
        'Actividad periódica',
        '[DEMO] Calibración Externa Anual Patrón de Masa',
        'Responsable Demo Metrología',
        'Laboratorio Acreditado Demo',
        addDaysIso(today, 6),
        1,
        365,
        'EPA000018 (Calibración anual de patrones físicos)',
        JSON.stringify(['Certificado de calibración externa', 'C000005 Revisión de Certificado', 'E000061 Análisis de datos']),
        'Actividad de demostración.'
      );
    }
    if (eqIds[2]) {
      insertAct.run(
        eqIds[2],
        'Mantención preventiva',
        'Fecha de vencimiento',
        '[DEMO] Mantención Preventiva Autoclave',
        'Responsable Demo Microbiología',
        'Proveedor Demo',
        addDaysIso(today, -2),
        0,
        null,
        'Pendiente de validación documental',
        JSON.stringify(['E000003 Ficha técnica de mantención', 'E000001 Recepción y verificación post-mantención']),
        'Actividad vencida de demostración.'
      );
    }

    recordAudit(db, {
      usuario: actorName,
      rol_usuario: actorRole,
      operacion: 'Carga de datos de demostración',
      entidad: 'Sistema',
      elemento_afectado: `${created} equipos de demostración`,
      detalle: 'Datos ficticios marcados explícitamente con es_demo=1, excluidos de cumplimiento real.',
    });

    return { created };
  });

  return tx();
}

export function clearDemoData(db: Database.Database, actorName: string, actorRole: string): { removed: number } {
  const demoEqs = db.prepare('SELECT id FROM equipment WHERE es_demo = 1').all() as Array<{ id: number }>;
  if (demoEqs.length === 0) return { removed: 0 };

  const tx = db.transaction(() => {
    const ids = demoEqs.map((e) => e.id);
    const ph = ids.map(() => '?').join(',');
    const demoDocIds = db
      .prepare(`SELECT id FROM documents WHERE es_demo = 1 OR equipo_id IN (${ph})`)
      .all(...ids) as Array<{ id: number }>;
    if (demoDocIds.length > 0) {
      const dPh = demoDocIds.map(() => '?').join(',');
      const dIds = demoDocIds.map((d) => d.id);
      db.prepare(`DELETE FROM document_relations WHERE documento_id IN (${dPh}) OR documento_relacionado_id IN (${dPh})`).run(
        ...dIds,
        ...dIds
      );
    }
    db.prepare(`DELETE FROM activities WHERE es_demo = 1 OR equipo_id IN (${ph})`).run(...ids);
    db.prepare(`DELETE FROM documents WHERE es_demo = 1 OR equipo_id IN (${ph})`).run(...ids);
    db.prepare(`DELETE FROM checklist_items WHERE equipo_id IN (${ph})`).run(...ids);
    db.prepare(`DELETE FROM equipment WHERE id IN (${ph})`).run(...ids);

    recordAudit(db, {
      usuario: actorName,
      rol_usuario: actorRole,
      operacion: 'Limpieza de datos de demostración',
      entidad: 'Sistema',
      elemento_afectado: `${ids.length} equipos de demostración`,
      detalle: 'Todos los registros de demostración fueron removidos sin afectar datos reales ni historial de auditoría.',
    });

    return { removed: ids.length };
  });

  return tx();
}

export function recordAudit(
  db: Database.Database,
  entry: {
    usuario: string;
    rol_usuario: string;
    operacion: string;
    entidad: string;
    elemento_afectado: string;
    detalle: string;
  }
): void {
  db.prepare(`
    INSERT INTO audit_log (usuario, rol_usuario, fecha_hora, operacion, entidad, elemento_afectado, detalle)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    entry.usuario,
    entry.rol_usuario,
    new Date().toISOString(),
    entry.operacion,
    entry.entidad,
    entry.elemento_afectado,
    entry.detalle
  );
}

export function getSettings(db: Database.Database): SystemSettings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as Array<{ key: string; value: string }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  let thresholds = [30, 15, 7, 1];
  try {
    const parsed = JSON.parse(map.get('umbrales_alerta_dias') || '[30,15,7,1]');
    if (Array.isArray(parsed) && parsed.length > 0) {
      thresholds = parsed.map(Number).filter((n) => Number.isFinite(n) && n > 0).sort((a, b) => b - a);
    }
  } catch {
    thresholds = [30, 15, 7, 1];
  }

  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER);
  const graphConfigured = Boolean(
    process.env.M365_TENANT_ID &&
      process.env.M365_CLIENT_ID &&
      process.env.M365_CLIENT_SECRET &&
      process.env.M365_SENDER_EMAIL
  );
  const canal: SystemSettings['supervision_canal'] = graphConfigured
    ? 'graph'
    : smtpConfigured
    ? 'smtp'
    : 'registro_local';

  return {
    nombre_organizacion: map.get('nombre_organizacion') || 'ANAM — Laboratorio de Ensayos y Metrología',
    laboratorio_unidad: map.get('laboratorio_unidad') || 'Control de Equipos · EPA000018 Rev. 26',
    umbrales_alerta_dias: thresholds,
    politica_codigos_unicos: map.get('politica_codigos_unicos') !== 'false',
    integracion_outlook_estado:
      map.get('integracion_outlook_estado') ||
      'Alertas visibles en inventario; envío automático desactivado hasta configurar correo',
    supervision_habilitada: map.get('supervision_habilitada') === 'true',
    supervision_hora_diaria: map.get('supervision_hora_diaria') || '08:00',
    supervision_canal: canal,
    supervision_destinatarios_respaldo:
      map.get('supervision_destinatarios_respaldo') || 'calidad@anam.local',
    version_sistema: map.get('version_sistema') || SIGED_VERSION,
  };
}

export function computeActivityAlert(
  estado: ActivityStatus,
  fechaProgramada: string,
  thresholds: number[]
): {
  diasRestantes: number;
  nivelAlerta: ScheduledActivity['nivel_alerta'];
} {
  const todayStr = new Date().toISOString().slice(0, 10);
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  const targetMs = new Date(`${fechaProgramada}T00:00:00Z`).getTime();
  const diasRestantes = Math.round((targetMs - todayMs) / 86400000);

  if (estado === 'Completada') return { diasRestantes, nivelAlerta: 'Completada' };
  if (estado === 'Cancelada') return { diasRestantes, nivelAlerta: 'Cancelada' };
  if (diasRestantes < 0) return { diasRestantes, nivelAlerta: 'Vencida' };

  const sortedAsc = [...thresholds].sort((a, b) => a - b);
  const t1 = sortedAsc[0] ?? 1;
  const t7 = sortedAsc[1] ?? 7;
  const t15 = sortedAsc[2] ?? 15;
  const t30 = sortedAsc[3] ?? 30;

  if (diasRestantes <= t1) return { diasRestantes, nivelAlerta: 'Crítica (≤1 día)' };
  if (diasRestantes <= t7) return { diasRestantes, nivelAlerta: 'Urgente (≤7 días)' };
  if (diasRestantes <= t15) return { diasRestantes, nivelAlerta: 'Próxima (≤15 días)' };
  if (diasRestantes <= t30) return { diasRestantes, nivelAlerta: 'Preventiva (≤30 días)' };
  return { diasRestantes, nivelAlerta: 'En plazo' };
}

export function computeChecklistAutomaticStatus(params: {
  aplicabilidad: string;
  documentoVigenteId: number | null;
  documentoVigenteEstado: string | null;
  documentoVigenteVencimiento: string | null;
  todayStr?: string;
}): DocumentaryControlStatus {
  if (params.aplicabilidad === 'No aplica') return 'No aplica';
  if (!params.documentoVigenteId) return 'Pendiente';
  const today = params.todayStr || new Date().toISOString().slice(0, 10);
  if (params.documentoVigenteVencimiento && params.documentoVigenteVencimiento < today) {
    return 'Vencido';
  }
  if (params.documentoVigenteEstado === 'Validado') return 'Completo';
  if (params.documentoVigenteEstado === 'Recibido' || params.documentoVigenteEstado === 'En revisión') {
    return 'En revisión';
  }
  return 'Pendiente';
}

export function computeEquipmentDocumentarySummary(items: ChecklistItem[]): {
  estadoGeneral: DocumentaryControlStatus;
  pendientes: number;
  vencidos: number;
} {
  const applicable = items.filter((i) => i.aplicabilidad !== 'No aplica');
  if (applicable.length === 0) {
    return { estadoGeneral: 'No aplica', pendientes: 0, vencidos: 0 };
  }
  const vencidos = applicable.filter((i) => i.estado_automatico === 'Vencido').length;
  const pendientesObligatorios = applicable.filter(
    (i) => i.aplicabilidad === 'Obligatorio' && i.estado_automatico === 'Pendiente'
  ).length;
  const enRevision = applicable.filter((i) => i.estado_automatico === 'En revisión').length;
  const reglasPendientes = applicable.some((i) => !i.regla_validada);

  let estadoGeneral: DocumentaryControlStatus = 'Completo';
  if (vencidos > 0) estadoGeneral = 'Vencido';
  else if (pendientesObligatorios > 0) estadoGeneral = 'Pendiente';
  else if (reglasPendientes) estadoGeneral = 'Pendiente';
  else if (enRevision > 0) estadoGeneral = 'En revisión';

  return {
    estadoGeneral,
    pendientes: applicable.filter((i) => i.estado_automatico === 'Pendiente').length,
    vencidos,
  };
}

export function defaultAntecedentsForActivity(tipo: ActivityType): string[] {
  switch (tipo) {
    case 'Calibración':
      return ['Certificado de calibración externa', 'C000005 Revisión de Certificado', 'E000061 Análisis de datos'];
    case 'Verificación':
      return ['Registro de verificación'];
    case 'Mantención preventiva':
    case 'Mantención correctiva':
      return ['E000003 Ficha técnica de mantención', 'E000001 Recepción / verificación post-mantención'];
    default:
      return [];
  }
}

export function hydrateActivities(db: Database.Database, whereClause = '', params: unknown[] = []): ScheduledActivity[] {
  const settings = getSettings(db);
  const rows = db.prepare(`
    SELECT a.*, e.codigo_interno AS equipo_codigo, e.nombre AS equipo_nombre, e.area AS equipo_area
    FROM activities a
    JOIN equipment e ON e.id = a.equipo_id
    ${whereClause}
    ORDER BY
      CASE WHEN a.estado = 'Programada' THEN 0 WHEN a.estado = 'Completada' THEN 1 ELSE 2 END,
      a.fecha_programada ASC
  `).all(...params) as Array<{
    id: number;
    equipo_id: number;
    equipo_codigo: string;
    equipo_nombre: string;
    equipo_area: string;
    tipo: ActivityType;
    modalidad_programacion: SchedulingKind;
    periodo_objetivo: string | null;
    titulo: string;
    responsable: string;
    proveedor_o_ejecutor: string;
    fecha_programada: string;
    fecha_ejecucion_real: string | null;
    estado: ActivityStatus;
    frecuencia_validada: number;
    frecuencia_dias: number | null;
    base_documental_frecuencia: string;
    numero_certificado_informe: string | null;
    documento_evidencia_id: number | null;
    antecedentes_requeridos_json: string;
    observaciones: string;
    es_demo: number;
    creado_en: string;
  }>;

  // Gather linked documents by activity ID (direct link or document_relations)
  const linkedDocsRows = db.prepare(`
    SELECT d.id AS documento_id, d.titulo, d.tipo_antecedente, d.estado_firma, d.actividad_relacionada_id AS act_id,
           dt.codigo AS doc_codigo
    FROM documents d
    JOIN document_types dt ON dt.id = d.tipo_documental_id
    WHERE d.actividad_relacionada_id IS NOT NULL
    UNION
    SELECT d.id AS documento_id, d.titulo, d.tipo_antecedente, d.estado_firma, r.actividad_id AS act_id,
           dt.codigo AS doc_codigo
    FROM document_relations r
    JOIN documents d ON d.id = r.documento_id
    JOIN document_types dt ON dt.id = d.tipo_documental_id
    WHERE r.actividad_id IS NOT NULL
  `).all() as Array<{
    documento_id: number;
    titulo: string;
    tipo_antecedente: DocumentAntecedentKind;
    estado_firma: SignatureStatus;
    act_id: number;
    doc_codigo: string;
  }>;

  const docsByAct = new Map<number, typeof linkedDocsRows>();
  for (const row of linkedDocsRows) {
    const arr = docsByAct.get(row.act_id) || [];
    if (!arr.some((x) => x.documento_id === row.documento_id)) {
      arr.push(row);
    }
    docsByAct.set(row.act_id, arr);
  }

  return rows.map((r) => {
    const { diasRestantes, nivelAlerta } = computeActivityAlert(
      r.estado,
      r.fecha_programada,
      settings.umbrales_alerta_dias
    );

    let proximaFechaCalculada: string | null = null;
    if (r.frecuencia_validada === 1 && r.frecuencia_dias && r.frecuencia_dias > 0) {
      const baseRef = r.fecha_ejecucion_real || r.fecha_programada;
      const d = new Date(`${baseRef}T00:00:00Z`);
      if (!Number.isNaN(d.getTime())) {
        d.setUTCDate(d.getUTCDate() + r.frecuencia_dias);
        proximaFechaCalculada = d.toISOString().slice(0, 10);
      }
    }

    let reqs: string[] = [];
    try {
      const parsed = JSON.parse(r.antecedentes_requeridos_json || '[]');
      if (Array.isArray(parsed)) reqs = parsed;
    } catch {
      reqs = [];
    }
    if (reqs.length === 0) {
      reqs = defaultAntecedentsForActivity(r.tipo);
    }

    const linked = docsByAct.get(r.id) || [];
    const linkedSummary = linked.map((l) => ({
      documento_id: l.documento_id,
      titulo: l.titulo,
      tipo_antecedente: l.tipo_antecedente,
      estado_firma: l.estado_firma,
    }));

    // Detect missing antecedents compared against linked documents (informational only; never auto-closes!)
    const missing = reqs.filter((reqLabel) => {
      const low = reqLabel.toLowerCase();
      return !linked.some((l) => {
        const hay = `${l.doc_codigo} ${l.titulo} ${l.tipo_antecedente}`.toLowerCase();
        if (low.includes('c000005') && hay.includes('c000005')) return true;
        if (low.includes('e000061') && hay.includes('e000061')) return true;
        if (low.includes('e000003') && (hay.includes('e000003') || hay.includes('inf-mp'))) return true;
        if (low.includes('e000001') && hay.includes('e000001')) return true;
        if (low.includes('certificado') && (l.tipo_antecedente === 'Certificado' || hay.includes('cert'))) return true;
        if (low.includes('verificación') && (l.tipo_antecedente === 'Verificación' || hay.includes('verif'))) return true;
        return false;
      });
    });

    return {
      ...r,
      frecuencia_validada: r.frecuencia_validada === 1,
      es_demo: r.es_demo === 1,
      proxima_fecha_calculada: proximaFechaCalculada,
      dias_restantes: diasRestantes,
      nivel_alerta: nivelAlerta,
      antecedentes_requeridos: reqs,
      antecedentes_vinculados: linkedSummary,
      antecedentes_faltantes: missing,
    };
  });
}

export function hydrateWordTemplates(db: Database.Database): WordTemplate[] {
  const rows = db.prepare(`
    SELECT t.*, dt.nombre AS tipo_documental_nombre
    FROM word_templates t
    JOIN document_types dt ON dt.id = t.tipo_documental_id
    WHERE t.activo = 1
    ORDER BY t.codigo_documental ASC
  `).all() as Array<{
    id: number;
    codigo_documental: string;
    nombre: string;
    formato: TemplateFormat;
    estado_validacion: TemplateValidationStatus;
    hoja_excel: string | null;
    referencia_validacion: string;
    revision_institucional: string;
    fecha_revision: string;
    tipo_documental_id: number;
    tipo_documental_nombre: string;
    nombre_archivo_maestro: string;
    sha256_maestro: string;
    campos_json: string;
    elementos_protegidos_json: string;
    limitaciones_json: string;
    activo: number;
    creado_en: string;
  }>;

  return rows.map((r) => {
    const formato = r.formato || 'WORD';
    let integridad = false;
    try {
      const fullPath = resolveMasterTemplateFilePath(formato, r.nombre_archivo_maestro);
      if (fs.existsSync(fullPath)) {
        integridad = sha256File(fullPath) === r.sha256_maestro;
      }
    } catch {
      integridad = false;
    }

    return {
      id: r.id,
      codigo_documental: r.codigo_documental,
      nombre: r.nombre,
      formato,
      estado_validacion: r.estado_validacion || 'Pendiente de validación',
      hoja_excel: r.hoja_excel,
      referencia_validacion: r.referencia_validacion || '',
      revision_institucional: r.revision_institucional,
      fecha_revision: r.fecha_revision,
      tipo_documental_id: r.tipo_documental_id,
      tipo_documental_nombre: r.tipo_documental_nombre,
      nombre_archivo_maestro: r.nombre_archivo_maestro,
      sha256_maestro: r.sha256_maestro,
      integridad_verificada: integridad,
      campos: JSON.parse(r.campos_json) as TemplateFieldDefinition[],
      elementos_protegidos: JSON.parse(r.elementos_protegidos_json) as string[],
      limitaciones_conocidas: JSON.parse(r.limitaciones_json) as string[],
      activo: r.activo === 1,
      creado_en: r.creado_en,
    };
  });
}

export function hydrateDocuments(db: Database.Database, whereClause = '', params: unknown[] = []): DocumentRecord[] {
  const rows = db.prepare(`
    SELECT d.*, e.codigo_interno AS equipo_codigo, e.nombre AS equipo_nombre,
           dt.codigo AS tipo_documental_codigo,
           dt.nombre AS tipo_documental_nombre,
           a.titulo AS actividad_relacionada_titulo
    FROM documents d
    JOIN equipment e ON e.id = d.equipo_id
    JOIN document_types dt ON dt.id = d.tipo_documental_id
    LEFT JOIN activities a ON a.id = d.actividad_relacionada_id
    ${whereClause}
    ORDER BY d.es_vigente DESC, d.fecha_incorporacion DESC, d.id DESC
  `).all(...params) as Array<
    Omit<DocumentRecord, 'es_vigente' | 'requiere_firma' | 'es_demo' | 'es_programa_general'> & {
      es_vigente: number;
      requiere_firma: number;
      es_programa_general: number;
      es_demo: number;
    }
  >;

  const relRows = db.prepare(`
    SELECT r.*, a.titulo AS actividad_titulo,
           rd.titulo AS documento_relacionado_titulo,
           rd.nombre_archivo_original AS documento_relacionado_archivo
    FROM document_relations r
    LEFT JOIN activities a ON a.id = r.actividad_id
    LEFT JOIN documents rd ON rd.id = r.documento_relacionado_id
    ORDER BY r.id DESC
  `).all() as DocumentRelation[];

  const relByDoc = new Map<number, DocumentRelation[]>();
  for (const rel of relRows) {
    const arr = relByDoc.get(rel.documento_id) || [];
    arr.push(rel);
    relByDoc.set(rel.documento_id, arr);
  }

  return rows.map((r) => ({
    ...r,
    es_vigente: r.es_vigente === 1,
    requiere_firma: r.requiere_firma === 1,
    es_programa_general: r.es_programa_general === 1,
    es_demo: r.es_demo === 1,
    relaciones: relByDoc.get(r.id) || [],
  }));
}

export function hydrateChecklist(db: Database.Database, equipoId?: number): ChecklistItem[] {
  const whereClause = equipoId ? 'WHERE c.equipo_id = ?' : '';
  const params = equipoId ? [equipoId] : [];
  const todayStr = new Date().toISOString().slice(0, 10);
  const rows = db.prepare(`
    SELECT c.*,
           e.codigo_interno AS equipo_codigo,
           e.nombre AS equipo_nombre,
           e.categoria_equipo AS equipo_categoria,
           e.area AS equipo_area,
           dt.codigo AS tipo_documental_codigo,
           dt.nombre AS tipo_documental_nombre,
           EXISTS (
             SELECT 1 FROM applicability_rules ar
             WHERE ar.codigo_documento = dt.codigo
               AND ar.base_normativa = c.referencia_documental
               AND length(trim(ar.referencia_fuente)) < 12
               AND (ar.categoria_equipo = 'Todos' OR ar.categoria_equipo = e.categoria_equipo)
               AND (ar.area_aplicacion = 'Todas' OR lower(ar.area_aplicacion) = lower(e.area))
               AND NOT EXISTS (
                 SELECT 1 FROM applicability_rules ar_valid
                 WHERE ar_valid.codigo_documento = dt.codigo
                   AND ar_valid.base_normativa = c.referencia_documental
                   AND ar_valid.regla_activa = 1
                   AND ar_valid.estado_validacion IN ('Obligatorio', 'Condicional', 'Opcional')
                   AND length(trim(ar_valid.referencia_fuente)) >= 12
                   AND (ar_valid.categoria_equipo = 'Todos' OR ar_valid.categoria_equipo = e.categoria_equipo)
                   AND (ar_valid.area_aplicacion = 'Todas' OR lower(ar_valid.area_aplicacion) = lower(e.area))
               )
           ) AS regla_fuente_pendiente,
           (
             SELECT d.id FROM documents d
             WHERE d.equipo_id = c.equipo_id AND d.tipo_documental_id = c.tipo_documental_id AND d.es_vigente = 1
             ORDER BY d.version_numero DESC, d.id DESC LIMIT 1
           ) AS documento_vigente_id,
           (
             SELECT d.titulo FROM documents d
             WHERE d.equipo_id = c.equipo_id AND d.tipo_documental_id = c.tipo_documental_id AND d.es_vigente = 1
             ORDER BY d.version_numero DESC, d.id DESC LIMIT 1
           ) AS documento_vigente_titulo,
           (
             SELECT d.estado_revision FROM documents d
             WHERE d.equipo_id = c.equipo_id AND d.tipo_documental_id = c.tipo_documental_id AND d.es_vigente = 1
             ORDER BY d.version_numero DESC, d.id DESC LIMIT 1
           ) AS documento_vigente_estado,
           (
             SELECT d.fecha_vencimiento FROM documents d
             WHERE d.equipo_id = c.equipo_id AND d.tipo_documental_id = c.tipo_documental_id AND d.es_demo = e.es_demo AND d.es_vigente = 1
             ORDER BY d.version_numero DESC, d.id DESC LIMIT 1
           ) AS documento_vigente_vencimiento
    FROM checklist_items c
    JOIN equipment e ON e.id = c.equipo_id
    JOIN document_types dt ON dt.id = c.tipo_documental_id
    ${whereClause}
    ORDER BY e.codigo_interno ASC, dt.codigo ASC
  `).all(...params) as Array<
    Omit<ChecklistItem, 'regla_validada' | 'estado_automatico'> & {
      regla_validada: number;
      regla_fuente_pendiente: number;
    }
  >;

  return rows.map((r) => {
    const reglaFuentePendiente = r.regla_fuente_pendiente === 1;
    const aplicabilidad = reglaFuentePendiente ? 'Condicional' : r.aplicabilidad;
    return {
      ...r,
      aplicabilidad,
      observacion: reglaFuentePendiente
        ? `${r.observacion}${r.observacion ? ' ' : ''}Requisito histórico pendiente de cotejo con la fuente controlada.`
        : r.observacion,
      regla_validada: r.regla_validada === 1 && !reglaFuentePendiente,
      estado_automatico: computeChecklistAutomaticStatus({
        aplicabilidad,
        documentoVigenteId: r.documento_vigente_id,
        documentoVigenteEstado: r.documento_vigente_estado,
        documentoVigenteVencimiento: r.documento_vigente_vencimiento,
        todayStr,
      }),
    };
  });
}

export function hydrateApplicabilityRules(db: Database.Database): ApplicabilityRule[] {
  const rows = db
    .prepare('SELECT * FROM applicability_rules ORDER BY regla_activa DESC, codigo_documento ASC, id ASC')
    .all() as Array<
    Omit<ApplicabilityRule, 'plantilla_disponible' | 'regla_activa'> & {
      plantilla_disponible: number;
      regla_activa: number;
    }
  >;
  return rows.map((r) => {
    const hasTraceableSource = r.referencia_fuente.trim().length >= 12;
    return {
      ...r,
      estado_validacion:
        !hasTraceableSource && r.estado_validacion !== 'No aplica'
          ? 'Pendiente de validación'
          : r.estado_validacion,
      plantilla_disponible: r.plantilla_disponible === 1,
      regla_activa: r.regla_activa === 1 && hasTraceableSource,
    };
  });
}

export function hydratePrograms(db: Database.Database): LaboratoryProgram[] {
  return db
    .prepare('SELECT * FROM laboratory_programs ORDER BY anio DESC, codigo_documento ASC, id DESC')
    .all() as LaboratoryProgram[];
}

export function hydrateAuditLog(db: Database.Database, limit = 250): AuditLogEntry[] {
  return db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?').all(limit) as AuditLogEntry[];
}
