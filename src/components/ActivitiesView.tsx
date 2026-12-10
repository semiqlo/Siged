import React, { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, FileWarning, Plus, Search, X } from 'lucide-react';
import type {
  ActivityType,
  DocumentRecord,
  Equipment,
  ScheduledActivity,
  SchedulingKind,
} from '../shared/types';
import { apiRequest } from '../lib/api';
import { alertLevelTextClass, formatDate } from '../lib/format';

interface ActivitiesViewProps {
  activities: ScheduledActivity[];
  equipments: Equipment[];
  documents: DocumentRecord[];
  alertThresholds: number[];
  operatorName: string;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const ACTIVITY_TYPES: ActivityType[] = [
  'Calibración',
  'Verificación',
  'Mantención preventiva',
  'Mantención correctiva',
  'Otro procedimiento',
];

const SCHEDULING_MODALITIES: SchedulingKind[] = [
  'Fecha de vencimiento',
  'Actividad periódica',
  'Registro por período',
  'Actividad asociada a evento',
];

export function ActivitiesView({
  activities,
  equipments,
  documents,
  alertThresholds,
  operatorName,
  onRefresh,
  onNotify,
}: ActivitiesViewProps) {
  const [filterTab, setFilterTab] = useState<'todas' | 'vencidas' | 'proximas' | 'completadas'>('todas');
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [modalityFilter, setModalityFilter] = useState('');

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createForm, setCreateForm] = useState({
    equipo_id: equipments[0]?.id ? String(equipments[0].id) : '',
    tipo: 'Calibración' as ActivityType,
    modalidad_programacion: 'Fecha de vencimiento' as SchedulingKind,
    periodo_objetivo: '',
    titulo: '',
    responsable: operatorName || '',
    proveedor_o_ejecutor: '',
    fecha_programada: new Date().toISOString().slice(0, 10),
    frecuencia_validada: false,
    frecuencia_dias: '365',
    base_documental_frecuencia: '',
    antecedentes_texto: '',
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activities.filter((act) => {
      if (filterTab === 'vencidas' && !(act.estado === 'Programada' && act.dias_restantes < 0)) return false;
      if (filterTab === 'proximas' && !(act.estado === 'Programada' && act.dias_restantes >= 0)) return false;
      if (filterTab === 'completadas' && act.estado !== 'Completada') return false;
      if (typeFilter && act.tipo !== typeFilter) return false;
      if (modalityFilter && act.modalidad_programacion !== modalityFilter) return false;
      if (!q) return true;
      return `${act.equipo_codigo} ${act.equipo_nombre} ${act.titulo} ${act.responsable} ${act.proveedor_o_ejecutor} ${act.periodo_objetivo || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [activities, filterTab, search, typeFilter, modalityFilter]);

  const counts = useMemo(
    () => ({
      todas: activities.length,
      vencidas: activities.filter((a) => a.estado === 'Programada' && a.dias_restantes < 0).length,
      proximas: activities.filter((a) => a.estado === 'Programada' && a.dias_restantes >= 0).length,
      completadas: activities.filter((a) => a.estado === 'Completada').length,
    }),
    [activities]
  );

  function openCreate() {
    setCreateForm((prev) => ({
      ...prev,
      equipo_id: equipments[0]?.id ? String(equipments[0].id) : prev.equipo_id,
      responsable: prev.responsable || operatorName,
    }));
    setCreateOpen(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const antecedentes = createForm.antecedentes_texto
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      await apiRequest('/activities', {
        method: 'POST',
        body: {
          equipo_id: Number(createForm.equipo_id),
          tipo: createForm.tipo,
          modalidad_programacion: createForm.modalidad_programacion,
          periodo_objetivo: createForm.periodo_objetivo.trim() || null,
          titulo: createForm.titulo,
          responsable: createForm.responsable,
          proveedor_o_ejecutor: createForm.proveedor_o_ejecutor,
          fecha_programada: createForm.fecha_programada,
          frecuencia_validada: createForm.frecuencia_validada,
          frecuencia_dias: createForm.frecuencia_validada ? Number(createForm.frecuencia_dias) : null,
          base_documental_frecuencia: createForm.frecuencia_validada
            ? createForm.base_documental_frecuencia
            : 'Pendiente de validación documental',
          antecedentes_requeridos: antecedentes.length > 0 ? antecedentes : undefined,
          observaciones: createForm.observaciones,
        },
      });
      await onRefresh();
      setCreateOpen(false);
      onNotify('Actividad programada y registrada en historial.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al programar la actividad.', 'error');
    } finally {
      setSaving(false);
    }
  }

  function openComplete(act: ScheduledActivity) {
    setCompleteTarget(act);
    setCompleteForm({
      fecha_ejecucion_real: new Date().toISOString().slice(0, 10),
      proveedor_o_ejecutor: act.proveedor_o_ejecutor || '',
      numero_certificado_informe: '',
      documento_evidencia_id: '',
      observaciones: act.observaciones || '',
      programar_siguiente_ciclo: act.frecuencia_validada,
    });
  }

  async function handleComplete(e: React.FormEvent) {
    e.preventDefault();
    if (!completeTarget) return;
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
          programar_siguiente_ciclo: completeTarget.frecuencia_validada && completeForm.programar_siguiente_ciclo,
        },
      });
      await onRefresh();
      setCompleteTarget(null);
      onNotify('Ejecución real registrada correctamente en el historial del equipo.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al completar la actividad.', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Annual General Programs Reminder */}
      <div className="bg-slate-50 border border-slate-200 rounded-lg px-4 py-3 flex items-center gap-3 text-xs text-slate-700">
        <CalendarClock className="w-4 h-4 text-blue-700 shrink-0" />
        <span>
          <strong>Recordatorio anual EPA000018:</strong> la emisión y actualización de los programas generales del laboratorio (<span className="font-mono">E000004</span>, <span className="font-mono">E000032</span>, <span className="font-mono">E000018</span>, <span className="font-mono">E000044</span>) tiene plazo anual hasta <strong>marzo</strong> y se gestiona en <strong>Matriz EPA000018 → Programas generales (04_PROGRAMAS)</strong>.
        </span>
      </div>

      {/* Segmented Filter Bar & Alert Policy */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit overflow-x-auto">
            {[
              { id: 'todas', label: `Todas (${counts.todas})` },
              { id: 'vencidas', label: `Vencidas (${counts.vencidas})` },
              { id: 'proximas', label: `Próximas (${counts.proximas})` },
              { id: 'completadas', label: `Completadas (${counts.completadas})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilterTab(tab.id as typeof filterTab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterTab === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={openCreate}
            disabled={equipments.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Programar actividad
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar equipo, actividad, período o responsable..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
              />
            </div>
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded bg-white"
            >
              <option value="">Todos los tipos</option>
              {ACTIVITY_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <select
              value={modalityFilter}
              onChange={(e) => setModalityFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded bg-white"
            >
              <option value="">Todas las modalidades</option>
              {SCHEDULING_MODALITIES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div className="text-xs text-slate-500">
            Umbrales locales: <span className="font-mono">{alertThresholds.join(', ')} días</span> · Próxima fecha automática solo con frecuencia validada.
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            No existen actividades registradas para los criterios seleccionados.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Equipo</th>
                  <th className="py-3 px-4">Actividad y modalidad</th>
                  <th className="py-3 px-4">Antecedentes vinculados / faltantes</th>
                  <th className="py-3 px-4">Programada / Real</th>
                  <th className="py-3 px-4">Frecuencia y ciclo</th>
                  <th className="py-3 px-4">Estado / Alerta</th>
                  <th className="py-3 px-4 text-right">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((act) => {
                  const linkedCount = act.antecedentes_vinculados?.length || 0;
                  const missingList = act.antecedentes_faltantes || [];
                  return (
                    <tr key={act.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-slate-900">{act.equipo_codigo}</div>
                        <div className="text-xs text-slate-500 truncate max-w-[160px]">{act.equipo_nombre}</div>
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{act.titulo}</div>
                        <div className="text-xs text-slate-500">
                          {act.tipo} · {act.modalidad_programacion}
                          {act.periodo_objetivo ? ` (${act.periodo_objetivo})` : ''}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Resp.: {act.responsable}
                          {act.proveedor_o_ejecutor ? ` · Ejec.: ${act.proveedor_o_ejecutor}` : ''}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {linkedCount > 0 ? (
                          <div className="text-emerald-700 font-medium">
                            {linkedCount} antecedente(s) vinculado(s)
                          </div>
                        ) : (
                          <div className="text-slate-400">Sin antecedentes vinculados</div>
                        )}
                        {missingList.length > 0 && (
                          <div className="flex items-start gap-1 text-amber-700 mt-0.5">
                            <FileWarning className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>Falta: {missingList.join(', ')}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap text-slate-700">
                        <div>Prog.: {formatDate(act.fecha_programada)}</div>
                        <div>Real: {formatDate(act.fecha_ejecucion_real)}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {act.frecuencia_validada && act.proxima_fecha_calculada ? (
                          <div>
                            <div className="font-mono tabular-nums text-slate-800">
                              Próx.: {formatDate(act.proxima_fecha_calculada)} ({act.frecuencia_dias} d)
                            </div>
                            <div className="text-slate-500">{act.base_documental_frecuencia}</div>
                          </div>
                        ) : (
                          <div className="text-amber-700">
                            Sin cálculo automático
                            <div className="text-slate-500">{act.base_documental_frecuencia}</div>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <div className={alertLevelTextClass(act.nivel_alerta)}>{act.nivel_alerta}</div>
                        {act.estado === 'Programada' && (
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {act.dias_restantes < 0
                              ? `${Math.abs(act.dias_restantes)} días vencida`
                              : `En ${act.dias_restantes} días`}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {act.estado === 'Programada' ? (
                          <button
                            type="button"
                            onClick={() => openComplete(act)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Registrar ejecución
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Cerrada</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Activity Modal */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <h2 className="text-base font-semibold text-slate-900">Programar actividad de equipo</h2>
              <button type="button" onClick={() => setCreateOpen(false)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Equipo *</label>
                  <select
                    required
                    value={createForm.equipo_id}
                    onChange={(e) => setCreateForm({ ...createForm, equipo_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {equipments.map((eq) => (
                      <option key={eq.id} value={eq.id}>
                        {eq.codigo_interno} — {eq.nombre}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Tipo de actividad *</label>
                  <select
                    value={createForm.tipo}
                    onChange={(e) => setCreateForm({ ...createForm, tipo: e.target.value as ActivityType })}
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Modalidad de programación *
                  </label>
                  <select
                    value={createForm.modalidad_programacion}
                    onChange={(e) =>
                      setCreateForm({
                        ...createForm,
                        modalidad_programacion: e.target.value as SchedulingKind,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {SCHEDULING_MODALITIES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Período objetivo (si aplica)
                  </label>
                  <input
                    type="text"
                    value={createForm.periodo_objetivo}
                    onChange={(e) => setCreateForm({ ...createForm, periodo_objetivo: e.target.value })}
                    placeholder="Ej.: Marzo 2026 / Semestre I-2026"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Título / alcance *</label>
                  <input
                    type="text"
                    required
                    value={createForm.titulo}
                    onChange={(e) => setCreateForm({ ...createForm, titulo: e.target.value })}
                    placeholder="Ej.: Calibración anual por laboratorio acreditado ISO/IEC 17025"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha programada *</label>
                  <input
                    type="date"
                    required
                    value={createForm.fecha_programada}
                    onChange={(e) => setCreateForm({ ...createForm, fecha_programada: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Responsable interno *</label>
                  <input
                    type="text"
                    required
                    value={createForm.responsable}
                    onChange={(e) => setCreateForm({ ...createForm, responsable: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Proveedor o ejecutor técnico</label>
                  <input
                    type="text"
                    value={createForm.proveedor_o_ejecutor}
                    onChange={(e) => setCreateForm({ ...createForm, proveedor_o_ejecutor: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Antecedentes esperados (opcional)
                  </label>
                  <input
                    type="text"
                    value={createForm.antecedentes_texto}
                    onChange={(e) => setCreateForm({ ...createForm, antecedentes_texto: e.target.value })}
                    placeholder="Ej.: Certificado, Informe de mantención"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>

                <div className="sm:col-span-2 pt-2 border-t border-slate-100">
                  <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createForm.frecuencia_validada}
                      onChange={(e) => setCreateForm({ ...createForm, frecuencia_validada: e.target.checked })}
                      className="mt-0.5 rounded border-slate-300 text-blue-700"
                    />
                    <span>
                      <strong>Frecuencia periódica validada documentalmente.</strong> Marque esta casilla únicamente si un procedimiento aprobado establece la periodicidad exacta; de lo contrario, SIGED no calculará próximas fechas automáticamente.
                    </span>
                  </label>
                </div>

                {createForm.frecuencia_validada && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">Frecuencia (en días) *</label>
                      <input
                        type="number"
                        min={1}
                        max={3650}
                        required
                        value={createForm.frecuencia_dias}
                        onChange={(e) => setCreateForm({ ...createForm, frecuencia_dias: e.target.value })}
                        className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Base documental de la frecuencia *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ej.: EPA000018 Rev. 26 / E000032"
                        value={createForm.base_documental_frecuencia}
                        onChange={(e) =>
                          setCreateForm({ ...createForm, base_documental_frecuencia: e.target.value })
                        }
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                      />
                    </div>
                  </>
                )}

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
                  <textarea
                    rows={2}
                    value={createForm.observaciones}
                    onChange={(e) => setCreateForm({ ...createForm, observaciones: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {saving ? 'Programando...' : 'Guardar programación'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Complete Activity Modal */}
      {completeTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Registrar ejecución real</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {completeTarget.equipo_codigo} · {completeTarget.titulo}
                </p>
              </div>
              <button type="button" onClick={() => setCompleteTarget(null)} className="p-1.5 text-slate-500 hover:text-slate-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleComplete} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Fecha programada</label>
                  <input
                    type="text"
                    disabled
                    value={formatDate(completeTarget.fecha_programada)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 bg-slate-50 rounded text-slate-600"
                  />
                </div>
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
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Proveedor / Técnico ejecutor</label>
                  <input
                    type="text"
                    value={completeForm.proveedor_o_ejecutor}
                    onChange={(e) => setCompleteForm({ ...completeForm, proveedor_o_ejecutor: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Documento evidencia (opcional)</label>
                  <select
                    value={completeForm.documento_evidencia_id}
                    onChange={(e) => setCompleteForm({ ...completeForm, documento_evidencia_id: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    <option value="">Sin vincular aún</option>
                    {documents
                      .filter((d) => d.equipo_id === completeTarget.equipo_id && d.es_vigente)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.titulo} (v{d.version_numero})
                        </option>
                      ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones de ejecución</label>
                  <textarea
                    rows={2}
                    value={completeForm.observaciones}
                    onChange={(e) => setCompleteForm({ ...completeForm, observaciones: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>

              {completeTarget.frecuencia_validada && completeTarget.frecuencia_dias ? (
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={completeForm.programar_siguiente_ciclo}
                    onChange={(e) =>
                      setCompleteForm({ ...completeForm, programar_siguiente_ciclo: e.target.checked })
                    }
                    className="mt-0.5 rounded border-slate-300 text-blue-700"
                  />
                  <span>
                    Programar automáticamente el próximo ciclo a +{completeTarget.frecuencia_dias} días según{' '}
                    <strong>{completeTarget.base_documental_frecuencia}</strong>.
                  </span>
                </label>
              ) : (
                <p className="text-xs text-amber-700">
                  Esta actividad no tiene una frecuencia periódica validada documentalmente; no se generará automáticamente un próximo ciclo.
                </p>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setCompleteTarget(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {saving ? 'Registrando...' : 'Confirmar ejecución real'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
