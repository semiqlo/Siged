import crypto from 'crypto';
import nodemailer from 'nodemailer';
import type Database from 'better-sqlite3';
import type {
  NotificationLogEntry,
  SupervisionDigestGroup,
  SupervisionFinding,
  SupervisionOverview,
} from '../src/shared/types.js';
import { computeActivityAlert, getSettings, recordAudit } from './database.js';

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function resolveAlertWindow(daysRemaining: number, thresholds: number[]): string | null {
  if (daysRemaining < 0) return 'Vencido';
  const asc = [...thresholds].sort((a, b) => a - b);
  const maxThreshold = asc[asc.length - 1] ?? 30;
  if (daysRemaining > maxThreshold) return null;
  for (const t of asc) {
    if (daysRemaining <= t) {
      return t === 1 ? '1 día antes' : `${t} días antes`;
    }
  }
  return `${maxThreshold} días antes`;
}

function buildRecipientResolver(db: Database.Database, fallbackEmail: string) {
  const users = db
    .prepare('SELECT nombre, email, rol, area FROM users WHERE activo = 1')
    .all() as Array<{ nombre: string; email: string; rol: string; area: string }>;

  return (responsableNombre: string, explicitEmail: string | undefined, area: string): string => {
    if (explicitEmail && explicitEmail.includes('@')) {
      return explicitEmail.trim().toLowerCase();
    }
    const cleanName = responsableNombre.trim().toLowerCase();
    const byName = users.find((u) => u.nombre.trim().toLowerCase() === cleanName);
    if (byName) return byName.email.toLowerCase();

    const coord = users.find((u) => u.rol === 'Coordinador de área' && u.area === area);
    if (coord) return coord.email.toLowerCase();

    return fallbackEmail.trim().toLowerCase() || 'admin@laboratorio.local';
  };
}

/**
 * Evaluates REAL (es_demo = 0) equipment, documents, checklist requirements, and activities
 * to produce consolidated supervision findings without relying on the desktop UI.
 */
export function evaluateSupervisionFindings(db: Database.Database, todayIso?: string): {
  findings: SupervisionFinding[];
  groups: SupervisionDigestGroup[];
} {
  const todayStr = todayIso || new Date().toISOString().slice(0, 10);
  const todayMs = new Date(`${todayStr}T00:00:00Z`).getTime();
  const settings = getSettings(db);
  const thresholds = settings.umbrales_alerta_dias;
  const resolveEmail = buildRecipientResolver(db, settings.supervision_destinatarios_respaldo);

  const findings: SupervisionFinding[] = [];

  // 1. Missing mandatory documents (real equipment only: es_demo = 0)
  const missingRows = db
    .prepare(`
      SELECT c.id, c.equipo_id, e.codigo_interno, e.nombre AS equipo_nombre, e.area,
             e.responsable, e.responsable_email, dt.nombre AS tipo_nombre
      FROM checklist_items c
      JOIN equipment e ON e.id = c.equipo_id
      JOIN document_types dt ON dt.id = c.tipo_documental_id
      WHERE e.es_demo = 0
        AND e.estado_operativo != 'Dado de baja'
        AND c.aplicabilidad = 'Obligatorio'
        AND NOT EXISTS (
          SELECT 1 FROM documents d
          WHERE d.equipo_id = c.equipo_id
            AND d.tipo_documental_id = c.tipo_documental_id
            AND d.es_vigente = 1
            AND d.es_demo = 0
            AND d.estado_revision != 'Rechazado'
        )
    `)
    .all() as Array<{
    id: number;
    equipo_id: number;
    codigo_interno: string;
    equipo_nombre: string;
    area: string;
    responsable: string;
    responsable_email: string;
    tipo_nombre: string;
  }>;

  for (const row of missingRows) {
    findings.push({
      clave_dedup: `missing:${row.equipo_id}:${row.id}`,
      categoria: 'Documento obligatorio faltante',
      equipo_id: row.equipo_id,
      equipo_codigo: row.codigo_interno,
      equipo_nombre: row.equipo_nombre,
      pendiente_detectado: `Falta documento obligatorio: ${row.tipo_nombre}`,
      fecha_relevante: todayStr,
      responsable: row.responsable,
      responsable_email: resolveEmail(row.responsable, row.responsable_email, row.area),
      accion_requerida: `Incorporar "${row.tipo_nombre}" en el expediente del equipo.`,
      ventana_alerta: 'Pendiente inmediato',
    });
  }

  // 2. Expired or expiring certificates/documents (30, 15, 7, 1 days before expiry)
  const expiringDocs = db
    .prepare(`
      SELECT d.id, d.equipo_id, d.titulo, d.fecha_vencimiento, d.responsable,
             e.codigo_interno, e.nombre AS equipo_nombre, e.area, e.responsable_email,
             dt.nombre AS tipo_nombre
      FROM documents d
      JOIN equipment e ON e.id = d.equipo_id
      JOIN document_types dt ON dt.id = d.tipo_documental_id
      WHERE d.es_vigente = 1
        AND d.es_demo = 0
        AND e.es_demo = 0
        AND e.estado_operativo != 'Dado de baja'
        AND d.fecha_vencimiento IS NOT NULL
        AND d.fecha_vencimiento != ''
    `)
    .all() as Array<{
    id: number;
    equipo_id: number;
    titulo: string;
    fecha_vencimiento: string;
    responsable: string;
    codigo_interno: string;
    equipo_nombre: string;
    area: string;
    responsable_email: string;
    tipo_nombre: string;
  }>;

  for (const doc of expiringDocs) {
    const expMs = new Date(`${doc.fecha_vencimiento.slice(0, 10)}T00:00:00Z`).getTime();
    if (Number.isNaN(expMs)) continue;
    const daysRemaining = Math.round((expMs - todayMs) / 86400000);
    const windowLabel = resolveAlertWindow(daysRemaining, thresholds);
    if (!windowLabel) continue;

    findings.push({
      clave_dedup: `doc-exp:${doc.id}:${windowLabel}`,
      categoria: 'Certificado vencido o próximo a vencer',
      equipo_id: doc.equipo_id,
      equipo_codigo: doc.codigo_interno,
      equipo_nombre: doc.equipo_nombre,
      pendiente_detectado:
        daysRemaining < 0
          ? `${doc.tipo_nombre} vencido (${doc.titulo})`
          : `${doc.tipo_nombre} próximo a vencer en ${daysRemaining} día(s) (${doc.titulo})`,
      fecha_relevante: doc.fecha_vencimiento.slice(0, 10),
      responsable: doc.responsable,
      responsable_email: resolveEmail(doc.responsable, doc.responsable_email, doc.area),
      accion_requerida:
        daysRemaining < 0
          ? 'Renovar documento/certificado vencido y actualizar expediente.'
          : 'Programar renovación o incorporación de nueva versión antes del vencimiento.',
      ventana_alerta: windowLabel,
    });
  }

  // 3, 4, 5. Pending calibrations, verifications, and maintenances (real activities only)
  const pendingActivities = db
    .prepare(`
      SELECT a.*, e.codigo_interno, e.nombre AS equipo_nombre, e.area, e.responsable_email
      FROM activities a
      JOIN equipment e ON e.id = a.equipo_id
      WHERE a.estado = 'Programada'
        AND a.es_demo = 0
        AND e.es_demo = 0
        AND e.estado_operativo != 'Dado de baja'
    `)
    .all() as Array<{
    id: number;
    equipo_id: number;
    tipo: string;
    titulo: string;
    responsable: string;
    fecha_programada: string;
    codigo_interno: string;
    equipo_nombre: string;
    area: string;
    responsable_email: string;
  }>;

  for (const act of pendingActivities) {
    const { diasRestantes } = computeActivityAlert('Programada', act.fecha_programada, thresholds);
    const windowLabel = resolveAlertWindow(diasRestantes, thresholds);
    if (!windowLabel) continue;

    let categoria: SupervisionFinding['categoria'] = 'Mantención pendiente';
    if (act.tipo === 'Calibración') categoria = 'Calibración pendiente';
    else if (act.tipo === 'Verificación') categoria = 'Verificación pendiente';

    findings.push({
      clave_dedup: `act:${act.id}:${windowLabel}`,
      categoria,
      equipo_id: act.equipo_id,
      equipo_codigo: act.codigo_interno,
      equipo_nombre: act.equipo_nombre,
      pendiente_detectado:
        diasRestantes < 0
          ? `${act.tipo} vencida: ${act.titulo}`
          : `${act.tipo} programada en ${diasRestantes} día(s): ${act.titulo}`,
      fecha_relevante: act.fecha_programada,
      responsable: act.responsable,
      responsable_email: resolveEmail(act.responsable, act.responsable_email, act.area),
      accion_requerida:
        diasRestantes < 0
          ? 'Ejecutar actividad atrasada y registrar fecha real junto con certificado o informe.'
          : 'Coordinar ejecución antes de la fecha programada y adjuntar evidencia.',
      ventana_alerta: windowLabel,
    });
  }

  // 6 & 7. Documents pending review or pending approval/signature
  const pendingReviewDocs = db
    .prepare(`
      SELECT d.id, d.equipo_id, d.titulo, d.estado_revision, d.requiere_firma, d.firmado_por,
             d.fecha_incorporacion, d.responsable,
             e.codigo_interno, e.nombre AS equipo_nombre, e.area, e.responsable_email
      FROM documents d
      JOIN equipment e ON e.id = d.equipo_id
      WHERE d.es_vigente = 1
        AND d.es_demo = 0
        AND e.es_demo = 0
        AND (
          d.estado_revision IN ('Pendiente', 'Recibido', 'En revisión')
          OR (d.requiere_firma = 1 AND (d.firmado_por IS NULL OR d.firmado_por = ''))
        )
    `)
    .all() as Array<{
    id: number;
    equipo_id: number;
    titulo: string;
    estado_revision: string;
    requiere_firma: number;
    firmado_por: string | null;
    fecha_incorporacion: string;
    responsable: string;
    codigo_interno: string;
    equipo_nombre: string;
    area: string;
    responsable_email: string;
  }>;

  const reviewers = db
    .prepare("SELECT nombre, email FROM users WHERE rol IN ('Revisor documental', 'Administrador') AND activo = 1 LIMIT 1")
    .get() as { nombre: string; email: string } | undefined;

  for (const doc of pendingReviewDocs) {
    const needsSignature = doc.requiere_firma === 1 && (!doc.firmado_por || doc.firmado_por.trim() === '');
    const isApprovalOrSig = doc.estado_revision === 'En revisión' || needsSignature;
    const categoria: SupervisionFinding['categoria'] = isApprovalOrSig
      ? 'Documento pendiente de aprobación o firma'
      : 'Documento pendiente de revisión';

    const targetEmail =
      reviewers?.email || resolveEmail(doc.responsable, doc.responsable_email, doc.area);
    const targetName = reviewers?.nombre || doc.responsable;

    findings.push({
      clave_dedup: `doc-rev:${doc.id}:${doc.estado_revision}:${needsSignature ? 'sig' : 'nosig'}`,
      categoria,
      equipo_id: doc.equipo_id,
      equipo_codigo: doc.codigo_interno,
      equipo_nombre: doc.equipo_nombre,
      pendiente_detectado: needsSignature
        ? `Pendiente de firma/aprobación: ${doc.titulo}`
        : `Documento en estado "${doc.estado_revision}": ${doc.titulo}`,
      fecha_relevante: doc.fecha_incorporacion.slice(0, 10),
      responsable: targetName,
      responsable_email: targetEmail,
      accion_requerida: isApprovalOrSig
        ? 'Revisar contenido, aprobar y registrar firma documental en SIGED.'
        : 'Realizar revisión documental inicial y validar evidencia.',
      ventana_alerta: 'Pendiente de gestión',
    });
  }

  // Group into ONE consolidated summary per recipient email
  const byEmail = new Map<string, SupervisionDigestGroup>();
  for (const f of findings) {
    const existing = byEmail.get(f.responsable_email);
    if (existing) {
      existing.hallazgos.push(f);
      existing.total_hallazgos = existing.hallazgos.length;
    } else {
      byEmail.set(f.responsable_email, {
        destinatario_email: f.responsable_email,
        destinatario_nombre: f.responsable,
        total_hallazgos: 1,
        hallazgos: [f],
      });
    }
  }

  return {
    findings,
    groups: Array.from(byEmail.values()).sort((a, b) => b.total_hallazgos - a.total_hallazgos),
  };
}

function renderDigestEmailContent(
  orgName: string,
  fechaCorte: string,
  group: SupervisionDigestGroup
): { subject: string; text: string; html: string } {
  const subject = `[SIGED] Resumen diario de pendientes y vencimientos (${fechaCorte}) — ${group.total_hallazgos} ítem(s)`;

  const textLines = [
    `${orgName} — Supervisión Automática SIGED`,
    `Fecha de revisión: ${fechaCorte}`,
    `Destinatario: ${group.destinatario_nombre} (${group.destinatario_email})`,
    `Total de pendientes consolidados: ${group.total_hallazgos}`,
    '',
    ...group.hallazgos.map(
      (h, idx) =>
        `${idx + 1}. [${h.equipo_codigo} - ${h.equipo_nombre}] ${h.pendiente_detectado} | Fecha: ${h.fecha_relevante} | Responsable: ${h.responsable} | Acción: ${h.accion_requerida}`
    ),
    '',
    'Este resumen consolidado es generado automáticamente por el servicio de supervisión de SIGED.',
  ];

  const rowsHtml = group.hallazgos
    .map(
      (h) => `
      <tr>
        <td style="padding:8px;border:1px solid #cbd5e1;font-family:monospace;"><strong>${escapeHtml(h.equipo_codigo)}</strong><br/>${escapeHtml(h.equipo_nombre)}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${escapeHtml(h.pendiente_detectado)}<br/><small style="color:#475569;">${escapeHtml(h.categoria)} · ${escapeHtml(h.ventana_alerta)}</small></td>
        <td style="padding:8px;border:1px solid #cbd5e1;font-family:monospace;white-space:nowrap;">${escapeHtml(h.fecha_relevante)}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${escapeHtml(h.responsable)}</td>
        <td style="padding:8px;border:1px solid #cbd5e1;">${escapeHtml(h.accion_requerida)}</td>
      </tr>`
    )
    .join('');

  const html = `
  <div style="font-family:Segoe UI,Arial,sans-serif;color:#0f172a;max-width:860px;margin:0 auto;">
    <h2 style="margin-bottom:4px;">${escapeHtml(orgName)} — Resumen diario SIGED</h2>
    <p style="color:#475569;font-size:13px;margin-top:0;">Fecha de supervisión: <strong>${escapeHtml(fechaCorte)}</strong> · Consolidado único para ${escapeHtml(group.destinatario_nombre)}</p>
    <table style="width:100%;border-collapse:collapse;font-size:13px;margin-top:12px;">
      <thead>
        <tr style="background:#f1f5f9;text-align:left;">
          <th style="padding:8px;border:1px solid #cbd5e1;">Equipo afectado</th>
          <th style="padding:8px;border:1px solid #cbd5e1;">Pendiente detectado</th>
          <th style="padding:8px;border:1px solid #cbd5e1;">Fecha relevante</th>
          <th style="padding:8px;border:1px solid #cbd5e1;">Responsable</th>
          <th style="padding:8px;border:1px solid #cbd5e1;">Acción requerida</th>
        </tr>
      </thead>
      <tbody>${rowsHtml}</tbody>
    </table>
    <p style="color:#64748b;font-size:12px;margin-top:16px;">Correo consolidado automático. No responde a eventos individuales para evitar saturación.</p>
  </div>`;

  return {
    subject,
    text: textLines.join('\n'),
    html,
  };
}

async function sendViaMicrosoftGraph(params: {
  to: string;
  subject: string;
  html: string;
}): Promise<void> {
  const tenant = process.env.M365_TENANT_ID!;
  const clientId = process.env.M365_CLIENT_ID!;
  const clientSecret = process.env.M365_CLIENT_SECRET!;
  const sender = process.env.M365_SENDER_EMAIL!;

  const tokenRes = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: 'https://graph.microsoft.com/.default',
      grant_type: 'client_credentials',
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`Error al obtener token Microsoft Graph (${tokenRes.status}).`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Microsoft Graph no devolvió access_token.');
  }

  const mailRes = await fetch(
    `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(sender)}/sendMail`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenJson.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        message: {
          subject: params.subject,
          body: { contentType: 'HTML', content: params.html },
          toRecipients: [{ emailAddress: { address: params.to } }],
        },
        saveToSentItems: true,
      }),
    }
  );

  if (!mailRes.ok) {
    throw new Error(`Error al enviar correo vía Microsoft Graph (${mailRes.status}).`);
  }
}

async function sendViaSmtp(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<void> {
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER
      ? {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS || '',
        }
      : undefined,
  });

  await transporter.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER || 'siged-notificaciones@laboratorio.local',
    to: params.to,
    subject: params.subject,
    text: params.text,
    html: params.html,
  });
}

export async function runDailySupervisionCycle(
  db: Database.Database,
  options: { triggeredBy?: string; force?: boolean; todayIso?: string } = {}
): Promise<{
  fecha_corte: string;
  total_hallazgos: number;
  correos_enviados: number;
  correos_registrados_local: number;
  duplicados_omitidos: number;
  errores: number;
}> {
  const fechaCorte = options.todayIso || new Date().toISOString().slice(0, 10);
  const settings = getSettings(db);
  const { findings, groups } = evaluateSupervisionFindings(db, fechaCorte);

  let enviados = 0;
  let registradosLocal = 0;
  let duplicados = 0;
  let errores = 0;

  const insertLog = db.prepare(`
    INSERT INTO notification_logs (
      fecha_corte, destinatario_email, destinatario_nombre, asunto,
      canal, estado_envio, total_items, digest_hash, cuerpo_resumen, detalle_resultado
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const group of groups) {
    const dedupSource = `${fechaCorte}|${group.destinatario_email}|${group.hallazgos
      .map((h) => h.clave_dedup)
      .sort()
      .join(',')}`;
    const digestHash = crypto.createHash('sha256').update(dedupSource).digest('hex');

    if (!options.force) {
      const alreadySent = db
        .prepare(
          `SELECT id FROM notification_logs
           WHERE fecha_corte = ? AND destinatario_email = ? AND digest_hash = ?
             AND estado_envio IN ('Enviado', 'Registrado (sin SMTP/Graph)')
           LIMIT 1`
        )
        .get(fechaCorte, group.destinatario_email, digestHash);

      if (alreadySent) {
        duplicados += 1;
        continue;
      }
    }

    const emailContent = renderDigestEmailContent(settings.nombre_organizacion, fechaCorte, group);
    let estadoEnvio: NotificationLogEntry['estado_envio'] = 'Registrado (sin SMTP/Graph)';
    let detalle = 'Resumen consolidado registrado localmente; configure SMTP o Microsoft Graph para despacho externo.';

    try {
      if (settings.supervision_canal === 'graph') {
        await sendViaMicrosoftGraph({
          to: group.destinatario_email,
          subject: emailContent.subject,
          html: emailContent.html,
        });
        estadoEnvio = 'Enviado';
        detalle = 'Despachado exitosamente mediante Microsoft Graph API.';
        enviados += 1;
      } else if (settings.supervision_canal === 'smtp') {
        await sendViaSmtp({
          to: group.destinatario_email,
          subject: emailContent.subject,
          text: emailContent.text,
          html: emailContent.html,
        });
        estadoEnvio = 'Enviado';
        detalle = `Despachado exitosamente vía servidor SMTP (${process.env.SMTP_HOST}).`;
        enviados += 1;
      } else {
        registradosLocal += 1;
      }
    } catch (err) {
      estadoEnvio = 'Error';
      detalle = err instanceof Error ? err.message : 'Falla al despachar correo de supervisión.';
      errores += 1;
    }

    insertLog.run(
      fechaCorte,
      group.destinatario_email,
      group.destinatario_nombre,
      emailContent.subject,
      settings.supervision_canal,
      estadoEnvio,
      group.total_hallazgos,
      digestHash,
      emailContent.text,
      detalle
    );
  }

  recordAudit(db, {
    usuario: options.triggeredBy || 'Servicio de Supervisión SIGED',
    rol_usuario: 'Sistema',
    operacion: 'Revisión diaria de supervisión',
    entidad: 'Notificaciones',
    elemento_afectado: `Corte ${fechaCorte}`,
    detalle: `Hallazgos reales: ${findings.length}. Enviados: ${enviados}. Registrados local: ${registradosLocal}. Duplicados omitidos: ${duplicados}. Errores: ${errores}.`,
  });

  return {
    fecha_corte: fechaCorte,
    total_hallazgos: findings.length,
    correos_enviados: enviados,
    correos_registrados_local: registradosLocal,
    duplicados_omitidos: duplicados,
    errores,
  };
}

export function getSupervisionOverview(db: Database.Database): SupervisionOverview {
  const settings = getSettings(db);
  const { findings, groups } = evaluateSupervisionFindings(db);
  const historial = db
    .prepare('SELECT * FROM notification_logs ORDER BY id DESC LIMIT 50')
    .all() as NotificationLogEntry[];

  return {
    canal_activo: settings.supervision_canal,
    smtp_configurado: Boolean(process.env.SMTP_HOST && process.env.SMTP_USER),
    graph_configurado: Boolean(
      process.env.M365_TENANT_ID &&
        process.env.M365_CLIENT_ID &&
        process.env.M365_CLIENT_SECRET &&
        process.env.M365_SENDER_EMAIL
    ),
    ultima_ejecucion: historial[0]?.fecha_envio || null,
    total_hallazgos_reales: findings.length,
    grupos_pendientes: groups,
    historial_envios: historial,
  };
}
