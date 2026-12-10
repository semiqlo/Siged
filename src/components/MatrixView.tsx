import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckSquare,
  Download,
  Edit2,
  FileSpreadsheet,
  Plus,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type {
  ApplicabilityRule,
  ChecklistDocumentStatus,
  ChecklistItem,
  DocumentType,
  Equipment,
  EquipmentCategory,
  LaboratoryProgram,
  MatrixValidationStatus,
  RequirementApplicability,
  SignatureStatus,
} from '../shared/types';
import { apiDownloadFile, apiRequest } from '../lib/api';
import {
  applicabilityTextClass,
  documentaryControlTextClass,
  formatBytes,
  formatDate,
  matrixValidationTextClass,
  reviewStatusTextClass,
  signatureStatusTextClass,
} from '../lib/format';

interface MatrixViewProps {
  rules: ApplicabilityRule[];
  checklist: ChecklistItem[];
  programs: LaboratoryProgram[];
  equipments: Equipment[];
  documentTypes: DocumentType[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
  onSelectEquipment: (id: number) => void;
}

type MatrixTab = 'matriz' | 'programas' | 'checklist' | 'anexos';

const CATEGORIES: Array<EquipmentCategory | 'Todos' | 'Programa general'> = [
  'Equipos de servicios generales',
  'Material volumétrico',
  'Instrumentos de medición',
  'Patrones físicos',
  'Todos',
  'Programa general',
];

const VALIDATION_STATUSES: MatrixValidationStatus[] = [
  'Obligatorio',
  'Condicional',
  'Opcional',
  'No aplica',
  'Pendiente de validación',
];

const APPLICABILITY_OPTIONS: RequirementApplicability[] = [
  'Obligatorio',
  'Condicional',
  'Opcional',
  'No aplica',
];

const DOC_STATUS_OPTIONS: ChecklistDocumentStatus[] = [
  'Pendiente',
  'Recibido',
  'En revisión',
  'Validado',
  'No aplica',
];

const SIGNATURE_OPTIONS: SignatureStatus[] = [
  'Pendiente de firma',
  'Firmado',
  'Documento firmado incorporado',
];

const GENERAL_PROGRAM_CODES = ['E000004', 'E000032', 'E000018', 'E000044', 'C000123'];

export function MatrixView({
  rules,
  checklist,
  programs,
  equipments,
  documentTypes,
  onRefresh,
  onNotify,
  onSelectEquipment,
}: MatrixViewProps) {
  const [tab, setTab] = useState<MatrixTab>('matriz');

  // Tab 1: Applicability matrix filters & modals
  const [ruleSearch, setRuleSearch] = useState('');
  const [ruleCategoryFilter, setRuleCategoryFilter] = useState('');
  const [ruleValidationFilter, setRuleValidationFilter] = useState('');
  const [editingRule, setEditingRule] = useState<ApplicabilityRule | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [ruleForm, setRuleForm] = useState({
    estado_validacion: 'Pendiente de validación' as MatrixValidationStatus,
    regla_activa: false,
    frecuencia_texto: '',
    frecuencia_dias: '',
    condicion_aplicabilidad: '',
    base_normativa: '',
    referencia_fuente: '',
    observaciones: '',
    sincronizar_equipos: false,
  });

  const [newRuleOpen, setNewRuleOpen] = useState(false);
  const [newRuleForm, setNewRuleForm] = useState({
    codigo_documento: '',
    nombre_documento: '',
    categoria_equipo: 'Instrumentos de medición' as EquipmentCategory | 'Todos' | 'Programa general',
    area_aplicacion: 'Todas',
    condicion_aplicabilidad: '',
    frecuencia_texto: 'Pendiente de validación',
    frecuencia_dias: '',
    base_normativa: 'EPA000018 Rev. 26',
    estado_validacion: 'Pendiente de validación' as MatrixValidationStatus,
    regla_activa: false,
    observaciones: '',
  });

  // Tab 2: General laboratory programs (04_PROGRAMAS)
  const [programModalOpen, setProgramModalOpen] = useState(false);
  const [programFile, setProgramFile] = useState<File | null>(null);
  const [savingProgram, setSavingProgram] = useState(false);
  const [programForm, setProgramForm] = useState({
    codigo_documento: 'E000004',
    nombre: 'Programa anual de mantención de equipos',
    anio: String(new Date().getFullYear()),
    periodo: 'Anual (Emisión hasta marzo)',
    fecha_emision: new Date().toISOString().slice(0, 10),
    estado_firma: 'Pendiente de firma' as SignatureStatus,
    observaciones: '',
  });

  // Tab 3: Equipment checklist filters & modal
  const [chkSearch, setChkSearch] = useState('');
  const [chkEquipoFilter, setChkEquipoFilter] = useState('');
  const [chkStatusFilter, setChkStatusFilter] = useState('');
  const [chkPendingRuleOnly, setChkPendingRuleOnly] = useState(false);
  const [editingChecklist, setEditingChecklist] = useState<ChecklistItem | null>(null);
  const [savingChecklist, setSavingChecklist] = useState(false);
  const [chkForm, setChkForm] = useState({
    aplicabilidad: 'Obligatorio' as RequirementApplicability,
    estado_documental: 'Pendiente' as ChecklistDocumentStatus,
    regla_validada: true,
    referencia_documental: '',
    observacion: '',
  });

  // Tab 4: 35 annexes catalog filter
  const [catalogSearch, setCatalogSearch] = useState('');

  const ruleStats = useMemo(() => {
    const validadasActivas = rules.filter(
      (r) => r.regla_activa && r.estado_validacion !== 'Pendiente de validación'
    ).length;
    const pendientes = rules.filter((r) => r.estado_validacion === 'Pendiente de validación').length;
    const conPlantilla = rules.filter((r) => r.plantilla_disponible).length;
    return { total: rules.length, validadasActivas, pendientes, conPlantilla };
  }, [rules]);

  const filteredRules = useMemo(() => {
    const q = ruleSearch.trim().toLowerCase();
    return rules.filter((r) => {
      if (ruleCategoryFilter && r.categoria_equipo !== ruleCategoryFilter) return false;
      if (ruleValidationFilter && r.estado_validacion !== ruleValidationFilter) return false;
      if (!q) return true;
      return `${r.codigo_documento} ${r.nombre_documento} ${r.categoria_equipo} ${r.condicion_aplicabilidad} ${r.base_normativa}`
        .toLowerCase()
        .includes(q);
    });
  }, [rules, ruleSearch, ruleCategoryFilter, ruleValidationFilter]);

  const filteredChecklist = useMemo(() => {
    const q = chkSearch.trim().toLowerCase();
    return checklist.filter((item) => {
      if (chkEquipoFilter && String(item.equipo_id) !== chkEquipoFilter) return false;
      if (chkPendingRuleOnly && item.regla_validada) return false;
      if (chkStatusFilter && item.estado_documental !== chkStatusFilter) return false;
      if (!q) return true;
      return `${item.equipo_codigo} ${item.equipo_nombre} ${item.tipo_documental_codigo} ${item.tipo_documental_nombre} ${item.referencia_documental}`
        .toLowerCase()
        .includes(q);
    });
  }, [checklist, chkSearch, chkEquipoFilter, chkPendingRuleOnly, chkStatusFilter]);

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return documentTypes;
    return documentTypes.filter((dt) =>
      `${dt.codigo} ${dt.nombre} ${dt.descripcion} ${dt.norma_referencia || ''}`
        .toLowerCase()
        .includes(q)
    );
  }, [documentTypes, catalogSearch]);

  const currentYear = new Date().getFullYear();
  const currentYearProgramsCount = useMemo(
    () => programs.filter((p) => p.anio === currentYear).length,
    [programs, currentYear]
  );

  function openEditRule(rule: ApplicabilityRule) {
    setEditingRule(rule);
    setRuleForm({
      estado_validacion: rule.estado_validacion,
      regla_activa: rule.regla_activa,
      frecuencia_texto: rule.frecuencia_texto,
      frecuencia_dias: rule.frecuencia_dias ? String(rule.frecuencia_dias) : '',
      condicion_aplicabilidad: rule.condicion_aplicabilidad,
      base_normativa: rule.base_normativa,
      referencia_fuente: rule.referencia_fuente,
      observaciones: rule.observaciones,
      sincronizar_equipos: false,
    });
  }

  async function handleSaveRule(e: React.FormEvent) {
    e.preventDefault();
    if (!editingRule) return;
    setSavingRule(true);
    try {
      await apiRequest(`/matrix/${editingRule.id}`, {
        method: 'PATCH',
        body: {
          estado_validacion: ruleForm.estado_validacion,
          regla_activa: ruleForm.regla_activa,
          frecuencia_texto: ruleForm.frecuencia_texto,
          frecuencia_dias: ruleForm.frecuencia_dias ? Number(ruleForm.frecuencia_dias) : null,
          condicion_aplicabilidad: ruleForm.condicion_aplicabilidad,
          base_normativa: ruleForm.base_normativa,
          referencia_fuente: ruleForm.referencia_fuente,
          observaciones: ruleForm.observaciones,
          sincronizar_equipos: ruleForm.sincronizar_equipos,
        },
      });
      await onRefresh();
      setEditingRule(null);
      onNotify('Regla de la Matriz EPA000018 actualizada y registrada en historial.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al actualizar la regla.', 'error');
    } finally {
      setSavingRule(false);
    }
  }

  async function handleCreateRule(e: React.FormEvent) {
    e.preventDefault();
    setSavingRule(true);
    try {
      await apiRequest('/matrix', {
        method: 'POST',
        body: {
          ...newRuleForm,
          frecuencia_dias: newRuleForm.frecuencia_dias ? Number(newRuleForm.frecuencia_dias) : null,
        },
      });
      await onRefresh();
      setNewRuleOpen(false);
      onNotify('Nueva regla incorporada a la Matriz EPA000018.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo crear la regla.', 'error');
    } finally {
      setSavingRule(false);
    }
  }

  async function handleUploadProgram(e: React.FormEvent) {
    e.preventDefault();
    if (!programFile) {
      onNotify('Adjunte el archivo del programa general (.xlsx, .docx o .pdf).', 'error');
      return;
    }
    setSavingProgram(true);
    try {
      const fd = new FormData();
      fd.append('archivo', programFile);
      fd.append('codigo_documento', programForm.codigo_documento);
      fd.append('nombre', programForm.nombre);
      fd.append('anio', programForm.anio);
      fd.append('periodo', programForm.periodo);
      fd.append('fecha_emision', programForm.fecha_emision);
      fd.append('estado_firma', programForm.estado_firma);
      fd.append('observaciones', programForm.observaciones);

      await apiRequest('/programs', { method: 'POST', formData: fd });
      await onRefresh();
      setProgramModalOpen(false);
      setProgramFile(null);
      onNotify('Programa general guardado en 04_PROGRAMAS y registrado en historial.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al guardar programa.', 'error');
    } finally {
      setSavingProgram(false);
    }
  }

  async function handleChangeProgramSignature(progId: number, estado_firma: SignatureStatus) {
    try {
      await apiRequest(`/programs/${progId}/signature`, {
        method: 'PATCH',
        body: { estado_firma },
      });
      await onRefresh();
      onNotify(`Estado de firma actualizado a "${estado_firma}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar la firma.', 'error');
    }
  }

  function openEditChecklist(item: ChecklistItem) {
    setEditingChecklist(item);
    setChkForm({
      aplicabilidad: item.aplicabilidad,
      estado_documental: item.estado_documental,
      regla_validada: item.regla_validada,
      referencia_documental: item.referencia_documental,
      observacion: item.observacion,
    });
  }

  async function handleSaveChecklist(e: React.FormEvent) {
    e.preventDefault();
    if (!editingChecklist) return;
    setSavingChecklist(true);
    try {
      await apiRequest(`/checklist/${editingChecklist.id}`, {
        method: 'PATCH',
        body: chkForm,
      });
      await onRefresh();
      setEditingChecklist(null);
      onNotify('Requisito documental del equipo actualizado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al actualizar requisito.', 'error');
    } finally {
      setSavingChecklist(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            Matriz de aplicabilidad EPA000018 y programas
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Reglas selectivas por categoría de equipo, programas anuales de laboratorio (04_PROGRAMAS) y los 35 anexos EPA000018 Rev. 26.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto self-start">
          {[
            { id: 'matriz', label: `Matriz EPA000018 (${rules.length})` },
            { id: 'programas', label: `Programas generales (${programs.length})` },
            { id: 'checklist', label: `Checklist por equipo (${checklist.length})` },
            { id: 'anexos', label: `35 Anexos (${documentTypes.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as MatrixTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: MASTER APPLICABILITY MATRIX */}
      {tab === 'matriz' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6 text-sm">
              <div>
                <div className="text-xs text-slate-500">Reglas en matriz</div>
                <div className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                  {ruleStats.total}
                </div>
              </div>
              <div className="h-8 w-px bg-slate-200 hidden sm:block" />
              <div>
                <div className="text-xs text-slate-500">Activas validadas</div>
                <div className="font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                  {ruleStats.validadasActivas}
                </div>
              </div>
              <div className="h-8 w-px bg-slate-200 hidden sm:block" />
              <div>
                <div className="text-xs text-slate-500">Pendientes de validación</div>
                <div className="font-mono text-lg font-semibold text-amber-700 tabular-nums">
                  {ruleStats.pendientes}
                </div>
              </div>
              <div className="h-8 w-px bg-slate-200 hidden sm:block" />
              <div>
                <div className="text-xs text-slate-500">Con plantilla oficial</div>
                <div className="font-mono text-lg font-semibold text-blue-800 tabular-nums">
                  {ruleStats.conPlantilla}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setNewRuleOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0 self-start lg:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              Agregar regla a matriz
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={ruleSearch}
                onChange={(e) => setRuleSearch(e.target.value)}
                placeholder="Buscar código (E000001...), nombre o condición..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
              />
            </div>
            <select
              value={ruleCategoryFilter}
              onChange={(e) => setRuleCategoryFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded bg-white"
            >
              <option value="">Todas las categorías</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={ruleValidationFilter}
              onChange={(e) => setRuleValidationFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded bg-white"
            >
              <option value="">Todos los estados de validación</option>
              {VALIDATION_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Documento</th>
                    <th className="py-3 px-4">Categoría / Área</th>
                    <th className="py-3 px-4">Condición de aplicabilidad</th>
                    <th className="py-3 px-4">Frecuencia</th>
                    <th className="py-3 px-4">Validación y vigencia</th>
                    <th className="py-3 px-4">Base normativa</th>
                    <th className="py-3 px-4 text-right">Configurar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredRules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {rule.codigo_documento}
                          {rule.plantilla_disponible ? (
                            <span className="ml-2 text-[11px] font-sans font-normal text-blue-700">
                              [Plantilla]
                            </span>
                          ) : null}
                        </div>
                        <div className="text-xs text-slate-700 mt-0.5">{rule.nombre_documento}</div>
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div className="font-medium text-slate-800">{rule.categoria_equipo}</div>
                        <div className="text-slate-500">Área: {rule.area_aplicacion}</div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                        {rule.condicion_aplicabilidad}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        <div
                          className={
                            rule.frecuencia_texto.toLowerCase().includes('pendiente')
                              ? 'text-amber-700 font-medium'
                              : 'text-slate-800'
                          }
                        >
                          {rule.frecuencia_texto}
                        </div>
                        {rule.frecuencia_dias ? (
                          <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {rule.frecuencia_dias} días
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-xs whitespace-nowrap">
                        <div className={matrixValidationTextClass(rule.estado_validacion)}>
                          {rule.estado_validacion}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {rule.regla_activa ? 'Activa en generación' : 'Inactiva (no inventa requisitos)'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        <div>{rule.base_normativa}</div>
                        {rule.referencia_fuente && (
                          <div className="text-[11px] text-slate-500 mt-0.5">Fuente: {rule.referencia_fuente}</div>
                        )}
                        {rule.observaciones ? (
                          <div className="text-[11px] text-slate-400 mt-0.5 max-w-[200px] truncate" title={rule.observaciones}>
                            {rule.observaciones}
                          </div>
                        ) : null}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditRule(rule)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                          Validar / Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: GENERAL PROGRAMS (04_PROGRAMAS) */}
      {tab === 'programas' && (
        <div className="space-y-4">
          <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <CalendarClock className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1 text-xs text-amber-900">
                <div className="font-semibold text-sm">
                  Programas generales del laboratorio (Carpeta 04_PROGRAMAS · Emisión anual hasta marzo)
                </div>
                <p>
                  Los programas globales (<span className="font-mono font-semibold">E000004</span> Mantención,{' '}
                  <span className="font-mono font-semibold">E000032</span> Calibración,{' '}
                  <span className="font-mono font-semibold">E000018</span> Verificación,{' '}
                  <span className="font-mono font-semibold">E000044</span> Validación y{' '}
                  <span className="font-mono font-semibold">C000123</span>) corresponden al laboratorio completo y no deben duplicarse dentro de cada equipo. Programas cargados para {currentYear}:{' '}
                  <strong className="font-mono">{currentYearProgramsCount}</strong>.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setProgramModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0 self-start lg:self-auto"
            >
              <Upload className="w-3.5 h-3.5" />
              Cargar programa anual
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {programs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <FileSpreadsheet className="w-8 h-8 text-slate-300 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  Aún no se han incorporado programas generales en 04_PROGRAMAS.
                </p>
                <p className="text-xs text-slate-500">
                  Cargue los programas vigentes del año (E000004, E000032, E000018, E000044, C000123) para mantener su trazabilidad y estado de firma manual.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-3 px-4">Código / Año</th>
                      <th className="py-3 px-4">Nombre del programa</th>
                      <th className="py-3 px-4">Archivo (04_PROGRAMAS)</th>
                      <th className="py-3 px-4">Emisión</th>
                      <th className="py-3 px-4">Estado de firma manual</th>
                      <th className="py-3 px-4 text-right">Descargar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {programs.map((prog) => (
                      <tr key={prog.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-slate-900">
                            {prog.codigo_documento}
                          </div>
                          <div className="font-mono text-xs text-slate-500">{prog.anio}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{prog.nombre}</div>
                          <div className="text-xs text-slate-500">{prog.periodo}</div>
                        </td>
                        <td className="py-3 px-4 text-xs">
                          <div className="text-slate-800">{prog.nombre_archivo_original}</div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {formatBytes(prog.tamano_bytes)} · {prog.ruta_relativa}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap tabular-nums">
                          <div>{formatDate(prog.fecha_emision)}</div>
                          <div className="text-[11px] text-slate-400">{prog.incorporado_por}</div>
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <select
                            value={prog.estado_firma}
                            onChange={(e) =>
                              handleChangeProgramSignature(prog.id, e.target.value as SignatureStatus)
                            }
                            className={`px-2 py-1 text-xs border border-slate-300 rounded bg-white ${signatureStatusTextClass(
                              prog.estado_firma
                            )}`}
                          >
                            {SIGNATURE_OPTIONS.map((op) => (
                              <option key={op} value={op}>
                                {op}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              apiDownloadFile(
                                `/programs/${prog.id}/download`,
                                prog.nombre_archivo_original
                              )
                            }
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Descargar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: PER-EQUIPMENT CHECKLIST */}
      {tab === 'checklist' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={chkSearch}
                onChange={(e) => setChkSearch(e.target.value)}
                placeholder="Buscar equipo, anexo o referencia..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
              />
            </div>
            <select
              value={chkEquipoFilter}
              onChange={(e) => setChkEquipoFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded bg-white"
            >
              <option value="">Todos los equipos</option>
              {equipments.map((eq) => (
                <option key={eq.id} value={eq.id}>
                  {eq.codigo_interno} — {eq.nombre}
                </option>
              ))}
            </select>
            <select
              value={chkStatusFilter}
              onChange={(e) => setChkStatusFilter(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded bg-white"
            >
              <option value="">Todos los estados</option>
              {DOC_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={chkPendingRuleOnly}
                onChange={(e) => setChkPendingRuleOnly(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              Solo reglas pendientes de validación
            </label>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {filteredChecklist.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                No hay ítems de checklist para los filtros seleccionados.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-3 px-4">Equipo</th>
                      <th className="py-3 px-4">Requisito documental</th>
                      <th className="py-3 px-4">Aplicabilidad</th>
                      <th className="py-3 px-4">Estado automático</th>
                      <th className="py-3 px-4">Base normativa</th>
                      <th className="py-3 px-4">Evidencia vigente</th>
                      <th className="py-3 px-4 text-right">Editar</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {filteredChecklist.map((item) => (
                      <tr key={item.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onSelectEquipment(item.equipo_id)}
                            className="font-mono text-xs font-semibold text-blue-800 hover:underline"
                          >
                            {item.equipo_codigo}
                          </button>
                          <div className="text-xs text-slate-500 truncate max-w-[160px]">
                            {item.equipo_nombre}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{item.tipo_documental_nombre}</div>
                          <div className="text-xs font-mono text-slate-500">{item.tipo_documental_codigo}</div>
                        </td>
                        <td
                          className={`py-3 px-4 text-xs whitespace-nowrap ${applicabilityTextClass(
                            item.aplicabilidad
                          )}`}
                        >
                          {item.aplicabilidad}
                        </td>
                        <td className="py-3 px-4 text-xs whitespace-nowrap">
                          <span className={documentaryControlTextClass(item.estado_automatico)}>
                            {item.estado_automatico}
                          </span>
                          {item.estado_automatico !== item.estado_documental && (
                            <div className={`text-[11px] ${reviewStatusTextClass(item.estado_documental)}`}>
                              Manual: {item.estado_documental}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs">
                          {item.regla_validada ? (
                            <div className="text-slate-700">{item.referencia_documental}</div>
                          ) : (
                            <div className="text-amber-700 font-medium">Pendiente de validación</div>
                          )}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600">
                          {item.documento_vigente_titulo ? (
                            <div>
                              <div className="text-slate-800">{item.documento_vigente_titulo}</div>
                              <div className="text-slate-500">{item.documento_vigente_estado}</div>
                            </div>
                          ) : (
                            <span className="text-slate-400">Sin archivo vigente</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openEditChecklist(item)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-900"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                            Editar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: 35 ANNEXES CATALOG */}
      {tab === 'anexos' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Buscar código o nombre de anexo EPA000018..."
                className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <CheckSquare className="w-4 h-4 text-blue-700" />
              Catálogo completo EPA000018 Rev. 26 y tipos complementarios ({filteredCatalog.length})
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                    <th className="py-3 px-4">Código</th>
                    <th className="py-3 px-4">Nombre documental</th>
                    <th className="py-3 px-4">Ámbito</th>
                    <th className="py-3 px-4">Control de vencimiento</th>
                    <th className="py-3 px-4">Referencia normativa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredCatalog.map((dt) => (
                    <tr key={dt.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {dt.codigo}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900 text-xs">{dt.nombre}</div>
                        {dt.descripcion && (
                          <div className="text-[11px] text-slate-500 mt-0.5">{dt.descripcion}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {dt.es_registro_general ? 'Programa / registro general' : 'Por equipo'}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {dt.requiere_vencimiento ? (
                          <span className="text-blue-700 font-medium">Con fecha de vigencia</span>
                        ) : (
                          <span className="text-slate-500">Permanente / por evento</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500 whitespace-nowrap">
                        {dt.norma_referencia || 'EPA000018 Rev. 26'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT / VALIDATE MATRIX RULE */}
      {editingRule && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Validar / editar regla EPA000018
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingRule.codigo_documento} · {editingRule.categoria_equipo}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingRule(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado de validación *
                  </label>
                  <select
                    value={ruleForm.estado_validacion}
                    onChange={(e) =>
                      setRuleForm({
                        ...ruleForm,
                        estado_validacion: e.target.value as MatrixValidationStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {VALIDATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Frecuencia validada (texto) *
                  </label>
                  <input
                    type="text"
                    required
                    value={ruleForm.frecuencia_texto}
                    onChange={(e) => setRuleForm({ ...ruleForm, frecuencia_texto: e.target.value })}
                    placeholder="Ej.: Anual (emisión hasta marzo) o Pendiente de validación"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Frecuencia en días (opcional)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={3650}
                    value={ruleForm.frecuencia_dias}
                    onChange={(e) => setRuleForm({ ...ruleForm, frecuencia_dias: e.target.value })}
                    placeholder="Solo si está validada (ej. 365)"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Base normativa *
                  </label>
                  <input
                    type="text"
                    required
                    value={ruleForm.base_normativa}
                    onChange={(e) => setRuleForm({ ...ruleForm, base_normativa: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Referencia de la fuente controlada *
                  </label>
                  <input
                    type="text"
                    value={ruleForm.referencia_fuente}
                    onChange={(e) => setRuleForm({ ...ruleForm, referencia_fuente: e.target.value })}
                    placeholder="Procedimiento, revisión y numeral/página/anexo cotejado"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Obligatoria para activar la regla. No escriba una referencia que no haya cotejado.
                  </p>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Condición de aplicabilidad *
                  </label>
                  <input
                    type="text"
                    required
                    value={ruleForm.condicion_aplicabilidad}
                    onChange={(e) =>
                      setRuleForm({ ...ruleForm, condicion_aplicabilidad: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Observaciones
                  </label>
                  <textarea
                    rows={2}
                    value={ruleForm.observaciones}
                    onChange={(e) => setRuleForm({ ...ruleForm, observaciones: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>

              <div className="space-y-2 pt-2 border-t border-slate-100 text-xs text-slate-700">
                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleForm.regla_activa}
                    onChange={(e) => setRuleForm({ ...ruleForm, regla_activa: e.target.checked })}
                    className="mt-0.5 rounded border-slate-300 text-blue-700"
                  />
                  <span>
                    <strong>Activar regla en generación automática de checklists</strong> (solo surte efecto si el estado no es "Pendiente de validación" ni "No aplica").
                  </span>
                </label>

                <label className="flex items-start gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleForm.sincronizar_equipos}
                    onChange={(e) =>
                      setRuleForm({ ...ruleForm, sincronizar_equipos: e.target.checked })
                    }
                    className="mt-0.5 rounded border-slate-300 text-blue-700"
                  />
                  <span>
                    Aplicar regla activa a los equipos existentes de la categoría correspondiente (no elimina documentos históricos ni requisitos previos).
                  </span>
                </label>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingRule(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {savingRule ? 'Guardando...' : 'Guardar regla'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: NEW MATRIX RULE */}
      {newRuleOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <h2 className="text-base font-semibold text-slate-900">
                Nueva regla en Matriz EPA000018
              </h2>
              <button
                type="button"
                onClick={() => setNewRuleOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateRule} className="p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código documental *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="Ej.: E000005"
                    value={newRuleForm.codigo_documento}
                    onChange={(e) =>
                      setNewRuleForm({
                        ...newRuleForm,
                        codigo_documento: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Categoría de equipo *
                  </label>
                  <select
                    value={newRuleForm.categoria_equipo}
                    onChange={(e) =>
                      setNewRuleForm({
                        ...newRuleForm,
                        categoria_equipo: e.target.value as typeof newRuleForm.categoria_equipo,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nombre del documento *
                  </label>
                  <input
                    type="text"
                    required
                    value={newRuleForm.nombre_documento}
                    onChange={(e) =>
                      setNewRuleForm({ ...newRuleForm, nombre_documento: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Condición de aplicabilidad *
                  </label>
                  <input
                    type="text"
                    required
                    value={newRuleForm.condicion_aplicabilidad}
                    onChange={(e) =>
                      setNewRuleForm({ ...newRuleForm, condicion_aplicabilidad: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado inicial
                  </label>
                  <select
                    value={newRuleForm.estado_validacion}
                    onChange={(e) =>
                      setNewRuleForm({
                        ...newRuleForm,
                        estado_validacion: e.target.value as MatrixValidationStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {VALIDATION_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Frecuencia (texto)
                  </label>
                  <input
                    type="text"
                    value={newRuleForm.frecuencia_texto}
                    onChange={(e) =>
                      setNewRuleForm({ ...newRuleForm, frecuencia_texto: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setNewRuleOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {savingRule ? 'Guardando...' : 'Agregar regla'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: UPLOAD GENERAL PROGRAM (04_PROGRAMAS) */}
      {programModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Cargar programa general en 04_PROGRAMAS
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Documento transversal del laboratorio (E000004, E000032, E000018, E000044, C000123).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProgramModalOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleUploadProgram} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Código del programa *
                  </label>
                  <select
                    value={programForm.codigo_documento}
                    onChange={(e) => {
                      const code = e.target.value;
                      const dt = documentTypes.find((d) => d.codigo === code);
                      setProgramForm({
                        ...programForm,
                        codigo_documento: code,
                        nombre: dt ? dt.nombre : programForm.nombre,
                      });
                    }}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded bg-white"
                  >
                    {GENERAL_PROGRAM_CODES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Año *</label>
                  <input
                    type="number"
                    required
                    min={2000}
                    max={2100}
                    value={programForm.anio}
                    onChange={(e) => setProgramForm({ ...programForm, anio: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nombre *</label>
                  <input
                    type="text"
                    required
                    value={programForm.nombre}
                    onChange={(e) => setProgramForm({ ...programForm, nombre: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Período *</label>
                  <input
                    type="text"
                    required
                    value={programForm.periodo}
                    onChange={(e) => setProgramForm({ ...programForm, periodo: e.target.value })}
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
                    value={programForm.fecha_emision}
                    onChange={(e) =>
                      setProgramForm({ ...programForm, fecha_emision: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado de firma manual
                  </label>
                  <select
                    value={programForm.estado_firma}
                    onChange={(e) =>
                      setProgramForm({
                        ...programForm,
                        estado_firma: e.target.value as SignatureStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {SIGNATURE_OPTIONS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Archivo (.xlsx, .docx, .pdf) *
                  </label>
                  <input
                    type="file"
                    required
                    accept=".xlsx,.xls,.docx,.doc,.pdf"
                    onChange={(e) => setProgramFile(e.target.files?.[0] || null)}
                    className="w-full text-sm text-slate-700 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-xs file:font-medium file:bg-slate-100 file:text-slate-800"
                  />
                </div>
              </div>
              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setProgramModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingProgram}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {savingProgram ? 'Guardando...' : 'Guardar en 04_PROGRAMAS'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT INDIVIDUAL CHECKLIST ITEM */}
      {editingChecklist && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 bg-slate-50">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Configurar requisito del equipo
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {editingChecklist.equipo_codigo} · {editingChecklist.tipo_documental_nombre}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingChecklist(null)}
                className="p-1.5 text-slate-500 hover:text-slate-900"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveChecklist} className="p-6 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Aplicabilidad</label>
                  <select
                    value={chkForm.aplicabilidad}
                    onChange={(e) =>
                      setChkForm({
                        ...chkForm,
                        aplicabilidad: e.target.value as RequirementApplicability,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white"
                  >
                    {APPLICABILITY_OPTIONS.map((op) => (
                      <option key={op} value={op}>
                        {op}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Estado documental
                  </label>
                  <select
                    value={chkForm.estado_documental}
                    disabled={chkForm.aplicabilidad === 'No aplica'}
                    onChange={(e) =>
                      setChkForm({
                        ...chkForm,
                        estado_documental: e.target.value as ChecklistDocumentStatus,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded bg-white disabled:bg-slate-100"
                  >
                    {DOC_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={chkForm.regla_validada}
                  onChange={(e) => setChkForm({ ...chkForm, regla_validada: e.target.checked })}
                  className="mt-0.5 rounded border-slate-300 text-blue-700"
                />
                <span>Regla respaldada por EPA000018 o procedimiento oficial.</span>
              </label>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Referencia normativa
                </label>
                <input
                  type="text"
                  disabled={!chkForm.regla_validada}
                  value={
                    chkForm.regla_validada
                      ? chkForm.referencia_documental
                      : 'Pendiente de validación documental'
                  }
                  onChange={(e) =>
                    setChkForm({ ...chkForm, referencia_documental: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded disabled:bg-slate-100"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Observación</label>
                <textarea
                  rows={2}
                  value={chkForm.observacion}
                  onChange={(e) => setChkForm({ ...chkForm, observacion: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setEditingChecklist(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 rounded"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingChecklist}
                  className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  {savingChecklist ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
