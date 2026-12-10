import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, FileCheck2, Lock, Upload, X } from 'lucide-react';
import type {
  DocumentRecord,
  DocumentType,
  Equipment,
  WordTemplate,
} from '../shared/types';
import { apiDownloadFile, apiRequest } from '../lib/api';
import { templateValidationTextClass } from '../lib/format';

interface GeneratorViewProps {
  templates: WordTemplate[];
  equipments: Equipment[];
  documentTypes: DocumentType[];
  preselectedEquipmentId: number | null;
  operatorName: string;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  automatico: '1. Campo automático (desde ficha del equipo)',
  variable: '2. Campo variable (solicitado al usuario)',
  manual: '3. Campo de ingreso manual',
  intacto: '4. Campo intacto (no modificable)',
  protegido: '5. Elemento protegido del formato institucional',
};

export function GeneratorView({
  templates,
  equipments,
  documentTypes,
  preselectedEquipmentId,
  operatorName,
  onRefresh,
  onNotify,
}: GeneratorViewProps) {
  const [selectedTemplateId, setSelectedTemplateId] = useState<number>(templates[0]?.id || 0);
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<number>(
    preselectedEquipmentId || equipments[0]?.id || 0
  );
  const [tituloDocumento, setTituloDocumento] = useState('');
  const [numeroCertificado, setNumeroCertificado] = useState('');
  const [fechaEmision, setFechaEmision] = useState(new Date().toISOString().slice(0, 10));
  const [fechaVencimiento, setFechaVencimiento] = useState('');
  const [userFields, setUserFields] = useState<Record<string, string>>({});
  const [generating, setGenerating] = useState(false);
  const [validatingTpl, setValidatingTpl] = useState(false);
  const [validationReference, setValidationReference] = useState('');
  const [lastResult, setLastResult] = useState<{
    document: DocumentRecord;
    warnings: string[];
  } | null>(null);

  const [uploadTplOpen, setUploadTplOpen] = useState(false);
  const [tplFile, setTplFile] = useState<File | null>(null);
  const [uploadingTpl, setUploadingTpl] = useState(false);
  const [tplForm, setTplForm] = useState({
    codigo_documental: '',
    nombre: '',
    revision_institucional: 'Rev. 26',
    fecha_revision: new Date().toISOString().slice(0, 10),
    tipo_documental_id: documentTypes[0]?.id ? String(documentTypes[0].id) : '',
    hoja_excel: '',
  });

  useEffect(() => {
    if (preselectedEquipmentId) {
      setSelectedEquipmentId(preselectedEquipmentId);
    }
  }, [preselectedEquipmentId]);

  useEffect(() => {
    if (!selectedTemplateId && templates[0]) {
      setSelectedTemplateId(templates[0].id);
    }
  }, [templates, selectedTemplateId]);

  useEffect(() => {
    if (!selectedEquipmentId && equipments[0]) {
      setSelectedEquipmentId(equipments[0].id);
    }
  }, [equipments, selectedEquipmentId]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || templates[0] || null,
    [templates, selectedTemplateId]
  );

  const activeEquipment = useMemo(
    () => equipments.find((e) => e.id === selectedEquipmentId) || equipments[0] || null,
    [equipments, selectedEquipmentId]
  );

  useEffect(() => {
    setValidationReference(activeTemplate?.referencia_validacion || '');
  }, [activeTemplate?.id, activeTemplate?.referencia_validacion]);

  useEffect(() => {
    if (!activeTemplate || !activeEquipment) return;
    setTituloDocumento(`${activeTemplate.nombre} — ${activeEquipment.codigo_interno}`);
    const initial: Record<string, string> = {};
    for (const c of activeTemplate.campos) {
      if (c.categoria === 'variable' || c.categoria === 'manual') {
        if (c.clave.includes('fecha')) {
          initial[c.clave] = new Date().toISOString().slice(0, 10);
        } else if (c.clave === 'elaborado_por' || c.clave === 'ejecutado_por' || c.clave === 'recepcion_conforme') {
          initial[c.clave] = operatorName || activeEquipment.responsable;
        } else {
          initial[c.clave] = '';
        }
      }
    }
    setUserFields(initial);
  }, [activeTemplate?.id, activeEquipment?.id, operatorName]);

  function getAutoPreview(origen?: string): string {
    if (!activeEquipment || !origen) return '—';
    if (origen === 'marca_modelo') return `${activeEquipment.marca} ${activeEquipment.modelo}`;
    const map: Record<string, string> = {
      codigo_interno: activeEquipment.codigo_interno,
      nombre: activeEquipment.nombre,
      categoria_equipo: activeEquipment.categoria_equipo,
      numero_serie: activeEquipment.numero_serie,
      area: activeEquipment.area,
      ubicacion: activeEquipment.ubicacion,
      responsable: activeEquipment.responsable,
      fecha_ingreso: activeEquipment.fecha_ingreso,
      estado_operativo: activeEquipment.estado_operativo,
    };
    return map[origen] || '—';
  }

  async function handleToggleTemplateValidation() {
    if (!activeTemplate) return;
    const nextState =
      activeTemplate.estado_validacion === 'Validada' ? 'Pendiente de validación' : 'Validada';
    if (nextState === 'Validada' && validationReference.trim().length < 5) {
      onNotify('Indique la referencia del formato institucional cotejado.', 'error');
      return;
    }
    setValidatingTpl(true);
    try {
      await apiRequest(`/templates/${activeTemplate.id}/validate`, {
        method: 'PATCH',
        body: { estado_validacion: nextState, referencia_validacion: validationReference.trim() },
      });
      await onRefresh();
      onNotify(`Plantilla ${activeTemplate.codigo_documental} marcada como "${nextState}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo cambiar validación.', 'error');
    } finally {
      setValidatingTpl(false);
    }
  }

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!activeTemplate || !activeEquipment) return;
    if (activeTemplate.formato === 'PDF') {
      onNotify(
        'Las plantillas PDF se conservan intactas para referencia oficial. Descargue la copia maestra directamente.',
        'error'
      );
      return;
    }

    setGenerating(true);
    setLastResult(null);
    try {
      const res = await apiRequest<{ document: DocumentRecord; warnings: string[] }>(
        '/templates/generate',
        {
          method: 'POST',
          body: {
            template_id: activeTemplate.id,
            equipo_id: activeEquipment.id,
            titulo_documento: tituloDocumento,
            numero_certificado: numeroCertificado || null,
            fecha_emision: fechaEmision,
            fecha_vencimiento: fechaVencimiento || null,
            campos_usuario: userFields,
          },
        }
      );
      setLastResult(res);
      await onRefresh();
      onNotify(
        `Documento ${res.document.nombre_archivo_original} generado en 01_EQUIPOS y 03_DOCUMENTOS_GENERADOS (pendiente de firma manual).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al generar el documento.', 'error');
    } finally {
      setGenerating(false);
    }
  }

  async function handleUploadTemplate(e: React.FormEvent) {
    e.preventDefault();
    if (!tplFile) {
      onNotify('Seleccione un archivo .docx, .xlsx o .pdf institucional.', 'error');
      return;
    }
    setUploadingTpl(true);
    try {
      const fd = new FormData();
      fd.append('plantilla', tplFile);
      fd.append('codigo_documental', tplForm.codigo_documental);
      fd.append('nombre', tplForm.nombre);
      fd.append('revision_institucional', tplForm.revision_institucional);
      fd.append('fecha_revision', tplForm.fecha_revision);
      fd.append('tipo_documental_id', tplForm.tipo_documental_id);
      if (tplForm.hoja_excel.trim()) {
        fd.append('hoja_excel', tplForm.hoja_excel.trim());
      }

      const created = await apiRequest<WordTemplate>('/templates/upload', {
        method: 'POST',
        formData: fd,
      });
      await onRefresh();
      setSelectedTemplateId(created.id);
      setUploadTplOpen(false);
      setTplFile(null);
      onNotify(
        `Plantilla maestra ${created.codigo_documental} (${created.formato}) guardada en 02_PLANTILLAS/${created.formato}/ con SHA-256.`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al registrar la plantilla.', 'error');
    } finally {
      setUploadingTpl(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Institutional Protection Banner */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Lock className="w-4 h-4 text-blue-700" />
            Protección estricta de plantillas maestras (02_PLANTILLAS / EXCEL, WORD y PDF)
          </div>
          <p className="text-xs text-slate-600 max-w-3xl leading-relaxed">
            Las copias maestras se protegen mediante SHA-256 y nunca se modifican. SIGED completa exclusivamente los marcadores identificados manteniendo encabezados, tipografías, estilos, fórmulas Excel y bloques de firma originales (no se insertan firmas PNG automáticamente).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setUploadTplOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap shrink-0 self-start lg:self-auto"
        >
          <Upload className="w-3.5 h-3.5" />
          Registrar plantilla (.docx / .xlsx / .pdf)
        </button>
      </div>

      {/* Main Workspace: Left = Selection & Generation Form, Right = 5-Category Protection Matrix */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Form */}
        <form
          onSubmit={handleGenerate}
          className="xl:col-span-7 bg-white border border-slate-200 rounded-lg overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Generar copia desde plantilla maestra
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Se archiva en 01_EQUIPOS y 03_DOCUMENTOS_GENERADOS con estado inicial "Pendiente de firma".
              </p>
            </div>
            {activeTemplate && (
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs px-2 py-0.5 bg-slate-200/70 text-slate-800 rounded">
                  {activeTemplate.formato}
                </span>
                <span className={`text-xs ${templateValidationTextClass(activeTemplate.estado_validacion)}`}>
                  {activeTemplate.estado_validacion}
                </span>
              </div>
            )}
          </div>

          <div className="p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Plantilla institucional *
                </label>
                <select
                  value={activeTemplate?.id || ''}
                  onChange={(e) => setSelectedTemplateId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  {templates.map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      [{tpl.formato}] {tpl.codigo_documental} ({tpl.revision_institucional}) — {tpl.nombre}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Equipo destinatario *
                </label>
                {equipments.length === 0 ? (
                  <div className="px-3 py-2 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded">
                    Registre al menos un equipo en el Inventario para generar formularios.
                  </div>
                ) : (
                  <select
                    value={activeEquipment?.id || ''}
                    onChange={(e) => setSelectedEquipmentId(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {equipments.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.codigo_interno} — {eq.nombre}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>

            {activeTemplate && activeTemplate.formato === 'PDF' && (
              <div className="p-4 bg-amber-50 border border-amber-200 rounded text-xs text-amber-900 space-y-1">
                <div className="font-semibold">Documento PDF maestro de solo lectura</div>
                <p>
                  Los archivos PDF incorporados en 02_PLANTILLAS/PDF/ no se editan automáticamente para proteger la integridad institucional. Descargue la copia maestra y luego incorpore el archivo completado/firmado mediante "Subir documento".
                </p>
              </div>
            )}

            {activeTemplate && activeEquipment && activeTemplate.formato !== 'PDF' && (
              <>
                {/* Automatic Fields Preview */}
                <div className="pt-4 border-t border-slate-200">
                  <h3 className="text-xs font-semibold text-slate-700 mb-3">
                    1. Campos automáticos recuperados de la ficha del equipo
                    {activeTemplate.hoja_excel ? ` · Hoja Excel: ${activeTemplate.hoja_excel}` : ''}
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-xs bg-slate-50 border border-slate-200 rounded p-4">
                    {activeTemplate.campos
                      .filter((c) => c.categoria === 'automatico')
                      .map((campo) => (
                        <div key={campo.clave} className="flex justify-between gap-2 py-0.5">
                          <span className="text-slate-500">{campo.etiqueta}:</span>
                          <span className="font-medium text-slate-900 text-right">
                            {getAutoPreview(campo.origen_equipo)}
                          </span>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Variable & Manual Fields */}
                <div className="pt-4 border-t border-slate-200 space-y-4">
                  <h3 className="text-xs font-semibold text-slate-700">
                    2 y 3. Campos variables y de ingreso manual autorizados
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Título del registro en expediente *
                      </label>
                      <input
                        type="text"
                        required
                        value={tituloDocumento}
                        onChange={(e) => setTituloDocumento(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Fecha de emisión *
                      </label>
                      <input
                        type="date"
                        required
                        value={fechaEmision}
                        onChange={(e) => setFechaEmision(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Fecha de vencimiento (si aplica)
                      </label>
                      <input
                        type="date"
                        value={fechaVencimiento}
                        onChange={(e) => setFechaVencimiento(e.target.value)}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Número de certificado / orden / folio (opcional)
                      </label>
                      <input
                        type="text"
                        value={numeroCertificado}
                        onChange={(e) => setNumeroCertificado(e.target.value)}
                        placeholder="Ej.: VER-2026-0304"
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                      />
                    </div>

                    {activeTemplate.campos
                      .filter((c) => c.categoria === 'variable' || c.categoria === 'manual')
                      .map((campo) => (
                        <div
                          key={campo.clave}
                          className={campo.categoria === 'manual' ? 'sm:col-span-2' : ''}
                        >
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            {campo.etiqueta} {campo.requerido ? '*' : ''}
                          </label>
                          {campo.categoria === 'manual' ? (
                            <textarea
                              rows={3}
                              required={Boolean(campo.requerido)}
                              value={userFields[campo.clave] || ''}
                              onChange={(e) =>
                                setUserFields({ ...userFields, [campo.clave]: e.target.value })
                              }
                              placeholder={campo.descripcion}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                            />
                          ) : (
                            <input
                              type={campo.clave.includes('fecha') ? 'date' : 'text'}
                              required={Boolean(campo.requerido)}
                              value={userFields[campo.clave] || ''}
                              onChange={(e) =>
                                setUserFields({ ...userFields, [campo.clave]: e.target.value })
                              }
                              placeholder={campo.descripcion}
                              className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                            />
                          )}
                        </div>
                      ))}
                  </div>
                </div>

                {lastResult && (
                  <div className="p-4 bg-emerald-50 border border-emerald-200 rounded space-y-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-sm font-semibold text-emerald-900">
                        <FileCheck2 className="w-4 h-4" />
                        Documento generado y archivado (Pendiente de firma manual)
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          apiDownloadFile(
                            `/documents/${lastResult.document.id}/download`,
                            lastResult.document.nombre_archivo_original
                          )
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 hover:bg-emerald-800 rounded whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Descargar {lastResult.document.extension}
                      </button>
                    </div>
                    <div className="text-xs text-emerald-800 font-mono">
                      {lastResult.document.nombre_archivo_original} · v{lastResult.document.version_numero} · SHA-256:{' '}
                      {lastResult.document.sha256.slice(0, 16)}…
                    </div>
                    {lastResult.warnings.length > 0 && (
                      <ul className="text-xs text-amber-800 list-disc pl-4 pt-1">
                        {lastResult.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </>
            )}

            {activeTemplate && (
              <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() =>
                    apiDownloadFile(
                      `/templates/${activeTemplate.id}/download-master`,
                      activeTemplate.nombre_archivo_maestro
                    )
                  }
                  className="text-xs font-medium text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar copia maestra inalterada
                </button>
                {activeTemplate.formato !== 'PDF' && (
                  <button
                    type="submit"
                    disabled={
                      generating ||
                      activeTemplate.estado_validacion !== 'Validada' ||
                      !activeTemplate.referencia_validacion.trim() ||
                      !activeTemplate.integridad_verificada ||
                      !activeEquipment
                    }
                    className="px-5 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded whitespace-nowrap"
                  >
                    {generating
                      ? 'Generando copia...'
                      : activeTemplate.formato === 'EXCEL'
                        ? 'Generar planilla Excel (.xlsx)'
                        : 'Generar documento Word (.docx)'}
                  </button>
                )}
                {activeTemplate.estado_validacion !== 'Validada' && (
                  <p className="w-full text-xs text-amber-700">
                    Coteje esta plantilla con el formato institucional y registre su fuente antes de generar documentos.
                  </p>
                )}
              </div>
            )}
          </div>
        </form>

        {/* Right: Mandatory 5-Point Institutional Template Inspection */}
        {activeTemplate && (
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">
                  Auditoría de plantilla: {activeTemplate.codigo_documental}
                </h3>
                <span
                  className={`text-xs font-medium ${
                    activeTemplate.integridad_verificada ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  {activeTemplate.integridad_verificada ? 'SHA-256 verificado' : 'Integridad alterada'}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 font-mono">
                  {activeTemplate.revision_institucional} · {activeTemplate.fecha_revision} ·{' '}
                  {activeTemplate.sha256_maestro.slice(0, 12)}…
                </span>
                <button
                  type="button"
                  disabled={validatingTpl}
                  onClick={handleToggleTemplateValidation}
                  className="inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-900"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {activeTemplate.estado_validacion === 'Validada'
                    ? 'Marcar pendiente de validación'
                    : 'Marcar plantilla validada'}
                </button>
              </div>
              {activeTemplate.referencia_validacion && (
                <p className="text-xs text-slate-600">Fuente cotejada: {activeTemplate.referencia_validacion}</p>
              )}
              {activeTemplate.estado_validacion !== 'Validada' && (
                <label className="block text-xs text-slate-600">
                  Referencia del formato institucional cotejado
                  <input
                    value={validationReference}
                    onChange={(event) => setValidationReference(event.target.value)}
                    maxLength={300}
                    placeholder="Código, revisión y ubicación de la fuente controlada"
                    className="mt-2 w-full rounded border border-slate-300 px-2 py-1.5 text-sm"
                  />
                </label>
              )}
            </div>

            <div className="p-6 space-y-5 text-xs flex-1 overflow-y-auto">
              {(['automatico', 'variable', 'manual', 'intacto'] as const).map((cat) => {
                const list = activeTemplate.campos.filter((c) => c.categoria === cat);
                return (
                  <div key={cat}>
                    <h4 className="font-semibold text-slate-800 mb-1.5">{CATEGORY_LABELS[cat]}</h4>
                    {list.length === 0 ? (
                      <p className="text-slate-400">Ninguno definido.</p>
                    ) : (
                      <ul className="space-y-1 text-slate-600">
                        {list.map((c) => (
                          <li key={c.clave} className="flex items-baseline justify-between gap-2">
                            <span>{c.etiqueta}</span>
                            <span className="font-mono text-[11px] text-slate-400">{`{${c.clave}}`}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}

              <div className="pt-3 border-t border-slate-200">
                <h4 className="font-semibold text-slate-800 mb-1.5">{CATEGORY_LABELS.protegido}</h4>
                <ul className="space-y-1 text-slate-600 list-disc pl-4">
                  {activeTemplate.elementos_protegidos.map((el, idx) => (
                    <li key={idx}>{el}</li>
                  ))}
                </ul>
              </div>

              {activeTemplate.limitaciones_conocidas.length > 0 && (
                <div className="pt-3 border-t border-slate-200">
                  <h4 className="font-semibold text-amber-800 mb-1.5">
                    Limitaciones informadas (sin alteración silenciosa)
                  </h4>
                  <ul className="space-y-1 text-amber-800 list-disc pl-4">
                    {activeTemplate.limitaciones_conocidas.map((lim, idx) => (
                      <li key={idx}>{lim}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Upload New Master Template Modal */}
      {uploadTplOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Registrar plantilla maestra (.docx / .xlsx / .pdf)
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Se archivará en 02_PLANTILLAS/ con sello SHA-256 y estado inicial "Pendiente de validación".
                </p>
              </div>
              <button type="button" onClick={() => setUploadTplOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUploadTemplate} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Código documental *</label>
                  <input
                    type="text"
                    required
                    placeholder="E000001 / FOR-LAB-04"
                    value={tplForm.codigo_documental}
                    onChange={(e) => setTplForm({ ...tplForm, codigo_documental: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Revisión oficial *</label>
                  <input
                    type="text"
                    required
                    value={tplForm.revision_institucional}
                    onChange={(e) => setTplForm({ ...tplForm, revision_institucional: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nombre del formulario *</label>
                  <input
                    type="text"
                    required
                    value={tplForm.nombre}
                    onChange={(e) => setTplForm({ ...tplForm, nombre: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha de revisión *</label>
                  <input
                    type="date"
                    required
                    value={tplForm.fecha_revision}
                    onChange={(e) => setTplForm({ ...tplForm, fecha_revision: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tipo documental *</label>
                  <select
                    value={tplForm.tipo_documental_id}
                    onChange={(e) => setTplForm({ ...tplForm, tipo_documental_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {documentTypes.map((dt) => (
                      <option key={dt.id} value={dt.id}>
                        {dt.codigo} — {dt.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Hoja objetivo si es Excel (opcional)
                  </label>
                  <input
                    type="text"
                    placeholder="Ej.: Identificación"
                    value={tplForm.hoja_excel}
                    onChange={(e) => setTplForm({ ...tplForm, hoja_excel: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Archivo oficial (.docx, .xlsx o .pdf) *
                  </label>
                  <input
                    type="file"
                    required
                    accept=".docx,.xlsx,.pdf"
                    onChange={(e) => setTplFile(e.target.files?.[0] || null)}
                    className="w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-800"
                  />
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setUploadTplOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={uploadingTpl}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {uploadingTpl ? 'Registrando...' : 'Registrar copia maestra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
