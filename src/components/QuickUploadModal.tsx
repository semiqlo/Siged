import React, { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronUp, FileUp, Search, Upload, X } from 'lucide-react';
import type {
  DocumentAntecedentKind,
  DocumentRecord,
  DocumentType,
  Equipment,
  ScheduledActivity,
  SignatureStatus,
} from '../shared/types';
import { apiRequest } from '../lib/api';
import { formatBytes, formatDate } from '../lib/format';

interface QuickUploadModalProps {
  open: boolean;
  equipments: Equipment[];
  documentTypes: DocumentType[];
  activities: ScheduledActivity[];
  documents: DocumentRecord[];
  preselectedEquipmentId?: number | null;
  preselectedDocTypeId?: number | null;
  onClose: () => void;
  onUploaded: (equipmentId: number) => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const ACCEPTED_EXTENSIONS = '.pdf,.xlsx,.xls,.docx,.doc,.jpg,.jpeg,.png,.webp';

const ANTECEDENT_KINDS: DocumentAntecedentKind[] = [
  'Mantención',
  'Calibración',
  'Verificación',
  'Certificado',
  'Registro periódico',
  'Otro antecedente',
];

const SIGNATURE_STATES: SignatureStatus[] = [
  'Pendiente de firma',
  'Firmado',
  'Documento firmado incorporado',
];

export function QuickUploadModal({
  open,
  equipments,
  documentTypes,
  activities,
  documents,
  preselectedEquipmentId,
  preselectedDocTypeId,
  onClose,
  onUploaded,
  onNotify,
}: QuickUploadModalProps) {
  const [equipmentQuery, setEquipmentQuery] = useState('');
  const [equipoId, setEquipoId] = useState<string>('');
  const [tipoDocId, setTipoDocId] = useState<string>('');
  const [tipoAntecedente, setTipoAntecedente] = useState<DocumentAntecedentKind>('Otro antecedente');
  const [fechaEmision, setFechaEmision] = useState(new Date().toISOString().slice(0, 10));
  const [periodoDocumento, setPeriodoDocumento] = useState('');
  const [estadoFirma, setEstadoFirma] = useState<SignatureStatus>('Pendiente de firma');
  const [actividadId, setActividadId] = useState<string>('');
  const [docRelacionadoId, setDocRelacionadoId] = useState<string>('');
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);

  const [showOptional, setShowOptional] = useState(false);
  const [fechaVencimiento, setFechaVencimiento] = useState('');
  const [numeroCertificado, setNumeroCertificado] = useState('');

  const [confirmStep, setConfirmStep] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    if (!open) return;
    setEquipmentQuery('');
    const defaultEq =
      preselectedEquipmentId && equipments.some((e) => e.id === preselectedEquipmentId)
        ? String(preselectedEquipmentId)
        : equipments[0]?.id
          ? String(equipments[0].id)
          : '';
    const defaultType =
      preselectedDocTypeId && documentTypes.some((d) => d.id === preselectedDocTypeId)
        ? String(preselectedDocTypeId)
        : documentTypes[0]?.id
          ? String(documentTypes[0].id)
          : '';
    setEquipoId(defaultEq);
    setTipoDocId(defaultType);
    setTipoAntecedente('Otro antecedente');
    setFechaEmision(new Date().toISOString().slice(0, 10));
    setPeriodoDocumento('');
    setEstadoFirma('Pendiente de firma');
    setActividadId('');
    setDocRelacionadoId('');
    setFile(null);
    setFechaVencimiento('');
    setNumeroCertificado('');
    setShowOptional(false);
    setConfirmStep(false);
  }, [open, preselectedEquipmentId, preselectedDocTypeId, equipments, documentTypes]);

  const filteredEquipments = useMemo(() => {
    const q = equipmentQuery.trim().toLowerCase();
    if (!q) return equipments;
    return equipments.filter((eq) =>
      `${eq.codigo_interno} ${eq.nombre} ${eq.marca} ${eq.modelo} ${eq.numero_serie}`
        .toLowerCase()
        .includes(q)
    );
  }, [equipments, equipmentQuery]);

  useEffect(() => {
    if (!open || filteredEquipments.length === 0) return;
    if (!filteredEquipments.some((e) => String(e.id) === equipoId)) {
      setEquipoId(String(filteredEquipments[0].id));
      setActividadId('');
      setDocRelacionadoId('');
    }
  }, [filteredEquipments, equipoId, open]);

  const selectedEquipment = useMemo(
    () => equipments.find((e) => String(e.id) === equipoId) || null,
    [equipments, equipoId]
  );

  const selectedDocType = useMemo(
    () => documentTypes.find((dt) => String(dt.id) === tipoDocId) || null,
    [documentTypes, tipoDocId]
  );

  const activitiesForEquipment = useMemo(
    () => activities.filter((act) => String(act.equipo_id) === equipoId),
    [activities, equipoId]
  );

  const docsForEquipment = useMemo(
    () => documents.filter((d) => String(d.equipo_id) === equipoId && d.es_vigente),
    [documents, equipoId]
  );

  const selectedActivity = useMemo(
    () => activitiesForEquipment.find((a) => String(a.id) === actividadId) || null,
    [activitiesForEquipment, actividadId]
  );

  if (!open) return null;

  function handleDrop(e: React.DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) {
      setFile(dropped);
    }
  }

  function handleContinueToConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!equipoId || !tipoDocId) {
      onNotify('Seleccione el equipo y el tipo de documento.', 'error');
      return;
    }
    if (!file) {
      onNotify('Seleccione o arrastre un archivo antes de continuar.', 'error');
      return;
    }
    setConfirmStep(true);
  }

  async function handleConfirmUpload() {
    if (!file || !equipoId || !tipoDocId) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('archivo', file);
      fd.append('equipo_id', equipoId);
      fd.append('tipo_documental_id', tipoDocId);
      fd.append('tipo_antecedente', tipoAntecedente);
      fd.append('estado_firma', estadoFirma);
      if (fechaEmision) fd.append('fecha_emision', fechaEmision);
      if (periodoDocumento.trim()) fd.append('periodo_documento', periodoDocumento.trim());
      if (actividadId) fd.append('actividad_relacionada_id', actividadId);
      if (docRelacionadoId) fd.append('documento_relacionado_id', docRelacionadoId);
      if (fechaVencimiento) fd.append('fecha_vencimiento', fechaVencimiento);
      if (numeroCertificado.trim()) fd.append('numero_certificado', numeroCertificado.trim());

      await apiRequest('/documents', { method: 'POST', formData: fd });
      const targetEqId = Number(equipoId);
      await onUploaded(targetEqId);
      onClose();
      onNotify(
        actividadId
          ? 'Documento guardado y vinculado a la actividad seleccionada.'
          : 'Documento incorporado al expediente del equipo.'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No fue posible guardar el documento.', 'error');
      setConfirmStep(false);
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Subir documento</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Se registra automáticamente el operador Windows, fecha, hora y huella digital SHA-256.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
            aria-label="Cerrar ventana"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {equipments.length === 0 ? (
          <div className="p-6 text-center space-y-3">
            <p className="text-sm text-slate-700">
              Aún no hay equipos registrados en el inventario.
            </p>
            <p className="text-xs text-slate-500">
              Registre primero un equipo desde el inventario para asociarle documentación.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
            >
              Entendido
            </button>
          </div>
        ) : confirmStep ? (
          <div className="p-6 space-y-5 overflow-y-auto">
            <div className="flex items-start gap-3 p-4 bg-blue-50/70 border border-blue-200 rounded-lg">
              <CheckCircle2 className="w-5 h-5 text-blue-700 shrink-0 mt-0.5" />
              <div className="text-xs text-slate-700 space-y-1">
                <div className="font-semibold text-slate-900 text-sm">
                  Confirme los datos antes de guardar
                </div>
                <p>
                  El archivo quedará archivado en 01_EQUIPOS/{selectedEquipment?.codigo_interno}/ sin sobrescribir historial.
                </p>
              </div>
            </div>

            <dl className="divide-y divide-slate-100 border border-slate-200 rounded-lg text-sm">
              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <dt className="text-xs text-slate-500">Equipo seleccionado</dt>
                <dd className="font-medium text-slate-900 text-right">
                  <span className="font-mono text-blue-800 mr-1.5">
                    {selectedEquipment?.codigo_interno}
                  </span>
                  {selectedEquipment?.nombre}
                </dd>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <dt className="text-xs text-slate-500">Tipo / Antecedente</dt>
                <dd className="font-medium text-slate-900 text-right">
                  {selectedDocType?.codigo} — {selectedDocType?.nombre} ({tipoAntecedente})
                </dd>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <dt className="text-xs text-slate-500">Estado de firma</dt>
                <dd className="text-xs font-medium text-slate-800 text-right">{estadoFirma}</dd>
              </div>
              <div className="px-4 py-3 flex items-center justify-between gap-4">
                <dt className="text-xs text-slate-500">Archivo adjunto</dt>
                <dd className="font-mono text-xs text-slate-800 text-right">
                  {file?.name} ({file ? formatBytes(file.size) : ''})
                </dd>
              </div>
              {selectedActivity && (
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <dt className="text-xs text-slate-500">Actividad vinculada</dt>
                  <dd className="text-xs font-medium text-slate-800 text-right">
                    {selectedActivity.titulo} ({formatDate(selectedActivity.fecha_programada)})
                  </dd>
                </div>
              )}
            </dl>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={uploading}
                onClick={() => setConfirmStep(false)}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
              >
                Volver
              </button>
              <button
                type="button"
                disabled={uploading}
                onClick={handleConfirmUpload}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded"
              >
                <Upload className="w-4 h-4" />
                {uploading ? 'Guardando...' : 'Confirmar y guardar'}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleContinueToConfirm} className="p-6 overflow-y-auto space-y-4">
            {/* 1. Equipo */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                1. Equipo *
              </label>
              <div className="space-y-1.5">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={equipmentQuery}
                    onChange={(e) => setEquipmentQuery(e.target.value)}
                    placeholder="Filtrar equipo por código, nombre, marca o serie..."
                    className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <select
                  required
                  value={equipoId}
                  onChange={(e) => {
                    setEquipoId(e.target.value);
                    setActividadId('');
                    setDocRelacionadoId('');
                  }}
                  aria-label="Seleccionar equipo"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
                >
                  {filteredEquipments.length === 0 ? (
                    <option value="">Sin coincidencias para la búsqueda</option>
                  ) : (
                    filteredEquipments.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.codigo_interno} — {eq.nombre} ({eq.marca})
                      </option>
                    ))
                  )}
                </select>
              </div>
            </div>

            {/* 2. Tipo de documento EPA000018 */}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                2. Tipo de documento (EPA000018 / Complementario) *
              </label>
              <select
                required
                value={tipoDocId}
                onChange={(e) => setTipoDocId(e.target.value)}
                aria-label="Tipo de documento"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
              >
                {documentTypes.map((dt) => (
                  <option key={dt.id} value={dt.id}>
                    {dt.codigo} — {dt.nombre}
                  </option>
                ))}
              </select>
            </div>

            {/* 3. Tipo de antecedente + Estado firma */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  3. Tipo de antecedente *
                </label>
                <select
                  value={tipoAntecedente}
                  onChange={(e) => setTipoAntecedente(e.target.value as DocumentAntecedentKind)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  {ANTECEDENT_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Estado de firma (manual)
                </label>
                <select
                  value={estadoFirma}
                  onChange={(e) => setEstadoFirma(e.target.value as SignatureStatus)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                >
                  {SIGNATURE_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 4. Fecha o período */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  4. Fecha del documento
                </label>
                <input
                  type="date"
                  value={fechaEmision}
                  onChange={(e) => setFechaEmision(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Período (si es registro diario/mensual)
                </label>
                <input
                  type="text"
                  value={periodoDocumento}
                  onChange={(e) => setPeriodoDocumento(e.target.value)}
                  placeholder="Ej.: Marzo 2026 o 2026-Q1"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
            </div>

            {/* 5. Archivo */}
            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1">
                5. Archivo *
              </span>
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-center gap-1.5 px-4 py-5 border-2 border-dashed rounded-lg cursor-pointer transition-colors text-center ${
                  dragging
                    ? 'border-blue-600 bg-blue-50/70'
                    : file
                      ? 'border-emerald-500 bg-emerald-50/40'
                      : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
                }`}
              >
                <FileUp className={`w-6 h-6 ${file ? 'text-emerald-700' : 'text-slate-400'}`} />
                {file ? (
                  <div>
                    <div className="text-sm font-medium text-slate-900">{file.name}</div>
                    <div className="text-xs text-slate-500 font-mono">
                      {formatBytes(file.size)} · Clic para reemplazar archivo
                    </div>
                  </div>
                ) : (
                  <div>
                    <div className="text-sm font-medium text-slate-700">
                      Arrastre el archivo aquí o haga clic para seleccionar
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      PDF, Word (.docx/.doc), Excel (.xlsx/.xls) o imágenes (.jpg/.png)
                    </div>
                  </div>
                )}
                <input
                  type="file"
                  accept={ACCEPTED_EXTENSIONS}
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  className="sr-only"
                />
              </label>
            </div>

            {/* Optional links & expiration */}
            <div className="border-t border-slate-100 pt-2">
              <button
                type="button"
                onClick={() => setShowOptional((prev) => !prev)}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
              >
                {showOptional ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                Vincular a actividad / documento y agregar vencimiento (opcional)
              </button>

              {showOptional && (
                <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 bg-slate-50 rounded border border-slate-200">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Fecha de vencimiento
                    </label>
                    <input
                      type="date"
                      value={fechaVencimiento}
                      onChange={(e) => setFechaVencimiento(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      N° certificado / informe
                    </label>
                    <input
                      type="text"
                      value={numeroCertificado}
                      onChange={(e) => setNumeroCertificado(e.target.value)}
                      placeholder="Ej.: CAL-2026-041"
                      className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded bg-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Actividad relacionada (calibración, verificación o mantención)
                    </label>
                    <select
                      value={actividadId}
                      onChange={(e) => setActividadId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    >
                      <option value="">Ninguna — Documento general del equipo</option>
                      {activitiesForEquipment.map((act) => (
                        <option key={act.id} value={act.id}>
                          [{act.estado}] {act.tipo}: {act.titulo} ({formatDate(act.fecha_programada)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Documento relacionado (ej.: vincular C000005 o E000061 a certificado)
                    </label>
                    <select
                      value={docRelacionadoId}
                      onChange={(e) => setDocRelacionadoId(e.target.value)}
                      className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded bg-white"
                    >
                      <option value="">Sin vínculo directo a otro documento</option>
                      {docsForEquipment.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.tipo_documental_codigo} — {d.titulo} ({d.nombre_archivo_original})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
              >
                Continuar
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
