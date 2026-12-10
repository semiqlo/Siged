import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ScheduledActivity } from '../shared/types';
import { alertLevelTextClass, formatDate } from '../lib/format';

interface CalendarViewProps {
  activities: ScheduledActivity[];
  onSelectEquipment: (id: number) => void;
  onOpenActivitiesModule: () => void;
}

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const MONTH_NAMES = [
  'Enero',
  'Febrero',
  'Marzo',
  'Abril',
  'Mayo',
  'Junio',
  'Julio',
  'Agosto',
  'Septiembre',
  'Octubre',
  'Noviembre',
  'Diciembre',
];

export function CalendarView({
  activities,
  onSelectEquipment,
  onOpenActivitiesModule,
}: CalendarViewProps) {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  const [selectedDate, setSelectedDate] = useState<string>(now.toISOString().slice(0, 10));

  const activitiesByDate = useMemo(() => {
    const map = new Map<string, ScheduledActivity[]>();
    for (const act of activities) {
      const key = act.fecha_programada.slice(0, 10);
      const list = map.get(key) || [];
      list.push(act);
      map.set(key, list);
    }
    return map;
  }, [activities]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // Monday = 0 ... Sunday = 6
    const startOffset = (firstDay.getDay() + 6) % 7;

    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < startOffset; i++) {
      cells.push({ iso: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ iso: `${year}-${mm}-${dd}`, day: d });
    }
    return cells;
  }, [year, month]);

  const monthActivities = useMemo(() => {
    const prefix = `${year}-${String(month + 1).padStart(2, '0')}`;
    return activities.filter((a) => a.fecha_programada.startsWith(prefix));
  }, [activities, year, month]);

  const selectedDayActivities = activitiesByDate.get(selectedDate) || [];
  const todayIso = now.toISOString().slice(0, 10);

  function prevMonth() {
    if (month === 0) {
      setMonth(11);
      setYear((y) => y - 1);
    } else {
      setMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (month === 11) {
      setMonth(0);
      setYear((y) => y + 1);
    } else {
      setMonth((m) => m + 1);
    }
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
      {/* Monthly Grid */}
      <div className="xl:col-span-2 bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {MONTH_NAMES[month]} {year}
            </h2>
            <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
              {monthActivities.length} actividades programadas en el mes
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setYear(now.getFullYear());
                setMonth(now.getMonth());
                setSelectedDate(todayIso);
              }}
              className="px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50"
            >
              Hoy
            </button>
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Mes anterior"
              className="p-1.5 text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Mes siguiente"
              className="p-1.5 text-slate-600 border border-slate-300 rounded hover:bg-slate-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
          {WEEKDAYS.map((wd) => (
            <div key={wd} className="py-2 px-3 text-center">
              {wd}
            </div>
          ))}
        </div>

        <div className="grid grid-cols-7 divide-x divide-y divide-slate-100">
          {calendarCells.map((cell, idx) => {
            if (!cell.iso || !cell.day) {
              return <div key={`empty-${idx}`} className="min-h-[92px] bg-slate-50/40" />;
            }
            const dayActs = activitiesByDate.get(cell.iso) || [];
            const isSelected = cell.iso === selectedDate;
            const isToday = cell.iso === todayIso;
            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => setSelectedDate(cell.iso!)}
                className={`min-h-[92px] p-2 text-left align-top flex flex-col justify-between transition-colors ${
                  isSelected ? 'bg-blue-50/60 ring-1 ring-inset ring-blue-700' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between w-full">
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      isToday
                        ? 'font-bold text-blue-700 underline underline-offset-4'
                        : 'text-slate-700'
                    }`}
                  >
                    {cell.day}
                  </span>
                  {dayActs.length > 0 && (
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      {dayActs.length}
                    </span>
                  )}
                </div>

                <div className="space-y-1 mt-1 w-full">
                  {dayActs.slice(0, 2).map((act) => (
                    <div
                      key={act.id}
                      className={`text-[11px] truncate ${alertLevelTextClass(act.nivel_alerta)}`}
                    >
                      {act.equipo_codigo} · {act.tipo}
                    </div>
                  ))}
                  {dayActs.length > 2 && (
                    <div className="text-[11px] text-slate-500">+{dayActs.length - 2} más</div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Day & Month Agenda */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Agenda del {formatDate(selectedDate)}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Detalle de vencimientos y actividades programadas
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenActivitiesModule}
            className="text-xs font-medium text-blue-700 hover:text-blue-900 whitespace-nowrap"
          >
            Gestionar
          </button>
        </div>

        <div className="p-5 space-y-4 flex-1 overflow-y-auto">
          {selectedDayActivities.length === 0 ? (
            <p className="text-xs text-slate-500">
              No hay actividades programadas para el {formatDate(selectedDate)}.
            </p>
          ) : (
            <div className="space-y-3">
              {selectedDayActivities.map((act) => (
                <div
                  key={act.id}
                  className="p-3.5 border border-slate-200 rounded hover:border-slate-300 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => onSelectEquipment(act.equipo_id)}
                      className="font-mono font-semibold text-blue-800 hover:underline"
                    >
                      {act.equipo_codigo}
                    </button>
                    <span className={alertLevelTextClass(act.nivel_alerta)}>{act.nivel_alerta}</span>
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-900">{act.titulo}</div>
                  <div className="mt-1 text-xs text-slate-500">
                    {act.tipo} · Responsable: {act.responsable}
                  </div>
                  {act.fecha_ejecucion_real && (
                    <div className="mt-1 text-xs text-emerald-700 font-mono tabular-nums">
                      Ejecutada el {formatDate(act.fecha_ejecucion_real)}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="pt-4 border-t border-slate-200">
            <h4 className="text-xs font-semibold text-slate-700 mb-3">
              Todas las actividades de {MONTH_NAMES[month]}
            </h4>
            {monthActivities.length === 0 ? (
              <p className="text-xs text-slate-500">Sin actividades registradas en este mes.</p>
            ) : (
              <ul className="divide-y divide-slate-100 text-xs">
                {monthActivities.map((act) => (
                  <li key={act.id} className="py-2 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => setSelectedDate(act.fecha_programada.slice(0, 10))}
                      className="text-left hover:text-blue-800 truncate"
                    >
                      <span className="font-mono text-slate-500 mr-2 tabular-nums">
                        {formatDate(act.fecha_programada)}
                      </span>
                      <span className="font-medium text-slate-900">{act.equipo_codigo}</span>
                      <span className="text-slate-600"> — {act.tipo}</span>
                    </button>
                    <span className={`shrink-0 ${alertLevelTextClass(act.nivel_alerta)}`}>
                      {act.nivel_alerta}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
