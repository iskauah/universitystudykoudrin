import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import { AmbientMixerStore } from '../store/useAmbientMixer';
import {
  diffDaysFromToday,
  formatDurationPt,
  formatDurationSecondsPt,
  formatLongDatePt,
  formatPrimeTimeRange,
  formatRelativeDaysPt,
  getActivePrimeTimeBlock,
  getNextPrimeTimeBlock,
  getSessionSeconds,
  getTodayIso,
  toIsoDate,
} from '../store/helpers';
import { CognitiveLoad, StudyMode } from '../store/types';
import { TaskModalPreset } from '../components/NewTaskModal';
import { AmbientMixerPanel } from '../components/AmbientMixerPanel';
import { FocusCyclePlanner } from '../components/FocusCyclePlanner';

interface TodayViewProps {
  store: CadernoStore;
  ambient: AmbientMixerStore;
  onOpenNewTaskModal: (preset?: TaskModalPreset) => void;
}

function formatClock(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const DIAL_SIZE = 160;
const DIAL_CENTER = DIAL_SIZE / 2;
const DIAL_RADIUS = 70;
const DIAL_CIRCUMFERENCE = 2 * Math.PI * DIAL_RADIUS;
const DIAL_TICKS = Array.from({ length: 12 }, (_, i) => i);
const INTERRUPTION_REASONS = [
  'Distração',
  'Notificação',
  'Cansaço',
  'Urgência',
  'Outro',
];

export function TodayView({ store, ambient, onOpenNewTaskModal }: TodayViewProps) {
  const todayIso = getTodayIso();
  const [quickTitle, setQuickTitle] = useState('');
  const [quickCognitiveLoad, setQuickCognitiveLoad] = useState<CognitiveLoad>('nobre');
  const [sessionNote, setSessionNote] = useState('');
  const [sessionNextStep, setSessionNextStep] = useState('');
  const [manualNextStep, setManualNextStep] = useState('');
  const [showManualLog, setShowManualLog] = useState(false);
  const [showCyclePlanner, setShowCyclePlanner] = useState(true);
  const [showFinishDrawer, setShowFinishDrawer] = useState(false);
  const [markTaskDoneOnFinish, setMarkTaskDoneOnFinish] = useState(false);
  const [showInterruptDrawer, setShowInterruptDrawer] = useState(false);
  const [interruptReason, setInterruptReason] = useState<string>(INTERRUPTION_REASONS[0]);
  const [interruptNote, setInterruptNote] = useState('');
  const [completingTaskId, setCompletingTaskId] = useState<string | null>(null);
  const [taskNextStepDraft, setTaskNextStepDraft] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [manualMinutes, setManualMinutes] = useState(30);
  const [manualDisciplineId, setManualDisciplineId] = useState(
    store.academic.disciplines[0]?.id ?? ''
  );
  const [feedback, setFeedback] = useState<string | null>(null);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const quickInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (
      !manualDisciplineId ||
      !store.academic.disciplines.some((d) => d.id === manualDisciplineId)
    ) {
      setManualDisciplineId(store.academic.disciplines[0]?.id ?? '');
    }
  }, [manualDisciplineId, store.academic.disciplines]);

  // Keyboard shortcuts in Hoje: Space toggles timer, N focuses quick-add task
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.code === 'Space' && !showInterruptDrawer && !showFinishDrawer) {
        e.preventDefault();
        store.toggleTimerRunning();
      } else if (e.key.toLowerCase() === 'n') {
        e.preventDefault();
        quickInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [store.toggleTimerRunning, showInterruptDrawer, showFinishDrawer]);

  useEffect(() => {
    if (!pickerOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [pickerOpen]);

  const disciplineMap = useMemo(
    () => new Map(store.academic.disciplines.map((d) => [d.id, d])),
    [store.academic.disciplines]
  );

  const assessmentMap = useMemo(
    () => new Map(store.academic.assessments.map((a) => [a.id, a])),
    [store.academic.assessments]
  );

  const activePrimeBlock = useMemo(
    () => getActivePrimeTimeBlock(store.uiPrefs.primeTimeBlocks),
    [store.uiPrefs.primeTimeBlocks]
  );
  const nextPrimeInfo = useMemo(
    () => (activePrimeBlock ? null : getNextPrimeTimeBlock(store.uiPrefs.primeTimeBlocks)),
    [activePrimeBlock, store.uiPrefs.primeTimeBlocks]
  );
  const inPrimeTime = activePrimeBlock !== null;

  const todayTasks = useMemo(() => {
    return store.academic.tasks
      .filter((t) => t.inToday || t.dueDate === todayIso)
      .sort((a, b) => {
        const compDiff = Number(a.completed) - Number(b.completed);
        if (compDiff !== 0) return compDiff;
        if (!a.completed && inPrimeTime) {
          const aNobre = (a.cognitiveLoad ?? 'nobre') === 'nobre' ? 0 : 1;
          const bNobre = (b.cognitiveLoad ?? 'nobre') === 'nobre' ? 0 : 1;
          if (aNobre !== bNobre) return aNobre - bNobre;
        }
        return 0;
      });
  }, [store.academic.tasks, todayIso, inPrimeTime]);

  const pendingTodayTasks = todayTasks.filter((t) => !t.completed);
  const completedTodayTasks = todayTasks.filter((t) => t.completed);
  const suggestedNobleTask = useMemo(
    () => pendingTodayTasks.find((t) => (t.cognitiveLoad ?? 'nobre') === 'nobre') ?? null,
    [pendingTodayTasks]
  );
  const todayCompletionPct =
    todayTasks.length > 0
      ? Math.round((completedTodayTasks.length / todayTasks.length) * 100)
      : 0;

  const todaySessions = useMemo(() => {
    return store.academic.sessions.filter(
      (s) => toIsoDate(new Date(s.startedAt)) === todayIso
    );
  }, [store.academic.sessions, todayIso]);

  const todaySeconds = useMemo(
    () => todaySessions.reduce((acc, s) => acc + getSessionSeconds(s), 0),
    [todaySessions]
  );

  const pendingReviews = useMemo(
    () => store.reviewItems.filter((r) => r.reviewStatus !== 'Consolidado'),
    [store.reviewItems]
  );

  const nextAssessment = useMemo(() => {
    const upcoming = store.academic.assessments
      .filter((a) => a.status === 'Agendada' && diffDaysFromToday(a.date) >= 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    return upcoming[0] ?? null;
  }, [store.academic.assessments]);

  const showTempFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const handleQuickAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTitle.trim()) return;
    const defaultDisc =
      store.timer.selectedDisciplineId || store.academic.disciplines[0]?.id || '';
    if (!defaultDisc) {
      const draftTitle = quickTitle.trim();
      setQuickTitle('');
      onOpenNewTaskModal({
        title: draftTitle,
        dueDate: todayIso,
        inToday: true,
        cognitiveLoad: quickCognitiveLoad,
      });
      return;
    }
    store.addTask({
      title: quickTitle,
      disciplineId: defaultDisc,
      dueDate: todayIso,
      estimatedMinutes: 30,
      inToday: true,
      cognitiveLoad: quickCognitiveLoad,
    });
    setQuickTitle('');
    showTempFeedback('Tarefa adicionada a Hoje.');
  };

  const handleOpenFinishDrawer = () => {
    store.pauseTimer();
    setShowInterruptDrawer(false);
    setMarkTaskDoneOnFinish(false);
    setShowFinishDrawer(true);
  };

  const handleConfirmFinishSession = (e: React.FormEvent) => {
    e.preventDefault();
    const secs = store.finishAndLogTimer({
      note: sessionNote,
      nextStep: sessionNextStep,
      completeSelectedTask: markTaskDoneOnFinish,
    });
    setSessionNote('');
    setSessionNextStep('');
    setMarkTaskDoneOnFinish(false);
    setShowFinishDrawer(false);
    setShowInterruptDrawer(false);
    if (secs <= 0 && !markTaskDoneOnFinish) {
      showTempFeedback('Sessão demasiado curta — nenhum tempo registado.');
      return;
    }
    showTempFeedback(
      secs > 0
        ? `Sessão de ${formatDurationSecondsPt(secs)} registada.`
        : 'Tarefa concluída.'
    );
  };

  const handleResumeFromFinish = () => {
    setShowFinishDrawer(false);
    if (!store.timer.isRunning) {
      store.toggleTimerRunning();
    }
  };

  const handleOpenInterruption = () => {
    store.pauseTimer();
    setShowFinishDrawer(false);
    setShowInterruptDrawer(true);
  };

  const handleConfirmInterruption = (e: React.FormEvent) => {
    e.preventDefault();
    const combinedNote = [
      interruptReason ? `Interrupção: ${interruptReason}` : '',
      interruptNote.trim() || sessionNote.trim(),
    ]
      .filter(Boolean)
      .join(' — ');
    const secs = store.finishAndLogTimer({
      note: combinedNote,
      nextStep: sessionNextStep,
      interrupted: true,
      interruptionReason: interruptReason,
    });
    setSessionNote('');
    setSessionNextStep('');
    setInterruptNote('');
    setShowFinishDrawer(false);
    setShowInterruptDrawer(false);
    if (secs <= 0) {
      showTempFeedback('Sessão interrompida antes de acumular tempo registável.');
      return;
    }
    showTempFeedback(
      `Interrupção registada (${interruptReason}) · ${formatDurationSecondsPt(secs)} guardados.`
    );
  };

  const handleResumeFromInterruption = () => {
    setShowInterruptDrawer(false);
    if (!store.timer.isRunning) {
      store.toggleTimerRunning();
    }
  };

  const handleManualLogSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const discId = manualDisciplineId || store.academic.disciplines[0]?.id;
    if (!discId || manualMinutes <= 0) return;
    store.logFocusSession({
      disciplineId: discId,
      durationMinutes: manualMinutes,
      durationSeconds: manualMinutes * 60,
      note: sessionNote,
      nextStep: manualNextStep,
    });
    setSessionNote('');
    setManualNextStep('');
    setShowManualLog(false);
    showTempFeedback(`Registo de ${formatDurationPt(manualMinutes)} guardado.`);
  };

  const handleTaskCheckboxClick = (taskId: string, isCompleted: boolean) => {
    if (isCompleted) {
      store.toggleTaskComplete(taskId);
      return;
    }
    if (completingTaskId === taskId) {
      setCompletingTaskId(null);
      setTaskNextStepDraft('');
    } else {
      setCompletingTaskId(taskId);
      setTaskNextStepDraft('');
    }
  };

  const handleConfirmTaskComplete = (e: React.FormEvent, taskId: string) => {
    e.preventDefault();
    const trimmed = taskNextStepDraft.trim();
    store.completeTaskWithNextStep(taskId, trimmed);
    setCompletingTaskId(null);
    setTaskNextStepDraft('');
    showTempFeedback(
      trimmed
        ? 'Tarefa concluída · próximo passo guardado.'
        : 'Tarefa concluída.'
    );
  };

  const isBreakPhase = store.timer.phase === 'break';

  const displayedClockSeconds =
    !isBreakPhase && store.timer.mode === 'stopwatch'
      ? store.timer.elapsedSeconds
      : store.timer.secondsLeft;

  const progressRatio = useMemo(() => {
    if (!isBreakPhase && store.timer.mode === 'stopwatch') {
      if (store.timer.elapsedSeconds <= 0) return 0;
      const cycle = store.timer.elapsedSeconds % 3600;
      return cycle === 0 ? 1 : cycle / 3600;
    }
    const total = store.timer.targetMinutes * 60;
    if (total <= 0) return 0;
    return Math.min(1, Math.max(0, (total - store.timer.secondsLeft) / total));
  }, [
    isBreakPhase,
    store.timer.mode,
    store.timer.elapsedSeconds,
    store.timer.targetMinutes,
    store.timer.secondsLeft,
  ]);

  const activeTask = store.academic.tasks.find((t) => t.id === store.timer.selectedTaskId);
  const activeDiscipline = disciplineMap.get(store.timer.selectedDisciplineId);

  // Unified Zeigarnik restart cues from both concluded focus sessions and completed tasks
  const zeigarnikCues = useMemo(() => {
    const latestByDisc = new Map<
      string,
      {
        disciplineId: string;
        disciplineCode: string;
        nextStep: string;
        sourceLabel: string;
        timestamp: string;
      }
    >();

    for (const s of store.academic.sessions) {
      const text = s.nextStep?.trim();
      if (!text) continue;
      const existing = latestByDisc.get(s.disciplineId);
      if (!existing || s.startedAt > existing.timestamp) {
        const disc = disciplineMap.get(s.disciplineId);
        latestByDisc.set(s.disciplineId, {
          disciplineId: s.disciplineId,
          disciplineCode: disc?.code ?? 'Livre',
          nextStep: text,
          sourceLabel: 'Foco',
          timestamp: s.startedAt,
        });
      }
    }

    for (const t of store.academic.tasks) {
      if (!t.completed) continue;
      const text = t.nextStep?.trim();
      if (!text) continue;
      const ts = t.completedAt ?? `${t.dueDate}T00:00:00.000Z`;
      const existing = latestByDisc.get(t.disciplineId);
      if (!existing || ts > existing.timestamp) {
        const disc = disciplineMap.get(t.disciplineId);
        latestByDisc.set(t.disciplineId, {
          disciplineId: t.disciplineId,
          disciplineCode: disc?.code ?? 'Livre',
          nextStep: text,
          sourceLabel: t.title,
          timestamp: ts,
        });
      }
    }

    return Array.from(latestByDisc.values())
      .sort((a, b) => b.timestamp.localeCompare(a.timestamp))
      .slice(0, 3);
  }, [store.academic.sessions, store.academic.tasks, disciplineMap]);

  const latestNextStep = useMemo(() => {
    if (!store.timer.selectedDisciplineId) return null;
    const match = zeigarnikCues.find(
      (c) => c.disciplineId === store.timer.selectedDisciplineId
    );
    return match?.nextStep ?? null;
  }, [zeigarnikCues, store.timer.selectedDisciplineId]);

  const dialOffset = DIAL_CIRCUMFERENCE * (1 - progressRatio);
  const elapsedLabel = formatDurationSecondsPt(store.timer.elapsedSeconds);

  return (
    <div className="max-w-4xl mx-auto space-y-10">
      {/* Calm Header */}
      <header className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="text-2xl sm:text-3xl font-semibold text-[var(--ink)] tracking-tight">
          {formatLongDatePt(todayIso)}
        </h1>
        {todaySeconds > 0 && (
          <span className="text-xs tabular-nums text-[var(--ink-3)]">
            {formatDurationSecondsPt(todaySeconds)} hoje
          </span>
        )}
      </header>

      {feedback && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--ink)]"
        >
          {feedback}
        </div>
      )}

      {/* Ambie-style Multi-Layer Ambient Sound Mixer Bar & Soundscape Catalog */}
      <AmbientMixerPanel ambient={ambient} />

      {/* Primary Focal Anchor: Calm Studio Focus Session */}
      <section
        aria-label="Sessão de foco"
        className="relative rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_1px_2px_rgba(0,0,0,0.03)]"
      >
        <div className="p-6 sm:p-8 flex flex-col md:flex-row items-center md:items-center gap-7 sm:gap-10">
          {/* Left: Precision Minimalist Timepiece Dial */}
          <div className="relative w-[160px] h-[160px] shrink-0 flex items-center justify-center">
            <svg
              width={DIAL_SIZE}
              height={DIAL_SIZE}
              viewBox={`0 0 ${DIAL_SIZE} ${DIAL_SIZE}`}
              className="absolute inset-0 -rotate-90"
              aria-hidden="true"
            >
              {/* Subtle 12-hour perimeter reference ticks */}
              {DIAL_TICKS.map((idx) => {
                const angle = (idx / 12) * Math.PI * 2;
                const inner = DIAL_RADIUS - 5;
                const outer = DIAL_RADIUS - 1;
                const x1 = DIAL_CENTER + Math.cos(angle) * inner;
                const y1 = DIAL_CENTER + Math.sin(angle) * inner;
                const x2 = DIAL_CENTER + Math.cos(angle) * outer;
                const y2 = DIAL_CENTER + Math.sin(angle) * outer;
                return (
                  <line
                    key={idx}
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="var(--border-strong)"
                    strokeWidth={idx % 3 === 0 ? '1.25' : '0.75'}
                    strokeOpacity={idx % 3 === 0 ? '0.65' : '0.35'}
                  />
                );
              })}

              {/* Base hairline ring */}
              <circle
                cx={DIAL_CENTER}
                cy={DIAL_CENTER}
                r={DIAL_RADIUS}
                fill="none"
                stroke="var(--border)"
                strokeWidth="1.5"
              />

              {/* Progress arc */}
              {store.timer.hasStarted && (
                <circle
                  cx={DIAL_CENTER}
                  cy={DIAL_CENTER}
                  r={DIAL_RADIUS}
                  fill="none"
                  stroke={isBreakPhase ? 'var(--ok)' : 'var(--accent)'}
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeDasharray={DIAL_CIRCUMFERENCE}
                  strokeDashoffset={dialOffset}
                  className="transition-[stroke-dashoffset] duration-300 ease-out"
                />
              )}
            </svg>

            <div className="relative z-10 text-center">
              <div
                className={`font-display tabular-nums font-semibold tracking-[-0.04em] text-[var(--ink)] leading-none ${
                  displayedClockSeconds >= 3600 ? 'text-[30px]' : 'text-[38px]'
                }`}
              >
                {formatClock(displayedClockSeconds)}
              </div>
            </div>
          </div>

          {/* Right: Target Brief & Single Primary Decision */}
          <div className="flex-1 min-w-0 w-full flex flex-col justify-center gap-5">
            {/* Interactive Target Picker (or Break Status) */}
            {isBreakPhase ? (
              <div className="space-y-1">
                <div className="text-base sm:text-lg font-semibold text-[var(--ink)] leading-snug">
                  Pausa deliberada
                  {store.timer.repeats > 0 && (
                    <span className="font-mono-num text-sm font-normal text-[var(--ink-3)] ml-2">
                      · Ciclo {store.timer.currentCycle}/{store.timer.repeats + 1}
                    </span>
                  )}
                </div>
                <div className="text-xs text-[var(--ink-3)]">
                  Descanso difuso · sem registo no foco
                </div>
              </div>
            ) : (
              <div className="relative" ref={pickerRef}>
                <button
                  type="button"
                  disabled={store.timer.hasStarted}
                  onClick={() => setPickerOpen((v) => !v)}
                  aria-expanded={pickerOpen}
                  className={`group w-full text-left -mx-2.5 px-2.5 py-2 rounded-xl transition-colors ${
                    store.timer.hasStarted
                      ? 'cursor-default'
                      : 'hover:bg-[var(--surface-subtle)]/70 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="text-base sm:text-lg font-semibold text-[var(--ink)] leading-snug line-clamp-2">
                        {activeTask
                          ? activeTask.title
                          : activeDiscipline
                          ? activeDiscipline.name
                          : 'Estudo livre'}
                      </div>
                      <div className="text-xs text-[var(--ink-3)] flex flex-wrap items-center gap-x-2">
                        {activeDiscipline && (
                          <>
                            <span>{activeDiscipline.code}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{store.timer.studyMode === 'output' ? 'Output' : 'Input'}</span>
                        {store.timer.mode === 'countdown' && store.timer.repeats > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-num text-[var(--ink-2)]">
                              Ciclo {store.timer.currentCycle}/{store.timer.repeats + 1}
                            </span>
                          </>
                        )}
                        {activeTask && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">{activeTask.estimatedMinutes} min</span>
                          </>
                        )}
                      </div>
                    </div>
                    {!store.timer.hasStarted && (
                      <ChevronDown
                        className={`w-4 h-4 mt-1 text-[var(--ink-3)] group-hover:text-[var(--ink)] shrink-0 transition-transform duration-150 ${
                          pickerOpen ? 'rotate-180' : ''
                        }`}
                      />
                    )}
                  </div>
                </button>

              {/* Progressive Disclosure Popover for Selecting Task or Discipline */}
              {pickerOpen && !store.timer.hasStarted && (
                <div className="absolute left-0 right-0 top-full mt-1.5 z-30 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-lg overflow-hidden">
                  <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border)]">
                    {pendingTodayTasks.length > 0 && (
                      <div className="p-2">
                        <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-3)]">
                          Tarefas de hoje
                        </div>
                        {pendingTodayTasks.map((t) => {
                          const disc = disciplineMap.get(t.disciplineId);
                          const selected = store.timer.selectedTaskId === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => {
                                store.selectTimerTask(t.id);
                                setPickerOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-2 rounded-lg text-sm flex items-center justify-between gap-3 transition-colors ${
                                selected
                                  ? 'bg-[var(--surface-subtle)] text-[var(--ink)] font-medium'
                                  : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]/60'
                              }`}
                            >
                              <span className="truncate">{t.title}</span>
                              <span className="font-mono-num text-xs text-[var(--ink-3)] shrink-0">
                                {disc?.code ?? ''} · {t.estimatedMinutes}m
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <div className="p-2">
                      <div className="px-2.5 py-1.5 text-[11px] font-medium text-[var(--ink-3)]">
                        Estudo livre por disciplina
                      </div>
                      {store.academic.disciplines.length === 0 ? (
                        <div className="px-2.5 py-2 flex items-center justify-between gap-3 text-xs text-[var(--ink-2)]">
                          <span>Ainda sem disciplinas criadas.</span>
                          <button
                            type="button"
                            onClick={() => {
                              setPickerOpen(false);
                              store.setActiveSection('material');
                            }}
                            className="font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                          >
                            Criar em Material
                          </button>
                        </div>
                      ) : (
                        store.academic.disciplines.map((d) => {
                          const selected =
                            !store.timer.selectedTaskId &&
                            store.timer.selectedDisciplineId === d.id;
                          return (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => {
                                store.selectTimerDiscipline(d.id);
                                setPickerOpen(false);
                              }}
                              className={`w-full text-left px-2.5 py-2 rounded-lg text-sm flex items-center justify-between gap-3 transition-colors ${
                                selected
                                  ? 'bg-[var(--surface-subtle)] text-[var(--ink)] font-medium'
                                  : 'text-[var(--ink)] hover:bg-[var(--surface-subtle)]/60'
                              }`}
                            >
                              <span className="truncate">{d.name}</span>
                              <span className="font-mono-num text-xs text-[var(--ink-3)] shrink-0">
                                {d.code}
                              </span>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Zeigarnik resume cue inline inside Focus card only while actively focusing (avoids duplication with idle summary) */}
            {store.timer.hasStarted && !isBreakPhase && latestNextStep && (
              <div className="flex items-center justify-between gap-3 text-xs text-[var(--ink-2)] -mt-2">
                <p className="truncate">
                  <span className="text-[var(--ink-3)]">Retomar: </span>
                  {latestNextStep}
                </p>
                <button
                  type="button"
                  onClick={() => store.clearDisciplineNextStep(store.timer.selectedDisciplineId)}
                  aria-label="Limpar ponto de retoma"
                  className="p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Action Bar: Primary CTA + Quiet Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowInterruptDrawer(false);
                    setShowFinishDrawer(false);
                    store.toggleTimerRunning();
                  }}
                  className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    isBreakPhase
                      ? 'bg-[var(--ok)] text-white hover:opacity-90'
                      : 'bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)]'
                  }`}
                >
                  {store.timer.isRunning ? (
                    <>
                      <Pause className="w-4 h-4" />
                      Pausar
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4" />
                      {store.timer.hasStarted ? 'Retomar' : 'Iniciar'}
                    </>
                  )}
                </button>

                {isBreakPhase ? (
                  <button
                    type="button"
                    onClick={() => store.endBreakTimer()}
                    className="px-4 py-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] text-sm font-medium text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
                  >
                    Terminar pausa
                  </button>
                ) : (
                  store.timer.hasStarted && (
                    <>
                      <button
                        type="button"
                        onClick={handleOpenFinishDrawer}
                        className={`inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                          showFinishDrawer
                            ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]'
                            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <Check
                          className={`w-4 h-4 ${
                            showFinishDrawer ? 'text-[var(--surface)]' : 'text-[var(--ok)]'
                          }`}
                        />
                        Concluir
                      </button>

                      <button
                        type="button"
                        onClick={handleOpenInterruption}
                        className={`px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                          showInterruptDrawer
                            ? 'bg-[var(--warn-soft)] text-[var(--warn)]'
                            : 'text-[var(--ink-2)] hover:text-[var(--warn)] hover:bg-[var(--surface-subtle)]'
                        }`}
                      >
                        Interromper
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setShowInterruptDrawer(false);
                          setShowFinishDrawer(false);
                          store.resetTimer();
                        }}
                        aria-label="Reiniciar"
                        className="p-2.5 rounded-xl text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    </>
                  )
                )}
              </div>

              {/* Quiet duration presets + Output/Input nudge + manual entry when idle */}
              {!store.timer.hasStarted && !isBreakPhase && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <div
                    className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]"
                    role="group"
                    aria-label="Modo de estudo"
                  >
                    {(['output', 'input'] as StudyMode[]).map((m) => {
                      const selected = store.timer.studyMode === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => store.setTimerStudyMode(m)}
                          className={`px-2.5 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap ${
                            selected
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-xs'
                              : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {m === 'output' ? 'Output' : 'Input'}
                        </button>
                      );
                    })}
                  </div>

                  <div
                    className="inline-flex items-center p-0.5 rounded-xl bg-[var(--bg)] border border-[var(--border)]"
                    role="group"
                    aria-label="Duração"
                  >
                    {[25, 45, 60].map((mins) => {
                      const selected =
                        store.timer.mode === 'countdown' && store.timer.targetMinutes === mins;
                      return (
                        <button
                          key={mins}
                          type="button"
                          onClick={() => store.selectTimerDuration(mins)}
                          className={`px-2.5 py-1.5 rounded-lg tabular-nums text-xs transition-colors whitespace-nowrap ${
                            selected
                              ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-xs'
                              : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {mins}m
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => store.selectStopwatchMode()}
                      className={`px-2.5 py-1.5 rounded-lg text-xs transition-colors whitespace-nowrap ${
                        store.timer.mode === 'stopwatch'
                          ? 'bg-[var(--surface)] text-[var(--ink)] font-medium shadow-xs'
                          : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Livre
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowCyclePlanner((v) => {
                        const next = !v;
                        if (next) setShowManualLog(false);
                        return next;
                      });
                    }}
                    aria-expanded={showCyclePlanner}
                    className={`inline-flex items-center gap-1 text-xs transition-colors whitespace-nowrap ${
                      showCyclePlanner
                        ? 'text-[var(--accent)] font-medium'
                        : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Ciclos
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowManualLog((v) => {
                        const next = !v;
                        if (next) setShowCyclePlanner(false);
                        return next;
                      });
                    }}
                    className={`text-xs transition-colors whitespace-nowrap ${
                      showManualLog
                        ? 'text-[var(--ink)] font-medium'
                        : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                    }`}
                  >
                    Manual
                  </button>
                </div>
              )}
            </div>

            {/* Quiet inline Zeigarnik nextStep field while focus session is running */}
            {store.timer.hasStarted && !isBreakPhase && !showInterruptDrawer && !showFinishDrawer && (
              <input
                type="text"
                value={sessionNextStep}
                onChange={(e) => setSessionNextStep(e.target.value)}
                placeholder="Próximo passo imediato ao retomar (opcional)..."
                className="w-full text-sm px-0 py-1.5 border-b border-[var(--border)] bg-transparent text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[var(--accent)]"
              />
            )}
          </div>
        </div>

        {/* Inline deliberate break offer after finishing a focus session */}
        {store.timer.showBreakOffer && !store.timer.hasStarted && !isBreakPhase && (
          <div
            className={`px-6 sm:px-8 py-3.5 border-t border-[var(--border)] bg-[var(--bg)]/50 flex flex-wrap items-center justify-between gap-3 ${
              showCyclePlanner && !showManualLog ? '' : 'rounded-b-2xl'
            }`}
          >
            <span className="text-xs text-[var(--ink-2)]">
              Pausa deliberada
            </span>
            <div className="flex items-center gap-2">
              {[5, 10, 15].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => store.startBreakTimer(mins)}
                  className="px-3 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] tabular-nums text-xs font-medium text-[var(--ink)] hover:border-[var(--ok)] hover:text-[var(--ok)] transition-colors"
                >
                  {mins}m
                </button>
              ))}
              <button
                type="button"
                onClick={() => store.dismissBreakOffer()}
                className="px-2 py-1 text-xs text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
              >
                Ignorar
              </button>
            </div>
          </div>
        )}

        {/* Automatic Prime Time suggestion for the top pending Noble task */}
        {!store.timer.showBreakOffer &&
          !store.timer.hasStarted &&
          !isBreakPhase &&
          activePrimeBlock &&
          suggestedNobleTask &&
          store.timer.selectedTaskId !== suggestedNobleTask.id && (
            <div
              className={`px-6 sm:px-8 py-3 border-t border-[var(--border)] bg-[var(--bg)]/45 flex items-center justify-between gap-3 text-xs ${
                showCyclePlanner && !showManualLog ? '' : 'rounded-b-2xl'
              }`}
            >
              <p className="min-w-0 truncate text-[var(--ink-2)]">
                <span className="font-mono-num text-[var(--accent)]">
                  Horário nobre ({formatPrimeTimeRange(activePrimeBlock)})
                </span>
                <span aria-hidden="true"> · </span>
                <span className="text-[var(--ink)] font-medium">
                  {suggestedNobleTask.title}
                </span>
              </p>
              <button
                type="button"
                onClick={() => store.selectTimerTask(suggestedNobleTask.id)}
                className="font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
              >
                Focar
              </button>
            </div>
          )}

        {/* Ambie-style Focus Cycle Planner: Sliders, Live Forecast & Circular Mini-Ring Presets */}
        {showCyclePlanner && !store.timer.hasStarted && !isBreakPhase && !showManualLog && (
          <FocusCyclePlanner store={store} />
        )}

        {/* Progressive disclosure: Conclude Focus Session with Zeigarnik Next Step */}
        {showFinishDrawer && store.timer.hasStarted && !isBreakPhase && (
          <form
            onSubmit={handleConfirmFinishSession}
            className="px-6 sm:px-8 py-5 border-t border-[var(--border)] bg-[var(--bg)]/55 rounded-b-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-[var(--ink)]">
                  Concluir foco
                </div>
                <p className="text-xs text-[var(--ink-2)] mt-0.5 tabular-nums">
                  Acumulado: <span className="font-medium text-[var(--ink)]">{elapsedLabel}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowFinishDrawer(false)}
                aria-label="Fechar painel de conclusão"
                className="p-1 text-[var(--ink-3)] hover:text-[var(--ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <label className="block space-y-1.5">
              <span className="block text-xs text-[var(--ink-3)]">
                Próximo passo imediato
              </span>
              <input
                type="text"
                autoFocus
                value={sessionNextStep}
                onChange={(e) => setSessionNextStep(e.target.value)}
                placeholder="Ex.: Resolver alínea 2.b ou rever teorema na p. 42..."
                className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[var(--accent)]"
              />
            </label>

            {activeTask && !activeTask.completed && (
              <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-2)] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={markTaskDoneOnFinish}
                  onChange={(e) => setMarkTaskDoneOnFinish(e.target.checked)}
                  className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
                />
                <span>
                  Marcar <span className="text-[var(--ink)] font-medium">{activeTask.title}</span> como concluída
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleResumeFromFinish}
                className="text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
              >
                Retomar foco
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                {store.timer.elapsedSeconds > 0
                  ? `Guardar ${elapsedLabel}`
                  : 'Encerrar foco'}
              </button>
            </div>
          </form>
        )}

        {/* Progressive disclosure: Register Interruption & Save Elapsed Focus Time */}
        {showInterruptDrawer && store.timer.hasStarted && (
          <form
            onSubmit={handleConfirmInterruption}
            className="px-6 sm:px-8 py-5 border-t border-[var(--border)] bg-[var(--bg)]/55 rounded-b-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-sm font-medium text-[var(--ink)]">
                  Registar interrupção
                </div>
                <p className="text-xs text-[var(--ink-2)] mt-0.5 tabular-nums">
                  Pausado em {formatClock(displayedClockSeconds)} · acumulado:{' '}
                  <span className="font-medium text-[var(--ink)]">{elapsedLabel}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowInterruptDrawer(false)}
                aria-label="Fechar painel de interrupção"
                className="p-1 text-[var(--ink-3)] hover:text-[var(--ink)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-xs text-[var(--ink-3)]">Motivo principal</div>
              <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Motivo da interrupção">
                {INTERRUPTION_REASONS.map((reason) => {
                  const selected = interruptReason === reason;
                  return (
                    <button
                      key={reason}
                      type="button"
                      onClick={() => setInterruptReason(reason)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                        selected
                          ? 'border-[var(--ink)] bg-[var(--ink)] text-[var(--surface)]'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                      }`}
                    >
                      {reason}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={interruptNote}
                onChange={(e) => setInterruptNote(e.target.value)}
                placeholder="Nota sobre a interrupção (opcional)"
                className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
              />
              <input
                type="text"
                value={sessionNextStep}
                onChange={(e) => setSessionNextStep(e.target.value)}
                placeholder="Próximo passo imediato (opcional)"
                className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleResumeFromInterruption}
                className="text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
              >
                Retomar foco sem encerrar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
              >
                {store.timer.elapsedSeconds > 0
                  ? `Guardar ${elapsedLabel} até agora`
                  : 'Encerrar sem tempo registado'}
              </button>
            </div>
          </form>
        )}

        {/* Progressive disclosure: Manual session log drawer */}
        {showManualLog && !store.timer.hasStarted && (
          <form
            onSubmit={handleManualLogSubmit}
            className="px-6 sm:px-8 py-5 border-t border-[var(--border)] bg-[var(--bg)]/50 rounded-b-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--ink-2)]">
                Registar tempo estudado fora do temporizador
              </span>
              <button
                type="button"
                onClick={() => setShowManualLog(false)}
                aria-label="Fechar registo manual"
                className="p-1 text-[var(--ink-3)] hover:text-[var(--ink)]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {store.academic.disciplines.length === 0 ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[var(--ink-2)]">
                <span>
                  Crie primeiro uma disciplina em Material para associar o registo manual.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowManualLog(false);
                    store.setActiveSection('material');
                  }}
                  className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap self-start sm:self-auto shrink-0"
                >
                  Ir para Material
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <label className="sm:col-span-4 block">
                  <span className="block text-xs text-[var(--ink-3)] mb-1">Disciplina</span>
                  <select
                    value={manualDisciplineId}
                    onChange={(e) => setManualDisciplineId(e.target.value)}
                    className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                  >
                    {store.academic.disciplines.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="sm:col-span-2 block">
                  <span className="block text-xs text-[var(--ink-3)] mb-1">Minutos</span>
                  <input
                    type="number"
                    min={5}
                    max={360}
                    value={manualMinutes}
                    onChange={(e) => setManualMinutes(Number(e.target.value))}
                    className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                  />
                </label>
                <label className="sm:col-span-4 block">
                  <span className="block text-xs text-[var(--ink-3)] mb-1">
                    Próximo passo imediato
                  </span>
                  <input
                    type="text"
                    value={manualNextStep}
                    onChange={(e) => setManualNextStep(e.target.value)}
                    placeholder="Opcional"
                    className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                  />
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    className="w-full px-3 py-2 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-sm font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
                  >
                    Guardar
                  </button>
                </div>
              </div>
            )}
          </form>
        )}
      </section>

      {/* Zeigarnik Restart Summary: visible when idle / after ending focus */}
      {!store.timer.hasStarted && !isBreakPhase && zeigarnikCues.length > 0 && (
        <section
          aria-label="Próximo passo imediato"
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]"
        >
          <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
            <h2 className="text-xs font-medium text-[var(--ink-3)]">
              Próximo passo imediato
            </h2>
            <span className="text-[11px] text-[var(--ink-3)]">Retoma rápida</span>
          </div>
          {zeigarnikCues.map((cue) => (
            <div
              key={cue.disciplineId}
              className="px-4 sm:px-5 py-3 flex items-center justify-between gap-4"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-sm text-[var(--ink)] leading-snug">
                  {cue.nextStep}
                </p>
                <div className="text-xs text-[var(--ink-3)] flex items-center gap-1.5 truncate">
                  <span className="font-medium text-[var(--ink-2)]">
                    {cue.disciplineCode}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">{cue.sourceLabel}</span>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const pendingForDisc = pendingTodayTasks.find(
                      (t) => t.disciplineId === cue.disciplineId
                    );
                    if (pendingForDisc) {
                      store.selectTimerTask(pendingForDisc.id);
                    } else {
                      store.selectTimerDiscipline(cue.disciplineId);
                    }
                    store.dismissBreakOffer();
                  }}
                  className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  Retomar
                </button>
                <button
                  type="button"
                  onClick={() => store.clearDisciplineNextStep(cue.disciplineId)}
                  aria-label="Dispensar próximo passo"
                  className="p-1 rounded-md text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Today's Task Queue */}
      <section aria-label="Tarefas de hoje" className="space-y-4">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-baseline justify-between gap-4">
            <div className="flex flex-wrap items-baseline gap-3">
              <h2 className="text-lg font-semibold text-[var(--ink)]">Tarefas</h2>
              {todayTasks.length > 0 && (
                <span className="text-xs tabular-nums text-[var(--ink-3)]">
                  <span className="text-[var(--ink)] font-medium">
                    {completedTodayTasks.length}{' '}
                    {completedTodayTasks.length === 1 ? 'concluída' : 'concluídas'}
                  </span>
                  {' · '}
                  {pendingTodayTasks.length}{' '}
                  {pendingTodayTasks.length === 1 ? 'pendente' : 'pendentes'}
                </span>
              )}
              {activePrimeBlock ? (
                <span className="text-xs font-mono-num text-[var(--accent)]">
                  · Horário nobre ({formatPrimeTimeRange(activePrimeBlock)})
                </span>
              ) : (
                nextPrimeInfo && (
                  <span className="text-xs font-mono-num text-[var(--ink-3)]">
                    · Próximo horário nobre: {nextPrimeInfo.isToday ? '' : 'amanhã '}
                    {formatPrimeTimeRange(nextPrimeInfo.block)}
                  </span>
                )
              )}
            </div>

            <div className="flex items-center gap-4">
              {todayTasks.length > 0 && (
                <span
                  className={`text-xs tabular-nums font-medium ${
                    todayCompletionPct === 100 ? 'text-[var(--ok)]' : 'text-[var(--ink-3)]'
                  }`}
                >
                  {todayCompletionPct}%
                </span>
              )}
              <button
                type="button"
                onClick={() => store.setActiveSection('plano')}
                className="text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] inline-flex items-center gap-1 transition-colors whitespace-nowrap"
              >
                Plano
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {todayTasks.length > 0 && (
            <div
              className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden"
              role="progressbar"
              aria-label="Progresso das tarefas de hoje"
              aria-valuenow={todayCompletionPct}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  todayCompletionPct === 100 ? 'bg-[var(--ok)]' : 'bg-[var(--accent)]'
                }`}
                style={{ width: `${todayCompletionPct}%` }}
              />
            </div>
          )}
        </div>

        {/* Quick add row */}
        <form onSubmit={handleQuickAdd} className="flex items-center gap-2">
          <input
            ref={quickInputRef}
            type="text"
            value={quickTitle}
            onChange={(e) => setQuickTitle(e.target.value)}
            placeholder="Nova tarefa..."
            className="flex-1 text-sm px-3.5 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
          />
          <button
            type="button"
            onClick={() =>
              setQuickCognitiveLoad((prev) => (prev === 'nobre' ? 'leve' : 'nobre'))
            }
            title="Exigência cognitiva da nova tarefa"
            className="px-3 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap shrink-0"
          >
            {quickCognitiveLoad === 'nobre' ? 'Nobre' : 'Leve'}
          </button>
          <button
            type="submit"
            disabled={!quickTitle.trim()}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Adicionar
          </button>
        </form>

        {todayTasks.length === 0 ? (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-2.5">
            <p className="text-sm text-[var(--ink-2)]">
              {store.academic.disciplines.length === 0
                ? 'Sem disciplinas nem tarefas definidas para hoje.'
                : 'Sem tarefas definidas para hoje.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                onClick={() => onOpenNewTaskModal()}
                className="text-sm font-medium text-[var(--accent)] hover:underline"
              >
                Criar primeira tarefa
              </button>
              {store.academic.disciplines.length === 0 && (
                <button
                  type="button"
                  onClick={() => store.setActiveSection('material')}
                  className="text-sm font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:underline"
                >
                  Abrir Material
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {todayTasks.map((task) => {
              const disc = disciplineMap.get(task.disciplineId);
              const ass = task.assessmentId ? assessmentMap.get(task.assessmentId) : null;
              const isFocused = store.timer.selectedTaskId === task.id;
              const isCompleting = completingTaskId === task.id && !task.completed;

              return (
                <div
                  key={task.id}
                  className="px-4 sm:px-5 py-3.5 space-y-3 hover:bg-[var(--surface-subtle)]/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <button
                        type="button"
                        onClick={() => handleTaskCheckboxClick(task.id, task.completed)}
                        aria-label={
                          task.completed ? 'Marcar como por fazer' : 'Concluir tarefa'
                        }
                        className={`mt-0.5 w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                          task.completed
                            ? 'bg-[var(--ok)] border-[var(--ok)] text-white'
                            : isCompleting
                            ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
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
                        <div className="text-xs text-[var(--ink-3)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {disc && (
                            <>
                              <span>{disc.name}</span>
                              <span aria-hidden="true">·</span>
                            </>
                          )}
                          <span className="font-mono-num">{task.estimatedMinutes} min</span>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => store.toggleTaskCognitiveLoad(task.id)}
                            title="Alternar exigência cognitiva (Nobre / Leve)"
                            className={`hover:text-[var(--ink)] transition-colors ${
                              (task.cognitiveLoad ?? 'nobre') === 'nobre' && !task.completed
                                ? activePrimeBlock
                                  ? 'text-[var(--accent)] font-medium'
                                  : 'text-[var(--ink-2)] font-medium'
                                : ''
                            }`}
                          >
                            {(task.cognitiveLoad ?? 'nobre') === 'nobre' ? 'Nobre' : 'Leve'}
                          </button>
                          {!task.completed && (task.cognitiveLoad ?? 'nobre') === 'nobre' && (
                            <>
                              {activePrimeBlock ? (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-[var(--accent)]">sugerida agora</span>
                                </>
                              ) : (
                                nextPrimeInfo && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono-num">
                                      p/ {formatPrimeTimeRange(nextPrimeInfo.block)}
                                    </span>
                                  </>
                                )
                              )}
                            </>
                          )}
                          {ass && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{ass.title}</span>
                            </>
                          )}
                          {task.linkedErrorKey && (
                            <>
                              <span aria-hidden="true">·</span>
                              <button
                                type="button"
                                onClick={() => store.navigateToReview(task.linkedErrorKey)}
                                className="text-[var(--accent)] hover:underline"
                              >
                                Abrir erro na Revisão
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {!task.completed && (
                        <button
                          type="button"
                          onClick={() => store.selectTimerTask(task.id)}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                            isFocused
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                          }`}
                        >
                          {isFocused ? 'Selecionada' : 'Focar'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => store.deleteTask(task.id)}
                        aria-label="Remover tarefa"
                        className="p-1.5 rounded-md text-[var(--ink-3)] hover:text-[var(--err)] transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isCompleting && (
                    <form
                      onSubmit={(e) => handleConfirmTaskComplete(e, task.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setCompletingTaskId(null);
                          setTaskNextStepDraft('');
                        }
                      }}
                      className="pl-8 pt-2 border-t border-[var(--border)] flex flex-col sm:flex-row sm:items-center gap-2"
                    >
                      <input
                        type="text"
                        autoFocus
                        value={taskNextStepDraft}
                        onChange={(e) => setTaskNextStepDraft(e.target.value)}
                        aria-label="Próximo passo imediato"
                        placeholder="Próximo passo imediato (opcional)..."
                        className="flex-1 text-xs px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--ink-3)] focus:outline-none focus:border-[var(--accent)]"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setCompletingTaskId(null);
                            setTaskNextStepDraft('');
                          }}
                          className="px-2.5 py-1.5 text-xs text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          className="px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
                        >
                          Concluir
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Subtle Cycle Continuity Links */}
      {(pendingReviews.length > 0 || nextAssessment) && (
        <section
          aria-label="Continuidade do ciclo"
          className="pt-4 border-t border-[var(--border)] grid grid-cols-1 md:grid-cols-2 gap-6"
        >
          {pendingReviews.length > 0 && (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs text-[var(--ink-3)]">Revisão ativa</div>
                <p className="text-sm text-[var(--ink)] truncate mt-0.5">
                  {pendingReviews.length}{' '}
                  {pendingReviews.length === 1
                    ? 'erro aguarda consolidação'
                    : 'erros aguardam consolidação'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => store.navigateToReview(pendingReviews[0].key)}
                className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                Rever agora
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {nextAssessment && (
            <div className="flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs text-[var(--ink-3)]">Próxima avaliação</div>
                <p className="text-sm text-[var(--ink)] truncate mt-0.5">
                  {nextAssessment.title} ·{' '}
                  {disciplineMap.get(nextAssessment.disciplineId)?.code ?? ''} ·{' '}
                  <span className="text-[var(--ink-2)]">
                    {formatRelativeDaysPt(nextAssessment.date)}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => store.setActiveSection('plano')}
                className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                Abrir Plano
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
