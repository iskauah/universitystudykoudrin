import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CalendarPlus,
  Eye,
  EyeOff,
  RotateCcw,
  Shuffle,
} from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import {
  addDaysIso,
  computeSrsSchedule,
  formatRelativeDaysPt,
  formatShortDatePt,
  getTodayIso,
  interleaveReviewItems,
} from '../store/helpers';
import { ErrorCategory, ReviewStatus, SrsGrade } from '../store/types';
import { Modal } from '../components/Modal';

interface ReviewViewProps {
  store: CadernoStore;
  openNewError: boolean;
  onCloseNewError: () => void;
}

type StatusFilter = 'hoje' | 'ativos' | ReviewStatus | 'todos';

const SRS_OPTIONS: Array<{ grade: SrsGrade; keyNum: string; label: string; toneClass: string }> = [
  { grade: 'again', keyNum: '1', label: 'Errei', toneClass: 'hover:border-[var(--err)] hover:text-[var(--err)]' },
  { grade: 'hard', keyNum: '2', label: 'Difícil', toneClass: 'hover:border-[var(--warn)] hover:text-[var(--warn)]' },
  { grade: 'good', keyNum: '3', label: 'Bom', toneClass: 'hover:border-[var(--accent)] hover:text-[var(--accent)]' },
  { grade: 'easy', keyNum: '4', label: 'Fácil', toneClass: 'hover:border-[var(--ok)] hover:text-[var(--ok)]' },
];

const ERROR_CATEGORIES: ErrorCategory[] = [
  'Conceito',
  'Cálculo',
  'Interpretação',
  'Gestão de tempo',
  'Omissão',
];

export function ReviewView({
  store,
  openNewError,
  onCloseNewError,
}: ReviewViewProps) {
  const todayIso = getTodayIso();
  const hasDueToday = useMemo(
    () =>
      store.reviewItems.some(
        (item) =>
          item.reviewStatus !== 'Consolidado' &&
          (!item.nextReviewDate || item.nextReviewDate <= todayIso)
      ),
    [store.reviewItems, todayIso]
  );

  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() =>
    hasDueToday ? 'hoje' : 'ativos'
  );
  const [disciplineFilter, setDisciplineFilter] = useState<string>('all');
  const [interleaved, setInterleaved] = useState(false);
  const [hideSolution, setHideSolution] = useState(true);
  const [feynmanDraft, setFeynmanDraft] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  // Schedule back into Plano inline disclosure
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleDate, setScheduleDate] = useState(getTodayIso());
  const [scheduleInToday, setScheduleInToday] = useState(true);
  const [scheduleMinutes, setScheduleMinutes] = useState(30);

  // Standalone error modal state
  const [errDiscId, setErrDiscId] = useState(store.academic.disciplines[0]?.id ?? '');
  const [errSource, setErrSource] = useState('');
  const [errTopic, setErrTopic] = useState('');
  const [errCategory, setErrCategory] = useState<ErrorCategory>('Conceito');
  const [errNote, setErrNote] = useState('');
  const [errApproach, setErrApproach] = useState('');

  useEffect(() => {
    if (!openNewError) return;
    if (!errDiscId || !store.academic.disciplines.some((d) => d.id === errDiscId)) {
      setErrDiscId(store.academic.disciplines[0]?.id ?? '');
    }
  }, [openNewError, errDiscId, store.academic.disciplines]);

  const filteredItems = useMemo(() => {
    const base = store.reviewItems.filter((item) => {
      if (disciplineFilter !== 'all' && item.disciplineId !== disciplineFilter) return false;
      if (statusFilter === 'hoje') {
        return (
          item.reviewStatus !== 'Consolidado' &&
          (!item.nextReviewDate || item.nextReviewDate <= todayIso)
        );
      }
      if (statusFilter === 'ativos') return item.reviewStatus !== 'Consolidado';
      if (statusFilter === 'todos') return true;
      return item.reviewStatus === statusFilter;
    });
    return interleaved ? interleaveReviewItems(base) : base;
  }, [store.reviewItems, statusFilter, disciplineFilter, todayIso, interleaved]);

  const selectedItem = useMemo(() => {
    if (store.selectedReviewKey) {
      const exact = filteredItems.find((i) => i.key === store.selectedReviewKey);
      if (exact) return exact;
      const inAll = store.reviewItems.find((i) => i.key === store.selectedReviewKey);
      if (inAll && statusFilter === 'todos') return inAll;
    }
    return filteredItems[0] ?? null;
  }, [filteredItems, store.selectedReviewKey, store.reviewItems, statusFilter]);

  // Always reset to hidden active-recall mode when switching cards
  useEffect(() => {
    setHideSolution(true);
    setFeynmanDraft('');
  }, [selectedItem?.key]);

  const showTempFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  }, []);

  const handleGrade = useCallback(
    (grade: SrsGrade) => {
      if (!selectedItem) return;
      const currentIdx = filteredItems.findIndex((i) => i.key === selectedItem.key);
      const nextCandidate =
        filteredItems[currentIdx + 1] ?? filteredItems[currentIdx - 1] ?? null;

      const schedule = store.gradeReviewItem(selectedItem, grade);
      if (nextCandidate && nextCandidate.key !== selectedItem.key) {
        store.setSelectedReviewKey(nextCandidate.key);
      }
      setHideSolution(true);
      setFeynmanDraft('');
      showTempFeedback(`Próxima revisão em ${schedule.nextIntervalDays}d.`);
    },
    [selectedItem, filteredItems, store, showTempFeedback]
  );

  // Keyboard shortcuts: Space reveals solution; 1-4 grades mastery when revealed
  useEffect(() => {
    if (!selectedItem || openNewError) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space' && hideSolution) {
        e.preventDefault();
        setHideSolution(false);
        return;
      }
      if (!hideSolution) {
        if (e.key === '1') {
          e.preventDefault();
          handleGrade('again');
        } else if (e.key === '2') {
          e.preventDefault();
          handleGrade('hard');
        } else if (e.key === '3') {
          e.preventDefault();
          handleGrade('good');
        } else if (e.key === '4') {
          e.preventDefault();
          handleGrade('easy');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedItem, openNewError, hideSolution, handleGrade]);

  const handleReopenError = () => {
    if (!selectedItem) return;
    store.updateReviewItem(selectedItem, {
      reviewStatus: 'Por rever',
      nextReviewDays: 0,
    });
    showTempFeedback('Erro devolvido à fila ativa.');
  };

  const handleScheduleInPlan = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedItem) return;
    store.addTask({
      title: `Rever erro: ${selectedItem.topic} (${selectedItem.sourceTitle})`,
      disciplineId: selectedItem.disciplineId,
      linkedErrorKey: selectedItem.key,
      dueDate: scheduleDate,
      estimatedMinutes: scheduleMinutes,
      inToday: scheduleInToday,
    });
    setScheduleOpen(false);
    showTempFeedback(
      scheduleInToday
        ? 'Revisão agendada no Plano e adicionada a Hoje.'
        : 'Revisão agendada no Plano.'
    );
  };

  const handleCreateStandaloneError = (e: React.FormEvent) => {
    e.preventDefault();
    const discId = errDiscId || store.academic.disciplines[0]?.id;
    if (!discId || !errNote.trim()) return;
    store.addStandaloneError({
      disciplineId: discId,
      sourceLabel: errSource || 'Estudo autónomo',
      topic: errTopic || 'Geral',
      errorCategory: errCategory,
      errorNote: errNote,
      correctApproach: errApproach,
    });
    setErrSource('');
    setErrTopic('');
    setErrNote('');
    setErrApproach('');
    setStatusFilter('ativos');
    onCloseNewError();
  };

  const statusTextColor = (status: ReviewStatus) => {
    if (status === 'Consolidado') return 'text-[var(--ok)]';
    if (status === 'Em consolidação') return 'text-[var(--warn)]';
    return 'text-[var(--err)]';
  };

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      {/* Header & filters */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">Revisão</h1>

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
            {(
              [
                ['hoje', 'Para hoje'],
                ['ativos', 'Ativos'],
                ['Por rever', 'Por rever'],
                ['Consolidado', 'Consolidados'],
                ['todos', 'Todos'],
              ] as Array<[StatusFilter, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === key
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setInterleaved((v) => !v)}
            aria-pressed={interleaved}
            title="Alternar disciplinas e tópicos (prática intercalada)"
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
              interleaved
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
            }`}
          >
            <Shuffle className="w-3.5 h-3.5" />
            Intercalar
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--ink)]"
        >
          {feedback}
        </div>
      )}

      {filteredItems.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-2">
          <p className="text-sm text-[var(--ink-2)]">
            {statusFilter === 'hoje'
              ? 'Todas as revisões agendadas até hoje estão em dia.'
              : statusFilter === 'ativos'
              ? 'Nenhum erro pendente de consolidação neste filtro.'
              : 'Sem erros registados para este filtro.'}
          </p>
          <button
            type="button"
            onClick={() =>
              statusFilter === 'hoje'
                ? setStatusFilter('ativos')
                : statusFilter !== 'todos'
                ? setStatusFilter('todos')
                : store.setActiveSection('correcao')
            }
            className="text-sm font-medium text-[var(--accent)] hover:underline"
          >
            {statusFilter === 'hoje'
              ? 'Ver todos os ativos'
              : statusFilter !== 'todos'
              ? 'Ver todos os registos'
              : 'Ir para Correção'}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Error queue (5 cols) */}
          <aside className="lg:col-span-5 rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {filteredItems.map((item) => {
              const active = selectedItem?.key === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    store.setSelectedReviewKey(item.key);
                    setScheduleOpen(false);
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors space-y-1 ${
                    active ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-subtle)]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[var(--ink)] truncate">
                      {item.topic}
                    </span>
                    <span className={`text-xs font-medium shrink-0 ${statusTextColor(item.reviewStatus)}`}>
                      {item.reviewStatus}
                    </span>
                  </div>
                  <div className="text-xs text-[var(--ink-3)] truncate">
                    {item.disciplineCode} · {item.sourceTitle} · {item.errorCategory}
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Active consolidation workspace (7 cols) */}
          {selectedItem && (
            <section className="lg:col-span-7 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-6">
              <div className="space-y-1.5 pb-4 border-b border-[var(--border)]">
                <div className="flex items-center justify-between gap-3 text-xs text-[var(--ink-3)]">
                  <span>
                    {selectedItem.disciplineName} · {selectedItem.sourceTitle}
                  </span>
                  <span className={`font-medium ${statusTextColor(selectedItem.reviewStatus)}`}>
                    {selectedItem.reviewStatus}
                  </span>
                </div>
                <h2 className="text-xl font-semibold text-[var(--ink)]">
                  {selectedItem.topic}
                </h2>
                <div className="text-xs text-[var(--ink-3)] flex flex-wrap items-center gap-x-2">
                  <span>Tipo: {selectedItem.errorCategory}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">
                    {selectedItem.reviewCount}{' '}
                    {selectedItem.reviewCount === 1 ? 'revisão' : 'revisões'}
                  </span>
                  {selectedItem.nextReviewDate && selectedItem.reviewStatus !== 'Consolidado' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        Próxima: {formatShortDatePt(selectedItem.nextReviewDate)} (
                        {formatRelativeDaysPt(selectedItem.nextReviewDate)})
                      </span>
                    </>
                  )}
                  {selectedItem.lostPoints !== undefined && selectedItem.lostPoints > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">
                        −{selectedItem.lostPoints.toFixed(1).replace('.', ',')} val.
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Error diagnosis */}
              <div className="space-y-2">
                <div className="text-xs font-medium text-[var(--ink-3)]">O que falhou</div>
                <p className="text-sm leading-relaxed text-[var(--ink)]">
                  {selectedItem.errorNote || 'Sem nota registada.'}
                </p>
              </div>

              {/* Active Recall + Feynman Micro-Test + Correct Approach */}
              <div className="space-y-3 pt-2 border-t border-[var(--border)]">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-medium text-[var(--ink-3)]">
                    Resolução correta
                  </div>
                  <button
                    type="button"
                    onClick={() => setHideSolution((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
                  >
                    {hideSolution ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        Revelar
                      </>
                    ) : (
                      <>
                        <EyeOff className="w-3.5 h-3.5" />
                        Ocultar
                      </>
                    )}
                  </button>
                </div>

                {hideSolution ? (
                  <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg)] p-4 space-y-3">
                    <input
                      type="text"
                      value={feynmanDraft}
                      onChange={(e) => setFeynmanDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          setHideSolution(false);
                        }
                      }}
                      placeholder="Explicar com as próprias palavras antes de revelar (opcional)..."
                      className="w-full text-sm px-0 py-1 border-b border-[var(--border)] bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[var(--accent)]"
                    />
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-[var(--ink-3)]">
                        Espaço para revelar
                      </span>
                      <button
                        type="button"
                        onClick={() => setHideSolution(false)}
                        className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap"
                      >
                        Revelar resolução
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {feynmanDraft.trim() && (
                      <div className="text-xs text-[var(--ink-2)] pb-2 border-b border-[var(--border)]">
                        <span className="text-[var(--ink-3)]">A sua explicação: </span>
                        {feynmanDraft}
                      </div>
                    )}
                    <p className="text-sm leading-relaxed text-[var(--ink)]">
                      {selectedItem.correctApproach ||
                        'Ainda sem abordagem correta anotada. Edite na Correção se necessário.'}
                    </p>
                  </div>
                )}
              </div>

              {/* 4-Level SRS Grading (shown once solution is revealed) */}
              {!hideSolution && (
                <div className="pt-4 border-t border-[var(--border)] space-y-2.5">
                  <div className="text-xs text-[var(--ink-3)]">Domínio · teclas 1–4</div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {SRS_OPTIONS.map((opt) => {
                      const preview = computeSrsSchedule(
                        {
                          intervalDays: selectedItem.intervalDays,
                          easeFactor: selectedItem.easeFactor,
                          reviewCount: selectedItem.reviewCount,
                        },
                        opt.grade
                      );
                      return (
                        <button
                          key={opt.grade}
                          type="button"
                          onClick={() => handleGrade(opt.grade)}
                          className={`px-3 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-left transition-colors ${opt.toneClass}`}
                        >
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-xs font-medium text-[var(--ink)]">
                              {opt.label}
                            </span>
                            <span className="font-mono-num text-[11px] text-[var(--ink-3)]">
                              {opt.keyNum}
                            </span>
                          </div>
                          <div className="font-mono-num text-xs text-[var(--ink-3)] mt-0.5">
                            {preview.nextIntervalDays}d
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Secondary Cycle Continuity Actions */}
              <div className="pt-4 border-t border-[var(--border)] flex flex-wrap items-center gap-3">
                {selectedItem.reviewStatus === 'Consolidado' && (
                  <button
                    type="button"
                    onClick={handleReopenError}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reabrir revisão
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setScheduleDate(addDaysIso(getTodayIso(), 0));
                    setScheduleOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                >
                  <CalendarPlus className="w-3.5 h-3.5" />
                  Agendar no Plano
                </button>

                {selectedItem.assessmentId && (
                  <button
                    type="button"
                    onClick={() => store.navigateToCorrection(selectedItem.assessmentId!)}
                    className="ml-auto text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    Ver na Correção
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Progressive Disclosure: Schedule Back into Plano -> Hoje */}
              {scheduleOpen && (
                <form
                  onSubmit={handleScheduleInPlan}
                  className="pt-4 border-t border-[var(--border)] space-y-3"
                >
                  <div className="text-xs font-medium text-[var(--ink)]">
                    Criar tarefa de prática no Plano
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="block">
                      <span className="block text-xs text-[var(--ink-2)] mb-1">Data</span>
                      <input
                        type="date"
                        value={scheduleDate}
                        onChange={(e) => setScheduleDate(e.target.value)}
                        className="w-full font-mono-num text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-xs text-[var(--ink-2)] mb-1">Duração (min)</span>
                      <input
                        type="number"
                        min={10}
                        max={180}
                        value={scheduleMinutes}
                        onChange={(e) => setScheduleMinutes(Number(e.target.value))}
                        className="w-full font-mono-num text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                      />
                    </label>
                    <div className="flex items-end pb-1.5">
                      <label className="inline-flex items-center gap-2 text-xs text-[var(--ink)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={scheduleInToday}
                          onChange={(e) => setScheduleInToday(e.target.checked)}
                        />
                        Mostrar em Hoje
                      </label>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setScheduleOpen(false)}
                      className="px-3 py-1.5 text-xs text-[var(--ink-2)] hover:text-[var(--ink)]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      className="px-3.5 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium hover:opacity-90"
                    >
                      Confirmar no Plano
                    </button>
                  </div>
                </form>
              )}
            </section>
          )}
        </div>
      )}

      {/* Standalone Error Modal */}
      <Modal
        open={openNewError}
        onClose={onCloseNewError}
        title="Registar erro de estudo"
        subtitle="Para erros encontrados em fichas ou exercícios fora de uma avaliação formal."
      >
        {store.academic.disciplines.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--ink-2)]">
              Crie primeiro uma disciplina no Material para registar e rever erros por matéria.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseNewError}
                className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => {
                  onCloseNewError();
                  store.setActiveSection('material');
                }}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
              >
                Ir para Material
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateStandaloneError} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                  Disciplina
                </span>
                <select
                  value={errDiscId}
                  onChange={(e) => setErrDiscId(e.target.value)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                >
                  {store.academic.disciplines.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                  Tipo de erro
                </span>
                <select
                  value={errCategory}
                  onChange={(e) => setErrCategory(e.target.value as ErrorCategory)}
                  className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                >
                  {ERROR_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Tópico</span>
                <input
                  type="text"
                  required
                  value={errTopic}
                  onChange={(e) => setErrTopic(e.target.value)}
                  placeholder="Ex: Programação Dinâmica"
                  className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Origem</span>
                <input
                  type="text"
                  value={errSource}
                  onChange={(e) => setErrSource(e.target.value)}
                  placeholder="Ex: Ficha 6 · Ex. 4"
                  className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                />
              </label>
            </div>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                O que falhou
              </span>
              <textarea
                rows={2}
                required
                value={errNote}
                onChange={(e) => setErrNote(e.target.value)}
                placeholder="Descreva o erro..."
                className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                Resolução correta
              </span>
              <textarea
                rows={2}
                value={errApproach}
                onChange={(e) => setErrApproach(e.target.value)}
                placeholder="Como evitar este erro da próxima vez?"
                className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onCloseNewError}
                className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
              >
                Guardar na Revisão
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
