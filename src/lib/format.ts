import type {
  ActivityStatus,
  ChecklistDocumentStatus,
  DocumentaryControlStatus,
  DocumentReviewStatus,
  EquipmentStatus,
  MatrixValidationStatus,
  RequirementApplicability,
  ScheduledActivity,
  SignatureStatus,
  TemplateValidationStatus,
} from '../shared/types';

export function documentaryControlTextClass(status?: DocumentaryControlStatus | null): string {
  switch (status) {
    case 'Completo':
      return 'text-emerald-700 font-semibold';
    case 'En revisión':
      return 'text-blue-700 font-medium';
    case 'Pendiente':
      return 'text-amber-700 font-medium';
    case 'Vencido':
      return 'text-red-700 font-semibold';
    case 'No aplica':
      return 'text-slate-400';
    default:
      return 'text-slate-600';
  }
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const clean = iso.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('es-CL', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(d);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function equipmentStatusTextClass(status: EquipmentStatus): string {
  switch (status) {
    case 'Operativo':
      return 'text-emerald-700 font-medium';
    case 'En calibración':
      return 'text-blue-700 font-medium';
    case 'En mantención':
      return 'text-amber-700 font-medium';
    case 'Fuera de servicio':
      return 'text-red-700 font-medium';
    case 'Dado de baja':
      return 'text-slate-500 font-medium';
  }
}

export function reviewStatusTextClass(status: DocumentReviewStatus | ChecklistDocumentStatus): string {
  switch (status) {
    case 'Validado':
      return 'text-emerald-700 font-medium';
    case 'En revisión':
      return 'text-blue-700 font-medium';
    case 'Recibido':
      return 'text-slate-700 font-medium';
    case 'Pendiente':
      return 'text-amber-700 font-medium';
    case 'Rechazado':
      return 'text-red-700 font-medium';
    case 'No aplica':
      return 'text-slate-400';
  }
}

export function signatureStatusTextClass(status?: SignatureStatus | null): string {
  switch (status) {
    case 'Firmado':
    case 'Documento firmado incorporado':
      return 'text-emerald-700 font-medium';
    case 'Pendiente de firma':
    default:
      return 'text-amber-700 font-medium';
  }
}

export function matrixValidationTextClass(status: MatrixValidationStatus): string {
  switch (status) {
    case 'Obligatorio':
      return 'text-slate-900 font-semibold';
    case 'Condicional':
      return 'text-blue-800 font-medium';
    case 'Opcional':
      return 'text-slate-600';
    case 'No aplica':
      return 'text-slate-400';
    case 'Pendiente de validación':
      return 'text-amber-700 font-medium';
  }
}

export function templateValidationTextClass(status: TemplateValidationStatus): string {
  return status === 'Validada' ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold';
}

export function applicabilityTextClass(ap: RequirementApplicability): string {
  switch (ap) {
    case 'Obligatorio':
      return 'text-slate-900 font-semibold';
    case 'Condicional':
      return 'text-blue-800 font-medium';
    case 'Opcional':
      return 'text-slate-600';
    case 'No aplica':
      return 'text-slate-400';
  }
}

export function alertLevelTextClass(level: ScheduledActivity['nivel_alerta']): string {
  switch (level) {
    case 'Vencida':
      return 'text-red-700 font-semibold';
    case 'Crítica (≤1 día)':
      return 'text-red-700 font-semibold';
    case 'Urgente (≤7 días)':
      return 'text-amber-700 font-semibold';
    case 'Próxima (≤15 días)':
      return 'text-amber-700 font-medium';
    case 'Preventiva (≤30 días)':
      return 'text-blue-700 font-medium';
    case 'Completada':
      return 'text-emerald-700 font-medium';
    case 'Cancelada':
      return 'text-slate-400';
    default:
      return 'text-slate-600';
  }
}

export function activityStatusTextClass(status: ActivityStatus): string {
  switch (status) {
    case 'Completada':
      return 'text-emerald-700 font-medium';
    case 'Programada':
      return 'text-blue-700 font-medium';
    case 'Cancelada':
      return 'text-slate-400';
  }
}

export function exportRowsToCsv(filename: string, headers: string[], rows: string[][]): void {
  const escapeCell = (val: string) => {
    const clean = String(val ?? '').replace(/"/g, '""');
    return `"${clean}"`;
  };
  const csvContent =
    '\uFEFF' +
    [headers.map(escapeCell).join(';'), ...rows.map((r) => r.map(escapeCell).join(';'))].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
