import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
} from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import {
  addDaysIso,
  computePreExamTopicPriorities,
  diffDaysFromToday,
  formatDurationPt,
  formatRelativeDaysPt,
  formatShortDatePt,
  getSessionSeconds,
  getTodayIso,
  toIsoDate,
} from '../store/helpers';

interface PlanViewProps {
  store: CadernoStore;
  onOpenNewTaskModal: (preset?: {
    dueDate?: string;
    disciplineId?: string;
    assessmentId?: string;
    title?: string;
  }) => void;
}

const WEEKDAYS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export function PlanView({ store, onOpenNewTaskModal }: PlanViewProps) {
  const todayIso = getTodayIso();
  const [mode, setMode] = useState<'agenda' | 'calendario'>('agenda');
  const [disciplineFilter, setDisciplineFilter] = useState<string>('all');
  const [showCompleted, setShowCompleted] = useState(false);

  // Calendar state
  const [monthCursor, setMonthCursor] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDayIso, setSelectedDayIso] = useState<string>(todayIso);

  const disciplineMap = useMemo(
    () => new Map(store.academic.disciplines.map((d) => [d.id, d])),
    [store.academic.disciplines]
  );

  const weeklyCycle = useMemo(() => {
    const startIso = addDaysIso(todayIso, -6);
    const loggedSecondsByDisc = new Map<string, number>();
    for (const s of store.academic.sessions) {
      const iso = toIsoDate(new Date(s.startedAt));
      if (iso < startIso || iso > todayIso) continue;
      loggedSecondsByDisc.set(
        s.disciplineId,
        (loggedSecondsByDisc.get(s.disciplineId) ?? 0) + getSessionSeconds(s)
      );
    }

    const rows = store.academic.disciplines.map((d) => {
      const targetHours = d.weeklyTargetHours ?? 2;
      const targetMinutes = targetHours * 60;
      const loggedMinutes = Math.round((loggedSecondsByDisc.get(d.id) ?? 0) / 60);
      const pct = targetMinutes > 0 ? Math.min(100, Math.round((loggedMinutes / targetMinutes) * 100)) : 0;
      const remainingMinutes = Math.max(0, targetMinutes - loggedMinutes);
      return {
        discipline: d,
        targetHours,
        targetMinutes,
        loggedMinutes,
        remainingMinutes,
        pct,
      };
    });

    const totalLoggedMinutes = rows.reduce((acc, r) => acc + r.loggedMinutes, 0);
    const totalTargetMinutes = rows.reduce((acc, r) => acc + r.targetMinutes, 0);

    const nextRow =
      [...rows].sort(
        (a, b) => a.pct - b.pct || b.remainingMinutes - a.remainingMinutes
      )[0] ?? null;

    return { rows, totalLoggedMinutes, totalTargetMinutes, nextRow };
  }, [store.academic.disciplines, store.academic.sessions, todayIso]);

  const upcomingAssessments = useMemo(() => {
    return store.academic.assessments
      .filter((a) => {
        if (disciplineFilter !== 'all' && a.disciplineId !== disciplineFilter) return false;
        return a.status === 'Agendada' || diffDaysFromToday(a.date) >= -3;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [store.academic.assessments, disciplineFilter]);

  const filteredTasks = useMemo(() => {
    return store.academic.tasks
      .filter((t) => {
        if (disciplineFilter !== 'all' && t.disciplineId !== disciplineFilter) return false;
        if (!showCompleted && t.completed) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.completed !== b.completed) return Number(a.completed) - Number(b.completed);
        return a.dueDate.localeCompare(b.dueDate);
      });
  }, [store.academic.tasks, disciplineFilter, showCompleted]);

  // Calendar days calculation (Monday start)
  const calendarCells = useMemo(() => {
    const year = monthCursor.getFullYear();
    const month = monthCursor.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    const cells: Array<{ iso: string; day: number; inMonth: boolean }> = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      const dt = new Date(year, month, -i);
      cells.push({ iso: toIsoDate(dt), day: dt.getDate(), inMonth: false });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dt = new Date(year, month, d);
      cells.push({ iso: toIsoDate(dt), day: d, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const dt = new Date(year, month, daysInMonth + (cells.length - startOffset - daysInMonth) + 1);
      cells.push({ iso: toIsoDate(dt), day: dt.getDate(), inMonth: false });
    }
    return cells;
  }, [monthCursor]);

  const itemsByDate = useMemo(() => {
    const map = new Map<
      string,
      { assessments: typeof store.academic.assessments; tasks: typeof store.academic.tasks }
    >();
    for (const a of store.academic.assessments) {
      if (disciplineFilter !== 'all' && a.disciplineId !== disciplineFilter) continue;
      const entry = map.get(a.date) ?? { assessments: [], tasks: [] };
      entry.assessments.push(a);
      map.set(a.date, entry);
    }
    for (const t of store.academic.tasks) {
      if (disciplineFilter !== 'all' && t.disciplineId !== disciplineFilter) continue;
      const entry = map.get(t.dueDate) ?? { assessments: [], tasks: [] };
      entry.tasks.push(t);
      map.set(t.dueDate, entry);
    }
    return map;
  }, [store.academic.assessments, store.academic.tasks, disciplineFilter]);

  const selectedDayData = itemsByDate.get(selectedDayIso) ?? { assessments: [], tasks: [] };

  const monthLabel = useMemo(() => {
    const str = new Intl.DateTimeFormat('pt-PT', {
      month: 'long',
      year: 'numeric',
    }).format(monthCursor);
    return str.charAt(0).toUpperCase() + str.slice(1);
  }, [monthCursor]);

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header & clean view switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">Plano</h1>

        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filtrar por disciplina"
            value={disciplineFilter}
            onChange={(e) => setDisciplineFilter(e.target.value)}
            className="text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
          >
            <option value="all">Todas as disciplinas</option>
            {store.academic.disciplines.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name}
              </option>
            ))}
          </select>

          <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
            <button
              type="button"
              onClick={() => setMode('agenda')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'agenda'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              Agenda
            </button>
            <button
              type="button"
              onClick={() => setMode('calendario')}
              className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                mode === 'calendario'
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              Calendário
            </button>
          </div>
        </div>
      </div>

      {/* Dynamic Weekly Study Cycle (last 7 days vs target) */}
      {weeklyCycle.rows.length > 0 && (
        <section
          aria-label="Ciclo semanal"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-baseline gap-3">
              <h2 className="text-sm font-semibold text-[var(--ink)]">Ciclo semanal</h2>
              <span className="text-xs tabular-nums text-[var(--ink-3)]">
                {formatDurationPt(weeklyCycle.totalLoggedMinutes)} /{' '}
                {formatDurationPt(weeklyCycle.totalTargetMinutes)}
              </span>
            </div>

            {weeklyCycle.nextRow && (
              <button
                type="button"
                onClick={() => store.focusDisciplineNow(weeklyCycle.nextRow!.discipline.id)}
                className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
              >
                Focar próxima · {weeklyCycle.nextRow.discipline.code}
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {weeklyCycle.rows.map((row) => {
              const isNext = weeklyCycle.nextRow?.discipline.id === row.discipline.id && row.pct < 100;
              return (
                <button
                  key={row.discipline.id}
                  type="button"
                  onClick={() => store.focusDisciplineNow(row.discipline.id)}
                  className={`text-left p-3 rounded-lg border transition-colors space-y-2 ${
                    isNext
                      ? 'border-[var(--border-strong)] bg-[var(--bg)]'
                      : 'border-[var(--border)] bg-[var(--bg)]/50 hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--ink)] truncate">
                      {row.discipline.code}
                    </span>
                    <span className="text-[11px] tabular-nums text-[var(--ink-3)] shrink-0">
                      {formatDurationPt(row.loggedMinutes)} / {row.targetHours}h
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-200 ${
                        row.pct >= 100 ? 'bg-[var(--ok)]' : 'bg-[var(--accent)]'
                      }`}
                      style={{ width: `${row.pct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {mode === 'agenda' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Tasks timeline (7 cols) */}
          <section aria-label="Tarefas agendadas" className="lg:col-span-7 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Tarefas planeadas
              </h2>
              <button
                type="button"
                onClick={() => setShowCompleted((v) => !v)}
                className="text-xs text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
              >
                {showCompleted ? 'Ocultar concluídas' : 'Mostrar concluídas'}
              </button>
            </div>

            {filteredTasks.length === 0 ? (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-2">
                <p className="text-sm text-[var(--ink-2)]">
                  Nenhuma tarefa planeada com este filtro.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenNewTaskModal()}
                  className="text-sm font-medium text-[var(--accent)] hover:underline"
                >
                  Agendar tarefa
                </button>
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                {filteredTasks.map((task) => {
                  const disc = disciplineMap.get(task.disciplineId);
                  const daysDiff = diffDaysFromToday(task.dueDate);
                  const isOverdue = !task.completed && daysDiff < 0;

                  return (
                    <div
                      key={task.id}
                      className="px-4 py-3.5 flex items-start justify-between gap-3 hover:bg-[var(--surface-subtle)]/40 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <button
                          type="button"
                          onClick={() => store.toggleTaskComplete(task.id)}
                          aria-label="Alternar conclusão"
                          className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                            task.completed
                              ? 'bg-[var(--ok)] border-[var(--ok)] text-white'
                              : 'border-[var(--border-strong)] hover:border-[var(--accent)] bg-[var(--bg)]'
                          }`}
                        >
                          {task.completed && <Check className="w-3.5 h-3.5" />}
                        </button>
                        <div className="min-w-0 space-y-1">
                          <p
                            className={`text-sm leading-snug ${
                              task.completed
                                ? 'line-through text-[var(--ink-3)]'
                                : 'text-[var(--ink)] font-medium'
                            }`}
                          >
                            {task.title}
                          </p>
                          <div className="text-xs text-[var(--ink-3)] flex flex-wrap items-center gap-x-2">
                            {disc && <span>{disc.code}</span>}
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-mono-num ${
                                isOverdue ? 'text-[var(--err)] font-medium' : ''
                              }`}
                            >
                              {formatShortDatePt(task.dueDate)} ({formatRelativeDaysPt(task.dueDate)})
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num">{task.estimatedMinutes} min</span>
                            <span aria-hidden="true">·</span>
                            <button
                              type="button"
                              onClick={() => store.toggleTaskCognitiveLoad(task.id)}
                              title="Alternar exigência cognitiva (Nobre / Leve)"
                              className={`hover:text-[var(--ink)] transition-colors ${
                                (task.cognitiveLoad ?? 'nobre') === 'nobre' && !task.completed
                                  ? 'text-[var(--ink-2)] font-medium'
                                  : ''
                              }`}
                            >
                              {(task.cognitiveLoad ?? 'nobre') === 'nobre' ? 'Nobre' : 'Leve'}
                            </button>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!task.completed && (
                          <button
                            type="button"
                            onClick={() => store.toggleTaskInToday(task.id)}
                            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                              task.inToday
                                ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                                : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                            }`}
                          >
                            {task.inToday ? 'Em Hoje' : 'Trazer p/ Hoje'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => store.deleteTask(task.id)}
                          aria-label="Eliminar tarefa"
                          className="p-1.5 rounded-md text-[var(--ink-3)] hover:text-[var(--err)] transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Right: Upcoming Assessment Deadlines from Material (5 cols) */}
          <section aria-label="Prazos de avaliações" className="lg:col-span-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[var(--ink)]">
                Avaliações e prazos
              </h2>
              <button
                type="button"
                onClick={() => store.setActiveSection('material')}
                className="text-xs text-[var(--ink-2)] hover:text-[var(--ink)] inline-flex items-center gap-1"
              >
                Gerir em Material
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {upcomingAssessments.length === 0 ? (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--ink-2)]">
                Sem avaliações futuras registadas. Adicione avaliações no Material para vê-las aqui automaticamente.
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                {upcomingAssessments.map((ass) => {
                  const disc = disciplineMap.get(ass.disciplineId);
                  const days = diffDaysFromToday(ass.date);
                  const urgent = ass.status === 'Agendada' && days >= 0 && days <= 7;
                  const priorityTopics =
                    ass.status === 'Agendada'
                      ? computePreExamTopicPriorities(
                          disc,
                          store.academic.assessments,
                          store.reviewItems
                        )
                      : [];

                  return (
                    <div key={ass.id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--ink)]">
                            {ass.title}
                          </div>
                          <div className="text-xs text-[var(--ink-2)] mt-0.5">
                            {disc?.name ?? 'Disciplina'} · {ass.type} ·{' '}
                            <span className="font-mono-num">{ass.weight}%</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono-num text-xs font-medium text-[var(--ink)]">
                            {formatShortDatePt(ass.date)}
                          </div>
                          <div
                            className={`text-xs mt-0.5 ${
                              urgent ? 'text-[var(--warn)] font-medium' : 'text-[var(--ink-3)]'
                            }`}
                          >
                            {formatRelativeDaysPt(ass.date)}
                          </div>
                        </div>
                      </div>

                      {priorityTopics.length > 0 && (
                        <div className="pt-2 border-t border-[var(--border)] space-y-1.5">
                          <div className="text-[11px] text-[var(--ink-3)]">Prioridade pré-prova</div>
                          {priorityTopics.map((pt) => (
                            <div
                              key={pt.topic}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 truncate">
                                <span className="text-[var(--ink)]">{pt.topic}</span>
                                <span className="text-[var(--ink-3)] tabular-nums">
                                  {' '}
                                  · {pt.reason}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  pt.firstReviewKey
                                    ? store.navigateToReview(pt.firstReviewKey)
                                    : store.focusDisciplineNow(ass.disciplineId)
                                }
                                className="text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                              >
                                {pt.firstReviewKey ? 'Rever' : 'Focar'}
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="flex items-center gap-4 pt-1 text-xs">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenNewTaskModal({
                              dueDate: days > 1 ? todayIso : ass.date,
                              disciplineId: ass.disciplineId,
                              assessmentId: ass.id,
                              title: `Preparar ${ass.title} (${disc?.code ?? ''})`,
                            })
                          }
                          className="font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Agendar estudo
                        </button>
                        <button
                          type="button"
                          onClick={() => store.navigateToCorrection(ass.id)}
                          className="text-[var(--ink-2)] hover:text-[var(--ink)] inline-flex items-center gap-1"
                        >
                          {ass.status === 'Corrigida' ? 'Ver correção' : 'Abrir correção'}
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Monthly Calendar View */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <h2 className="text-sm font-semibold text-[var(--ink)]">{monthLabel}</h2>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setMonthCursor(
                      new Date(monthCursor.getFullYear(), monthCursor.getMonth() - 1, 1)
                    )
                  }
                  aria-label="Mês anterior"
                  className="p-1.5 rounded-md text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setMonthCursor(new Date(now.getFullYear(), now.getMonth(), 1));
                    setSelectedDayIso(todayIso);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] rounded-md hover:bg-[var(--surface-subtle)]"
                >
                  Hoje
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setMonthCursor(
                      new Date(monthCursor.getFullYear(), monthCursor.getMonth() + 1, 1)
                    )
                  }
                  aria-label="Mês seguinte"
                  className="p-1.5 rounded-md text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-[var(--border)] text-center">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-2 text-xs font-medium text-[var(--ink-3)]">
                  {w}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-[var(--border)]">
              {calendarCells.map((cell) => {
                const data = itemsByDate.get(cell.iso);
                const isToday = cell.iso === todayIso;
                const isSelected = cell.iso === selectedDayIso;
                const assCount = data?.assessments.length ?? 0;
                const taskCount = data?.tasks.filter((t) => !t.completed).length ?? 0;

                return (
                  <button
                    key={cell.iso}
                    type="button"
                    onClick={() => setSelectedDayIso(cell.iso)}
                    className={`min-h-[82px] p-2 text-left flex flex-col justify-between transition-colors ${
                      isSelected
                        ? 'bg-[var(--accent-soft)]'
                        : cell.inMonth
                        ? 'bg-[var(--surface)] hover:bg-[var(--surface-subtle)]/50'
                        : 'bg-[var(--bg)]/60 text-[var(--ink-3)]'
                    }`}
                  >
                    <span
                      className={`font-mono-num text-xs ${
                        isToday
                          ? 'font-semibold text-[var(--accent)]'
                          : cell.inMonth
                          ? 'text-[var(--ink)]'
                          : 'text-[var(--ink-3)]'
                      }`}
                    >
                      {cell.day}
                    </span>

                    <div className="space-y-1">
                      {assCount > 0 && (
                        <div className="text-[11px] font-medium text-[var(--warn)] truncate">
                          {data!.assessments[0].title}
                        </div>
                      )}
                      {taskCount > 0 && (
                        <div className="text-[11px] font-mono-num text-[var(--ink-2)]">
                          {taskCount} {taskCount === 1 ? 'tarefa' : 'tarefas'}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Day detail side panel */}
          <aside className="lg:col-span-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-xs text-[var(--ink-3)]">Dia selecionado</div>
                <h3 className="text-base font-semibold text-[var(--ink)] mt-0.5">
                  {formatShortDatePt(selectedDayIso)} · {formatRelativeDaysPt(selectedDayIso)}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onOpenNewTaskModal({ dueDate: selectedDayIso })}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Tarefa
              </button>
            </div>

            {selectedDayData.assessments.length === 0 && selectedDayData.tasks.length === 0 ? (
              <p className="text-sm text-[var(--ink-2)]">
                Dia livre de avaliações e tarefas agendadas.
              </p>
            ) : (
              <div className="space-y-4">
                {selectedDayData.assessments.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[var(--ink-3)]">Avaliações</div>
                    {selectedDayData.assessments.map((a) => (
                      <div
                        key={a.id}
                        className="p-3 rounded-lg border border-[var(--border)] bg-[var(--bg)] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-medium text-[var(--ink)] truncate">
                            {a.title}
                          </div>
                          <div className="text-xs text-[var(--ink-2)]">
                            {disciplineMap.get(a.disciplineId)?.name} · {a.weight}%
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => store.navigateToCorrection(a.id)}
                          className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                        >
                          Corrigir
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {selectedDayData.tasks.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-[var(--ink-3)]">Tarefas</div>
                    {selectedDayData.tasks.map((t) => (
                      <div
                        key={t.id}
                        className="py-2 border-b border-[var(--border)] last:border-b-0 flex items-start justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => store.toggleTaskComplete(t.id)}
                          className={`text-left text-sm ${
                            t.completed
                              ? 'line-through text-[var(--ink-3)]'
                              : 'text-[var(--ink)]'
                          }`}
                        >
                          {t.title}
                        </button>
                        <span className="font-mono-num text-xs text-[var(--ink-3)] shrink-0">
                          {t.estimatedMinutes}m
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
