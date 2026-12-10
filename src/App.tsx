import React, { useCallback, useEffect, useState } from 'react';
import { Menu, Upload, X } from 'lucide-react';
import type {
  ApplicabilityRule,
  AuditLogEntry,
  ChecklistItem,
  DocumentRecord,
  DocumentType,
  Equipment,
  EquipmentCategory,
  LaboratoryProgram,
  RepositoryInfo,
  ScheduledActivity,
  SystemSettings,
  WordTemplate,
} from './shared/types';
import { apiRequest } from './lib/api';
import { QuickUploadModal } from './components/QuickUploadModal';
import { InventoryView } from './components/InventoryView';
import { EquipmentDetailView } from './components/EquipmentDetailView';
import { MatrixView } from './components/MatrixView';
import { CalendarView } from './components/CalendarView';
import { ActivitiesView } from './components/ActivitiesView';
import { GeneratorView } from './components/GeneratorView';
import { RepositoryView } from './components/RepositoryView';

type ModuleId =
  | 'inventario'
  | 'ficha'
  | 'matriz'
  | 'programacion'
  | 'plantillas'
  | 'repositorio';

type ProgramacionSubTab = 'actividades' | 'calendario';

export function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('inventario');
  const [programacionTab, setProgramacionTab] = useState<ProgramacionSubTab>('actividades');
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<number | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadPreselectEqId, setUploadPreselectEqId] = useState<number | null>(null);
  const [uploadPreselectDocTypeId, setUploadPreselectDocTypeId] = useState<number | null>(null);
  const [detailRefreshTick, setDetailRefreshTick] = useState(0);

  const [equipments, setEquipments] = useState<Equipment[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [checklist, setChecklist] = useState<ChecklistItem[]>([]);
  const [matrixRules, setMatrixRules] = useState<ApplicabilityRule[]>([]);
  const [programs, setPrograms] = useState<LaboratoryProgram[]>([]);
  const [activities, setActivities] = useState<ScheduledActivity[]>([]);
  const [templates, setTemplates] = useState<WordTemplate[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [repositoryInfo, setRepositoryInfo] = useState<RepositoryInfo | null>(null);
  const [areas, setAreas] = useState<Array<{ id: number; nombre: string; responsable_area?: string }>>([]);
  const [documentTypes, setDocumentTypes] = useState<DocumentType[]>([]);
  const [equipmentCategories, setEquipmentCategories] = useState<EquipmentCategory[]>([
    'Equipos de servicios generales',
    'Material volumétrico',
    'Instrumentos de medición',
    'Patrones físicos',
  ]);
  const [operatorName, setOperatorName] = useState<string>('');
  const [actorBadge, setActorBadge] = useState<string>('Anfitrión local');
  const [actorTooltip, setActorTooltip] = useState<string>(
    'Acceso sin inicio de sesión propio; permisos administrados por Windows.'
  );
  const [settings, setSettings] = useState<SystemSettings | null>(null);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ message: string; tone: 'success' | 'error' } | null>(null);

  const notify = useCallback((message: string, tone: 'success' | 'error' = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  const refreshAll = useCallback(async () => {
    try {
      const [
        eqRes,
        docRes,
        chkRes,
        matrixRes,
        progRes,
        actRes,
        tplRes,
        audRes,
        repoRes,
        catRes,
      ] = await Promise.all([
        apiRequest<Equipment[]>('/equipment'),
        apiRequest<DocumentRecord[]>('/documents'),
        apiRequest<ChecklistItem[]>('/checklist'),
        apiRequest<ApplicabilityRule[]>('/matrix'),
        apiRequest<LaboratoryProgram[]>('/programs'),
        apiRequest<ScheduledActivity[]>('/activities'),
        apiRequest<WordTemplate[]>('/templates'),
        apiRequest<AuditLogEntry[]>('/audit'),
        apiRequest<RepositoryInfo>('/repository'),
        apiRequest<{
          areas: Array<{ id: number; nombre: string; responsable_area?: string }>;
          documentTypes: DocumentType[];
          equipmentCategories: EquipmentCategory[];
          operatorName: string;
          actorContext?: {
            es_anfitrion_local: boolean;
            usuario_proceso_anfitrion: string;
            origen_cliente: string;
            etiqueta_origen: string;
          };
          settings: SystemSettings;
        }>('/catalogs'),
      ]);

      setEquipments(eqRes);
      setDocuments(docRes);
      setChecklist(chkRes);
      setMatrixRules(matrixRes);
      setPrograms(progRes);
      setActivities(actRes);
      setTemplates(tplRes);
      setAuditEntries(audRes);
      setRepositoryInfo(repoRes);
      setAreas(catRes.areas);
      setDocumentTypes(catRes.documentTypes);
      if (catRes.equipmentCategories?.length) {
        setEquipmentCategories(catRes.equipmentCategories);
      }
      setOperatorName(catRes.operatorName || '');
      if (catRes.actorContext) {
        setActorBadge(catRes.actorContext.etiqueta_origen);
        setActorTooltip(catRes.actorContext.origen_cliente);
      } else {
        setActorBadge(catRes.operatorName || 'Anfitrión local');
      }
      setSettings(catRes.settings);
    } catch (err) {
      notify(
        err instanceof Error ? err.message : 'Error al sincronizar datos con el servidor SIGED.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  function handleSelectEquipment(id: number) {
    setSelectedEquipmentId(id);
    setActiveModule('ficha');
    setMobileMenuOpen(false);
  }

  function handleOpenUploadModal(equipmentId?: number, docTypeId?: number) {
    setUploadPreselectEqId(equipmentId ?? (activeModule === 'ficha' ? selectedEquipmentId : null));
    setUploadPreselectDocTypeId(docTypeId ?? null);
    setUploadModalOpen(true);
  }

  const navLinks: Array<{ id: ModuleId; label: string }> = [
    { id: 'inventario', label: 'Inventario' },
    { id: 'matriz', label: 'Matriz EPA000018' },
    { id: 'programacion', label: 'Programación' },
    { id: 'plantillas', label: 'Plantillas' },
    { id: 'repositorio', label: 'Repositorio e Historial' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Discrete Minimal Top Bar (Option B, No Permanent Sidebar, No Login Gate) */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 lg:px-8">
        <div className="max-w-[1360px] mx-auto h-full flex items-center justify-between gap-4">
          <div className="flex items-center gap-6 min-w-0">
            <button
              type="button"
              onClick={() => {
                setActiveModule('inventario');
                setMobileMenuOpen(false);
              }}
              className="flex items-center gap-2.5 text-left shrink-0 group"
            >
              <span className="text-base font-bold tracking-tight text-slate-900 font-display group-hover:text-blue-700 transition-colors">
                SIGED
              </span>
              <span className="hidden sm:inline text-xs text-slate-400 font-normal">
                ANAM · Equipos de Laboratorio
              </span>
            </button>

            <nav className="hidden md:flex items-center gap-1" aria-label="Navegación principal">
              {navLinks.map((item) => {
                const isActive =
                  activeModule === item.id ||
                  (item.id === 'inventario' && activeModule === 'ficha');
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveModule(item.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? 'bg-slate-100 text-blue-800 font-semibold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className="hidden lg:inline text-[11px] text-slate-500 font-mono truncate max-w-[230px]"
              title={actorTooltip}
            >
              {actorBadge}
            </span>
            <button
              type="button"
              onClick={() => handleOpenUploadModal()}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
              Subir documento
            </button>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="md:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded"
              aria-label="Menú"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        {mobileMenuOpen && (
          <div className="md:hidden absolute left-0 right-0 top-14 bg-white border-b border-slate-200 px-4 py-3 space-y-1 shadow-md">
            {navLinks.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveModule(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full text-left px-3 py-2 text-xs font-medium rounded ${
                  activeModule === item.id ? 'bg-slate-100 text-blue-800' : 'text-slate-700'
                }`}
              >
                {item.label}
              </button>
            ))}
            <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  handleOpenUploadModal();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded"
              >
                <Upload className="w-3.5 h-3.5" />
                Subir documento
              </button>
              <span className="text-[11px] font-mono text-slate-500 truncate" title={actorTooltip}>
                {actorBadge}
              </span>
            </div>
          </div>
        )}
      </header>

      {/* Feedback Toast */}
      {toast && (
        <div className="px-4 lg:px-8 pt-4 max-w-[1360px] w-full mx-auto">
          <div
            role="status"
            className={`px-4 py-3 text-xs font-medium rounded border flex items-center justify-between gap-4 ${
              toast.tone === 'error'
                ? 'bg-red-50 border-red-200 text-red-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            <span>{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="text-current opacity-70 hover:opacity-100"
              aria-label="Descartar aviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 p-4 lg:p-8 max-w-[1360px] w-full mx-auto">
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-lg p-10 text-center text-sm text-slate-500">
            Cargando inventario de equipos SIGED...
          </div>
        ) : (
          <>
            {activeModule === 'inventario' && (
              <InventoryView
                equipments={equipments}
                areas={areas}
                categories={equipmentCategories}
                operatorName={operatorName}
                onSelectEquipment={handleSelectEquipment}
                onOpenUploadModal={(eqId) => handleOpenUploadModal(eqId)}
                onRefresh={refreshAll}
                onNotify={notify}
              />
            )}

            {activeModule === 'ficha' && (
              <EquipmentDetailView
                equipmentId={selectedEquipmentId}
                allEquipments={equipments}
                allDocuments={documents}
                areas={areas}
                categories={equipmentCategories}
                operatorName={operatorName}
                refreshTick={detailRefreshTick}
                onSelectEquipment={(id) => setSelectedEquipmentId(id)}
                onBackToInventory={() => setActiveModule('inventario')}
                onOpenUploadForEquipment={(eqId, dtId) => handleOpenUploadModal(eqId, dtId)}
                onOpenGeneratorForEquipment={(id) => {
                  setSelectedEquipmentId(id);
                  setActiveModule('plantillas');
                }}
                onRefreshGlobal={refreshAll}
                onNotify={notify}
              />
            )}

            {activeModule === 'matriz' && (
              <MatrixView
                rules={matrixRules}
                checklist={checklist}
                programs={programs}
                equipments={equipments}
                documentTypes={documentTypes}
                onRefresh={refreshAll}
                onNotify={notify}
                onSelectEquipment={handleSelectEquipment}
              />
            )}

            {activeModule === 'programacion' && (
              <div className="space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
                      Programación y vencimientos
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Calibraciones, verificaciones, mantenciones y registros periódicos del laboratorio.
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
                    {[
                      { id: 'actividades', label: 'Actividades y antecedentes' },
                      { id: 'calendario', label: 'Calendario mensual' },
                    ].map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setProgramacionTab(t.id as ProgramacionSubTab)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          programacionTab === t.id
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                </div>

                {programacionTab === 'actividades' ? (
                  <ActivitiesView
                    activities={activities}
                    equipments={equipments}
                    documents={documents}
                    alertThresholds={settings?.umbrales_alerta_dias || [30, 15, 7, 1]}
                    operatorName={operatorName}
                    onRefresh={refreshAll}
                    onNotify={notify}
                  />
                ) : (
                  <CalendarView
                    activities={activities}
                    onSelectEquipment={handleSelectEquipment}
                    onOpenActivitiesModule={() => setProgramacionTab('actividades')}
                  />
                )}
              </div>
            )}

            {activeModule === 'plantillas' && (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
                      Plantillas institucionales y generación
                    </h1>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Copias maestras protegidas en 02_PLANTILLAS (Word, Excel y PDF de referencia).
                    </p>
                  </div>
                  {selectedEquipmentId && (
                    <button
                      type="button"
                      onClick={() => setActiveModule('ficha')}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
                    >
                      Volver a ficha del equipo
                    </button>
                  )}
                </div>
                <GeneratorView
                  templates={templates}
                  equipments={equipments}
                  documentTypes={documentTypes}
                  preselectedEquipmentId={selectedEquipmentId}
                  operatorName={operatorName}
                  onRefresh={refreshAll}
                  onNotify={notify}
                />
              </div>
            )}

            {activeModule === 'repositorio' && (
              <RepositoryView
                repositoryInfo={repositoryInfo}
                auditEntries={auditEntries}
                areas={areas}
                documentTypes={documentTypes}
                settings={settings}
                onRefresh={refreshAll}
                onNotify={notify}
              />
            )}
          </>
        )}
      </main>

      {/* Discrete Minimal Footer */}
      <footer className="border-t border-slate-200 bg-white px-4 lg:px-8 py-3 text-[11px] text-slate-500">
        <div className="max-w-[1360px] mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>
            {settings?.nombre_organizacion || 'ANAM'} · {settings?.laboratorio_unidad || 'EPA000018 Rev. 26'}
          </span>
          <span className="font-mono text-slate-400">
            Repositorio: {repositoryInfo?.ruta_raiz || './siged-data'}
          </span>
        </div>
      </footer>

      {/* Global Simplified Document Upload Modal */}
      <QuickUploadModal
        open={uploadModalOpen}
        equipments={equipments}
        documentTypes={documentTypes}
        activities={activities}
        documents={documents}
        preselectedEquipmentId={uploadPreselectEqId}
        preselectedDocTypeId={uploadPreselectDocTypeId}
        onClose={() => setUploadModalOpen(false)}
        onUploaded={async () => {
          await refreshAll();
          setDetailRefreshTick((t) => t + 1);
        }}
        onNotify={notify}
      />
    </div>
  );
}

export default App;
