import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import type http from 'http';
import multer from 'multer';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import type {
  DocumentType,
  Equipment,
  EquipmentCategory,
  MatrixValidationStatus,
  SystemHealthStatus,
  TemplateFieldDefinition,
} from './src/shared/types.js';
import {
  clearDemoData,
  closeDb,
  computeEquipmentDocumentarySummary,
  defaultAntecedentsForActivity,
  generateEquipmentChecklistFromMatrix,
  getDb,
  getSettings,
  hydrateActivities,
  hydrateApplicabilityRules,
  hydrateAuditLog,
  hydrateChecklist,
  hydrateDocuments,
  hydratePrograms,
  hydrateWordTemplates,
  loadDemoData,
  recordAudit,
  suggestIdentificationForm,
} from './server/database.js';
import {
  generateDocumentFromMasterTemplate,
  resolveMasterTemplateFilePath,
  saveMasterTemplateFile,
} from './server/docxEngine.js';
import {
  ALLOWED_EXTENSIONS,
  buildNetworkLauncherHtml,
  getLanNetworkInfo,
  getMimeFromExtension,
  isLoopbackAddress,
  type RequestActorContext,
  resolveConfinedPath,
  resolveRequestActor,
  resolveStoredFilePath,
  saveConfiguredRepositoryRoot,
  saveEquipmentDocumentFile,
  saveGeneratedDocumentCopy,
  saveProgramFile,
  STORAGE_PATHS,
  writeRepositoryBackupFiles,
} from './server/storage.js';
import { getSupervisionOverview, runDailySupervisionCycle } from './server/supervision.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EQUIPMENT_CATEGORIES: EquipmentCategory[] = [
  'Equipos de servicios generales',
  'Material volumétrico',
  'Instrumentos de medición',
  'Patrones físicos',
];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

interface OperatorRequest extends Request {
  actor?: RequestActorContext;
}

function attachRequestActor(req: OperatorRequest, _res: Response, next: NextFunction): void {
  req.actor = resolveRequestActor(req.socket.remoteAddress);
  next();
}

function getActor(req: OperatorRequest): RequestActorContext {
  return req.actor || resolveRequestActor(req.socket.remoteAddress);
}

const equipmentSchema = z.object({
  codigo_interno: z
    .string()
    .trim()
    .min(3, 'El código interno debe tener al menos 3 caracteres.')
    .max(40)
    .regex(/^[A-Z0-9-]+$/i, 'El código interno solo admite letras, números y guiones.'),
  nombre: z.string().trim().min(3, 'Ingrese el nombre del equipo.').max(150),
  marca: z.string().trim().min(1, 'Ingrese la marca.').max(100),
  modelo: z.string().trim().min(1, 'Ingrese el modelo.').max(100),
  numero_serie: z.string().trim().min(1, 'Ingrese el número de serie.').max(100),
  categoria_equipo: z
    .enum([
      'Equipos de servicios generales',
      'Material volumétrico',
      'Instrumentos de medición',
      'Patrones físicos',
    ])
    .default('Instrumentos de medición'),
  area: z.string().trim().min(2, 'Seleccione o ingrese el área.').max(100),
  ubicacion: z.string().trim().min(2, 'Ingrese la ubicación física.').max(150),
  responsable: z.string().trim().min(2, 'Ingrese el responsable asignado.').max(120),
  responsable_email: z.string().trim().email('Correo del responsable inválido.').optional().or(z.literal('')).default(''),
  fecha_ingreso: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha inválido (AAAA-MM-DD).'),
  estado_operativo: z.enum([
    'Operativo',
    'En calibración',
    'En mantención',
    'Fuera de servicio',
    'Dado de baja',
  ]),
  observaciones: z.string().max(1500).optional().default(''),
});

const equipmentUpdateSchema = equipmentSchema.omit({ codigo_interno: true }).partial();

const checklistUpdateSchema = z.object({
  aplicabilidad: z.enum(['Obligatorio', 'Condicional', 'Opcional', 'No aplica']),
  estado_documental: z.enum(['Pendiente', 'Recibido', 'En revisión', 'Validado', 'No aplica']),
  regla_validada: z.boolean(),
  referencia_documental: z.string().trim().max(240),
  observacion: z.string().trim().max(600).optional().default(''),
});

const activityCreateSchema = z.object({
  equipo_id: z.number().int().positive(),
  tipo: z.enum([
    'Calibración',
    'Verificación',
    'Mantención preventiva',
    'Mantención correctiva',
    'Otro procedimiento',
  ]),
  modalidad_programacion: z
    .enum([
      'Fecha de vencimiento',
      'Actividad periódica',
      'Registro por período',
      'Actividad asociada a evento',
    ])
    .optional()
    .default('Fecha de vencimiento'),
  periodo_objetivo: z.string().trim().max(80).optional().nullable(),
  titulo: z.string().trim().min(4).max(200),
  responsable: z.string().trim().min(2).max(120),
  proveedor_o_ejecutor: z.string().trim().max(150).optional().default(''),
  fecha_programada: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  frecuencia_validada: z.boolean(),
  frecuencia_dias: z.number().int().positive().max(3650).nullable().optional(),
  base_documental_frecuencia: z.string().trim().max(240).optional().default('Pendiente de validación documental'),
  antecedentes_requeridos: z.array(z.string().trim().max(160)).optional(),
  observaciones: z.string().trim().max(1000).optional().default(''),
});

const activityCompleteSchema = z.object({
  fecha_ejecucion_real: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  proveedor_o_ejecutor: z.string().trim().max(150).optional(),
  numero_certificado_informe: z.string().trim().max(120).optional().default(''),
  documento_evidencia_id: z.number().int().positive().nullable().optional(),
  observaciones: z.string().trim().max(1000).optional().default(''),
  programar_siguiente_ciclo: z.boolean().optional().default(false),
});

const SERVER_STARTED_AT = new Date().toISOString();

function safeTokenEquals(provided: string | string[] | undefined, expected: string): boolean {
  if (typeof provided !== 'string' || !provided || !expected) return false;
  const a = Buffer.from(provided.trim(), 'utf-8');
  const b = Buffer.from(expected, 'utf-8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function createApiRouter(options: {
  port: number;
  shutdownToken: string;
  onShutdownRequest?: () => void;
}): express.Router {
  const router = express.Router();
  router.use(attachRequestActor);

  // ---------------- HEALTHCHECK & PORTABLE RUNTIME INFO ----------------
  router.get('/health', (_req: Request, res: Response) => {
    const db = getDb();
    const settings = getSettings(db);
    const totalEquipos = (db.prepare('SELECT COUNT(*) as c FROM equipment WHERE es_demo = 0').get() as { c: number }).c;
    const lan = getLanNetworkInfo(options.port);
    const payload: SystemHealthStatus = {
      ok: true,
      app: 'SIGED ANAM',
      version: settings.version_sistema,
      pid: process.pid,
      hostname: lan.hostname,
      port: options.port,
      urls: lan.urls,
      repositorio_activo: STORAGE_PATHS.root,
      total_equipos: totalEquipos,
      iniciado_en: SERVER_STARTED_AT,
    };
    res.json(payload);
  });

  // ---------------- CONTROLLED LOCAL SHUTDOWN (HOST LOOPBACK + LOCAL LAUNCH TOKEN ONLY) ----------------
  router.post('/system/shutdown', (req: Request, res: Response) => {
    if (!isLoopbackAddress(req.socket.remoteAddress)) {
      res.status(403).json({
        error: 'El apagado controlado solo está permitido desde el computador anfitrión.',
      });
      return;
    }
    if (!safeTokenEquals(req.headers['x-siged-shutdown-token'], options.shutdownToken)) {
      res.status(403).json({
        error: 'Token de apagado local inválido o ausente. Ejecute Detener-SIGED.bat en el equipo anfitrión.',
      });
      return;
    }
    res.json({ ok: true, message: 'Deteniendo SIGED y ejecutando cierre limpio de SQLite...' });
    if (options.onShutdownRequest) {
      setTimeout(() => options.onShutdownRequest?.(), 150);
    }
  });

  // ---------------- CATALOGS ----------------
  router.get('/catalogs', (req: OperatorRequest, res: Response) => {
    const db = getDb();
    const actor = getActor(req);
    const areas = db.prepare('SELECT * FROM areas WHERE activo = 1 ORDER BY nombre ASC').all();
    const documentTypes = db
      .prepare('SELECT * FROM document_types WHERE activo = 1 ORDER BY codigo ASC')
      .all() as Array<
      Omit<DocumentType, 'requiere_vencimiento' | 'es_registro_general' | 'activo'> & {
        requiere_vencimiento: number;
        es_registro_general: number;
        activo: number;
      }
    >;

    res.json({
      areas,
      documentTypes: documentTypes.map((dt) => ({
        ...dt,
        requiere_vencimiento: dt.requiere_vencimiento === 1,
        es_registro_general: dt.es_registro_general === 1,
        activo: dt.activo === 1,
      })),
      equipmentCategories: EQUIPMENT_CATEGORIES,
      operatorName: actor.prefillResponsible,
      actorContext: {
        es_anfitrion_local: actor.isLocalHost,
        usuario_proceso_anfitrion: actor.hostProcessUser,
        origen_cliente: actor.originDescription,
        etiqueta_origen: actor.uiLabel,
      },
      settings: getSettings(db),
    });
  });

  // ---------------- EQUIPMENT INVENTORY ----------------
  router.get('/equipment', (req: Request, res: Response) => {
    const db = getDb();
    const search = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const area = typeof req.query.area === 'string' ? req.query.area.trim() : '';
    const estado = typeof req.query.estado === 'string' ? req.query.estado.trim() : '';
    const categoria = typeof req.query.categoria === 'string' ? req.query.categoria.trim() : '';

    const rows = db
      .prepare(`
        SELECT e.*,
          (SELECT COUNT(*) FROM documents d WHERE d.equipo_id = e.id AND d.es_vigente = 1) AS docs_count,
          (SELECT COUNT(*) FROM activities a WHERE a.equipo_id = e.id AND a.estado = 'Programada' AND a.fecha_programada < date('now')) AS actividades_vencidas,
          (SELECT MIN(a.fecha_programada) FROM activities a WHERE a.equipo_id = e.id AND a.estado = 'Programada') AS proxima_actividad
        FROM equipment e
        ORDER BY e.es_demo ASC, e.codigo_interno ASC
      `)
      .all() as Array<Omit<Equipment, 'es_demo'> & { es_demo: number }>;

    const allChecklist = hydrateChecklist(db);
    const checklistByEq = new Map<number, typeof allChecklist>();
    for (const item of allChecklist) {
      const list = checklistByEq.get(item.equipo_id) || [];
      list.push(item);
      checklistByEq.set(item.equipo_id, list);
    }

    const hydrated: Equipment[] = rows.map((eq) => {
      const eqChecklist = checklistByEq.get(eq.id) || [];
      const docSummary = computeEquipmentDocumentarySummary(eqChecklist);
      return {
        ...eq,
        categoria_equipo: (eq.categoria_equipo || 'Instrumentos de medición') as EquipmentCategory,
        es_demo: eq.es_demo === 1,
        formulario_identificacion_sugerido: suggestIdentificationForm(
          (eq.categoria_equipo || 'Instrumentos de medición') as EquipmentCategory,
          eq.area
        ),
        estado_documental_general: docSummary.estadoGeneral,
        docs_pendientes_count: docSummary.pendientes,
        docs_vencidos_count: docSummary.vencidos,
      };
    });

    const filtered = hydrated.filter((eq) => {
      if (area && eq.area !== area) return false;
      if (estado && eq.estado_operativo !== estado) return false;
      if (categoria && eq.categoria_equipo !== categoria) return false;
      if (search) {
        const hay = `${eq.codigo_interno} ${eq.nombre} ${eq.marca} ${eq.modelo} ${eq.numero_serie} ${eq.responsable} ${eq.ubicacion} ${eq.categoria_equipo}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    res.json(filtered);
  });

  router.get('/equipment/:id', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'Identificador de equipo inválido.' });
      return;
    }
    const db = getDb();
    const row = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id) as
      | (Omit<Equipment, 'es_demo'> & { es_demo: number })
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Equipo no encontrado.' });
      return;
    }
    const documents = hydrateDocuments(db, 'WHERE d.equipo_id = ?', [id]);
    const checklist = hydrateChecklist(db, id);
    const activities = hydrateActivities(db, 'WHERE a.equipo_id = ?', [id]);
    const audit = db
      .prepare('SELECT * FROM audit_log WHERE elemento_afectado LIKE ? ORDER BY id DESC LIMIT 100')
      .all(`%${row.codigo_interno}%`);
    const docSummary = computeEquipmentDocumentarySummary(checklist);
    const cat = (row.categoria_equipo || 'Instrumentos de medición') as EquipmentCategory;

    const equipo: Equipment = {
      ...row,
      categoria_equipo: cat,
      es_demo: row.es_demo === 1,
      formulario_identificacion_sugerido: suggestIdentificationForm(cat, row.area),
      estado_documental_general: docSummary.estadoGeneral,
      docs_pendientes_count: docSummary.pendientes,
      docs_vencidos_count: docSummary.vencidos,
    };

    res.json({
      equipo,
      documents,
      checklist,
      activities,
      audit,
    });
  });

  router.post('/equipment', (req: OperatorRequest, res: Response) => {
    const parsed = equipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos de equipo inválidos.' });
      return;
    }

    const db = getDb();
    const codigo = parsed.data.codigo_interno.toUpperCase();
    const exists = db.prepare('SELECT id FROM equipment WHERE upper(codigo_interno) = ?').get(codigo);
    if (exists) {
      res.status(409).json({
        error: `El código interno "${codigo}" ya está registrado. Los códigos internos son únicos e irrepetibles.`,
      });
      return;
    }

    const actor = getActor(req);

    const tx = db.transaction(() => {
      const info = db
        .prepare(`
          INSERT INTO equipment (
            codigo_interno, nombre, marca, modelo, numero_serie, categoria_equipo,
            area, ubicacion, responsable, responsable_email, fecha_ingreso, estado_operativo,
            observaciones, es_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
        `)
        .run(
          codigo,
          parsed.data.nombre,
          parsed.data.marca,
          parsed.data.modelo,
          parsed.data.numero_serie,
          parsed.data.categoria_equipo,
          parsed.data.area,
          parsed.data.ubicacion,
          parsed.data.responsable,
          parsed.data.responsable_email || '',
          parsed.data.fecha_ingreso,
          parsed.data.estado_operativo,
          parsed.data.observaciones
        );

      const newId = Number(info.lastInsertRowid);
      generateEquipmentChecklistFromMatrix(db, newId, parsed.data.categoria_equipo, parsed.data.area);

      recordAudit(db, {
        usuario: actor.auditUser,
        rol_usuario: actor.auditRole,
        operacion: 'Creación de equipo',
        entidad: 'Equipo',
        elemento_afectado: `${codigo} · ${parsed.data.nombre}`,
        detalle: `Categoría: ${parsed.data.categoria_equipo}. Área: ${parsed.data.area}, serie ${parsed.data.numero_serie}, estado ${parsed.data.estado_operativo}.`,
      });

      const created = db.prepare('SELECT * FROM equipment WHERE id = ?').get(newId) as Equipment;
      return {
        ...created,
        es_demo: false,
        formulario_identificacion_sugerido: suggestIdentificationForm(
          parsed.data.categoria_equipo,
          parsed.data.area
        ),
      };
    });

    const created = tx();
    res.status(201).json(created);
  });

  router.patch('/equipment/:id', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const parsed = equipmentUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos inválidos.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id) as Equipment | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Equipo no encontrado.' });
      return;
    }

    const updated = {
      nombre: parsed.data.nombre ?? existing.nombre,
      marca: parsed.data.marca ?? existing.marca,
      modelo: parsed.data.modelo ?? existing.modelo,
      numero_serie: parsed.data.numero_serie ?? existing.numero_serie,
      categoria_equipo: (parsed.data.categoria_equipo ?? existing.categoria_equipo ?? 'Instrumentos de medición') as EquipmentCategory,
      area: parsed.data.area ?? existing.area,
      ubicacion: parsed.data.ubicacion ?? existing.ubicacion,
      responsable: parsed.data.responsable ?? existing.responsable,
      responsable_email: parsed.data.responsable_email ?? existing.responsable_email ?? '',
      fecha_ingreso: parsed.data.fecha_ingreso ?? existing.fecha_ingreso,
      estado_operativo: parsed.data.estado_operativo ?? existing.estado_operativo,
      observaciones: parsed.data.observaciones ?? existing.observaciones,
    };

    db.prepare(`
      UPDATE equipment
      SET nombre = ?, marca = ?, modelo = ?, numero_serie = ?, categoria_equipo = ?,
          area = ?, ubicacion = ?, responsable = ?, responsable_email = ?,
          fecha_ingreso = ?, estado_operativo = ?, observaciones = ?, actualizado_en = datetime('now')
      WHERE id = ?
    `).run(
      updated.nombre,
      updated.marca,
      updated.modelo,
      updated.numero_serie,
      updated.categoria_equipo,
      updated.area,
      updated.ubicacion,
      updated.responsable,
      updated.responsable_email,
      updated.fecha_ingreso,
      updated.estado_operativo,
      updated.observaciones,
      id
    );

    if (
      updated.categoria_equipo !== existing.categoria_equipo ||
      updated.area !== existing.area
    ) {
      generateEquipmentChecklistFromMatrix(db, id, updated.categoria_equipo, updated.area);
    }

    const statusChanged = existing.estado_operativo !== updated.estado_operativo;
    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: statusChanged ? 'Cambio de estado operativo' : 'Modificación de datos de equipo',
      entidad: 'Equipo',
      elemento_afectado: existing.codigo_interno,
      detalle: statusChanged
        ? `Estado operativo modificado de "${existing.estado_operativo}" a "${updated.estado_operativo}".`
        : `Ficha del equipo ${existing.codigo_interno} actualizada.`,
    });

    const row = db.prepare('SELECT * FROM equipment WHERE id = ?').get(id) as Equipment;
    res.json({
      ...row,
      formulario_identificacion_sugerido: suggestIdentificationForm(updated.categoria_equipo, updated.area),
    });
  });

  // ---------------- DOCUMENT MANAGEMENT (VERSIONED VAULT & MANUAL SIGNATURES) ----------------
  router.get('/documents', (req: Request, res: Response) => {
    const db = getDb();
    const equipoId = req.query.equipo_id ? Number(req.query.equipo_id) : undefined;
    const onlyActive = req.query.solo_vigentes === 'true';
    const clauses: string[] = [];
    const params: unknown[] = [];

    if (equipoId && Number.isInteger(equipoId)) {
      clauses.push('d.equipo_id = ?');
      params.push(equipoId);
    }
    if (onlyActive) {
      clauses.push('d.es_vigente = 1');
    }

    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    res.json(hydrateDocuments(db, where, params));
  });

  router.post(
    '/documents',
    upload.single('archivo'),
    (req: OperatorRequest, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Debe adjuntar un archivo (Word, Excel, PDF o imagen).' });
        return;
      }

      const ext = path.extname(req.file.originalname).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        res.status(400).json({
          error: `Formato no admitido (${ext}). Utilice Word (.docx/.doc), Excel (.xlsx/.xls), PDF o imágenes (.png/.jpg/.webp).`,
        });
        return;
      }

      const bodySchema = z.object({
        equipo_id: z.coerce.number().int().positive(),
        tipo_documental_id: z.coerce.number().int().positive(),
        tipo_antecedente: z
          .enum([
            'Mantención',
            'Calibración',
            'Verificación',
            'Certificado',
            'Registro periódico',
            'Otro antecedente',
          ])
          .optional()
          .default('Otro antecedente'),
        periodo_documento: z.string().trim().max(80).optional().nullable(),
        actividad_relacionada_id: z.coerce.number().int().positive().optional().nullable(),
        documento_relacionado_id: z.coerce.number().int().positive().optional().nullable(),
        titulo: z.string().trim().max(200).optional().default(''),
        fecha_emision: z.string().optional().nullable(),
        fecha_vencimiento: z.string().optional().nullable(),
        numero_certificado: z.string().trim().max(120).optional().nullable(),
        revision: z.string().trim().max(40).optional().default('Rev. 01'),
        responsable: z.string().trim().max(120).optional().default(''),
        observaciones_revision: z.string().trim().max(600).optional().default(''),
        grupo_documental_id: z.string().trim().max(100).optional(),
        estado_firma: z
          .enum(['Pendiente de firma', 'Firmado', 'Documento firmado incorporado'])
          .optional()
          .default('Pendiente de firma'),
        requiere_firma: z
          .union([z.boolean(), z.string()])
          .optional()
          .transform((v) => v === true || v === 'true' || v === '1'),
        es_programa_general: z
          .union([z.boolean(), z.string()])
          .optional()
          .transform((v) => v === true || v === 'true' || v === '1'),
      });

      const parsed = bodySchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Metadatos documentales inválidos.' });
        return;
      }

      const db = getDb();
      const equipo = db.prepare('SELECT * FROM equipment WHERE id = ?').get(parsed.data.equipo_id) as
        | (Equipment & { es_demo?: number })
        | undefined;
      if (!equipo) {
        res.status(404).json({ error: 'Equipo asociado no encontrado.' });
        return;
      }
      const docType = db
        .prepare('SELECT * FROM document_types WHERE id = ?')
        .get(parsed.data.tipo_documental_id) as DocumentType | undefined;
      if (!docType) {
        res.status(404).json({ error: 'Tipo documental no encontrado.' });
        return;
      }

      const actor = getActor(req);

      try {
        const stored = saveEquipmentDocumentFile(equipo.codigo_interno, req.file.originalname, req.file.buffer);
        const autoTitle =
          parsed.data.titulo && parsed.data.titulo.length >= 3
            ? parsed.data.titulo
            : `${docType.nombre} — ${equipo.codigo_interno}`;
        const autoResponsible = parsed.data.responsable || equipo.responsable || actor.auditUser;
        const actividadId = parsed.data.actividad_relacionada_id || null;
        const docRelId = parsed.data.documento_relacionado_id || null;
        const isSigned = parsed.data.estado_firma !== 'Pendiente de firma';

        const tx = db.transaction(() => {
          let grupoId = parsed.data.grupo_documental_id || '';
          let nextVersion = 1;

          if (grupoId) {
            const latest = db
              .prepare('SELECT MAX(version_numero) as maxv FROM documents WHERE grupo_documental_id = ? AND equipo_id = ?')
              .get(grupoId, equipo.id) as { maxv: number | null };
            if (latest.maxv && latest.maxv > 0) {
              nextVersion = latest.maxv + 1;
              db.prepare('UPDATE documents SET es_vigente = 0 WHERE grupo_documental_id = ? AND equipo_id = ?').run(
                grupoId,
                equipo.id
              );
            }
          } else {
            grupoId = `GRP-${equipo.codigo_interno}-${docType.codigo}-${Date.now()}`;
          }

          const info = db
            .prepare(`
              INSERT INTO documents (
                grupo_documental_id, equipo_id, tipo_documental_id, tipo_antecedente, periodo_documento,
                titulo, nombre_archivo_original, ruta_relativa, extension, tamano_bytes, sha256,
                fecha_emision, fecha_vencimiento, numero_certificado, revision, version_numero,
                es_vigente, responsable, estado_revision, observaciones_revision,
                origen, plantilla_codigo, actividad_relacionada_id, requiere_firma, estado_firma,
                firmado_por, fecha_firma, es_programa_general, es_demo, incorporado_por
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'Recibido', ?, 'Carga manual', NULL, ?, ?, ?, ?, ?, ?, ?, ?)
            `)
            .run(
              grupoId,
              equipo.id,
              parsed.data.tipo_documental_id,
              parsed.data.tipo_antecedente,
              parsed.data.periodo_documento || null,
              autoTitle,
              req.file!.originalname,
              stored.relativePath,
              stored.extension,
              stored.sizeBytes,
              stored.sha256,
              parsed.data.fecha_emision || new Date().toISOString().slice(0, 10),
              parsed.data.fecha_vencimiento || null,
              parsed.data.numero_certificado || null,
              parsed.data.revision || 'Rev. 01',
              nextVersion,
              autoResponsible,
              parsed.data.observaciones_revision || '',
              actividadId,
              parsed.data.requiere_firma || parsed.data.estado_firma === 'Pendiente de firma' ? 1 : 0,
              parsed.data.estado_firma,
              isSigned ? autoResponsible : null,
              isSigned ? new Date().toISOString() : null,
              parsed.data.es_programa_general ? 1 : 0,
              equipo.es_demo ? 1 : 0,
              actor.auditUser
            );

          const newDocId = Number(info.lastInsertRowid);

          if (actividadId) {
            db.prepare('UPDATE activities SET documento_evidencia_id = COALESCE(documento_evidencia_id, ?) WHERE id = ? AND equipo_id = ?').run(
              newDocId,
              actividadId,
              equipo.id
            );
            db.prepare(`
              INSERT INTO document_relations (documento_id, actividad_id, tipo_relacion, nota)
              VALUES (?, ?, ?, ?)
            `).run(newDocId, actividadId, parsed.data.tipo_antecedente, 'Vinculado al cargar documento.');

            recordAudit(db, {
              usuario: actor.auditUser,
              rol_usuario: actor.auditRole,
              operacion: 'Asociación de documento a actividad',
              entidad: 'Actividad',
              elemento_afectado: `${equipo.codigo_interno} · Actividad #${actividadId}`,
              detalle: `Documento "${autoTitle}" (${req.file!.originalname}) asociado como antecedente (${parsed.data.tipo_antecedente}).`,
            });
          }

          if (docRelId && docRelId !== newDocId) {
            db.prepare(`
              INSERT INTO document_relations (documento_id, documento_relacionado_id, tipo_relacion, nota)
              VALUES (?, ?, ?, ?)
            `).run(newDocId, docRelId, 'Antecedente vinculado', 'Relación documental registrada al cargar.');
          }

          db.prepare(`
            INSERT OR IGNORE INTO checklist_items (
              equipo_id, tipo_documental_id, aplicabilidad, estado_documental,
              regla_validada, referencia_documental, observacion
            ) VALUES (?, ?, 'Condicional', 'Recibido', 0, 'Incorporado en expediente', '')
          `).run(equipo.id, parsed.data.tipo_documental_id);

          db.prepare(`
            UPDATE checklist_items
            SET estado_documental = CASE WHEN estado_documental = 'Pendiente' THEN 'Recibido' ELSE estado_documental END,
                actualizado_en = datetime('now')
            WHERE equipo_id = ? AND tipo_documental_id = ?
          `).run(equipo.id, parsed.data.tipo_documental_id);

          recordAudit(db, {
            usuario: actor.auditUser,
            rol_usuario: actor.auditRole,
            operacion: nextVersion > 1 ? 'Nueva versión documental' : 'Incorporación de documento',
            entidad: 'Documento',
            elemento_afectado: `${equipo.codigo_interno} · ${req.file!.originalname} (v${nextVersion})`,
            detalle: `Tipo: ${docType.codigo} ${docType.nombre} (${parsed.data.tipo_antecedente}). Firma: ${parsed.data.estado_firma}. Ubicación: ${stored.relativePath}. SHA-256: ${stored.sha256.slice(0, 12)}….`,
          });

          return newDocId;
        });

        const docId = tx();
        const created = hydrateDocuments(db, 'WHERE d.id = ?', [docId])[0];
        res.status(201).json(created);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Error al almacenar documento.' });
      }
    }
  );

  router.patch('/documents/:id/review', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID documental inválido.' });
      return;
    }
    const schema = z.object({
      estado_revision: z.enum(['Pendiente', 'Recibido', 'En revisión', 'Validado', 'Rechazado']),
      observaciones_revision: z.string().trim().max(800).optional().default(''),
      firmar_documento: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Estado de revisión inválido.' });
      return;
    }

    const db = getDb();
    const doc = hydrateDocuments(db, 'WHERE d.id = ?', [id])[0];
    if (!doc) {
      res.status(404).json({ error: 'Documento no encontrado.' });
      return;
    }
    const actor = getActor(req);

    if (parsed.data.firmar_documento) {
      db.prepare(
        "UPDATE documents SET estado_revision = ?, observaciones_revision = ?, estado_firma = 'Firmado', firmado_por = ?, fecha_firma = ? WHERE id = ?"
      ).run(
        parsed.data.estado_revision,
        parsed.data.observaciones_revision,
        actor.auditUser,
        new Date().toISOString(),
        id
      );
    } else {
      db.prepare('UPDATE documents SET estado_revision = ?, observaciones_revision = ? WHERE id = ?').run(
        parsed.data.estado_revision,
        parsed.data.observaciones_revision,
        id
      );
    }

    if (doc.es_vigente) {
      const mappedChecklistStatus =
        parsed.data.estado_revision === 'Rechazado' ? 'Pendiente' : parsed.data.estado_revision;
      db.prepare(`
        UPDATE checklist_items
        SET estado_documental = ?, actualizado_en = datetime('now')
        WHERE equipo_id = ? AND tipo_documental_id = ? AND aplicabilidad != 'No aplica'
      `).run(mappedChecklistStatus, doc.equipo_id, doc.tipo_documental_id);
    }

    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: parsed.data.firmar_documento ? 'Registro manual de firma y revisión' : 'Validación documental',
      entidad: 'Documento',
      elemento_afectado: `${doc.equipo_codigo} · ${doc.titulo} (v${doc.version_numero})`,
      detalle: `Estado cambiado de "${doc.estado_revision}" a "${parsed.data.estado_revision}". ${parsed.data.observaciones_revision}`,
    });

    res.json(hydrateDocuments(db, 'WHERE d.id = ?', [id])[0]);
  });

  router.patch('/documents/:id/signature', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID documental inválido.' });
      return;
    }
    const schema = z.object({
      estado_firma: z.enum(['Pendiente de firma', 'Firmado', 'Documento firmado incorporado']),
      firmado_por: z.string().trim().max(120).optional().default(''),
      observaciones_revision: z.string().trim().max(800).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Estado de firma inválido.' });
      return;
    }

    const db = getDb();
    const doc = hydrateDocuments(db, 'WHERE d.id = ?', [id])[0];
    if (!doc) {
      res.status(404).json({ error: 'Documento no encontrado.' });
      return;
    }
    const actor = getActor(req);
    const signer = parsed.data.firmado_por.trim() || actor.auditUser;
    const isSigned = parsed.data.estado_firma !== 'Pendiente de firma';

    db.prepare(`
      UPDATE documents
      SET estado_firma = ?,
          firmado_por = ?,
          fecha_firma = ?,
          estado_revision = CASE WHEN ? = 1 AND estado_revision = 'Recibido' THEN 'Validado' ELSE estado_revision END,
          observaciones_revision = COALESCE(?, observaciones_revision)
      WHERE id = ?
    `).run(
      parsed.data.estado_firma,
      isSigned ? signer : null,
      isSigned ? new Date().toISOString() : null,
      isSigned ? 1 : 0,
      parsed.data.observaciones_revision ?? null,
      id
    );

    if (isSigned && doc.es_vigente) {
      db.prepare(`
        UPDATE checklist_items
        SET estado_documental = CASE WHEN estado_documental IN ('Pendiente', 'Recibido') THEN 'Validado' ELSE estado_documental END,
            actualizado_en = datetime('now')
        WHERE equipo_id = ? AND tipo_documental_id = ? AND aplicabilidad != 'No aplica'
      `).run(doc.equipo_id, doc.tipo_documental_id);
    }

    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Actualización manual de firma documental',
      entidad: 'Documento',
      elemento_afectado: `${doc.equipo_codigo} · ${doc.titulo}`,
      detalle: `Estado de firma manual actualizado a "${parsed.data.estado_firma}"${isSigned ? ` (${signer})` : ''}.`,
    });

    res.json(hydrateDocuments(db, 'WHERE d.id = ?', [id])[0]);
  });

  router.post('/documents/:id/relations', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID documental inválido.' });
      return;
    }
    const schema = z.object({
      actividad_id: z.number().int().positive().nullable().optional(),
      documento_relacionado_id: z.number().int().positive().nullable().optional(),
      tipo_relacion: z.string().trim().min(2).max(100).default('Antecedente asociado'),
      nota: z.string().trim().max(400).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success || (!parsed.data.actividad_id && !parsed.data.documento_relacionado_id)) {
      res.status(400).json({ error: 'Indique una actividad o un documento relacionado válido.' });
      return;
    }

    const db = getDb();
    const doc = hydrateDocuments(db, 'WHERE d.id = ?', [id])[0];
    if (!doc) {
      res.status(404).json({ error: 'Documento no encontrado.' });
      return;
    }

    db.prepare(`
      INSERT INTO document_relations (documento_id, actividad_id, documento_relacionado_id, tipo_relacion, nota)
      VALUES (?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.actividad_id || null,
      parsed.data.documento_relacionado_id || null,
      parsed.data.tipo_relacion,
      parsed.data.nota
    );

    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Vinculación de antecedente documental',
      entidad: 'Documento',
      elemento_afectado: `${doc.equipo_codigo} · ${doc.titulo}`,
      detalle: `Relación "${parsed.data.tipo_relacion}" registrada (${parsed.data.actividad_id ? `Actividad #${parsed.data.actividad_id}` : `Documento #${parsed.data.documento_relacionado_id}`}).`,
    });

    res.status(201).json(hydrateDocuments(db, 'WHERE d.id = ?', [id])[0]);
  });

  router.delete('/documents/:id/relations/:relId', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    const relId = Number(req.params.relId);
    if (!Number.isInteger(id) || !Number.isInteger(relId)) {
      res.status(400).json({ error: 'Parámetros inválidos.' });
      return;
    }
    const db = getDb();
    db.prepare('DELETE FROM document_relations WHERE id = ? AND documento_id = ?').run(relId, id);
    res.json(hydrateDocuments(db, 'WHERE d.id = ?', [id])[0]);
  });

  router.get('/documents/:id/download', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const db = getDb();
    const doc = db.prepare('SELECT * FROM documents WHERE id = ?').get(id) as
      | { ruta_relativa: string; nombre_archivo_original: string; extension: string }
      | undefined;
    if (!doc) {
      res.status(404).json({ error: 'Documento no encontrado.' });
      return;
    }

    try {
      const fullPath = resolveStoredFilePath(doc.ruta_relativa);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'El archivo físico no existe en el repositorio.' });
        return;
      }
      res.setHeader('Content-Type', getMimeFromExtension(doc.extension));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(doc.nombre_archivo_original)}"`
      );
      fs.createReadStream(fullPath).pipe(res);
    } catch {
      res.status(403).json({ error: 'Acceso denegado a la ruta solicitada.' });
    }
  });

  // ---------------- EPA000018 APPLICABILITY MATRIX & CHECKLIST ----------------
  router.get('/matrix', (_req: Request, res: Response) => {
    const db = getDb();
    res.json(hydrateApplicabilityRules(db));
  });

  router.patch('/matrix/:id', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID de regla inválido.' });
      return;
    }
    const schema = z.object({
      estado_validacion: z.enum([
        'Obligatorio',
        'Condicional',
        'Opcional',
        'No aplica',
        'Pendiente de validación',
      ]),
      regla_activa: z.boolean(),
      referencia_fuente: z.string().trim().max(300).optional().default(''),
      frecuencia_texto: z.string().trim().min(2).max(160),
      frecuencia_dias: z.number().int().positive().max(3650).nullable().optional(),
      condicion_aplicabilidad: z.string().trim().min(2).max(300).optional(),
      base_normativa: z.string().trim().min(2).max(180).optional(),
      observaciones: z.string().trim().max(500).optional(),
      sincronizar_equipos: z.boolean().optional().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Regla de matriz inválida.' });
      return;
    }

    const db = getDb();
    const existing = hydrateApplicabilityRules(db).find((r) => r.id === id);
    if (!existing) {
      res.status(404).json({ error: 'Regla de matriz no encontrada.' });
      return;
    }

    const isActive =
      parsed.data.estado_validacion !== 'Pendiente de validación' &&
      parsed.data.estado_validacion !== 'No aplica' &&
      parsed.data.regla_activa;
    if (isActive && parsed.data.referencia_fuente.length < 12) {
      res.status(400).json({ error: 'Registre la referencia exacta de la fuente controlada antes de activar esta regla.' });
      return;
    }

    db.prepare(`
      UPDATE applicability_rules
      SET estado_validacion = ?,
          regla_activa = ?,
          frecuencia_texto = ?,
          frecuencia_dias = ?,
          condicion_aplicabilidad = ?,
          base_normativa = ?,
          referencia_fuente = ?,
          observaciones = ?,
          actualizado_en = datetime('now')
      WHERE id = ?
    `).run(
      parsed.data.estado_validacion,
      isActive ? 1 : 0,
      parsed.data.frecuencia_texto,
      parsed.data.frecuencia_dias ?? null,
      parsed.data.condicion_aplicabilidad ?? existing.condicion_aplicabilidad,
      parsed.data.base_normativa ?? existing.base_normativa,
      parsed.data.referencia_fuente || existing.referencia_fuente,
      parsed.data.observaciones ?? existing.observaciones,
      id
    );

    if (parsed.data.sincronizar_equipos && isActive && existing.categoria_equipo !== 'Programa general') {
      const matchingEqs = db.prepare('SELECT id, categoria_equipo, area FROM equipment').all() as Array<{
        id: number;
        categoria_equipo: EquipmentCategory;
        area: string;
      }>;
      for (const eq of matchingEqs) {
        generateEquipmentChecklistFromMatrix(db, eq.id, eq.categoria_equipo, eq.area);
      }
    }

    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Actualización Matriz de Aplicabilidad EPA000018',
      entidad: 'Matriz EPA000018',
      elemento_afectado: `${existing.codigo_documento} (${existing.categoria_equipo})`,
      detalle: `Estado: ${parsed.data.estado_validacion}. Activa: ${isActive ? 'Sí' : 'No'}. Frecuencia: ${parsed.data.frecuencia_texto}. Fuente: ${parsed.data.referencia_fuente || existing.referencia_fuente || 'sin registrar'}.`,
    });

    res.json(hydrateApplicabilityRules(db).find((r) => r.id === id));
  });

  router.post('/matrix', (req: OperatorRequest, res: Response) => {
    const schema = z.object({
      codigo_documento: z.string().trim().min(2).max(40),
      nombre_documento: z.string().trim().min(3).max(200),
      categoria_equipo: z.enum([
        'Equipos de servicios generales',
        'Material volumétrico',
        'Instrumentos de medición',
        'Patrones físicos',
        'Todos',
        'Programa general',
      ]),
      area_aplicacion: z.string().trim().min(2).max(100).default('Todas'),
      condicion_aplicabilidad: z.string().trim().min(3).max(300),
      frecuencia_texto: z.string().trim().min(2).max(160).default('Pendiente de validación'),
      frecuencia_dias: z.number().int().positive().max(3650).nullable().optional(),
      base_normativa: z.string().trim().max(180).default('EPA000018 Rev. 26'),
      referencia_fuente: z.string().trim().max(300).optional().default(''),
      estado_validacion: z
        .enum(['Obligatorio', 'Condicional', 'Opcional', 'No aplica', 'Pendiente de validación'])
        .default('Pendiente de validación'),
      regla_activa: z.boolean().default(false),
      observaciones: z.string().trim().max(500).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Regla inválida.' });
      return;
    }
    if (
      parsed.data.regla_activa &&
      parsed.data.estado_validacion !== 'Pendiente de validación' &&
      parsed.data.referencia_fuente.length < 12
    ) {
      res.status(400).json({ error: 'Registre la referencia exacta de la fuente controlada antes de activar esta regla.' });
      return;
    }
    const db = getDb();
    try {
      const info = db
        .prepare(`
          INSERT INTO applicability_rules (
            codigo_documento, nombre_documento, categoria_equipo, area_aplicacion,
            condicion_aplicabilidad, frecuencia_texto, frecuencia_dias, base_normativa,
            plantilla_disponible, estado_validacion, regla_activa, referencia_fuente, observaciones
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
        `)
        .run(
          parsed.data.codigo_documento.toUpperCase(),
          parsed.data.nombre_documento,
          parsed.data.categoria_equipo,
          parsed.data.area_aplicacion,
          parsed.data.condicion_aplicabilidad,
          parsed.data.frecuencia_texto,
          parsed.data.frecuencia_dias ?? null,
          parsed.data.base_normativa,
          parsed.data.estado_validacion,
          parsed.data.regla_activa && parsed.data.estado_validacion !== 'Pendiente de validación' && parsed.data.referencia_fuente.length >= 12 ? 1 : 0,
          parsed.data.referencia_fuente,
          parsed.data.observaciones
        );

      const actor = getActor(req);
      recordAudit(db, {
        usuario: actor.auditUser,
        rol_usuario: actor.auditRole,
        operacion: 'Nueva regla en Matriz EPA000018',
        entidad: 'Matriz EPA000018',
        elemento_afectado: `${parsed.data.codigo_documento.toUpperCase()} · ${parsed.data.categoria_equipo}`,
        detalle: `Condición: ${parsed.data.condicion_aplicabilidad}. Validación: ${parsed.data.estado_validacion}. Fuente: ${parsed.data.referencia_fuente || 'sin registrar'}.`,
      });

      res.status(201).json(hydrateApplicabilityRules(db).find((r) => r.id === Number(info.lastInsertRowid)));
    } catch {
      res.status(409).json({ error: 'Ya existe una regla para ese código, categoría y área.' });
    }
  });

  router.get('/checklist', (req: Request, res: Response) => {
    const db = getDb();
    const equipoId = req.query.equipo_id ? Number(req.query.equipo_id) : undefined;
    res.json(hydrateChecklist(db, equipoId && Number.isInteger(equipoId) ? equipoId : undefined));
  });

  router.patch('/checklist/:id', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID de requisito inválido.' });
      return;
    }
    const parsed = checklistUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos de checklist inválidos.' });
      return;
    }

    const db = getDb();
    const current = hydrateChecklist(db).find((c) => c.id === id);
    if (!current) {
      res.status(404).json({ error: 'Registro de checklist no encontrado.' });
      return;
    }

    const finalEstado = parsed.data.aplicabilidad === 'No aplica' ? 'No aplica' : parsed.data.estado_documental;
    const finalRef = parsed.data.regla_validada
      ? parsed.data.referencia_documental || 'Validado según EPA000018'
      : 'Pendiente de validación documental';

    db.prepare(`
      UPDATE checklist_items
      SET aplicabilidad = ?, estado_documental = ?, regla_validada = ?,
          referencia_documental = ?, observacion = ?, actualizado_en = datetime('now')
      WHERE id = ?
    `).run(
      parsed.data.aplicabilidad,
      finalEstado,
      parsed.data.regla_validada ? 1 : 0,
      finalRef,
      parsed.data.observacion,
      id
    );

    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Actualización de checklist documental',
      entidad: 'Checklist',
      elemento_afectado: `${current.equipo_codigo} · ${current.tipo_documental_nombre}`,
      detalle: `Aplicabilidad: ${parsed.data.aplicabilidad}, Estado: ${finalEstado}, Regla validada: ${parsed.data.regla_validada ? 'Sí' : 'Pendiente'}.`,
    });

    res.json(hydrateChecklist(db).find((c) => c.id === id));
  });

  // ---------------- ACTIVITIES & SCHEDULING ----------------
  router.get('/activities', (req: Request, res: Response) => {
    const db = getDb();
    const equipoId = req.query.equipo_id ? Number(req.query.equipo_id) : undefined;
    if (equipoId && Number.isInteger(equipoId)) {
      res.json(hydrateActivities(db, 'WHERE a.equipo_id = ?', [equipoId]));
      return;
    }
    res.json(hydrateActivities(db));
  });

  router.post('/activities', (req: OperatorRequest, res: Response) => {
    const parsed = activityCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos de programación inválidos.' });
      return;
    }

    const db = getDb();
    const equipo = db.prepare('SELECT * FROM equipment WHERE id = ?').get(parsed.data.equipo_id) as Equipment | undefined;
    if (!equipo) {
      res.status(404).json({ error: 'Equipo no encontrado.' });
      return;
    }

    const freqValidated = parsed.data.frecuencia_validada && Boolean(parsed.data.frecuencia_dias);
    const freqDays = freqValidated ? parsed.data.frecuencia_dias! : null;
    const baseDoc = freqValidated
      ? parsed.data.base_documental_frecuencia || 'Procedimiento institucional validado'
      : 'Pendiente de validación documental';
    const reqAntecedents =
      parsed.data.antecedentes_requeridos && parsed.data.antecedentes_requeridos.length > 0
        ? parsed.data.antecedentes_requeridos
        : defaultAntecedentsForActivity(parsed.data.tipo);

    const info = db
      .prepare(`
        INSERT INTO activities (
          equipo_id, tipo, modalidad_programacion, periodo_objetivo, titulo, responsable,
          proveedor_o_ejecutor, fecha_programada, estado, frecuencia_validada, frecuencia_dias,
          base_documental_frecuencia, antecedentes_requeridos_json, observaciones
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Programada', ?, ?, ?, ?, ?)
      `)
      .run(
        equipo.id,
        parsed.data.tipo,
        parsed.data.modalidad_programacion,
        parsed.data.periodo_objetivo || null,
        parsed.data.titulo,
        parsed.data.responsable,
        parsed.data.proveedor_o_ejecutor,
        parsed.data.fecha_programada,
        freqValidated ? 1 : 0,
        freqDays,
        baseDoc,
        JSON.stringify(reqAntecedents),
        parsed.data.observaciones
      );

    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Actividad programada',
      entidad: 'Actividad',
      elemento_afectado: `${equipo.codigo_interno} · ${parsed.data.tipo}`,
      detalle: `"${parsed.data.titulo}" (${parsed.data.modalidad_programacion}) para ${parsed.data.fecha_programada}. Frecuencia validada: ${freqValidated ? `${freqDays} días (${baseDoc})` : 'No (pendiente de validación)'}.`,
    });

    const created = hydrateActivities(db, 'WHERE a.id = ?', [Number(info.lastInsertRowid)])[0];
    res.status(201).json(created);
  });

  router.patch('/activities/:id/complete', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID de actividad inválido.' });
      return;
    }
    const parsed = activityCompleteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos de ejecución inválidos.' });
      return;
    }

    const db = getDb();
    const activity = hydrateActivities(db, 'WHERE a.id = ?', [id])[0];
    if (!activity) {
      res.status(404).json({ error: 'Actividad no encontrada.' });
      return;
    }

    let nextScheduledId: number | null = null;
    const tx = db.transaction(() => {
      db.prepare(`
        UPDATE activities
        SET estado = 'Completada',
            fecha_ejecucion_real = ?,
            proveedor_o_ejecutor = COALESCE(NULLIF(?, ''), proveedor_o_ejecutor),
            numero_certificado_informe = ?,
            documento_evidencia_id = ?,
            observaciones = ?
        WHERE id = ?
      `).run(
        parsed.data.fecha_ejecucion_real,
        parsed.data.proveedor_o_ejecutor || '',
        parsed.data.numero_certificado_informe || null,
        parsed.data.documento_evidencia_id || null,
        parsed.data.observaciones || activity.observaciones,
        id
      );

      if (parsed.data.documento_evidencia_id) {
        db.prepare(`
          INSERT INTO document_relations (documento_id, actividad_id, tipo_relacion, nota)
          VALUES (?, ?, ?, ?)
        `).run(
          parsed.data.documento_evidencia_id,
          id,
          'Evidencia de ejecución',
          `Asociado al cerrar actividad del ${parsed.data.fecha_ejecucion_real}.`
        );
      }

      if (parsed.data.programar_siguiente_ciclo && activity.frecuencia_validada && activity.frecuencia_dias) {
        const d = new Date(`${parsed.data.fecha_ejecucion_real}T00:00:00Z`);
        d.setUTCDate(d.getUTCDate() + activity.frecuencia_dias);
        const nextDate = d.toISOString().slice(0, 10);

        const nextInfo = db
          .prepare(`
            INSERT INTO activities (
              equipo_id, tipo, modalidad_programacion, titulo, responsable, proveedor_o_ejecutor,
              fecha_programada, estado, frecuencia_validada, frecuencia_dias,
              base_documental_frecuencia, antecedentes_requeridos_json, observaciones
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Programada', 1, ?, ?, ?, ?)
          `)
          .run(
            activity.equipo_id,
            activity.tipo,
            activity.modalidad_programacion,
            activity.titulo,
            activity.responsable,
            parsed.data.proveedor_o_ejecutor || activity.proveedor_o_ejecutor,
            nextDate,
            activity.frecuencia_dias,
            activity.base_documental_frecuencia,
            JSON.stringify(activity.antecedentes_requeridos),
            `Ciclo programado con base documental validada (${activity.base_documental_frecuencia}) tras ejecución del ${parsed.data.fecha_ejecucion_real}.`
          );
        nextScheduledId = Number(nextInfo.lastInsertRowid);
      }

      const actor = getActor(req);
      recordAudit(db, {
        usuario: actor.auditUser,
        rol_usuario: actor.auditRole,
        operacion: 'Actividad realizada',
        entidad: 'Actividad',
        elemento_afectado: `${activity.equipo_codigo} · ${activity.titulo}`,
        detalle: `Fecha programada: ${activity.fecha_programada}. Fecha real: ${parsed.data.fecha_ejecucion_real}. Certificado/Informe: ${parsed.data.numero_certificado_informe || 'N/A'}.`,
      });
    });

    tx();
    res.json({
      completed: hydrateActivities(db, 'WHERE a.id = ?', [id])[0],
      nextScheduled: nextScheduledId ? hydrateActivities(db, 'WHERE a.id = ?', [nextScheduledId])[0] : null,
    });
  });

  // ---------------- WORD / EXCEL / PDF TEMPLATES & GENERATION ----------------
  router.get('/templates', (_req: Request, res: Response) => {
    const db = getDb();
    res.json(hydrateWordTemplates(db));
  });

  router.get('/templates/:id/download-master', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID de plantilla inválido.' });
      return;
    }
    const db = getDb();
    const tpl = db.prepare('SELECT * FROM word_templates WHERE id = ?').get(id) as
      | { nombre_archivo_maestro: string; formato: 'WORD' | 'EXCEL' | 'PDF' }
      | undefined;
    if (!tpl) {
      res.status(404).json({ error: 'Plantilla no encontrada.' });
      return;
    }
    try {
      const fullPath = resolveMasterTemplateFilePath(tpl.formato || 'WORD', tpl.nombre_archivo_maestro);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Archivo maestro no encontrado.' });
        return;
      }
      const ext = path.extname(tpl.nombre_archivo_maestro);
      res.setHeader('Content-Type', getMimeFromExtension(ext));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(tpl.nombre_archivo_maestro)}"`
      );
      fs.createReadStream(fullPath).pipe(res);
    } catch {
      res.status(403).json({ error: 'Ruta fuera de límites autorizados.' });
    }
  });

  router.post(
    '/templates/upload',
    upload.single('plantilla'),
    (req: OperatorRequest, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Adjunte la plantilla oficial (.docx, .xlsx o .pdf de referencia).' });
        return;
      }
      const schema = z.object({
        codigo_documental: z.string().trim().min(2).max(40),
        nombre: z.string().trim().min(3).max(160),
        revision_institucional: z.string().trim().min(1).max(40),
        fecha_revision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        tipo_documental_id: z.coerce.number().int().positive(),
        hoja_excel: z.string().trim().max(80).optional().nullable(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Metadatos de plantilla inválidos.' });
        return;
      }

      try {
        const saved = saveMasterTemplateFile(req.file.originalname, req.file.buffer);
        const autoMap: Record<string, string> = {
          codigo_interno: 'codigo_interno',
          nombre_equipo: 'nombre',
          categoria_equipo: 'categoria_equipo',
          marca_modelo: 'marca_modelo',
          numero_serie: 'numero_serie',
          area: 'area',
          ubicacion: 'ubicacion',
          responsable: 'responsable',
          fecha_ingreso: 'fecha_ingreso',
          estado_operativo: 'estado_operativo',
        };

        const campos: TemplateFieldDefinition[] = saved.placeholders.map((key) => {
          if (autoMap[key]) {
            return {
              clave: key,
              etiqueta: key.replace(/_/g, ' '),
              categoria: 'automatico',
              origen_equipo: autoMap[key],
              descripcion: 'Campo automático recuperado de la ficha maestra del equipo.',
            };
          }
          const isManual = key.includes('observacion') || key.includes('detalle') || key.includes('nota');
          return {
            clave: key,
            etiqueta: key.replace(/_/g, ' '),
            categoria: isManual ? 'manual' : 'variable',
            requerido: !isManual,
            descripcion: isManual
              ? 'Campo de ingreso manual de texto extendido.'
              : 'Campo variable solicitado al usuario al generar el documento.',
          };
        });

        campos.push({
          clave: 'bloque_institucional',
          etiqueta: `${parsed.data.codigo_documental} / ${parsed.data.revision_institucional} / ${parsed.data.fecha_revision}`,
          categoria: 'intacto',
          descripcion: 'Código documental, revisión y fecha institucionales inalterables.',
        });

        const protegidos = [
          saved.formato === 'EXCEL'
            ? `Libro Excel original (${saved.sheetNames.join(', ') || 'hojas protegidas'}), fórmulas, bordes, anchos y estilos intactos`
            : saved.formato === 'PDF'
              ? 'Archivo PDF oficial inalterable (solo lectura / descarga)'
              : saved.hasHeader
                ? 'Encabezado, pie de página y estilos originales del documento Word'
                : 'Estructura, tablas, márgenes y tipografía originales',
          'Bloque de firmas originales (nunca se insertan firmas PNG automáticamente)',
        ];

        const db = getDb();
        const info = db
          .prepare(`
            INSERT INTO word_templates (
              codigo_documental, nombre, formato, estado_validacion, hoja_excel,
              revision_institucional, fecha_revision, tipo_documental_id,
              nombre_archivo_maestro, sha256_maestro, campos_json,
              elementos_protegidos_json, limitaciones_json
            ) VALUES (?, ?, ?, 'Pendiente de validación', ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            parsed.data.codigo_documental.toUpperCase(),
            parsed.data.nombre,
            saved.formato,
            parsed.data.hoja_excel || saved.sheetNames[0] || null,
            parsed.data.revision_institucional,
            parsed.data.fecha_revision,
            parsed.data.tipo_documental_id,
            saved.fileName,
            saved.sha256,
            JSON.stringify(campos),
            JSON.stringify(protegidos),
            JSON.stringify(saved.warnings)
          );

        const actor = getActor(req);
        recordAudit(db, {
          usuario: actor.auditUser,
          rol_usuario: actor.auditRole,
          operacion: 'Registro de plantilla maestra',
          entidad: `Plantilla ${saved.formato}`,
          elemento_afectado: `${parsed.data.codigo_documental.toUpperCase()} (${parsed.data.revision_institucional})`,
          detalle: `Copia maestra protegida en 02_PLANTILLAS/${saved.formato}/ con SHA-256 ${saved.sha256.slice(0, 12)}…. Estado: Pendiente de validación.`,
        });

        const created = hydrateWordTemplates(db).find((t) => t.id === Number(info.lastInsertRowid));
        res.status(201).json(created);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Error al registrar la plantilla.' });
      }
    }
  );

  router.patch('/templates/:id/validate', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const schema = z.object({
      estado_validacion: z.enum(['Pendiente de validación', 'Validada']),
      referencia_validacion: z.string().trim().max(300).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Estado de validación inválido.' });
      return;
    }
    const db = getDb();
    const tpl = hydrateWordTemplates(db).find((t) => t.id === id);
    if (!tpl) {
      res.status(404).json({ error: 'Plantilla no encontrada.' });
      return;
    }
    if (parsed.data.estado_validacion === 'Validada' && parsed.data.referencia_validacion.length < 5) {
      res.status(400).json({ error: 'Indique la referencia del formato institucional cotejado antes de validar la plantilla.' });
      return;
    }
    db.prepare(`
      UPDATE word_templates
      SET estado_validacion = ?,
          referencia_validacion = CASE WHEN ? = '' THEN referencia_validacion ELSE ? END
      WHERE id = ?
    `).run(parsed.data.estado_validacion, parsed.data.referencia_validacion, parsed.data.referencia_validacion, id);
    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Validación de plantilla maestra',
      entidad: `Plantilla ${tpl.formato}`,
      elemento_afectado: `${tpl.codigo_documental} (${tpl.revision_institucional})`,
      detalle: `Estado de validación actualizado a "${parsed.data.estado_validacion}".${parsed.data.referencia_validacion ? ` Fuente cotejada: ${parsed.data.referencia_validacion}.` : ''}`,
    });
    res.json(hydrateWordTemplates(db).find((t) => t.id === id));
  });

  router.post('/templates/generate', (req: OperatorRequest, res: Response) => {
    const schema = z.object({
      template_id: z.number().int().positive(),
      equipo_id: z.number().int().positive(),
      titulo_documento: z.string().trim().min(3).max(200),
      numero_certificado: z.string().trim().max(120).optional().nullable(),
      fecha_emision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      fecha_vencimiento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().nullable().or(z.literal('')),
      campos_usuario: z.record(z.string(), z.string()),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Parámetros de generación inválidos.' });
      return;
    }

    const db = getDb();
    const tpl = hydrateWordTemplates(db).find((t) => t.id === parsed.data.template_id);
    if (!tpl) {
      res.status(404).json({ error: 'Plantilla institucional no encontrada.' });
      return;
    }
    if (tpl.estado_validacion !== 'Validada' || !tpl.referencia_validacion.trim()) {
      res.status(409).json({ error: 'La plantilla está pendiente de validación documental. Registre primero la fuente institucional cotejada.' });
      return;
    }
    const equipo = db.prepare('SELECT * FROM equipment WHERE id = ?').get(parsed.data.equipo_id) as Equipment | undefined;
    if (!equipo) {
      res.status(404).json({ error: 'Equipo no encontrado.' });
      return;
    }

    const autoValues: Record<string, string> = {
      codigo_interno: equipo.codigo_interno,
      nombre_equipo: equipo.nombre,
      categoria_equipo: equipo.categoria_equipo || 'Instrumentos de medición',
      marca_modelo: `${equipo.marca} ${equipo.modelo}`,
      numero_serie: equipo.numero_serie,
      area: equipo.area,
      ubicacion: equipo.ubicacion,
      responsable: equipo.responsable,
      fecha_ingreso: equipo.fecha_ingreso,
      estado_operativo: equipo.estado_operativo,
    };

    const allowedKeys = new Set(
      tpl.campos
        .filter((c) => c.categoria === 'automatico' || c.categoria === 'variable' || c.categoria === 'manual')
        .map((c) => c.clave)
    );

    const payload: Record<string, string> = {};
    for (const key of allowedKeys) {
      if (key in autoValues) {
        payload[key] = autoValues[key];
      } else {
        payload[key] = (parsed.data.campos_usuario[key] || '').trim();
      }
    }

    const actor = getActor(req);

    try {
      const generated = generateDocumentFromMasterTemplate({
        formato: tpl.formato,
        masterFileName: tpl.nombre_archivo_maestro,
        expectedSha256: tpl.sha256_maestro,
        data: payload,
      });

      const grupoId = `GRP-${equipo.codigo_interno}-${tpl.codigo_documental}`;
      const latest = db
        .prepare('SELECT MAX(version_numero) as maxv FROM documents WHERE grupo_documental_id = ? AND equipo_id = ?')
        .get(grupoId, equipo.id) as { maxv: number | null };
      const nextVersion = (latest.maxv || 0) + 1;

      const outputFileName = `${tpl.codigo_documental}_${equipo.codigo_interno}_v${nextVersion}${generated.extension}`;
      const saved = saveGeneratedDocumentCopy(equipo.codigo_interno, outputFileName, generated.buffer);

      const docId = db.transaction(() => {
        if (nextVersion > 1) {
          db.prepare('UPDATE documents SET es_vigente = 0 WHERE grupo_documental_id = ? AND equipo_id = ?').run(
            grupoId,
            equipo.id
          );
        }

        const info = db
          .prepare(`
            INSERT INTO documents (
              grupo_documental_id, equipo_id, tipo_documental_id, tipo_antecedente, titulo,
              nombre_archivo_original, ruta_relativa, extension, tamano_bytes, sha256,
              fecha_emision, fecha_vencimiento, numero_certificado, revision, version_numero,
              es_vigente, responsable, estado_revision, observaciones_revision,
              origen, plantilla_codigo, requiere_firma, estado_firma, es_demo, incorporado_por
            ) VALUES (?, ?, ?, 'Otro antecedente', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'En revisión', ?, 'Generado desde plantilla', ?, 1, 'Pendiente de firma', ?, ?)
          `)
          .run(
            grupoId,
            equipo.id,
            tpl.tipo_documental_id,
            parsed.data.titulo_documento,
            outputFileName,
            saved.relativePathEquipos,
            saved.extension,
            saved.sizeBytes,
            saved.sha256,
            parsed.data.fecha_emision,
            parsed.data.fecha_vencimiento || null,
            parsed.data.numero_certificado || null,
            tpl.revision_institucional,
            nextVersion,
            equipo.responsable,
            `Generado preservando el formato maestro ${tpl.codigo_documental} (${tpl.formato} · ${tpl.estado_validacion}). Copiado también en ${saved.relativePathGenerados}.`,
            tpl.codigo_documental,
            equipo.es_demo ? 1 : 0,
            actor.auditUser
          );

        db.prepare(`
          INSERT OR IGNORE INTO checklist_items (
            equipo_id, tipo_documental_id, aplicabilidad, estado_documental,
            regla_validada, referencia_documental, observacion
          ) VALUES (?, ?, 'Condicional', 'En revisión', 1, ?, '')
        `).run(equipo.id, tpl.tipo_documental_id, `${tpl.codigo_documental} (${tpl.revision_institucional})`);

        db.prepare(`
          UPDATE checklist_items
          SET estado_documental = CASE WHEN estado_documental IN ('Pendiente', 'Recibido') THEN 'En revisión' ELSE estado_documental END,
              actualizado_en = datetime('now')
          WHERE equipo_id = ? AND tipo_documental_id = ? AND aplicabilidad != 'No aplica'
        `).run(equipo.id, tpl.tipo_documental_id);

        recordAudit(db, {
          usuario: actor.auditUser,
          rol_usuario: actor.auditRole,
          operacion: `Generación de formulario ${tpl.formato}`,
          entidad: 'Documento',
          elemento_afectado: `${equipo.codigo_interno} · ${outputFileName}`,
          detalle: `Plantilla maestra ${tpl.codigo_documental} (${tpl.estado_validacion}) verificada por SHA-256 sin alterar diseño. Guardado en ${saved.relativePathEquipos} y ${saved.relativePathGenerados}.`,
        });

        return Number(info.lastInsertRowid);
      })();

      const document = hydrateDocuments(db, 'WHERE d.id = ?', [docId])[0];
      res.status(201).json({
        document,
        warnings: generated.warnings,
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Error al generar el documento.' });
    }
  });

  // ---------------- GENERAL LABORATORY PROGRAMS (04_PROGRAMAS) ----------------
  router.get('/programs', (_req: Request, res: Response) => {
    const db = getDb();
    res.json(hydratePrograms(db));
  });

  router.post(
    '/programs',
    upload.single('archivo'),
    (req: OperatorRequest, res: Response) => {
      if (!req.file) {
        res.status(400).json({ error: 'Adjunte el archivo del programa general (.xlsx, .docx o .pdf).' });
        return;
      }
      const schema = z.object({
        codigo_documento: z.string().trim().min(2).max(40),
        nombre: z.string().trim().min(3).max(200),
        anio: z.coerce.number().int().min(2000).max(2100),
        periodo: z.string().trim().min(2).max(60).default('Anual (Emisión hasta marzo)'),
        fecha_emision: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        estado_firma: z
          .enum(['Pendiente de firma', 'Firmado', 'Documento firmado incorporado'])
          .default('Pendiente de firma'),
        observaciones: z.string().trim().max(500).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos de programa inválidos.' });
        return;
      }
      try {
        const saved = saveProgramFile(
          parsed.data.codigo_documento.toUpperCase(),
          parsed.data.anio,
          req.file.originalname,
          req.file.buffer
        );
        const db = getDb();
        const actor = getActor(req);
        const info = db
          .prepare(`
            INSERT INTO laboratory_programs (
              codigo_documento, nombre, anio, periodo, nombre_archivo_original,
              ruta_relativa, extension, tamano_bytes, sha256, fecha_emision,
              estado_firma, observaciones, incorporado_por
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            parsed.data.codigo_documento.toUpperCase(),
            parsed.data.nombre,
            parsed.data.anio,
            parsed.data.periodo,
            req.file.originalname,
            saved.relativePath,
            saved.extension,
            saved.sizeBytes,
            saved.sha256,
            parsed.data.fecha_emision,
            parsed.data.estado_firma,
            parsed.data.observaciones,
            actor.auditUser
          );

        recordAudit(db, {
          usuario: actor.auditUser,
          rol_usuario: actor.auditRole,
          operacion: 'Incorporación de programa general',
          entidad: 'Programa 04_PROGRAMAS',
          elemento_afectado: `${parsed.data.codigo_documento.toUpperCase()} (${parsed.data.anio})`,
          detalle: `Archivo "${req.file.originalname}" almacenado en ${saved.relativePath}. Estado firma: ${parsed.data.estado_firma}.`,
        });

        res.status(201).json(
          hydratePrograms(db).find((p) => p.id === Number(info.lastInsertRowid))
        );
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Error al guardar programa.' });
      }
    }
  );

  router.patch('/programs/:id/signature', (req: OperatorRequest, res: Response) => {
    const id = Number(req.params.id);
    const schema = z.object({
      estado_firma: z.enum(['Pendiente de firma', 'Firmado', 'Documento firmado incorporado']),
    });
    const parsed = schema.safeParse(req.body);
    if (!Number.isInteger(id) || !parsed.success) {
      res.status(400).json({ error: 'Solicitud inválida.' });
      return;
    }
    const db = getDb();
    const prog = hydratePrograms(db).find((p) => p.id === id);
    if (!prog) {
      res.status(404).json({ error: 'Programa no encontrado.' });
      return;
    }
    db.prepare('UPDATE laboratory_programs SET estado_firma = ? WHERE id = ?').run(
      parsed.data.estado_firma,
      id
    );
    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Actualización de firma de programa general',
      entidad: 'Programa 04_PROGRAMAS',
      elemento_afectado: `${prog.codigo_documento} (${prog.anio})`,
      detalle: `Estado de firma manual actualizado a "${parsed.data.estado_firma}".`,
    });
    res.json(hydratePrograms(db).find((p) => p.id === id));
  });

  router.get('/programs/:id/download', (req: Request, res: Response) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: 'ID inválido.' });
      return;
    }
    const db = getDb();
    const prog = hydratePrograms(db).find((p) => p.id === id);
    if (!prog) {
      res.status(404).json({ error: 'Programa no encontrado.' });
      return;
    }
    try {
      const fullPath = resolveStoredFilePath(prog.ruta_relativa);
      if (!fs.existsSync(fullPath)) {
        res.status(404).json({ error: 'Archivo físico no encontrado.' });
        return;
      }
      res.setHeader('Content-Type', getMimeFromExtension(prog.extension));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodeURIComponent(prog.nombre_archivo_original)}"`
      );
      fs.createReadStream(fullPath).pipe(res);
    } catch {
      res.status(403).json({ error: 'Acceso denegado.' });
    }
  });

  // ---------------- REPOSITORY, FOLDERS & BACKUPS ----------------
  router.get('/repository', (req: OperatorRequest, res: Response) => {
    const db = getDb();
    const actor = getActor(req);
    const totalEquipos = (db.prepare('SELECT COUNT(*) as c FROM equipment WHERE es_demo = 0').get() as { c: number }).c;
    const totalDocumentos = (db.prepare('SELECT COUNT(*) as c FROM documents WHERE es_demo = 0').get() as { c: number }).c;
    const totalProgramas = (db.prepare('SELECT COUNT(*) as c FROM laboratory_programs').get() as { c: number }).c;

    let ultimoRespaldo: string | null = null;
    if (fs.existsSync(STORAGE_PATHS.respaldosDir)) {
      const files = fs
        .readdirSync(STORAGE_PATHS.respaldosDir)
        .filter((f) => f.startsWith('SIGED_Respaldo_') || f.startsWith('SIGED_Paquete_'))
        .sort()
        .reverse();
      ultimoRespaldo = files[0] || null;
    }

    res.json({
      ruta_raiz: STORAGE_PATHS.root,
      ruta_base_datos: STORAGE_PATHS.dbDir,
      origen_configuracion: STORAGE_PATHS.configSource,
      alerta_almacenamiento: STORAGE_PATHS.storageWarning,
      operador_windows: actor.uiLabel,
      usuario_proceso_anfitrion: actor.hostProcessUser,
      origen_cliente: actor.originDescription,
      es_anfitrion_local: actor.isLocalHost,
      modo_concurrencia: 'Servicio único en equipo anfitrión (SQLite en disco local; clientes vía Chrome LAN)',
      nota_red_windows:
        'Arquitectura recomendada: ejecute Iniciar-SIGED.bat en un único equipo anfitrión con siged.sqlite alojado siempre en su disco local. Los demás computadores acceden mediante Google Chrome (Abrir-SIGED.html) sin abrir nunca siged.sqlite directamente por SMB/UNC. Si necesita alojar solo los documentos (01_EQUIPOS..04_PROGRAMAS) en carpeta compartida, configúrelo manteniendo SIGED_DB_DIR en disco local del anfitrión.',
      carpetas: [
        { codigo: '01_EQUIPOS', nombre: 'Expedientes individuales por equipo', ruta: STORAGE_PATHS.equiposDir, descripcion: 'Archivos históricos, certificados, fichas y evidencias organizados por código único.' },
        { codigo: '02_PLANTILLAS', nombre: 'Plantillas maestras (EXCEL / WORD / PDF)', ruta: STORAGE_PATHS.plantillasDir, descripcion: 'Copias maestras protegidas por SHA-256 en subcarpetas EXCEL/, WORD/ y PDF/.' },
        { codigo: '03_DOCUMENTOS_GENERADOS', nombre: 'Copias generadas por equipo', ruta: STORAGE_PATHS.generadosDir, descripcion: 'Formularios Word y Excel generados desde plantilla sin alterar los maestros.' },
        { codigo: '04_PROGRAMAS', nombre: 'Programas generales del laboratorio', ruta: STORAGE_PATHS.programasDir, descripcion: 'Programas anuales E000004, E000032, E000018, E000044, C000123 y controles generales.' },
        { codigo: '05_BASE_DATOS', nombre: 'Base de datos operativa SQLite (siempre local en anfitrión)', ruta: STORAGE_PATHS.dbDir, descripcion: 'Archivo siged.sqlite administrado exclusivamente por el servidor único del anfitrión.' },
        { codigo: '06_HISTORIAL', nombre: 'Exportaciones históricas y trazabilidad', ruta: STORAGE_PATHS.historialDir, descripcion: 'Respaldos y exportaciones de historial de auditoría.' },
        { codigo: '07_RESPALDOS', nombre: 'Instantáneas y copias de seguridad', ruta: STORAGE_PATHS.respaldosDir, descripcion: 'Respaldos consistentes vía SQLite Online Backup API + carpetas documentales.' },
      ],
      total_equipos: totalEquipos,
      total_documentos: totalDocumentos,
      total_programas: totalProgramas,
      ultimo_respaldo: ultimoRespaldo,
    });
  });

  router.patch('/repository', (req: OperatorRequest, res: Response) => {
    const schema = z.object({
      ruta_repositorio: z.string().trim().min(3, 'Ingrese una ruta válida de carpeta local o compartida.'),
      ruta_base_datos: z.string().trim().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Ruta inválida.' });
      return;
    }
    try {
      const result = saveConfiguredRepositoryRoot(parsed.data.ruta_repositorio, parsed.data.ruta_base_datos);
      const db = getDb();
      const actor = getActor(req);
      recordAudit(db, {
        usuario: actor.auditUser,
        rol_usuario: actor.auditRole,
        operacion: 'Configuración de ruta de repositorio',
        entidad: 'Repositorio',
        elemento_afectado: result.ruta_raiz,
        detalle: `Documentos: ${result.ruta_raiz}. SQLite local: ${result.ruta_base_datos}. ${
          result.requiere_reinicio
            ? 'Guardado en siged-repo-config.json (requiere reiniciar el servidor).'
            : 'Confirmado.'
        }`,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'No se pudo configurar la ruta.' });
    }
  });

  router.post('/repository/backup', async (req: OperatorRequest, res: Response) => {
    const db = getDb();
    const actor = getActor(req);
    const snapshot = buildSnapshotPayload(db, actor.auditUser);
    const jsonText = JSON.stringify(snapshot, null, 2);
    const written = await writeRepositoryBackupFiles(db, jsonText, { includeDocuments: true });

    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Respaldo completo en 07_RESPALDOS',
      entidad: 'Respaldo',
      elemento_afectado: written.paqueteDirName || written.jsonFileName,
      detalle: `Respaldo consistente vía SQLite Backup API (${written.sqliteFileName}, ${written.jsonFileName} y ${written.totalArchivosDocumentales} archivo(s) documentales).`,
    });

    res.json(written);
  });

  // ---------------- AUDIT LOG (IMMUTABLE) ----------------
  router.get('/audit', (req: Request, res: Response) => {
    const db = getDb();
    const limit = Math.min(Number(req.query.limit) || 250, 1000);
    res.json(hydrateAuditLog(db, limit));
  });

  // ---------------- CATALOGS, SETTINGS, DEMO & BACKUP DOWNLOAD ----------------
  router.post('/admin/document-types', (req: OperatorRequest, res: Response) => {
    const schema = z.object({
      codigo: z.string().trim().min(2).max(20).regex(/^[A-Z0-9-]+$/i),
      nombre: z.string().trim().min(3).max(160),
      descripcion: z.string().trim().max(300).optional().default(''),
      requiere_vencimiento: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Tipo documental inválido.' });
      return;
    }

    const db = getDb();
    const codigo = parsed.data.codigo.toUpperCase();
    try {
      const info = db
        .prepare('INSERT INTO document_types (codigo, nombre, descripcion, requiere_vencimiento) VALUES (?, ?, ?, ?)')
        .run(codigo, parsed.data.nombre, parsed.data.descripcion, parsed.data.requiere_vencimiento ? 1 : 0);

      const actor = getActor(req);
      recordAudit(db, {
        usuario: actor.auditUser,
        rol_usuario: actor.auditRole,
        operacion: 'Alta de tipo documental',
        entidad: 'Catálogo',
        elemento_afectado: `${codigo} · ${parsed.data.nombre}`,
        detalle: 'Nuevo tipo documental incorporado al catálogo sin reconstrucción del sistema.',
      });

      res.status(201).json({
        id: Number(info.lastInsertRowid),
        codigo,
        nombre: parsed.data.nombre,
        descripcion: parsed.data.descripcion,
        requiere_vencimiento: parsed.data.requiere_vencimiento,
        activo: true,
      });
    } catch {
      res.status(409).json({ error: 'Ya existe un tipo documental con ese código o nombre.' });
    }
  });

  router.post('/admin/areas', (req: OperatorRequest, res: Response) => {
    const schema = z.object({
      nombre: z.string().trim().min(3).max(100),
      responsable_area: z.string().trim().max(120).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Datos de área inválidos.' });
      return;
    }
    const db = getDb();
    try {
      const info = db
        .prepare('INSERT INTO areas (nombre, responsable_area) VALUES (?, ?)')
        .run(parsed.data.nombre, parsed.data.responsable_area);
      const actor = getActor(req);
      recordAudit(db, {
        usuario: actor.auditUser,
        rol_usuario: actor.auditRole,
        operacion: 'Alta de área operativa',
        entidad: 'Catálogo',
        elemento_afectado: parsed.data.nombre,
        detalle: `Responsable: ${parsed.data.responsable_area || 'Sin asignar'}.`,
      });
      res.status(201).json({ id: Number(info.lastInsertRowid), ...parsed.data, activo: 1 });
    } catch {
      res.status(409).json({ error: 'El área ya existe en el catálogo.' });
    }
  });

  router.patch('/admin/settings', (req: OperatorRequest, res: Response) => {
    const schema = z.object({
      nombre_organizacion: z.string().trim().min(3).max(180).optional(),
      laboratorio_unidad: z.string().trim().min(2).max(180).optional(),
      umbrales_alerta_dias: z.array(z.number().int().min(1).max(365)).min(1).max(6).optional(),
      integracion_outlook_estado: z.string().trim().max(300).optional(),
      supervision_habilitada: z.boolean().optional(),
      supervision_hora_diaria: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      supervision_destinatarios_respaldo: z.string().trim().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Configuración inválida.' });
      return;
    }

    const db = getDb();
    const upsert = db.prepare('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)');
    if (parsed.data.nombre_organizacion) upsert.run('nombre_organizacion', parsed.data.nombre_organizacion);
    if (parsed.data.laboratorio_unidad) upsert.run('laboratorio_unidad', parsed.data.laboratorio_unidad);
    if (parsed.data.umbrales_alerta_dias) {
      const sorted = Array.from(new Set(parsed.data.umbrales_alerta_dias)).sort((a, b) => b - a);
      upsert.run('umbrales_alerta_dias', JSON.stringify(sorted));
    }
    if (parsed.data.integracion_outlook_estado !== undefined) {
      upsert.run('integracion_outlook_estado', parsed.data.integracion_outlook_estado);
    }
    if (parsed.data.supervision_habilitada !== undefined) {
      upsert.run('supervision_habilitada', parsed.data.supervision_habilitada ? 'true' : 'false');
    }
    if (parsed.data.supervision_hora_diaria) {
      upsert.run('supervision_hora_diaria', parsed.data.supervision_hora_diaria);
    }
    if (parsed.data.supervision_destinatarios_respaldo !== undefined) {
      upsert.run(
        'supervision_destinatarios_respaldo',
        parsed.data.supervision_destinatarios_respaldo || 'calidad@anam.local'
      );
    }

    const actor = getActor(req);
    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Actualización de parámetros del sistema',
      entidad: 'Configuración',
      elemento_afectado: 'Parámetros globales SIGED',
      detalle: 'Configuración institucional y/o umbrales de alerta actualizados.',
    });

    res.json(getSettings(db));
  });

  // ---------------- SUPERVISION OVERVIEW (LOCAL ALERTS + OPTIONAL FUTURE EMAIL) ----------------
  router.get('/admin/supervision', (_req: Request, res: Response) => {
    const db = getDb();
    res.json(getSupervisionOverview(db));
  });

  router.post('/admin/supervision/run', async (req: OperatorRequest, res: Response) => {
    const force = Boolean((req.body as { force?: boolean } | undefined)?.force);
    const db = getDb();
    const actor = getActor(req);
    try {
      const result = await runDailySupervisionCycle(db, {
        triggeredBy: actor.auditUser,
        force,
      });
      res.json({
        result,
        overview: getSupervisionOverview(db),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Error al ejecutar revisión de supervisión.' });
    }
  });

  // ---------------- DEMO DATA ISOLATION ----------------
  router.post('/admin/demo/load', (req: OperatorRequest, res: Response) => {
    const db = getDb();
    const actor = getActor(req);
    const out = loadDemoData(db, actor.auditUser, actor.auditRole);
    res.json(out);
  });

  router.post('/admin/demo/clear', (req: OperatorRequest, res: Response) => {
    const db = getDb();
    const actor = getActor(req);
    const out = clearDemoData(db, actor.auditUser, actor.auditRole);
    res.json(out);
  });

  router.get('/admin/backup', (req: OperatorRequest, res: Response) => {
    const db = getDb();
    const actor = getActor(req);
    const snapshot = buildSnapshotPayload(db, actor.auditUser);

    recordAudit(db, {
      usuario: actor.auditUser,
      rol_usuario: actor.auditRole,
      operacion: 'Descarga de respaldo estructurado',
      entidad: 'Respaldo',
      elemento_afectado: 'Snapshot SQLite / Metadatos SIGED',
      detalle: `Respaldo descargado con ${snapshot.equipment.length} equipos y ${snapshot.documents.length} documentos.`,
    });

    const filename = `SIGED_Respaldo_${new Date().toISOString().slice(0, 10)}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(snapshot, null, 2));
  });

  return router;
}

function buildSnapshotPayload(db: ReturnType<typeof getDb>, actor: string) {
  return {
    generado_en: new Date().toISOString(),
    generado_por: actor,
    version_sistema: getSettings(db).version_sistema,
    settings: getSettings(db),
    areas: db.prepare('SELECT * FROM areas').all(),
    document_types: db.prepare('SELECT * FROM document_types').all(),
    applicability_rules: db.prepare('SELECT * FROM applicability_rules').all(),
    equipment: db.prepare('SELECT * FROM equipment').all(),
    documents: db.prepare('SELECT * FROM documents').all(),
    document_relations: db.prepare('SELECT * FROM document_relations').all(),
    checklist_items: db.prepare('SELECT * FROM checklist_items').all(),
    activities: db.prepare('SELECT * FROM activities').all(),
    laboratory_programs: db.prepare('SELECT * FROM laboratory_programs').all(),
    word_templates: db.prepare('SELECT * FROM word_templates').all(),
    notification_logs: db.prepare('SELECT * FROM notification_logs ORDER BY id DESC').all(),
    audit_log: db.prepare('SELECT * FROM audit_log ORDER BY id DESC').all(),
  };
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function startServer(): Promise<void> {
  const db = getDb();
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST?.trim() || '0.0.0.0';

  const instanceLockFile = path.join(STORAGE_PATHS.dbDir, 'siged.server.lock');
  if (fs.existsSync(instanceLockFile)) {
    try {
      const existing = JSON.parse(fs.readFileSync(instanceLockFile, 'utf-8')) as {
        pid?: number;
        hostname?: string;
      };
      if (
        existing.pid &&
        existing.pid !== process.pid &&
        existing.hostname === os.hostname() &&
        isPidAlive(existing.pid)
      ) {
        throw new Error(
          `Ya existe una instancia activa del servidor SIGED en este equipo (PID ${existing.pid}). Deténgala primero con Detener-SIGED.bat.`
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('Ya existe una instancia activa')) {
        throw err;
      }
    }
  }
  fs.writeFileSync(
    instanceLockFile,
    JSON.stringify({ pid: process.pid, hostname: os.hostname(), startedAt: SERVER_STARTED_AT }, null, 2),
    'utf-8'
  );

  const shutdownToken = crypto.randomBytes(24).toString('hex');
  const shutdownTokenFile =
    process.env.SIGED_SHUTDOWN_TOKEN_FILE?.trim() ||
    path.join(STORAGE_PATHS.dbDir, 'siged.shutdown.token');
  fs.mkdirSync(path.dirname(shutdownTokenFile), { recursive: true });
  fs.writeFileSync(shutdownTokenFile, shutdownToken, { encoding: 'utf-8', mode: 0o600 });

  const cleanupRuntimeFiles = () => {
    try {
      if (fs.existsSync(shutdownTokenFile)) fs.unlinkSync(shutdownTokenFile);
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(instanceLockFile)) fs.unlinkSync(instanceLockFile);
    } catch {
      // ignore
    }
  };

  const app = express();
  app.set('trust proxy', false);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '5mb' }));

  let httpServer: http.Server | null = null;
  let shuttingDown = false;
  let supervisionInterval: NodeJS.Timeout | null = null;

  const gracefulShutdown = (reason: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[SIGED] Cierre limpio iniciado (${reason})...`);
    if (supervisionInterval) {
      clearInterval(supervisionInterval);
      supervisionInterval = null;
    }
    const forceTimer = setTimeout(() => {
      closeDb();
      cleanupRuntimeFiles();
      process.exit(0);
    }, 3000);

    if (httpServer) {
      httpServer.close(() => {
        clearTimeout(forceTimer);
        closeDb();
        cleanupRuntimeFiles();
        console.log('[SIGED] Servidor y base de datos SQLite cerrados correctamente.');
        process.exit(0);
      });
    } else {
      clearTimeout(forceTimer);
      closeDb();
      cleanupRuntimeFiles();
      process.exit(0);
    }
  };

  app.use(
    '/api',
    createApiRouter({
      port: PORT,
      shutdownToken,
      onShutdownRequest: () => gracefulShutdown('solicitud local Detener-SIGED'),
    })
  );

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const message = err instanceof Error ? err.message : 'Error interno del servidor.';
      res.status(400).json({ error: message });
      return;
    }
    next(err);
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const fallbackDist = fs.existsSync(distDir) ? distDir : path.resolve(__dirname, '..', 'dist');
    app.use(express.static(fallbackDist));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(fallbackDist, 'index.html'));
    });
  }

  httpServer = app.listen(PORT, HOST, () => {
    const lan = getLanNetworkInfo(PORT);
    console.log(
      `[SIGED] Servidor operativo en http://${HOST}:${PORT} (documentos: ${STORAGE_PATHS.root} | SQLite local: ${STORAGE_PATHS.dbDir})`
    );
    console.log(`[SIGED] URLs de acceso: ${lan.urls.join(' | ')}`);

    // Update portable Abrir-SIGED.html launcher if present or configured
    const htmlTarget =
      process.env.SIGED_LAUNCHER_HTML?.trim() ||
      (fs.existsSync(path.resolve(__dirname, '..', 'Abrir-SIGED.html'))
        ? path.resolve(__dirname, '..', 'Abrir-SIGED.html')
        : '');
    if (htmlTarget) {
      try {
        const version = getSettings(db).version_sistema;
        const html = buildNetworkLauncherHtml({
          version,
          port: PORT,
          hostname: lan.hostname,
          ipv4: lan.ipv4,
          repositorio: STORAGE_PATHS.root,
          baseDatos: STORAGE_PATHS.dbDir,
        });
        fs.writeFileSync(htmlTarget, html, 'utf-8');
      } catch {
        // No bloquear el arranque si la carpeta es de solo lectura para ese archivo
      }
    }
  });

  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

  // Optional scheduled supervision check (disabled by default: supervision_habilitada = false)
  supervisionInterval = setInterval(async () => {
    try {
      const currentDb = getDb();
      const settings = getSettings(currentDb);
      if (!settings.supervision_habilitada) return;
      const now = new Date();
      const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      if (hhmm < settings.supervision_hora_diaria) return;
      const today = now.toISOString().slice(0, 10);
      const alreadyRanToday = currentDb
        .prepare('SELECT id FROM notification_logs WHERE fecha_corte = ? LIMIT 1')
        .get(today);
      if (!alreadyRanToday) {
        await runDailySupervisionCycle(currentDb, {
          triggeredBy: 'Servicio Automático Diario (Servidor)',
          todayIso: today,
        });
      }
    } catch (err) {
      console.error('[SIGED] Error en ciclo automático de supervisión:', err);
    }
  }, 1000 * 60 * 30);
}

startServer().catch((err) => {
  console.error('[SIGED] Error crítico al iniciar el servidor:', err);
  closeDb();
  process.exit(1);
});
