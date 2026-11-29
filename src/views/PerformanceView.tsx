import React, { useMemo, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import {
  addDaysIso,
  computeAssessmentScore,
  computeDisciplineAverage,
  computeOverallAverage,
  computePeakFocusWindow,
  formatDurationPt,
  formatDurationSecondsPt,
  formatGradePt,
  formatShortDatePt,
  getSessionSeconds,
  getTodayIso,
  toIsoDate,
} from '../store/helpers';

interface PerformanceViewProps {
  store: CadernoStore;
}

export function PerformanceView({ store }: PerformanceViewProps) {
  const [disciplineFilter, setDisciplineFilter] = useState<string>('all');
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  const disciplineMap = useMemo(
    () => new Map(store.academic.disciplines.map((d) => [d.id, d])),
    [store.academic.disciplines]
  );

  const gradedAssessments = useMemo(() => {
    return store.academic.assessments
      .filter((a) => {
        if (a.status !== 'Corrigida') return false;
        if (disciplineFilter !== 'all' && a.disciplineId !== disciplineFilter) return false;
        return computeAssessmentScore(a).grade !== null;
      })
      .map((a) => ({
        assessment: a,
        discipline: disciplineMap.get(a.disciplineId),
        grade: computeAssessmentScore(a).grade as number,
      }))
      .sort((a, b) => a.assessment.date.localeCompare(b.assessment.date));
  }, [store.academic.assessments, disciplineFilter, disciplineMap]);

  const currentAverage = useMemo(() => {
    if (disciplineFilter === 'all') {
      return computeOverallAverage(store.academic.disciplines, store.academic.assessments);
    }
    return computeDisciplineAverage(disciplineFilter, store.academic.assessments);
  }, [disciplineFilter, store.academic.disciplines, store.academic.assessments]);

  const filteredSessions = useMemo(() => {
    const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
    return store.academic.sessions.filter((s) => {
      if (new Date(s.startedAt).getTime() < cutoff) return false;
      if (disciplineFilter !== 'all' && s.disciplineId !== disciplineFilter) return false;
      return true;
    });
  }, [store.academic.sessions, disciplineFilter]);

  const totalFocusMinutes = useMemo(
    () => filteredSessions.reduce((acc, s) => acc + s.durationMinutes, 0),
    [filteredSessions]
  );

  const outputPct14d = useMemo(() => {
    let totalSecs = 0;
    let outputSecs = 0;
    for (const s of filteredSessions) {
      const secs = getSessionSeconds(s);
      totalSecs += secs;
      if ((s.studyMode ?? 'output') === 'output') {
        outputSecs += secs;
      }
    }
    if (totalSecs <= 0) return null;
    return Math.round((outputSecs / totalSecs) * 100);
  }, [filteredSessions]);

  const peakWindow = useMemo(() => {
    const scope =
      disciplineFilter === 'all'
        ? store.academic.sessions
        : store.academic.sessions.filter((s) => s.disciplineId === disciplineFilter);
    return computePeakFocusWindow(scope);
  }, [store.academic.sessions, disciplineFilter]);

  const filteredReviews = useMemo(() => {
    return store.reviewItems.filter(
      (r) => disciplineFilter === 'all' || r.disciplineId === disciplineFilter
    );
  }, [store.reviewItems, disciplineFilter]);

  const consolidatedCount = filteredReviews.filter(
    (r) => r.reviewStatus === 'Consolidado'
  ).length;
  const consolidationPct =
    filteredReviews.length > 0
      ? Math.round((consolidatedCount / filteredReviews.length) * 100)
      : 0;

  // Focus minutes & Output/Input split per discipline
  const focusByDiscipline = useMemo(() => {
    const totals = new Map<string, { outputSecs: number; inputSecs: number }>();
    for (const d of store.academic.disciplines) {
      totals.set(d.id, { outputSecs: 0, inputSecs: 0 });
    }
    for (const s of store.academic.sessions) {
      const entry = totals.get(s.disciplineId) ?? { outputSecs: 0, inputSecs: 0 };
      const secs = getSessionSeconds(s);
      if ((s.studyMode ?? 'output') === 'input') {
        entry.inputSecs += secs;
      } else {
        entry.outputSecs += secs;
      }
      totals.set(s.disciplineId, entry);
    }
    const rows = store.academic.disciplines
      .map((d) => {
        const split = totals.get(d.id) ?? { outputSecs: 0, inputSecs: 0 };
        const totalSecs = split.outputSecs + split.inputSecs;
        const outputPct =
          totalSecs > 0 ? Math.round((split.outputSecs / totalSecs) * 100) : null;
        const inputPct = outputPct !== null ? 100 - outputPct : null;
        return {
          discipline: d,
          minutes: totalSecs / 60,
          outputMinutes: split.outputSecs / 60,
          inputMinutes: split.inputSecs / 60,
          outputPct,
          inputPct,
          avg: computeDisciplineAverage(d.id, store.academic.assessments),
        };
      })
      .sort((a, b) => b.minutes - a.minutes);
    const maxMinutes = Math.max(1, ...rows.map((r) => r.minutes));
    return { rows, maxMinutes };
  }, [store.academic.disciplines, store.academic.sessions, store.academic.assessments]);

  const ratioByDiscipline = useMemo(() => {
    return disciplineFilter === 'all'
      ? focusByDiscipline.rows
      : focusByDiscipline.rows.filter((r) => r.discipline.id === disciplineFilter);
  }, [focusByDiscipline.rows, disciplineFilter]);

  // Error breakdown by category
  const errorsByCategory = useMemo(() => {
    const map = new Map<string, { open: number; consolidated: number }>();
    for (const r of filteredReviews) {
      const entry = map.get(r.errorCategory) ?? { open: 0, consolidated: 0 };
      if (r.reviewStatus === 'Consolidado') entry.consolidated += 1;
      else entry.open += 1;
      map.set(r.errorCategory, entry);
    }
    return Array.from(map.entries())
      .map(([category, counts]) => ({
        category,
        ...counts,
        total: counts.open + counts.consolidated,
      }))
      .sort((a, b) => b.open - a.open || b.total - a.total);
  }, [filteredReviews]);

  // 28-day consistency heatmap + real daily streak
  const consistency28 = useMemo(() => {
    const todayIso = getTodayIso();
    const byDate = new Map<string, number>();
    for (const s of store.academic.sessions) {
      if (disciplineFilter !== 'all' && s.disciplineId !== disciplineFilter) continue;
      const iso = toIsoDate(new Date(s.startedAt));
      byDate.set(iso, (byDate.get(iso) ?? 0) + getSessionSeconds(s));
    }

    const days = Array.from({ length: 28 }, (_, idx) => {
      const iso = addDaysIso(todayIso, idx - 27);
      const seconds = byDate.get(iso) ?? 0;
      return { iso, seconds };
    });

    const maxSeconds = Math.max(1, ...days.map((d) => d.seconds));
    const activeDays = days.filter((d) => d.seconds > 0).length;

    // Current consecutive active-day streak (counting back from today, or yesterday if today not started yet)
    let streak = 0;
    const todayHasFocus = (byDate.get(todayIso) ?? 0) > 0;
    let cursor = todayHasFocus ? todayIso : addDaysIso(todayIso, -1);
    while ((byDate.get(cursor) ?? 0) > 0 && streak < 365) {
      streak += 1;
      cursor = addDaysIso(cursor, -1);
    }

    return { days, maxSeconds, activeDays, streak };
  }, [store.academic.sessions, disciplineFilter]);

  // Topic difficulty map (from assessment questions accuracy + active review errors)
  const topicDifficulties = useMemo(() => {
    interface TopicAcc {
      key: string;
      disciplineId: string;
      disciplineCode: string;
      topic: string;
      earned: number;
      max: number;
      openErrors: number;
      firstReviewKey?: string;
    }

    const map = new Map<string, TopicAcc>();
    const ensure = (disciplineId: string, rawTopic: string): TopicAcc | null => {
      const topic = rawTopic.trim();
      if (!topic) return null;
      const k = `${disciplineId}::${topic.toLowerCase()}`;
      let entry = map.get(k);
      if (!entry) {
        entry = {
          key: k,
          disciplineId,
          disciplineCode: disciplineMap.get(disciplineId)?.code ?? '—',
          topic,
          earned: 0,
          max: 0,
          openErrors: 0,
        };
        map.set(k, entry);
      }
      return entry;
    };

    for (const a of store.academic.assessments) {
      if (a.status !== 'Corrigida') continue;
      if (disciplineFilter !== 'all' && a.disciplineId !== disciplineFilter) continue;
      for (const q of a.questions) {
        const entry = ensure(a.disciplineId, q.topic);
        if (!entry) continue;
        entry.earned += Math.max(0, q.earnedPoints);
        entry.max += Math.max(0, q.maxPoints);
      }
    }

    for (const r of filteredReviews) {
      if (r.reviewStatus === 'Consolidado') continue;
      const entry = ensure(r.disciplineId, r.topic);
      if (!entry) continue;
      entry.openErrors += 1;
      if (!entry.firstReviewKey) entry.firstReviewKey = r.key;
    }

    return Array.from(map.values())
      .map((entry) => ({
        ...entry,
        accuracyPct: entry.max > 0 ? Math.round((entry.earned / entry.max) * 100) : null,
      }))
      .filter((row) => row.openErrors > 0 || (row.accuracyPct !== null && row.accuracyPct < 90))
      .sort((a, b) => {
        if (b.openErrors !== a.openErrors) return b.openErrors - a.openErrors;
        return (a.accuracyPct ?? 100) - (b.accuracyPct ?? 100);
      })
      .slice(0, 6);
  }, [store.academic.assessments, filteredReviews, disciplineFilter, disciplineMap]);

  // SVG Line chart geometry
  const chartW = 680;
  const chartH = 220;
  const padL = 38;
  const padR = 24;
  const padT = 20;
  const padB = 34;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const yForGrade = (val: number) => {
    const clamped = Math.max(0, Math.min(20, val));
    return padT + plotH - (clamped / 20) * plotH;
  };

  const xForIdx = (idx: number, total: number) => {
    if (total <= 1) return padL + plotW / 2;
    return padL + (idx / (total - 1)) * plotW;
  };

  const targetAvg = store.academic.dream.targetAverage;

  return (
    <div className="max-w-5xl mx-auto space-y-10">
      {/* Header & filter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">
          Desempenho
        </h1>

        <select
          aria-label="Filtrar desempenho por disciplina"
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
      </div>

      {/* 3 Clean Unboxed KPI Figures */}
      <section
        aria-label="Indicadores principais"
        className="grid grid-cols-1 sm:grid-cols-3 gap-6 pb-8 border-b border-[var(--border)]"
      >
        <div className="space-y-1">
          <div className="text-xs text-[var(--ink-3)]">Média ponderada</div>
          <div className="font-mono-num text-3xl font-semibold text-[var(--ink)]">
            {currentAverage !== null ? `${formatGradePt(currentAverage)} / 20` : '—'}
          </div>
          <div className="text-xs text-[var(--ink-2)]">
            Meta em Sonho: <span className="font-mono-num">{formatGradePt(targetAvg)} / 20</span>
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-[var(--ink-3)]">Foco nos últimos 14 dias</div>
          <div className="font-mono-num text-3xl font-semibold text-[var(--ink)]">
            {formatDurationPt(totalFocusMinutes)}
          </div>
          <div className="text-xs text-[var(--ink-2)] font-mono-num">
            {filteredSessions.length}{' '}
            {filteredSessions.length === 1 ? 'sessão' : 'sessões'}
            {outputPct14d !== null && (
              <span>
                {' '}
                ·{' '}
                <span className={outputPct14d >= 70 ? 'text-[var(--ok)]' : 'text-[var(--warn)]'}>
                  {outputPct14d}% output
                </span>
              </span>
            )}
            {filteredSessions.some((s) => s.interrupted) && (
              <span>
                {' '}
                · {filteredSessions.filter((s) => s.interrupted).length}{' '}
                {filteredSessions.filter((s) => s.interrupted).length === 1
                  ? 'interrompida'
                  : 'interrompidas'}
              </span>
            )}
          </div>
        </div>

        <div className="space-y-1">
          <div className="text-xs text-[var(--ink-3)]">Consolidação de erros</div>
          <div className="font-mono-num text-3xl font-semibold text-[var(--ink)]">
            {filteredReviews.length > 0 ? `${consolidationPct}%` : '—'}
          </div>
          <div className="text-xs text-[var(--ink-2)] font-mono-num">
            {consolidatedCount} de {filteredReviews.length} consolidados
          </div>
        </div>
      </section>

      {/* 28-Day Focus Consistency Strip */}
      <section
        aria-label="Constância dos últimos 28 dias"
        className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-3.5"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Constância · 28 dias</h2>
          <div className="text-xs tabular-nums text-[var(--ink-3)] flex flex-wrap items-center gap-x-3 gap-y-1">
            <span>
              Sequência:{' '}
              <span className="text-[var(--ink)] font-medium">
                {consistency28.streak} {consistency28.streak === 1 ? 'dia' : 'dias'}
              </span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <span className="text-[var(--ink)] font-medium">{consistency28.activeDays}</span>/28 dias
            </span>
            {peakWindow && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Pico:{' '}
                  <span className="text-[var(--ink)] font-medium">{peakWindow.label}</span> (
                  {peakWindow.avgMinutes}m)
                </span>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-14 sm:grid-cols-28 gap-1.5">
          {consistency28.days.map((day) => {
            const ratio = day.seconds / consistency28.maxSeconds;
            const opacity =
              day.seconds <= 0
                ? 0
                : ratio < 0.35
                ? 0.3
                : ratio < 0.7
                ? 0.62
                : 1;
            const label = `${formatShortDatePt(day.iso)} · ${
              day.seconds > 0 ? formatDurationSecondsPt(day.seconds) : 'sem registo'
            }`;
            return (
              <div
                key={day.iso}
                title={label}
                aria-label={label}
                className="h-5 rounded-[4px] bg-[var(--surface-subtle)] overflow-hidden"
              >
                {opacity > 0 && (
                  <div
                    className="w-full h-full bg-[var(--accent)]"
                    style={{ opacity }}
                  />
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Mini Bar Chart: Output vs Input Ratio per Discipline (70/30 Target) */}
      {ratioByDiscipline.length > 0 && (
        <section
          aria-label="Proporção Output e Input por disciplina"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--ink)]">
              Output / Input por disciplina
            </h2>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-[var(--ink-3)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-[2px] bg-[var(--accent)]" aria-hidden="true" />
                Output
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-[2px] bg-[var(--border-strong)]"
                  aria-hidden="true"
                />
                Input
              </span>
              <span aria-hidden="true">·</span>
              <span>Meta 70/30</span>
            </div>
          </div>

          <div className="space-y-3">
            {ratioByDiscipline.map((row) => {
              const outputPct = row.outputPct;
              const inputPct = row.inputPct;
              const meetsTarget = outputPct !== null && outputPct >= 70;
              const tooltip =
                outputPct !== null && inputPct !== null
                  ? `${row.discipline.name} · Output ${formatDurationPt(row.outputMinutes)} (${outputPct}%) · Input ${formatDurationPt(row.inputMinutes)} (${inputPct}%)`
                  : `${row.discipline.name} · Sem sessões registadas`;

              return (
                <div
                  key={row.discipline.id}
                  title={tooltip}
                  className="grid grid-cols-12 items-center gap-3"
                >
                  <div className="col-span-3 sm:col-span-2 min-w-0">
                    <div className="text-xs font-medium text-[var(--ink)] truncate">
                      {row.discipline.code}
                    </div>
                  </div>

                  <div className="col-span-6 sm:col-span-7 relative py-1">
                    <div className="h-2 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden flex">
                      {outputPct !== null && outputPct > 0 && (
                        <div
                          className="h-full bg-[var(--accent)] transition-all duration-200"
                          style={{ width: `${outputPct}%` }}
                        />
                      )}
                      {inputPct !== null && inputPct > 0 && (
                        <div
                          className="h-full bg-[var(--border-strong)] transition-all duration-200"
                          style={{ width: `${inputPct}%` }}
                        />
                      )}
                    </div>
                    {/* 70% Output / 30% Input reference marker */}
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-0 bottom-0 left-[70%] w-[1.5px] bg-[var(--ink-2)]/55"
                    />
                  </div>

                  <div className="col-span-3 text-right font-mono-num text-xs whitespace-nowrap">
                    {outputPct !== null && inputPct !== null ? (
                      <>
                        <span
                          className={
                            meetsTarget
                              ? 'text-[var(--ok)] font-medium'
                              : 'text-[var(--warn)] font-medium'
                          }
                        >
                          {outputPct}%
                        </span>
                        <span className="text-[var(--ink-3)]"> / {inputPct}%</span>
                      </>
                    ) : (
                      <span className="text-[var(--ink-3)]">—</span>
                    )}
                  </div>
                </div>
              );
            })}

            {/* Minimal 70% scale alignment cue */}
            <div className="grid grid-cols-12 gap-3 pt-0.5">
              <div className="col-span-3 sm:col-span-2" />
              <div className="col-span-6 sm:col-span-7 relative h-3">
                <span className="absolute left-[70%] -translate-x-1/2 font-mono-num text-[10px] text-[var(--ink-3)]">
                  70%
                </span>
              </div>
              <div className="col-span-3" />
            </div>
          </div>
        </section>
      )}

      {/* Chart 1: Grade trajectory vs Dream target */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold text-[var(--ink)]">
            Evolução das notas
          </h2>
          {hoveredIndex !== null && gradedAssessments[hoveredIndex] && (
            <div className="text-xs font-mono-num text-[var(--ink)]">
              {gradedAssessments[hoveredIndex].discipline?.code} ·{' '}
              {gradedAssessments[hoveredIndex].assessment.title}:{' '}
              <strong>{formatGradePt(gradedAssessments[hoveredIndex].grade)} / 20</strong>
            </div>
          )}
        </div>

        {gradedAssessments.length === 0 ? (
          <div className="py-10 text-center text-sm text-[var(--ink-2)]">
            Corrija pelo menos uma avaliação na Correção para acompanhar a curva de notas.
          </div>
        ) : (
          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="w-full h-auto min-w-[440px]"
              role="img"
              aria-label="Gráfico de evolução das notas nas avaliações corrigidas"
            >
              {/* Horizontal reference ticks */}
              {[0, 5, 10, 15, 20].map((tick) => {
                const y = yForGrade(tick);
                return (
                  <g key={tick}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      stroke="var(--border)"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 10}
                      y={y + 4}
                      textAnchor="end"
                      fill="var(--ink-3)"
                      fontSize="11"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {tick}
                    </text>
                  </g>
                );
              })}

              {/* Dream target line */}
              <line
                x1={padL}
                x2={chartW - padR}
                y1={yForGrade(targetAvg)}
                y2={yForGrade(targetAvg)}
                stroke="var(--ok)"
                strokeWidth="1.25"
                strokeDasharray="4 4"
              />
              <text
                x={chartW - padR}
                y={yForGrade(targetAvg) - 6}
                textAnchor="end"
                fill="var(--ok)"
                fontSize="10"
                fontFamily="IBM Plex Mono, monospace"
              >
                Meta {formatGradePt(targetAvg)}
              </text>

              {/* Connecting line */}
              {gradedAssessments.length > 1 && (
                <polyline
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={gradedAssessments
                    .map(
                      (item, idx) =>
                        `${xForIdx(idx, gradedAssessments.length)},${yForGrade(item.grade)}`
                    )
                    .join(' ')}
                />
              )}

              {/* Data points */}
              {gradedAssessments.map((item, idx) => {
                const cx = xForIdx(idx, gradedAssessments.length);
                const cy = yForGrade(item.grade);
                const isHovered = hoveredIndex === idx;
                return (
                  <g
                    key={item.assessment.id}
                    onMouseEnter={() => setHoveredIndex(idx)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={isHovered ? 6 : 4.5}
                      fill="var(--surface)"
                      stroke="var(--accent)"
                      strokeWidth="2"
                    />
                    <text
                      x={cx}
                      y={cy - 11}
                      textAnchor="middle"
                      fill="var(--ink)"
                      fontSize="11"
                      fontWeight="500"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {formatGradePt(item.grade)}
                    </text>
                    <text
                      x={cx}
                      y={chartH - 10}
                      textAnchor="middle"
                      fill="var(--ink-3)"
                      fontSize="10"
                      fontFamily="IBM Plex Mono, monospace"
                    >
                      {item.discipline?.code ?? ''} · {formatShortDatePt(item.assessment.date)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      {/* Bottom 2-column grid: Focus by Discipline + Error Taxonomy */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Focus distribution by discipline */}
        <section className="lg:col-span-7 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5">
          <h2 className="text-base font-semibold text-[var(--ink)]">
            Foco e média por disciplina
          </h2>

          {focusByDiscipline.rows.length === 0 ? (
            <p className="text-sm text-[var(--ink-2)]">Sem disciplinas registadas.</p>
          ) : (
            <div className="space-y-4">
              {focusByDiscipline.rows.map(({ discipline, minutes, avg }) => {
                const widthPct = Math.round((minutes / focusByDiscipline.maxMinutes) * 100);
                return (
                  <div key={discipline.id} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="font-medium text-[var(--ink)] truncate">
                        {discipline.name}
                      </span>
                      <span className="font-mono-num text-xs text-[var(--ink-2)] whitespace-nowrap shrink-0">
                        {formatDurationPt(minutes)} · {avg !== null ? formatGradePt(avg) : '—'}
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--accent)]"
                        style={{ width: `${Math.max(minutes > 0 ? 4 : 0, widthPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Error breakdown by category */}
        <section className="lg:col-span-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-[var(--ink)]">
              Padrão de erros
            </h2>
            <button
              type="button"
              onClick={() => store.setActiveSection('revisao')}
              className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              Revisão
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {errorsByCategory.length === 0 ? (
            <p className="text-sm text-[var(--ink-2)]">Sem erros registados.</p>
          ) : (
            <div className="divide-y divide-[var(--border)]">
              {errorsByCategory.map((row) => (
                <div
                  key={row.category}
                  className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-sm"
                >
                  <span className="text-[var(--ink)]">{row.category}</span>
                  <div className="font-mono-num text-xs flex items-center gap-2.5 shrink-0">
                    {row.open > 0 && (
                      <span className="text-[var(--err)]">{row.open} ativos</span>
                    )}
                    <span className="text-[var(--ok)]">
                      {row.consolidated} consolidados
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Topic Difficulty Ranking */}
      {topicDifficulties.length > 0 && (
        <section
          aria-label="Mapa de dificuldades por tópico"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4"
        >
          <h2 className="text-base font-semibold text-[var(--ink)]">
            Tópicos com maior dificuldade
          </h2>

          <div className="divide-y divide-[var(--border)]">
            {topicDifficulties.map((row) => (
              <div
                key={row.key}
                className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-4"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[var(--ink)] truncate">
                    {row.topic}
                  </div>
                  <div className="text-xs tabular-nums text-[var(--ink-3)] mt-0.5 flex flex-wrap items-center gap-x-2">
                    <span>{row.disciplineCode}</span>
                    {row.accuracyPct !== null && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            row.accuracyPct < 60 ? 'text-[var(--err)]' : 'text-[var(--ink-2)]'
                          }
                        >
                          {row.accuracyPct}% acerto
                        </span>
                      </>
                    )}
                    {row.openErrors > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[var(--warn)]">
                          {row.openErrors} {row.openErrors === 1 ? 'erro ativo' : 'erros ativos'}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    row.firstReviewKey
                      ? store.navigateToReview(row.firstReviewKey)
                      : store.focusDisciplineNow(row.disciplineId)
                  }
                  className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  {row.firstReviewKey ? 'Rever' : 'Focar'}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
