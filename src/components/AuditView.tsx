import React, { useMemo, useState } from 'react';
import { Download, Search, Shield } from 'lucide-react';
import type { AuditLogEntry } from '../shared/types';
import { exportRowsToCsv, formatDateTime } from '../lib/format';

interface AuditViewProps {
  entries: AuditLogEntry[];
}

export function AuditView({ entries }: AuditViewProps) {
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('');

  const entities = useMemo(
    () => Array.from(new Set(entries.map((e) => e.entidad))).sort(),
    [entries]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((ev) => {
      if (entityFilter && ev.entidad !== entityFilter) return false;
      if (!q) return true;
      return `${ev.usuario} ${ev.rol_usuario} ${ev.operacion} ${ev.entidad} ${ev.elemento_afectado} ${ev.detalle}`
        .toLowerCase()
        .includes(q);
    });
  }, [entries, search, entityFilter]);

  function handleExportCsv() {
    exportRowsToCsv(
      `SIGED_Auditoria_${new Date().toISOString().slice(0, 10)}.csv`,
      ['ID', 'Fecha y hora', 'Usuario', 'Rol', 'Operación', 'Entidad', 'Elemento afectado', 'Detalle'],
      filtered.map((e) => [
        String(e.id),
        formatDateTime(e.fecha_hora),
        e.usuario,
        e.rol_usuario,
        e.operacion,
        e.entidad,
        e.elemento_afectado,
        e.detalle,
      ])
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por usuario, operación, código de equipo o detalle..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded focus:outline-none focus:border-blue-700"
            />
          </div>
          <select
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded bg-white"
          >
            <option value="">Todas las entidades</option>
            {entities.map((ent) => (
              <option key={ent} value={ent}>
                {ent}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={handleExportCsv}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 border border-slate-300 hover:bg-slate-50 rounded whitespace-nowrap shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Exportar CSV
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600">
        <Shield className="w-4 h-4 text-blue-700 shrink-0" />
        <span>
          Registro de auditoría protegido a nivel de base de datos (SQLite triggers activos): la eliminación y modificación de registros históricos se encuentran bloqueadas.
        </span>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Fecha y hora</th>
                <th className="py-3 px-4">Usuario / Rol</th>
                <th className="py-3 px-4">Operación</th>
                <th className="py-3 px-4">Entidad</th>
                <th className="py-3 px-4">Elemento afectado y detalle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filtered.map((ev) => (
                <tr key={ev.id} className="hover:bg-slate-50">
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-400 tabular-nums">
                    #{ev.id}
                  </td>
                  <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                    {formatDateTime(ev.fecha_hora)}
                  </td>
                  <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                    <div className="font-medium text-slate-900">{ev.usuario}</div>
                    <div className="text-slate-500">{ev.rol_usuario}</div>
                  </td>
                  <td className="py-2.5 px-4 text-xs font-medium text-slate-800 whitespace-nowrap">
                    {ev.operacion}
                  </td>
                  <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                    {ev.entidad}
                  </td>
                  <td className="py-2.5 px-4 text-xs">
                    <div className="font-medium text-slate-900">{ev.elemento_afectado}</div>
                    <div className="text-slate-600 mt-0.5">{ev.detalle}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
