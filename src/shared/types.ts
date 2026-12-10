export type EquipmentCategory =
  | 'Equipos de servicios generales'
  | 'Material volumétrico'
  | 'Instrumentos de medición'
  | 'Patrones físicos';

export type EquipmentStatus =
  | 'Operativo'
  | 'En calibración'
  | 'En mantención'
  | 'Fuera de servicio'
  | 'Dado de baja';

export type DocumentaryControlStatus =
  | 'Completo'
  | 'Pendiente'
  | 'En revisión'
  | 'Vencido'
  | 'No aplica';

export type DocumentReviewStatus =
  | 'Pendiente'
  | 'Recibido'
  | 'En revisión'
  | 'Validado'
  | 'Rechazado';

export type RequirementApplicability =
  | 'Obligatorio'
  | 'Condicional'
  | 'Opcional'
  | 'No aplica';

export type MatrixValidationStatus =
  | 'Obligatorio'
  | 'Condicional'
  | 'Opcional'
  | 'No aplica'
  | 'Pendiente de validación';

export type ChecklistDocumentStatus =
  | 'Pendiente'
  | 'Recibido'
  | 'En revisión'
  | 'Validado'
  | 'No aplica';

export type DocumentAntecedentKind =
  | 'Mantención'
  | 'Calibración'
  | 'Verificación'
  | 'Certificado'
  | 'Registro periódico'
  | 'Otro antecedente';

export type SignatureStatus =
  | 'Pendiente de firma'
  | 'Firmado'
  | 'Documento firmado incorporado';

export type SchedulingKind =
  | 'Fecha de vencimiento'
  | 'Actividad periódica'
  | 'Registro por período'
  | 'Actividad asociada a evento';

export type ActivityType =
  | 'Calibración'
  | 'Verificación'
  | 'Mantención preventiva'
  | 'Mantención correctiva'
  | 'Otro procedimiento';

export type ActivityStatus = 'Programada' | 'Completada' | 'Cancelada';

export type TemplateFormat = 'WORD' | 'EXCEL' | 'PDF';

export type TemplateValidationStatus = 'Pendiente de validación' | 'Validada';

export interface Equipment {
  id: number;
  codigo_interno: string;
  nombre: string;
  marca: string;
  modelo: string;
  numero_serie: string;
  categoria_equipo: EquipmentCategory;
  area: string;
  ubicacion: string;
  responsable: string;
  responsable_email?: string;
  fecha_ingreso: string;
  estado_operativo: EquipmentStatus;
  observaciones: string;
  es_demo?: boolean;
  creado_en: string;
  actualizado_en: string;
  formulario_identificacion_sugerido?: string;
  docs_count?: number;
  docs_pendientes_count?: number;
  docs_vencidos_count?: number;
  estado_documental_general?: DocumentaryControlStatus;
  checklist_cumplimiento?: number;
  proxima_actividad?: string | null;
  actividades_vencidas?: number;
}

export interface DocumentRelation {
  id: number;
  documento_id: number;
  actividad_id: number | null;
  documento_relacionado_id: number | null;
  tipo_relacion: string;
  nota: string;
  actividad_titulo?: string | null;
  documento_relacionado_titulo?: string | null;
  documento_relacionado_archivo?: string | null;
  creado_en: string;
}

export interface DocumentRecord {
  id: number;
  grupo_documental_id: string;
  equipo_id: number;
  equipo_codigo?: string;
  equipo_nombre?: string;
  tipo_documental_id: number;
  tipo_documental_codigo?: string;
  tipo_documental_nombre?: string;
  tipo_antecedente: DocumentAntecedentKind;
  periodo_documento?: string | null;
  titulo: string;
  nombre_archivo_original: string;
  ruta_relativa: string;
  extension: string;
  tamano_bytes: number;
  sha256: string;
  fecha_emision: string | null;
  fecha_vencimiento: string | null;
  numero_certificado: string | null;
  revision: string;
  version_numero: number;
  es_vigente: boolean;
  responsable: string;
  estado_revision: DocumentReviewStatus;
  observaciones_revision: string;
  origen: 'Carga manual' | 'Generado desde plantilla';
  plantilla_codigo: string | null;
  actividad_relacionada_id?: number | null;
  actividad_relacionada_titulo?: string | null;
  requiere_firma?: boolean;
  estado_firma: SignatureStatus;
  firmado_por?: string | null;
  fecha_firma?: string | null;
  es_programa_general?: boolean;
  es_demo?: boolean;
  fecha_incorporacion: string;
  incorporado_por: string;
  relaciones?: DocumentRelation[];
}

export interface DocumentType {
  id: number;
  codigo: string;
  nombre: string;
  descripcion: string;
  requiere_vencimiento: boolean;
  es_registro_general?: boolean;
  norma_referencia?: string;
  activo: boolean;
}

export interface ApplicabilityRule {
  id: number;
  codigo_documento: string;
  nombre_documento: string;
  categoria_equipo: EquipmentCategory | 'Todos' | 'Programa general';
  area_aplicacion: string;
  condicion_aplicabilidad: string;
  frecuencia_texto: string;
  frecuencia_dias: number | null;
  base_normativa: string;
  plantilla_disponible: boolean;
  estado_validacion: MatrixValidationStatus;
  regla_activa: boolean;
  observaciones: string;
  actualizado_en: string;
}

export interface ChecklistItem {
  id: number;
  equipo_id: number;
  equipo_codigo: string;
  equipo_nombre: string;
  equipo_categoria?: EquipmentCategory;
  equipo_area: string;
  tipo_documental_id: number;
  tipo_documental_codigo: string;
  tipo_documental_nombre: string;
  aplicabilidad: RequirementApplicability;
  estado_documental: ChecklistDocumentStatus;
  estado_automatico: DocumentaryControlStatus;
  regla_validada: boolean;
  referencia_documental: string;
  observacion: string;
  documento_vigente_id: number | null;
  documento_vigente_titulo: string | null;
  documento_vigente_estado: DocumentReviewStatus | null;
  documento_vigente_vencimiento: string | null;
  actualizado_en: string;
}

export interface ScheduledActivity {
  id: number;
  equipo_id: number;
  equipo_codigo: string;
  equipo_nombre: string;
  equipo_area: string;
  tipo: ActivityType;
  modalidad_programacion: SchedulingKind;
  periodo_objetivo?: string | null;
  titulo: string;
  responsable: string;
  proveedor_o_ejecutor: string;
  fecha_programada: string;
  fecha_ejecucion_real: string | null;
  estado: ActivityStatus;
  frecuencia_validada: boolean;
  frecuencia_dias: number | null;
  base_documental_frecuencia: string;
  proxima_fecha_calculada: string | null;
  numero_certificado_informe: string | null;
  documento_evidencia_id: number | null;
  antecedentes_requeridos: string[];
  antecedentes_vinculados?: Array<{
    documento_id: number;
    titulo: string;
    tipo_antecedente: DocumentAntecedentKind;
    estado_firma: SignatureStatus;
  }>;
  antecedentes_faltantes?: string[];
  observaciones: string;
  es_demo?: boolean;
  dias_restantes: number;
  nivel_alerta:
    | 'Vencida'
    | 'Crítica (≤1 día)'
    | 'Urgente (≤7 días)'
    | 'Próxima (≤15 días)'
    | 'Preventiva (≤30 días)'
    | 'En plazo'
    | 'Completada'
    | 'Cancelada';
  creado_en: string;
}

export interface TemplateFieldDefinition {
  clave: string;
  etiqueta: string;
  categoria:
    | 'automatico'
    | 'variable'
    | 'manual'
    | 'intacto'
    | 'protegido';
  origen_equipo?: string;
  requerido?: boolean;
  descripcion: string;
}

export interface WordTemplate {
  id: number;
  codigo_documental: string;
  nombre: string;
  formato: TemplateFormat;
  estado_validacion: TemplateValidationStatus;
  hoja_excel?: string | null;
  revision_institucional: string;
  fecha_revision: string;
  tipo_documental_id: number;
  tipo_documental_nombre: string;
  nombre_archivo_maestro: string;
  sha256_maestro: string;
  integridad_verificada: boolean;
  campos: TemplateFieldDefinition[];
  elementos_protegidos: string[];
  limitaciones_conocidas: string[];
  activo: boolean;
  creado_en: string;
}

export interface LaboratoryProgram {
  id: number;
  codigo_documento: string;
  nombre: string;
  anio: number;
  periodo: string;
  nombre_archivo_original: string;
  ruta_relativa: string;
  extension: string;
  tamano_bytes: number;
  sha256: string;
  fecha_emision: string;
  estado_firma: SignatureStatus;
  observaciones: string;
  incorporado_por: string;
  creado_en: string;
}

export interface AuditLogEntry {
  id: number;
  usuario: string;
  rol_usuario: string;
  fecha_hora: string;
  operacion: string;
  entidad: string;
  elemento_afectado: string;
  detalle: string;
}

export interface SystemSettings {
  nombre_organizacion: string;
  laboratorio_unidad: string;
  umbrales_alerta_dias: number[];
  politica_codigos_unicos: boolean;
  integracion_outlook_estado: string;
  supervision_habilitada: boolean;
  supervision_hora_diaria: string;
  supervision_canal: 'smtp' | 'graph' | 'registro_local';
  supervision_destinatarios_respaldo: string;
  version_sistema: string;
}

export interface RepositoryInfo {
  ruta_raiz: string;
  origen_configuracion: 'variable_entorno' | 'archivo_configuracion' | 'por_defecto';
  operador_windows: string;
  modo_concurrencia: string;
  nota_red_windows: string;
  carpetas: Array<{
    codigo: string;
    nombre: string;
    ruta: string;
    descripcion: string;
  }>;
  total_equipos: number;
  total_documentos: number;
  total_programas: number;
  ultimo_respaldo: string | null;
}

export interface SupervisionFinding {
  clave_dedup: string;
  categoria:
    | 'Documento obligatorio faltante'
    | 'Certificado vencido o próximo a vencer'
    | 'Calibración pendiente'
    | 'Verificación pendiente'
    | 'Mantención pendiente'
    | 'Documento pendiente de revisión'
    | 'Documento pendiente de aprobación o firma';
  equipo_id: number;
  equipo_codigo: string;
  equipo_nombre: string;
  pendiente_detectado: string;
  fecha_relevante: string;
  responsable: string;
  responsable_email: string;
  accion_requerida: string;
  ventana_alerta: string;
}

export interface SupervisionDigestGroup {
  destinatario_email: string;
  destinatario_nombre: string;
  total_hallazgos: number;
  hallazgos: SupervisionFinding[];
}

export interface NotificationLogEntry {
  id: number;
  fecha_envio: string;
  fecha_corte: string;
  destinatario_email: string;
  destinatario_nombre: string;
  asunto: string;
  canal: string;
  estado_envio: 'Enviado' | 'Registrado (sin SMTP/Graph)' | 'Omitido (duplicado)' | 'Error';
  total_items: number;
  digest_hash: string;
  cuerpo_resumen: string;
  detalle_resultado: string;
}

export interface SupervisionOverview {
  canal_activo: 'smtp' | 'graph' | 'registro_local';
  smtp_configurado: boolean;
  graph_configurado: boolean;
  ultima_ejecucion: string | null;
  total_hallazgos_reales: number;
  grupos_pendientes: SupervisionDigestGroup[];
  historial_envios: NotificationLogEntry[];
}

export interface DashboardSummary {
  kpis: {
    total_equipos: number;
    equipos_operativos: number;
    equipos_con_restriccion: number;
    total_documentos_vigentes: number;
    documentos_en_revision: number;
    cumplimiento_checklist_pct: number;
    reglas_pendientes_validacion: number;
    actividades_vencidas: number;
    actividades_proximas_30d: number;
    plantillas_protegidas: number;
  };
  alertas_activas: ScheduledActivity[];
  ultimos_eventos: AuditLogEntry[];
  distribucion_areas: Array<{ area: string; total: number; operativos: number }>;
  umbrales_alerta_dias: number[];
}
