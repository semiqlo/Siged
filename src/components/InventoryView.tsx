import React, { useMemo, useState } from 'react';
import { FlaskConical, Plus, Search, Upload, X } from 'lucide-react';
import type { Equipment, EquipmentCategory, EquipmentStatus } from '../shared/types';
import { apiRequest } from '../lib/api';
import {
  documentaryControlTextClass,
  equipmentStatusTextClass,
  formatDate,
} from '../lib/format';

interface InventoryViewProps {
  equipments: Equipment[];
  areas: Array<{ id: number; nombre: string }>;
  categories: EquipmentCategory[];
  operatorName: string;
  onSelectEquipment: (id: number) => void;
  onOpenUploadModal: (equipmentId?: number) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

const STATUS_OPTIONS: EquipmentStatus[] = [
  'Operativo',
  'En calibración',
  'En mantención',
  'Fuera de servicio',
  'Dado de baja',
];

function statusDotClass(status: EquipmentStatus): string {
  switch (status) {
    case 'Operativo':
      return 'bg-emerald-600';
    case 'En calibración':
      return 'bg-blue-600';
    case 'En mantención':
      return 'bg-amber-600';
    case 'Fuera de servicio':
      return 'bg-red-600';
    case 'Dado de baja':
      return 'bg-slate-400';
  }
}

function getSuggestedFormLabel(categoria: EquipmentCategory, area: string): string {
  const lowArea = area.toLowerCase();
  if (lowArea.includes('logística') || lowArea.includes('muestreo')) {
    return 'E000023 — Registro de Equipos Logística y Muestreo (§6.1.5)';
  }
  if (categoria === 'Patrones físicos') {
    return 'E000077 — Registro de Patrones de Laboratorio (§6.1.5)';
  }
  if (categoria === 'Instrumentos de medición') {
    return 'E000002 — Registro de equipos (e Inventario E000076)';
  }
  return 'E000002 — Registro de equipos (§6.1.5)';
}

export function InventoryView({
  equipments,
  areas,
  categories,
  operatorName,
  onSelectEquipment,
  onOpenUploadModal,
  onRefresh,
  onNotify,
}: InventoryViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [areaFilter, setAreaFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [onlyPending, setOnlyPending] = useState(false);
  const [includeDemo, setIncludeDemo] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingDemo, setLoadingDemo] = useState(false);

  const [form, setForm] = useState({
    codigo_interno: '',
    nombre: '',
    marca: '',
    modelo: '',
    numero_serie: '',
    categoria_equipo: (categories[2] || 'Instrumentos de medición') as EquipmentCategory,
    area: areas[0]?.nombre || 'Metrología y Masas',
    ubicacion: '',
    responsable: operatorName || '',
    responsable_email: '',
    fecha_ingreso: new Date().toISOString().slice(0, 10),
    estado_operativo: 'Operativo' as EquipmentStatus,
    observaciones: '',
  });

  const realEquipments = useMemo(() => equipments.filter((eq) => !eq.es_demo), [equipments]);
  const demoEquipments = useMemo(() => equipments.filter((eq) => eq.es_demo), [equipments]);

  const visibleBase = useMemo(
    () => (includeDemo ? equipments : realEquipments),
    [includeDemo, equipments, realEquipments]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return visibleBase.filter((eq) => {
      if (categoryFilter && eq.categoria_equipo !== categoryFilter) return false;
      if (areaFilter && eq.area !== areaFilter) return false;
      if (statusFilter && eq.estado_operativo !== statusFilter) return false;
      if (
        onlyPending &&
        (eq.docs_pendientes_count ?? 0) === 0 &&
        (eq.docs_vencidos_count ?? 0) === 0 &&
        (eq.actividades_vencidas ?? 0) === 0
      ) {
        return false;
      }
      if (!q) return true;
      return `${eq.codigo_interno} ${eq.nombre} ${eq.marca} ${eq.modelo} ${eq.numero_serie} ${eq.categoria_equipo}`
        .toLowerCase()
        .includes(q);
    });
  }, [visibleBase, search, categoryFilter, areaFilter, statusFilter, onlyPending]);

  function openNewModal() {
    setForm((prev) => ({
      ...prev,
      area: areas[0]?.nombre || prev.area,
      responsable: prev.responsable || operatorName,
    }));
    setModalOpen(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const created = await apiRequest<Equipment>('/equipment', {
        method: 'POST',
        body: form,
      });
      await onRefresh();
      setModalOpen(false);
      setForm({
        codigo_interno: '',
        nombre: '',
        marca: '',
        modelo: '',
        numero_serie: '',
        categoria_equipo: 'Instrumentos de medición',
        area: areas[0]?.nombre || 'Metrología y Masas',
        ubicacion: '',
        responsable: operatorName || '',
        responsable_email: '',
        fecha_ingreso: new Date().toISOString().slice(0, 10),
        estado_operativo: 'Operativo',
        observaciones: '',
      });
      onNotify(
        `Equipo ${created.codigo_interno} registrado. Checklist generado según categoría "${created.categoria_equipo}".`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al registrar el equipo.', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleLoadDemo() {
    setLoadingDemo(true);
    try {
      await apiRequest('/admin/demo/load', { method: 'POST' });
      await onRefresh();
      setIncludeDemo(true);
      onNotify('Datos de demostración cargados por separado para pruebas.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al cargar datos de demostración.', 'error');
    } finally {
      setLoadingDemo(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Page Heading + Primary Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            Inventario de equipos
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Seleccione cualquier equipo para abrir su ficha documental, revisar pendientes o registrar actividades.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onOpenUploadModal()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap shrink-0"
          >
            <Upload className="w-4 h-4 text-blue-700" />
            Subir documento
          </button>
          <button
            type="button"
            onClick={openNewModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Nuevo equipo
          </button>
        </div>
      </div>

      {/* Search & Simple Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[240px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por código, nombre, marca, modelo o N° de serie..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filtrar por categoría"
            className="px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
          >
            <option value="">Todas las categorías</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            aria-label="Filtrar por área"
            className="px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
          >
            <option value="">Todas las áreas</option>
            {areas.map((a) => (
              <option key={a.id} value={a.nombre}>
                {a.nombre}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filtrar por estado"
            className="px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
          >
            <option value="">Todos los estados</option>
            {STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={onlyPending}
                onChange={(e) => setOnlyPending(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              Solo equipos con documentación o actividades pendientes
            </label>

            {demoEquipments.length > 0 && (
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeDemo}
                  onChange={(e) => setIncludeDemo(e.target.checked)}
                  className="rounded border-slate-300 text-blue-700"
                />
                Mostrar demostración ({demoEquipments.length})
              </label>
            )}
          </div>

          <span className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
            {filtered.length} {filtered.length === 1 ? 'equipo' : 'equipos'}
          </span>
        </div>
      </div>

      {/* Explicit Demo Separation Notice when demo is visible */}
      {includeDemo && demoEquipments.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Mostrando registros marcados como <strong>[DEMO]</strong> junto al inventario operativo. Los datos de demostración nunca afectan los indicadores reales.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setIncludeDemo(false)}
            className="text-amber-800 font-medium hover:underline shrink-0"
          >
            Ocultar demo
          </button>
        </div>
      )}

      {/* Equipment Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm font-medium text-slate-800">
              {realEquipments.length === 0 && !includeDemo
                ? 'No hay equipos reales registrados todavía.'
                : 'No se encontraron equipos con los filtros aplicados.'}
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {realEquipments.length === 0 && !includeDemo
                ? 'Registre el primer equipo del laboratorio con el botón "Nuevo equipo".'
                : 'Ajuste los criterios de búsqueda o limpie los filtros seleccionados.'}
            </p>
            {realEquipments.length === 0 && !includeDemo && (
              <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={openNewModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Nuevo equipo
                </button>
                {demoEquipments.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setIncludeDemo(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded"
                  >
                    Ver ejemplos de demostración ({demoEquipments.length})
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={loadingDemo}
                    onClick={handleLoadDemo}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded"
                  >
                    {loadingDemo ? 'Cargando...' : 'Cargar datos de demostración'}
                  </button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Código</th>
                  <th className="py-3 px-4">Equipo y categoría</th>
                  <th className="py-3 px-4">Área y ubicación</th>
                  <th className="py-3 px-4">Responsable</th>
                  <th className="py-3 px-4">Estado operativo</th>
                  <th className="py-3 px-4">Documentación</th>
                  <th className="py-3 px-4">Próx. actividad</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((eq) => (
                  <tr
                    key={eq.id}
                    onClick={() => onSelectEquipment(eq.id)}
                    className={`hover:bg-slate-50 cursor-pointer transition-colors ${
                      eq.es_demo ? 'bg-amber-50/30' : ''
                    }`}
                  >
                    <td className="py-3 px-4 font-mono text-xs font-semibold text-blue-800 tabular-nums whitespace-nowrap">
                      {eq.codigo_interno}
                      {eq.es_demo && (
                        <span className="ml-1.5 text-[10px] font-semibold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                          DEMO
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-900">{eq.nombre}</div>
                      <div className="text-xs text-slate-500">
                        {eq.marca} {eq.modelo} · Serie {eq.numero_serie}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {eq.categoria_equipo}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="text-xs font-medium text-slate-800">{eq.area}</div>
                      <div className="text-xs text-slate-500 truncate max-w-[200px]">{eq.ubicacion}</div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {eq.responsable}
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1.5 ${equipmentStatusTextClass(eq.estado_operativo)}`}>
                        <span className={`w-2 h-2 rounded-full ${statusDotClass(eq.estado_operativo)}`} />
                        {eq.estado_operativo}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs whitespace-nowrap">
                      <span className={documentaryControlTextClass(eq.estado_documental_general)}>
                        {eq.estado_documental_general || 'Pendiente'}
                      </span>
                      {(eq.docs_pendientes_count ?? 0) > 0 && (
                        <span className="text-slate-500 ml-1.5">
                          ({eq.docs_pendientes_count} pend.)
                        </span>
                      )}
                      {(eq.docs_vencidos_count ?? 0) > 0 && (
                        <span className="text-red-700 ml-1.5 font-medium">
                          · {eq.docs_vencidos_count} venc.
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums whitespace-nowrap">
                      {eq.actividades_vencidas && eq.actividades_vencidas > 0 ? (
                        <span className="text-red-700 font-semibold">
                          {formatDate(eq.proxima_actividad)} (Vencida)
                        </span>
                      ) : (
                        <span className="text-slate-600">{formatDate(eq.proxima_actividad)}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Equipment Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Registrar nuevo equipo</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  El código interno es único e irrepetible. La categoría asigna automáticamente la matriz EPA000018 aplicable.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código interno único *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="EQ-LAB-001"
                    value={form.codigo_interno}
                    onChange={(e) => setForm({ ...form, codigo_interno: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fecha de ingreso *
                  </label>
                  <input
                    type="date"
                    required
                    value={form.fecha_ingreso}
                    onChange={(e) => setForm({ ...form, fecha_ingreso: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nombre del equipo *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej.: Balanza Analítica de Precisión"
                    value={form.nombre}
                    onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Categoría EPA000018 *
                  </label>
                  <select
                    value={form.categoria_equipo}
                    onChange={(e) =>
                      setForm({ ...form, categoria_equipo: e.target.value as EquipmentCategory })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
                  >
                    {categories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Área *</label>
                  <select
                    value={form.area}
                    onChange={(e) => setForm({ ...form, area: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
                  >
                    {areas.map((a) => (
                      <option key={a.id} value={a.nombre}>
                        {a.nombre}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Auto-suggested §6.1.5 form banner */}
                <div className="sm:col-span-2 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700">
                  <span className="font-medium text-slate-900">Formulario de identificación sugerido (§6.1.5): </span>
                  <span className="font-mono text-blue-800">
                    {getSuggestedFormLabel(form.categoria_equipo, form.area)}
                  </span>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Marca *</label>
                  <input
                    type="text"
                    required
                    value={form.marca}
                    onChange={(e) => setForm({ ...form, marca: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Modelo *</label>
                  <input
                    type="text"
                    required
                    value={form.modelo}
                    onChange={(e) => setForm({ ...form, modelo: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Número de serie *</label>
                  <input
                    type="text"
                    required
                    value={form.numero_serie}
                    onChange={(e) => setForm({ ...form, numero_serie: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Ubicación física *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej.: Sala Instrumental — Mesón 2"
                    value={form.ubicacion}
                    onChange={(e) => setForm({ ...form, ubicacion: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Estado operativo *</label>
                  <select
                    value={form.estado_operativo}
                    onChange={(e) => setForm({ ...form, estado_operativo: e.target.value as EquipmentStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-700"
                  >
                    {STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Responsable *</label>
                  <input
                    type="text"
                    required
                    value={form.responsable}
                    onChange={(e) => setForm({ ...form, responsable: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Correo del responsable (opcional, para futuras alertas)
                  </label>
                  <input
                    type="email"
                    placeholder="nombre@anam.local"
                    value={form.responsable_email}
                    onChange={(e) => setForm({ ...form, responsable_email: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Observaciones</label>
                  <textarea
                    rows={2}
                    value={form.observaciones}
                    onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
                  />
                </div>
              </div>

              <div className="pt-4 border-t border-slate-200 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded"
                >
                  {saving ? 'Guardando...' : 'Guardar equipo'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
