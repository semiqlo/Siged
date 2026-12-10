import React, { useEffect, useState } from 'react';
import {
  Database,
  Download,
  FlaskConical,
  FolderOpen,
  HardDrive,
  Network,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import type {
  AuditLogEntry,
  DocumentType,
  RepositoryInfo,
  SystemSettings,
} from '../shared/types';
import { apiDownloadFile, apiRequest } from '../lib/api';
import { AuditView } from './AuditView';

interface RepositoryViewProps {
  repositoryInfo: RepositoryInfo | null;
  auditEntries: AuditLogEntry[];
  areas: Array<{ id: number; nombre: string; responsable_area?: string }>;
  documentTypes: DocumentType[];
  settings: SystemSettings | null;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, tone?: 'success' | 'error') => void;
}

type RepoTab = 'carpetas' | 'historial' | 'catalogos';

export function RepositoryView({
  repositoryInfo,
  auditEntries,
  areas,
  documentTypes,
  settings,
  onRefresh,
  onNotify,
}: RepositoryViewProps) {
  const [tab, setTab] = useState<RepoTab>('carpetas');
  const [repoPathInput, setRepoPathInput] = useState(repositoryInfo?.ruta_raiz || '');
  const [dbPathInput, setDbPathInput] = useState(repositoryInfo?.ruta_base_datos || '');
  const [savingPath, setSavingPath] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [demoBusy, setDemoBusy] = useState(false);

  const [newDocType, setNewDocType] = useState({
    codigo: '',
    nombre: '',
    descripcion: '',
    requiere_vencimiento: false,
  });

  const [newArea, setNewArea] = useState({
    nombre: '',
    responsable_area: '',
  });

  const [settingsForm, setSettingsForm] = useState({
    nombre_organizacion: settings?.nombre_organizacion || 'ANAM',
    laboratorio_unidad: settings?.laboratorio_unidad || 'Laboratorio — EPA000018 Rev. 26',
    umbrales_texto: settings?.umbrales_alerta_dias.join(', ') || '30, 15, 7, 1',
    integracion_outlook_estado:
      settings?.integracion_outlook_estado || 'Alertas en pantalla (Outlook/correo opcional desactivado)',
    supervision_habilitada: settings?.supervision_habilitada ?? false,
    supervision_hora_diaria: settings?.supervision_hora_diaria || '07:30',
    supervision_destinatarios_respaldo:
      settings?.supervision_destinatarios_respaldo || 'calidad@anam.local',
  });

  useEffect(() => {
    if (repositoryInfo?.ruta_raiz) {
      setRepoPathInput(repositoryInfo.ruta_raiz);
    }
    if (repositoryInfo?.ruta_base_datos) {
      setDbPathInput(repositoryInfo.ruta_base_datos);
    }
  }, [repositoryInfo?.ruta_raiz, repositoryInfo?.ruta_base_datos]);

  useEffect(() => {
    if (settings) {
      setSettingsForm({
        nombre_organizacion: settings.nombre_organizacion,
        laboratorio_unidad: settings.laboratorio_unidad,
        umbrales_texto: settings.umbrales_alerta_dias.join(', '),
        integracion_outlook_estado: settings.integracion_outlook_estado,
        supervision_habilitada: settings.supervision_habilitada,
        supervision_hora_diaria: settings.supervision_hora_diaria,
        supervision_destinatarios_respaldo: settings.supervision_destinatarios_respaldo,
      });
    }
  }, [settings]);

  async function handleSaveRepoPath(e: React.FormEvent) {
    e.preventDefault();
    setSavingPath(true);
    try {
      const res = await apiRequest<{
        ruta_raiz: string;
        ruta_base_datos: string;
        requiere_reinicio: boolean;
        advertencia?: string;
      }>('/repository', {
        method: 'PATCH',
        body: {
          ruta_repositorio: repoPathInput,
          ruta_base_datos: dbPathInput.trim() || undefined,
        },
      });
      await onRefresh();
      onNotify(
        res.advertencia
          ? res.advertencia
          : res.requiere_reinicio
            ? `Rutas configuradas (Documentos: ${res.ruta_raiz} | SQLite local: ${res.ruta_base_datos}). Reinicie SIGED para activar la nueva ubicación.`
            : `Rutas confirmadas: ${res.ruta_raiz}`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'No se pudo actualizar la ruta.', 'error');
    } finally {
      setSavingPath(false);
    }
  }

  async function handleLocalBackup() {
    setBackingUp(true);
    try {
      const res = await apiRequest<{
        jsonFileName: string;
        sqliteFileName: string;
        paqueteDirName?: string | null;
        totalArchivosDocumentales?: number;
      }>('/repository/backup', { method: 'POST' });
      await onRefresh();
      onNotify(
        res.paqueteDirName
          ? `Respaldo íntegro guardado en 07_RESPALDOS/${res.paqueteDirName} (${res.sqliteFileName} + ${res.totalArchivosDocumentales ?? 0} archivo(s) documentales).`
          : `Instantánea guardada en 07_RESPALDOS (${res.jsonFileName} y ${res.sqliteFileName}).`
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al generar respaldo local.', 'error');
    } finally {
      setBackingUp(false);
    }
  }

  async function handleDownloadJsonBackup() {
    try {
      await apiDownloadFile(
        '/admin/backup',
        `SIGED_Respaldo_${new Date().toISOString().slice(0, 10)}.json`
      );
      await onRefresh();
      onNotify('Respaldo estructurado descargado y registrado en el historial.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al descargar respaldo.', 'error');
    }
  }

  async function handleCreateDocType(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/admin/document-types', { method: 'POST', body: newDocType });
      setNewDocType({ codigo: '', nombre: '', descripcion: '', requiere_vencimiento: false });
      await onRefresh();
      onNotify('Tipo documental agregado al catálogo sin reconstruir el sistema.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al agregar tipo documental.', 'error');
    }
  }

  async function handleCreateArea(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiRequest('/admin/areas', { method: 'POST', body: newArea });
      setNewArea({ nombre: '', responsable_area: '' });
      await onRefresh();
      onNotify('Área de laboratorio incorporada.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al agregar área.', 'error');
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    const parsedDays = settingsForm.umbrales_texto
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n) && n > 0 && n <= 365);
    if (parsedDays.length === 0) {
      onNotify('Ingrese al menos un umbral numérico en días (ej.: 30, 15, 7, 1).', 'error');
      return;
    }
    try {
      await apiRequest('/admin/settings', {
        method: 'PATCH',
        body: {
          nombre_organizacion: settingsForm.nombre_organizacion,
          laboratorio_unidad: settingsForm.laboratorio_unidad,
          umbrales_alerta_dias: parsedDays,
          integracion_outlook_estado: settingsForm.integracion_outlook_estado,
          supervision_habilitada: settingsForm.supervision_habilitada,
          supervision_hora_diaria: settingsForm.supervision_hora_diaria,
          supervision_destinatarios_respaldo: settingsForm.supervision_destinatarios_respaldo,
        },
      });
      await onRefresh();
      onNotify('Parámetros locales de SIGED actualizados.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al guardar configuración.', 'error');
    }
  }

  async function handleLoadDemo() {
    setDemoBusy(true);
    try {
      await apiRequest('/admin/demo/load', { method: 'POST' });
      await onRefresh();
      onNotify('Equipos de demostración [DEMO] cargados por separado.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al cargar datos demo.', 'error');
    } finally {
      setDemoBusy(false);
    }
  }

  async function handleClearDemo() {
    setDemoBusy(true);
    try {
      await apiRequest('/admin/demo/clear', { method: 'POST' });
      await onRefresh();
      onNotify('Datos [DEMO] eliminados. Los registros reales permanecen intactos.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Error al limpiar datos demo.', 'error');
    } finally {
      setDemoBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Header & Sub-tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            Repositorio local ANAM e historial
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Estructura de carpetas compartidas Windows, respaldos íntegros, historial inmutable y catálogos extensibles.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start overflow-x-auto">
          {[
            { id: 'carpetas', label: 'Carpetas y respaldos' },
            { id: 'historial', label: `Historial (${auditEntries.length})` },
            { id: 'catalogos', label: 'Catálogos, alertas y [DEMO]' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as RepoTab)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* TAB 1: ANAM FOLDERS, CONCURRENCY & BACKUPS */}
      {tab === 'carpetas' && (
        <div className="space-y-5">
          {/* Summary KPIs + Concurrency Guidance */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Network className="w-4 h-4 text-blue-700" />
                Servicio único en equipo anfitrión y acceso Chrome en red ANAM
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                {repositoryInfo?.nota_red_windows ||
                  'Ejecute SIGED en un único equipo anfitrión con siged.sqlite en disco local. Los demás PCs acceden por Chrome mediante Abrir-SIGED.html.'}
              </p>
              {repositoryInfo?.alerta_almacenamiento && (
                <div className="px-3 py-2 rounded border border-amber-200 bg-amber-50 text-xs text-amber-900">
                  {repositoryInfo.alerta_almacenamiento}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                <div>
                  <span className="text-slate-500">Proceso anfitrión Windows: </span>
                  <strong className="font-mono text-slate-900">
                    {repositoryInfo?.usuario_proceso_anfitrion || 'Proceso anfitrión local'}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-500">Origen de esta conexión: </span>
                  <strong className="font-mono text-slate-900">
                    {repositoryInfo?.operador_windows || 'Anfitrión local'}
                  </strong>
                </div>
                <div className="sm:col-span-2 text-slate-600">
                  <span className="text-slate-500">Base SQLite local: </span>
                  <span className="font-mono text-slate-800">{repositoryInfo?.ruta_base_datos}</span>
                </div>
                <div className="sm:col-span-2 text-slate-500">
                  {repositoryInfo?.origen_cliente}
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <HardDrive className="w-4 h-4 text-blue-700" />
                Respaldo completo
              </div>
              <div className="text-xs text-slate-600 space-y-1 font-mono tabular-nums">
                <div>Equipos reales: {repositoryInfo?.total_equipos ?? 0}</div>
                <div>Documentos reales: {repositoryInfo?.total_documentos ?? 0}</div>
                <div>Programas: {repositoryInfo?.total_programas ?? 0}</div>
                <div className="text-slate-500">
                  Último: {repositoryInfo?.ultimo_respaldo || 'Sin instantáneas en 07_RESPALDOS'}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={backingUp}
                  onClick={handleLocalBackup}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                >
                  <Database className="w-3.5 h-3.5" />
                  {backingUp ? 'Guardando...' : 'Guardar en 07_RESPALDOS'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJsonBackup}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 hover:bg-slate-50 rounded"
                >
                  <Download className="w-3.5 h-3.5" />
                  Descargar JSON
                </button>
              </div>
            </div>
          </div>

          {/* Configure Repository Path & Local SQLite Path */}
          <form
            onSubmit={handleSaveRepoPath}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-4"
          >
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Carpeta de documentos y expedientes (SIGED_DATA_DIR)
                </label>
                <input
                  type="text"
                  required
                  value={repoPathInput}
                  onChange={(e) => setRepoPathInput(e.target.value)}
                  placeholder="Ej.: D:\ANAM\SIGED_DATA (local o carpeta compartida)"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Aloja 01_EQUIPOS, 02_PLANTILLAS, 03_DOCUMENTOS_GENERADOS, 04_PROGRAMAS, 06_HISTORIAL y 07_RESPALDOS.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Carpeta LOCAL del anfitrión para base SQLite (SIGED_DB_DIR)
                </label>
                <input
                  type="text"
                  value={dbPathInput}
                  onChange={(e) => setDbPathInput(e.target.value)}
                  placeholder="Ej.: D:\ANAM\SIGED_DB (nunca ruta \\servidor\...)"
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Siempre debe residir en disco local del computador anfitrión para proteger SQLite WAL.
                </p>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-[11px] text-slate-500">
                Origen actual: <span className="font-mono">{repositoryInfo?.origen_configuracion}</span>. Los permisos de acceso son administrados directamente por Windows / NTFS.
              </p>
              <button
                type="submit"
                disabled={savingPath}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap shrink-0 self-start"
              >
                <Save className="w-3.5 h-3.5" />
                {savingPath ? 'Guardando...' : 'Guardar rutas'}
              </button>
            </div>
          </form>

          {/* 7 ANAM Folders Table */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 bg-slate-50 flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-blue-700" />
              <h2 className="text-sm font-semibold text-slate-900">
                Estructura estándar de carpetas ANAM
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 font-medium">
                    <th className="py-2.5 px-4">Carpeta</th>
                    <th className="py-2.5 px-4">Propósito</th>
                    <th className="py-2.5 px-4">Ruta física activa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(repositoryInfo?.carpetas || []).map((c) => (
                    <tr key={c.codigo} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono font-semibold text-slate-900 whitespace-nowrap">
                        {c.codigo}
                      </td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{c.nombre}</div>
                        <div className="text-slate-500">{c.descripcion}</div>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-600 break-all">{c.ruta}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AUDIT LOG */}
      {tab === 'historial' && <AuditView entries={auditEntries} />}

      {/* TAB 3: CATALOGS, ALERTS & DEMO */}
      {tab === 'catalogos' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Document Types */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 bg-slate-50">
                <h3 className="text-sm font-semibold text-slate-900">
                  Tipos documentales ({documentTypes.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Agregue nuevos códigos documentales sin recompilar ni reiniciar el sistema.
                </p>
              </div>
              <div className="p-5 space-y-4">
                <ul className="divide-y divide-slate-100 text-xs max-h-56 overflow-y-auto">
                  {documentTypes.map((dt) => (
                    <li key={dt.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-slate-800 mr-2">{dt.codigo}</span>
                        <span className="text-slate-900 font-medium">{dt.nombre}</span>
                      </div>
                      <span className="text-slate-500 shrink-0">
                        {dt.requiere_vencimiento ? 'Con vencimiento' : 'Permanente'}
                      </span>
                    </li>
                  ))}
                </ul>

                <form onSubmit={handleCreateDocType} className="pt-4 border-t border-slate-200 space-y-3">
                  <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" />
                    Agregar tipo documental
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      required
                      placeholder="Código"
                      value={newDocType.codigo}
                      onChange={(e) => setNewDocType({ ...newDocType, codigo: e.target.value.toUpperCase() })}
                      className="px-2.5 py-1.5 text-xs font-mono border border-slate-300 rounded"
                    />
                    <input
                      type="text"
                      required
                      placeholder="Nombre del documento"
                      value={newDocType.nombre}
                      onChange={(e) => setNewDocType({ ...newDocType, nombre: e.target.value })}
                      className="col-span-2 px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={newDocType.requiere_vencimiento}
                      onChange={(e) =>
                        setNewDocType({ ...newDocType, requiere_vencimiento: e.target.checked })
                      }
                    />
                    Requiere control de fecha de vencimiento
                  </label>
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                  >
                    Incorporar tipo documental
                  </button>
                </form>
              </div>
            </div>

            {/* Areas */}
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 bg-slate-50">
                <h3 className="text-sm font-semibold text-slate-900">
                  Áreas del laboratorio ({areas.length})
                </h3>
              </div>
              <div className="p-5 space-y-4">
                <ul className="divide-y divide-slate-100 text-xs max-h-56 overflow-y-auto">
                  {areas.map((a) => (
                    <li key={a.id} className="py-2 flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">{a.nombre}</span>
                      <span className="text-slate-500">{a.responsable_area || '—'}</span>
                    </li>
                  ))}
                </ul>

                <form onSubmit={handleCreateArea} className="pt-4 border-t border-slate-200 space-y-3">
                  <div className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5" />
                    Agregar área operativa
                  </div>
                  <input
                    type="text"
                    required
                    placeholder="Nombre del área (ej.: Toxicología)"
                    value={newArea.nombre}
                    onChange={(e) => setNewArea({ ...newArea, nombre: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                  <input
                    type="text"
                    placeholder="Responsable del área (opcional)"
                    value={newArea.responsable_area}
                    onChange={(e) => setNewArea({ ...newArea, responsable_area: e.target.value })}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
                  >
                    Incorporar área
                  </button>
                </form>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Local Settings & Future Outlook Integration */}
            <form onSubmit={handleSaveSettings} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Parámetros institucionales y alertas de vencimiento
              </h3>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Organización</label>
                <input
                  type="text"
                  value={settingsForm.nombre_organizacion}
                  onChange={(e) => setSettingsForm({ ...settingsForm, nombre_organizacion: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Unidad / Norma</label>
                <input
                  type="text"
                  value={settingsForm.laboratorio_unidad}
                  onChange={(e) => setSettingsForm({ ...settingsForm, laboratorio_unidad: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Umbrales de alerta de vencimientos (días separados por coma)
                </label>
                <input
                  type="text"
                  value={settingsForm.umbrales_texto}
                  onChange={(e) => setSettingsForm({ ...settingsForm, umbrales_texto: e.target.value })}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Estado de integración Outlook / Calendario (opcional)
                </label>
                <input
                  type="text"
                  value={settingsForm.integracion_outlook_estado}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, integracion_outlook_estado: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded"
                />
              </div>
              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={settingsForm.supervision_habilitada}
                  onChange={(e) =>
                    setSettingsForm({ ...settingsForm, supervision_habilitada: e.target.checked })
                  }
                  className="mt-0.5 rounded border-slate-300 text-blue-700"
                />
                <span>
                  Habilitar envío automático diario de correos (desactivado por defecto en modo local; las alertas se consultan directamente en Inventario y Programación).
                </span>
              </label>
              <button
                type="submit"
                className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 rounded"
              >
                Guardar parámetros
              </button>
            </form>

            {/* Isolated Demo Dataset */}
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <FlaskConical className="w-4 h-4 text-blue-700" />
                Datos de demostración aislados ([DEMO])
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                SIGED inicia completamente vacío para registrar equipos reales de ANAM. Si desea capacitar al personal o probar flujos documentales sin mezclar datos, cargue el conjunto de demostración etiquetado explícitamente como <span className="font-mono font-semibold">[DEMO]</span>.
              </p>
              <div className="flex flex-wrap gap-3 pt-2">
                <button
                  type="button"
                  disabled={demoBusy}
                  onClick={handleLoadDemo}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded"
                >
                  <FlaskConical className="w-3.5 h-3.5" />
                  Cargar datos [DEMO]
                </button>
                <button
                  type="button"
                  disabled={demoBusy}
                  onClick={handleClearDemo}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-red-700 border border-red-200 hover:bg-red-50 rounded"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Limpiar datos [DEMO]
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
