import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarPlus,
  CheckCircle2,
  Download,
  Edit3,
  FileText,
  Link2,
  Upload,
  X,
} from 'lucide-react';
import type {
  ActivityType,
  AuditLogEntry,
  ChecklistItem,
  DocumentRecord,
  Equipment,
  EquipmentCategory,
  EquipmentStatus,
  ScheduledActivity,
  SchedulingKind,
  SignatureStatus,
} from '../shared/types';
import { apiDownloadFile, apiRequest } from '../lib/api';
import {
  alertLevelTextClass,
  documentaryControlTextClass,
  equipmentStatusTextClass,
  formatBytes,
  formatDate,
  formatDateTime,
  signatureStatusTextClass,
} from '../lib/format';

interface EquipmentDetailPayload {
  equipo: Equipment;
  documents: DocumentRecord[];
  checklist: ChecklistItem[];
  activities: ScheduledActivity[];
  audit: AuditLogEntry[];
}

interface EquipmentDetailViewProps {
  equipmentId: number | null;
  allEquipments: Equipment[];
  allDocuments: DocumentRecord[];
  areas: Array<{ id: number; nombre: string }>;
  categories: EquipmentCategory[];
  operatorName: string;
  refreshTick?: number;
  onSelectEquipment: (id: number) => void;
  onBackToInventory: () => void;
  onOpenUploadForEquipment: (equipmentId: number, docTypeId?: number) => void;
  onOpenGeneratorForEquipment: (id: number) => void;
  onRefreshGlobal: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type DetailTab = 'info' | 'documentacion' | 'actividades' | 'historial';

const STATUS_OPTIONS: EquipmentStatus[] = [
  'Operativo',
  'En calibración',
  'En mantención',
  'Fuera de servicio',
  'Dado de baja',
];

const ACTIVITY_TYPES: ActivityType[] = [
  'Calibración',
  'Verificación',
  'Mantención preventiva',
  'Mantención correctiva',
  'Otro procedimiento',
];

const SCHEDULING_MODES: SchedulingKind[] = [
  'Fecha de vencimiento',
  'Actividad periódica',
  'Registro por período',
  'Actividad asociada a evento',
];

const SIGNATURE_STATES: SignatureStatus[] = [
  'Pendiente de firma',
  'Firmado',
  'Documento firmado incorporado',
];

export function EquipmentDetailView({
  equipmentId,
  allEquipments,
  areas,
  categories,
  operatorName,
  refreshTick = 0,
  onSelectEquipment,
  onBackToInventory,
  onOpenUploadForEquipment,
  onOpenGeneratorForEquipment,
  onRefreshGlobal,
  onNotify,
}: EquipmentDetailViewProps) {
  const effectiveId = equipmentId || allEquipments[0]?.id || null;
  const [detail, setDetail] = useState<EquipmentDetailPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<DetailTab>('documentacion');

  const [showAllDocVersions, setShowAllDocVersions] = useState(false);
  const [activityModalOpen, setActivityModalOpen] = useState(false);
  const [savingActivity, setSavingActivity] = useState(false);
  const [activityForm, setActivityForm] = useState({
    tipo: 'Calibración' as ActivityType,
    modalidad_programacion: 'Fecha de vencimiento' as SchedulingKind,
    periodo_objetivo: '',
    titulo: '',
    fecha_programada: new Date().toISOString().slice(0, 10),
    responsable: operatorName || '',
    proveedor_o_ejecutor: '',
    observaciones: '',
  });

  const [completeTarget, setCompleteTarget] = useState<ScheduledActivity | null>(null);
  const [completeForm, setCompleteForm] = useState({
    fecha_ejecucion_real: new Date().toISOString().slice(0, 10),
    proveedor_o_ejecutor: '',
    numero_certificado_informe: '',
    documento_evidencia_id: '',
    observaciones: '',
    programar_siguiente_ciclo: false,
  });

  const [linkDocTarget, setLinkDocTarget] = useState<DocumentRecord | null>(null);
  const [linkForm, setLinkForm] = useState({
    actividad_id: '',
    documento_relacionado_id: '',
    tipo_relacion: 'Antecedente vinculado',
    nota: '',
  });

  const [editOpen, setEditOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editForm, setEditForm] = useState({
    nombre: '',
    marca: '',
    modelo: '',
    numero_serie: '',
    categoria_equipo: 'Instrumentos de medición' as EquipmentCategory,
    area: '',
    ubicacion: '',
    responsable: '',
    responsable_email: '',
    fecha_ingreso: '',
    estado_operativo: 'Operativo' as EquipmentStatus,
    observaciones: '',
  });

  async function loadDetail(id: number) {
    setLoading(true);
    try {
      const res = await apiRequest<EquipmentDetailPayload>(`/equipment/${id}`);
      setDetail(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al cargar ficha del equipo.', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (effectiveId) {
      loadDetail(effectiveId);
    }
  }, [effectiveId, refreshTick]);

  const incorporatedDocs = useMemo(() => {
    if (!detail) return [];
    return showAllDocVersions ? detail.documents : detail.documents.filter((d) => d.es_vigente);
  }, [detail, showAllDocVersions]);

  const pendingRequirements = useMemo(() => {
    if (!detail) return [];
    return detail.checklist.filter(
      (item) =>
        item.aplicabilidad !== 'No aplica' &&
        (item.estado_automatico === 'Pendiente' ||
          item.estado_automatico === 'Vencido' ||
          item.estado_automatico === 'En revisión')
    );
  }, [detail]);

  const upcomingActivities = useMemo(() => {
    if (!detail) return [];
    return detail.activities.filter((a) => a.estado === 'Programada');
  }, [detail]);

  const maintenanceHistory = useMemo(() => {
    if (!detail) return [];
    return detail.activities.filter((a) => a.estado !== 'Programada');
  }, [detail]);

  if (!effectiveId) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-10 text-center space-y-3">
        <p className="text-sm text-slate-700 font-medium">
          No existen equipos registrados todavía.
        </p>
        <button
          type="button"
          onClick={onBackToInventory}
          className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
        >
          Volver al inventario
        </button>
      </div>
    );
  }

  function openNewActivityModal() {
    setActivityForm({
      tipo: 'Calibración',
      modalidad_programacion: 'Fecha de vencimiento',
      periodo_objetivo: '',
      titulo: '',
      fecha_programada: new Date().toISOString().slice(0, 10),
      responsable: detail?.equipo.responsable || operatorName,
      proveedor_o_ejecutor: '',
      observaciones: '',
    });
    setActivityModalOpen(true);
  }

  async function handleCreateActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSavingActivity(true);
    try {
      await apiRequest('/activities', {
        method: 'POST',
        body: {
          equipo_id: detail.equipo.id,
          tipo: activityForm.tipo,
          modalidad_programacion: activityForm.modalidad_programacion,
          periodo_objetivo: activityForm.periodo_objetivo || null,
          titulo: activityForm.titulo,
          responsable: activityForm.responsable,
          proveedor_o_ejecutor: activityForm.proveedor_o_ejecutor,
          fecha_programada: activityForm.fecha_programada,
          frecuencia_validada: false,
          frecuencia_dias: null,
          base_documental_frecuencia: 'Pendiente de validación documental',
          observaciones: activityForm.observaciones,
        },
      });
      await Promise.all([loadDetail(detail.equipo.id), onRefreshGlobal()]);
      setActivityModalOpen(false);
      setActiveTab('actividades');
      onNotify('Actividad programada y agregada al equipo.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al registrar actividad.', 'error');
    } finally {
      setSavingActivity(false);
    }
  }

  async function handleCompleteActivity(e: React.FormEvent) {
    e.preventDefault();
    if (!completeTarget || !detail) return;
    setSaving(true);
    try {
      await apiRequest(`/activities/${completeTarget.id}/complete`, {
        method: 'PATCH',
        body: {
          fecha_ejecucion_real: completeForm.fecha_ejecucion_real,
          proveedor_o_ejecutor: completeForm.proveedor_o_ejecutor,
          numero_certificado_informe: completeForm.numero_certificado_informe,
          documento_evidencia_id: completeForm.documento_evidencia_id
            ? Number(completeForm.documento_evidencia_id)
            : null,
          observaciones: completeForm.observaciones,
          programar_siguiente_ciclo:
            completeTarget.frecuencia_validada && completeForm.programar_siguiente_ciclo,
        },
      });
      await Promise.all([loadDetail(detail.equipo.id), onRefreshGlobal()]);
      setCompleteTarget(null);
      onNotify('Ejecución real registrada correctamente.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al registrar ejecución.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleSignatureChange(doc: DocumentRecord, estadoFirma: SignatureStatus) {
    if (!detail) return;
    try {
      await apiRequest(`/documents/${doc.id}/signature`, {
        method: 'PATCH',
        body: {
          estado_firma: estadoFirma,
          firmado_por: operatorName,
        },
      });
      await Promise.all([loadDetail(detail.equipo.id), onRefreshGlobal()]);
      onNotify(`Estado de firma actualizado a "${estadoFirma}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al actualizar firma.', 'error');
    }
  }

  async function handleSaveLink(e: React.FormEvent) {
    e.preventDefault();
    if (!linkDocTarget || !detail) return;
    setSaving(true);
    try {
      await apiRequest(`/documents/${linkDocTarget.id}/relations`, {
        method: 'POST',
        body: {
          actividad_id: linkForm.actividad_id ? Number(linkForm.actividad_id) : null,
          documento_relacionado_id: linkForm.documento_relacionado_id
            ? Number(linkForm.documento_relacionado_id)
            : null,
          tipo_relacion: linkForm.tipo_relacion,
          nota: linkForm.nota,
        },
      });
      await Promise.all([loadDetail(detail.equipo.id), onRefreshGlobal()]);
      setLinkDocTarget(null);
      onNotify('Vínculo documental registrado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No fue posible vincular el antecedente.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function openEdit() {
    if (!detail) return;
    setEditForm({
      nombre: detail.equipo.nombre,
      marca: detail.equipo.marca,
      modelo: detail.equipo.modelo,
      numero_serie: detail.equipo.numero_serie,
      categoria_equipo: detail.equipo.categoria_equipo || 'Instrumentos de medición',
      area: detail.equipo.area,
      ubicacion: detail.equipo.ubicacion,
      responsable: detail.equipo.responsable,
      responsable_email: detail.equipo.responsable_email || '',
      fecha_ingreso: detail.equipo.fecha_ingreso,
      estado_operativo: detail.equipo.estado_operativo,
      observaciones: detail.equipo.observaciones,
    });
    setEditOpen(true);
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setSaving(true);
    try {
      await apiRequest(`/equipment/${detail.equipo.id}`, {
        method: 'PATCH',
        body: editForm,
      });
      await Promise.all([loadDetail(detail.equipo.id), onRefreshGlobal()]);
      setEditOpen(false);
      onNotify('Ficha del equipo actualizada.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar la ficha.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleDownload(doc: DocumentRecord) {
    try {
      await apiDownloadFile(`/documents/${doc.id}/download`, doc.nombre_archivo_original);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al descargar documento.', 'error');
    }
  }

  return (
    <div className="space-y-4">
      {/* Top Bar + Equipment Summary Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={onBackToInventory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Volver al inventario
            </button>

            <select
              value={effectiveId}
              onChange={(e) => onSelectEquipment(Number(e.target.value))}
              aria-label="Cambiar de equipo"
              className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700 max-w-xs"
            >
              {allEquipments.map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.codigo_interno} — {eq.nombre}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onOpenUploadForEquipment(effectiveId)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5" />
              Subir documento
            </button>
            <button
              type="button"
              onClick={() => onOpenGeneratorForEquipment(effectiveId)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Generar formulario
            </button>
            <button
              type="button"
              onClick={openNewActivityModal}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              Registrar actividad
            </button>
          </div>
        </div>

        {loading || !detail ? (
          <div className="py-6 text-sm text-slate-500">Cargando ficha del equipo...</div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono font-semibold text-blue-800">{detail.equipo.codigo_interno}</span>
                  {detail.equipo.es_demo && (
                    <span className="text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                      DEMO
                    </span>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{detail.equipo.categoria_equipo}</span>
                  <span aria-hidden="true">·</span>
                  <span>{detail.equipo.marca} {detail.equipo.modelo}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Serie {detail.equipo.numero_serie}</span>
                </div>
                <h1 className="mt-1 text-xl font-semibold text-slate-900">{detail.equipo.nombre}</h1>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <div>
                  <span className="text-slate-500 mr-1">Estado:</span>
                  <span className={equipmentStatusTextClass(detail.equipo.estado_operativo)}>
                    {detail.equipo.estado_operativo}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 mr-1">Control documental:</span>
                  <span className={documentaryControlTextClass(detail.equipo.estado_documental_general)}>
                    {detail.equipo.estado_documental_general || 'Pendiente'}
                  </span>
                </div>
              </div>
            </div>

            {/* Clean 4-Tab Bar */}
            <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-slate-100">
              {[
                { id: 'info', label: 'Información del equipo' },
                { id: 'documentacion', label: `Documentación (${incorporatedDocs.length} / ${pendingRequirements.length} pend.)` },
                { id: 'actividades', label: `Mantenciones y calibraciones (${detail.activities.length})` },
                { id: 'historial', label: `Historial (${detail.audit.length})` },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setActiveTab(t.id as DetailTab)}
                  className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    activeTab === t.id
                      ? 'bg-slate-100 text-blue-800 font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Tab Content */}
      {detail && !loading && (
        <>
          {/* TAB 1: Información del equipo */}
          {activeTab === 'info' && (
            <section className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Antecedentes técnicos y ubicación
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    El código interno es permanente; los demás datos pueden actualizarse con trazabilidad.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Editar ficha
                </button>
              </div>

              <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
                <div>
                  <dt className="text-slate-500">Código interno único</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold text-blue-800">{detail.equipo.codigo_interno}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Categoría EPA000018</dt>
                  <dd className="mt-1 text-sm font-medium text-slate-900">{detail.equipo.categoria_equipo}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Formulario §6.1.5 sugerido</dt>
                  <dd className="mt-1 font-mono text-xs font-medium text-slate-800">
                    {detail.equipo.formulario_identificacion_sugerido || 'E000002 — Registro de equipos'}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Marca / Modelo</dt>
                  <dd className="mt-1 text-sm text-slate-900">{detail.equipo.marca} {detail.equipo.modelo}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Número de serie</dt>
                  <dd className="mt-1 font-mono text-sm text-slate-900">{detail.equipo.numero_serie}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Fecha de ingreso</dt>
                  <dd className="mt-1 font-mono text-sm text-slate-900 tabular-nums">{formatDate(detail.equipo.fecha_ingreso)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Área operativa</dt>
                  <dd className="mt-1 text-sm font-medium text-slate-900">{detail.equipo.area}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Ubicación física</dt>
                  <dd className="mt-1 text-sm text-slate-900">{detail.equipo.ubicacion}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Responsable</dt>
                  <dd className="mt-1 text-sm font-medium text-slate-900">
                    {detail.equipo.responsable}
                    {detail.equipo.responsable_email && (
                      <span className="block font-mono text-xs text-slate-500 font-normal">
                        {detail.equipo.responsable_email}
                      </span>
                    )}
                  </dd>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <dt className="text-slate-500">Observaciones generales</dt>
                  <dd className="mt-1 text-sm text-slate-700">
                    {detail.equipo.observaciones || 'Sin observaciones registradas.'}
                  </dd>
                </div>
              </dl>
            </section>
          )}

          {/* TAB 2: Documentación */}
          {activeTab === 'documentacion' && (
            <div className="space-y-5">
              {/* Pending requirements from active EPA000018 rules */}
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Requisitos aplicables pendientes o por renovar ({pendingRequirements.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Asignados exclusivamente desde reglas validadas de la Matriz EPA000018 para {detail.equipo.categoria_equipo}.
                    </p>
                  </div>
                </div>

                {pendingRequirements.length === 0 ? (
                  <div className="p-5 text-xs text-emerald-700 font-medium">
                    Sin documentos obligatorios pendientes o vencidos para este equipo.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {pendingRequirements.map((item) => (
                      <li
                        key={item.id}
                        className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-slate-900">
                            <span className="font-mono text-xs text-slate-500 mr-1.5">
                              {item.tipo_documental_codigo}
                            </span>
                            {item.tipo_documental_nombre}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {item.aplicabilidad} ·{' '}
                            <span className={documentaryControlTextClass(item.estado_automatico)}>
                              {item.estado_automatico}
                            </span>
                            {item.referencia_documental && ` · ${item.referencia_documental}`}
                            {item.documento_vigente_vencimiento && (
                              <span className="font-mono ml-1.5">
                                (vence {formatDate(item.documento_vigente_vencimiento)})
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onOpenUploadForEquipment(detail.equipo.id, item.tipo_documental_id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-700 border border-blue-200 bg-blue-50/60 hover:bg-blue-100 rounded whitespace-nowrap shrink-0"
                        >
                          <Upload className="w-3.5 h-3.5" />
                          Subir
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Documentación incorporada + firma manual + relaciones */}
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Documentación incorporada ({incorporatedDocs.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Control manual de firma y vínculos entre certificados, revisiones (C000005 / E000061) y actividades.
                    </p>
                  </div>
                  {detail.documents.some((d) => !d.es_vigente) && (
                    <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={showAllDocVersions}
                        onChange={(e) => setShowAllDocVersions(e.target.checked)}
                        className="rounded border-slate-300 text-blue-700"
                      />
                      Ver versiones históricas
                    </label>
                  )}
                </div>

                {incorporatedDocs.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Este equipo aún no tiene documentos cargados. Use &quot;Subir documento&quot; para incorporar el primero.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-600">
                          <th className="py-2.5 px-4">Documento y antecedentes vinculados</th>
                          <th className="py-2.5 px-4">Tipo / Antecedente</th>
                          <th className="py-2.5 px-4">Fecha / Vencimiento</th>
                          <th className="py-2.5 px-4">Firma manual</th>
                          <th className="py-2.5 px-4 text-right">Acciones</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {incorporatedDocs.map((doc) => (
                          <tr key={doc.id} className={doc.es_vigente ? 'hover:bg-slate-50' : 'bg-slate-50/60 text-slate-500'}>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-900">{doc.titulo}</div>
                              <div className="text-xs text-slate-500 font-mono">
                                {doc.nombre_archivo_original} · v{doc.version_numero} · {formatBytes(doc.tamano_bytes)}
                                {!doc.es_vigente && ' · Histórico'}
                              </div>
                              {doc.relaciones && doc.relaciones.length > 0 && (
                                <div className="mt-1 space-y-0.5 text-[11px] text-blue-800">
                                  {doc.relaciones.map((rel) => (
                                    <div key={rel.id}>
                                      Vinculado a:{' '}
                                      {rel.actividad_titulo
                                        ? `Actividad "${rel.actividad_titulo}"`
                                        : rel.documento_relacionado_titulo || 'Antecedente'}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-xs text-slate-700">
                              <div className="font-medium">
                                <span className="font-mono text-slate-500 mr-1">{doc.tipo_documental_codigo}</span>
                                {doc.tipo_documental_nombre}
                              </div>
                              <div className="text-slate-500 mt-0.5">
                                {doc.tipo_antecedente}
                                {doc.periodo_documento ? ` · Período: ${doc.periodo_documento}` : ''}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-xs font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              <div>Em.: {formatDate(doc.fecha_emision)}</div>
                              <div>Vn.: {formatDate(doc.fecha_vencimiento)}</div>
                            </td>
                            <td className="py-3 px-4 text-xs whitespace-nowrap">
                              <select
                                value={doc.estado_firma || 'Pendiente de firma'}
                                onChange={(e) =>
                                  handleSignatureChange(doc, e.target.value as SignatureStatus)
                                }
                                aria-label="Estado de firma manual"
                                className={`px-2 py-1 text-xs border border-slate-300 rounded bg-white ${signatureStatusTextClass(doc.estado_firma)}`}
                              >
                                {SIGNATURE_STATES.map((st) => (
                                  <option key={st} value={st} className="text-slate-900">
                                    {st}
                                  </option>
                                ))}
                              </select>
                              {doc.firmado_por && (
                                <div className="text-[11px] text-slate-500 mt-0.5">{doc.firmado_por}</div>
                              )}
                            </td>
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-3 text-xs font-medium">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setLinkDocTarget(doc);
                                    setLinkForm({
                                      actividad_id: '',
                                      documento_relacionado_id: '',
                                      tipo_relacion: 'Antecedente vinculado',
                                      nota: '',
                                    });
                                  }}
                                  className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950"
                                >
                                  <Link2 className="w-3.5 h-3.5" />
                                  Vincular
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDownload(doc)}
                                  className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-900"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  Descargar
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* TAB 3: Mantenciones y calibraciones */}
          {activeTab === 'actividades' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* Próximas actividades */}
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Actividades programadas ({upcomingActivities.length})
                  </h2>
                  <button
                    type="button"
                    onClick={openNewActivityModal}
                    className="text-xs font-medium text-blue-700 hover:text-blue-900"
                  >
                    + Programar
                  </button>
                </div>

                {upcomingActivities.length === 0 ? (
                  <div className="p-5 text-xs text-slate-500">
                    No hay calibraciones, verificaciones ni mantenciones pendientes.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {upcomingActivities.map((act) => (
                      <li key={act.id} className="px-5 py-4 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-medium text-slate-900">{act.titulo}</div>
                            <div className="text-xs text-slate-500">
                              {act.tipo} · {act.modalidad_programacion}
                              {act.periodo_objetivo ? ` (${act.periodo_objetivo})` : ''}
                            </div>
                          </div>
                          <span className={`text-xs whitespace-nowrap ${alertLevelTextClass(act.nivel_alerta)}`}>
                            {act.nivel_alerta}
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 flex items-center justify-between gap-2">
                          <span>Responsable: {act.responsable}</span>
                          <span className="font-mono tabular-nums">Prog.: {formatDate(act.fecha_programada)}</span>
                        </div>

                        {/* Linked vs Missing antecedents */}
                        {(act.antecedentes_vinculados?.length || act.antecedentes_faltantes?.length) ? (
                          <div className="p-2.5 bg-slate-50 border border-slate-200 rounded text-[11px] space-y-1">
                            {act.antecedentes_vinculados && act.antecedentes_vinculados.length > 0 && (
                              <div className="text-emerald-800">
                                Incorporados: {act.antecedentes_vinculados.map((v) => v.titulo).join(', ')}
                              </div>
                            )}
                            {act.antecedentes_faltantes && act.antecedentes_faltantes.length > 0 && (
                              <div className="text-amber-800">
                                Faltantes esperados: {act.antecedentes_faltantes.join(' · ')}
                              </div>
                            )}
                          </div>
                        ) : null}

                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              setCompleteTarget(act);
                              setCompleteForm({
                                fecha_ejecucion_real: new Date().toISOString().slice(0, 10),
                                proveedor_o_ejecutor: act.proveedor_o_ejecutor || '',
                                numero_certificado_informe: '',
                                documento_evidencia_id: '',
                                observaciones: act.observaciones || '',
                                programar_siguiente_ciclo: act.frecuencia_validada,
                              });
                            }}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Registrar ejecución real
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              {/* Historial cerrado */}
              <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Historial de mantenciones y calibraciones ({maintenanceHistory.length})
                  </h2>
                </div>

                {maintenanceHistory.length === 0 ? (
                  <div className="p-5 text-xs text-slate-500">
                    Aún no se han cerrado actividades para este equipo.
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {maintenanceHistory.map((act) => (
                      <li key={act.id} className="px-5 py-3.5 space-y-1">
                        <div className="text-sm font-medium text-slate-900">{act.titulo}</div>
                        <div className="text-xs text-slate-500 flex items-center justify-between gap-2">
                          <span>{act.tipo} · {act.estado}</span>
                          <span className="font-mono tabular-nums">
                            Ejecutada: {formatDate(act.fecha_ejecucion_real || act.fecha_programada)}
                          </span>
                        </div>
                        {act.numero_certificado_informe && (
                          <div className="text-[11px] font-mono text-slate-500">
                            Cert./Informe: {act.numero_certificado_informe}
                          </div>
                        )}
                        {act.antecedentes_vinculados && act.antecedentes_vinculados.length > 0 && (
                          <div className="text-[11px] text-emerald-700">
                            Evidencias: {act.antecedentes_vinculados.map((v) => v.titulo).join(', ')}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}

          {/* TAB 4: Historial inmutable */}
          {activeTab === 'historial' && (
            <section className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50">
                <h2 className="text-sm font-semibold text-slate-900">
                  Trazabilidad del equipo — {detail.equipo.codigo_interno}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Registro automático e inmutable de altas, documentos, firmas manuales y actividades.
                </p>
              </div>
              {detail.audit.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No existen registros históricos asociados todavía.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                        <th className="py-2.5 px-4">Fecha y hora</th>
                        <th className="py-2.5 px-4">Operador</th>
                        <th className="py-2.5 px-4">Operación</th>
                        <th className="py-2.5 px-4">Detalle</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-xs">
                      {detail.audit.map((ev) => (
                        <tr key={ev.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4 font-mono text-slate-600 tabular-nums whitespace-nowrap">
                            {formatDateTime(ev.fecha_hora)}
                          </td>
                          <td className="py-2.5 px-4 text-slate-800 whitespace-nowrap">{ev.usuario}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-900 whitespace-nowrap">
                            {ev.operacion}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600">{ev.detalle}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Registrar Actividad Modal */}
      {activityModalOpen && detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Registrar actividad</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {detail.equipo.codigo_interno} — {detail.equipo.nombre}
                </p>
              </div>
              <button type="button" onClick={() => setActivityModalOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateActivity} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tipo *</label>
                  <select
                    value={activityForm.tipo}
                    onChange={(e) => setActivityForm({ ...activityForm, tipo: e.target.value as ActivityType })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {ACTIVITY_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Modalidad de control *</label>
                  <select
                    value={activityForm.modalidad_programacion}
                    onChange={(e) =>
                      setActivityForm({ ...activityForm, modalidad_programacion: e.target.value as SchedulingKind })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {SCHEDULING_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Descripción / Título *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej.: Calibración anual de masa y repetibilidad"
                    value={activityForm.titulo}
                    onChange={(e) => setActivityForm({ ...activityForm, titulo: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha programada *</label>
                  <input
                    type="date"
                    required
                    value={activityForm.fecha_programada}
                    onChange={(e) => setActivityForm({ ...activityForm, fecha_programada: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Período objetivo (si aplica)</label>
                  <input
                    type="text"
                    placeholder="Ej.: Marzo 2026"
                    value={activityForm.periodo_objetivo}
                    onChange={(e) => setActivityForm({ ...activityForm, periodo_objetivo: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Responsable *</label>
                  <input
                    type="text"
                    required
                    value={activityForm.responsable}
                    onChange={(e) => setActivityForm({ ...activityForm, responsable: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Proveedor o ejecutor</label>
                  <input
                    type="text"
                    placeholder="Interno o laboratorio externo"
                    value={activityForm.proveedor_o_ejecutor}
                    onChange={(e) => setActivityForm({ ...activityForm, proveedor_o_ejecutor: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setActivityModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingActivity}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {savingActivity ? 'Guardando...' : 'Guardar actividad'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Registrar Ejecución Real Modal */}
      {completeTarget && detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Registrar ejecución real</h2>
                <p className="text-xs text-slate-500 mt-0.5">{completeTarget.titulo}</p>
              </div>
              <button type="button" onClick={() => setCompleteTarget(null)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCompleteActivity} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha real de ejecución *</label>
                  <input
                    type="date"
                    required
                    value={completeForm.fecha_ejecucion_real}
                    onChange={(e) => setCompleteForm({ ...completeForm, fecha_ejecucion_real: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">N° Certificado / Informe</label>
                  <input
                    type="text"
                    value={completeForm.numero_certificado_informe}
                    onChange={(e) =>
                      setCompleteForm({ ...completeForm, numero_certificado_informe: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Documento evidencia</label>
                  <select
                    value={completeForm.documento_evidencia_id}
                    onChange={(e) => setCompleteForm({ ...completeForm, documento_evidencia_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value="">Sin vincular aún</option>
                    {detail.documents
                      .filter((d) => d.es_vigente)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.tipo_documental_codigo} — {d.titulo}
                        </option>
                      ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
                  <textarea
                    rows={2}
                    value={completeForm.observaciones}
                    onChange={(e) => setCompleteForm({ ...completeForm, observaciones: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button type="button" onClick={() => setCompleteTarget(null)} className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded">
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded">
                  {saving ? 'Guardando...' : 'Confirmar ejecución'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Document Relation Modal */}
      {linkDocTarget && detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Vincular antecedente</h2>
                <p className="text-xs text-slate-500 mt-0.5">{linkDocTarget.titulo}</p>
              </div>
              <button type="button" onClick={() => setLinkDocTarget(null)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveLink} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Asociar a actividad del equipo
                </label>
                <select
                  value={linkForm.actividad_id}
                  onChange={(e) => setLinkForm({ ...linkForm, actividad_id: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  <option value="">Ninguna actividad</option>
                  {detail.activities.map((a) => (
                    <option key={a.id} value={a.id}>
                      [{a.estado}] {a.tipo}: {a.titulo} ({formatDate(a.fecha_programada)})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  O asociar a otro documento del equipo (ej.: C000005 → Certificado)
                </label>
                <select
                  value={linkForm.documento_relacionado_id}
                  onChange={(e) => setLinkForm({ ...linkForm, documento_relacionado_id: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  <option value="">Ningún otro documento</option>
                  {detail.documents
                    .filter((d) => d.id !== linkDocTarget.id)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.tipo_documental_codigo} — {d.titulo}
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Tipo de relación</label>
                <input
                  type="text"
                  required
                  value={linkForm.tipo_relacion}
                  onChange={(e) => setLinkForm({ ...linkForm, tipo_relacion: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button type="button" onClick={() => setLinkDocTarget(null)} className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded">
                  Cancelar
                </button>
                <button type="submit" disabled={saving} className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded">
                  {saving ? 'Vinculando...' : 'Guardar vínculo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Equipment Modal */}
      {editOpen && detail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Editar equipo — {detail.equipo.codigo_interno}
                </h2>
                <p className="text-xs text-slate-500">
                  El código interno no puede modificarse para preservar la trazabilidad.
                </p>
              </div>
              <button type="button" onClick={() => setEditOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nombre del equipo</label>
                  <input
                    type="text"
                    required
                    value={editForm.nombre}
                    onChange={(e) => setEditForm({ ...editForm, nombre: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Categoría EPA000018</label>
                  <select
                    value={editForm.categoria_equipo}
                    onChange={(e) => setEditForm({ ...editForm, categoria_equipo: e.target.value as EquipmentCategory })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Área</label>
                  <select
                    value={editForm.area}
                    onChange={(e) => setEditForm({ ...editForm, area: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {areas.map((a) => (
                      <option key={a.id} value={a.nombre}>
                        {a.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Marca</label>
                  <input
                    type="text"
                    required
                    value={editForm.marca}
                    onChange={(e) => setEditForm({ ...editForm, marca: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Modelo</label>
                  <input
                    type="text"
                    required
                    value={editForm.modelo}
                    onChange={(e) => setEditForm({ ...editForm, modelo: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Número de serie</label>
                  <input
                    type="text"
                    required
                    value={editForm.numero_serie}
                    onChange={(e) => setEditForm({ ...editForm, numero_serie: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ubicación</label>
                  <input
                    type="text"
                    required
                    value={editForm.ubicacion}
                    onChange={(e) => setEditForm({ ...editForm, ubicacion: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado operativo</label>
                  <select
                    value={editForm.estado_operativo}
                    onChange={(e) => setEditForm({ ...editForm, estado_operativo: e.target.value as EquipmentStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Responsable</label>
                  <input
                    type="text"
                    required
                    value={editForm.responsable}
                    onChange={(e) => setEditForm({ ...editForm, responsable: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Correo del responsable</label>
                  <input
                    type="email"
                    value={editForm.responsable_email}
                    onChange={(e) => setEditForm({ ...editForm, responsable_email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
                  <textarea
                    rows={2}
                    value={editForm.observaciones}
                    onChange={(e) => setEditForm({ ...editForm, observaciones: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {saving ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
