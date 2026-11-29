import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AcademicState,
  Assessment,
  CognitiveLoad,
  Discipline,
  DreamGoal,
  ErrorCategory,
  FocusCyclePreset,
  FocusSession,
  PrimeTimeBlock,
  PrimeTimeWindow,
  QuestionItem,
  ReviewStatus,
  SectionId,
  Semester,
  SrsGrade,
  StandaloneError,
  StudyMode,
  StudyTask,
  StylusPreferences,
  ThemeId,
  UiPreferences,
  UnifiedReviewItem,
} from './types';
import { DEFAULT_STYLUS_PREFS } from './stylusEngine';
import { createEmptyAcademicState, createStudentVaultState } from './seedData';
import {
  addDaysIso,
  computeSrsSchedule,
  createId,
  deriveUnifiedReviewItems,
  getActivePrimeTimeBlock,
  getTodayIso,
  PRIME_TIME_CONFIG,
} from './helpers';
import { playSubtleChime } from './sound';

const ACADEMIC_STORAGE_KEY = 'caderno.academic.v3';
const PREV_ACADEMIC_STORAGE_KEY = 'caderno.academic.v2';
const UI_PREFS_STORAGE_KEY = 'caderno.ui.v1';

const DEFAULT_PRIME_BLOCKS: PrimeTimeBlock[] = [
  { id: 'pt_manha', startHour: 8, endHour: 12 },
];

const DEFAULT_CYCLE_PRESETS: FocusCyclePreset[] = [
  { id: 'cy_90_16_0', focusMinutes: 90, breakMinutes: 16, repeats: 0 },
  { id: 'cy_90_10_0', focusMinutes: 90, breakMinutes: 10, repeats: 0 },
  { id: 'cy_90_10_3', focusMinutes: 90, breakMinutes: 10, repeats: 3 },
  { id: 'cy_50_10_2', focusMinutes: 50, breakMinutes: 10, repeats: 2 },
  { id: 'cy_25_5_3', focusMinutes: 25, breakMinutes: 5, repeats: 3 },
];

const DEFAULT_UI_PREFS: UiPreferences = {
  theme: 'papel',
  themeConfirmed: false,
  defaultFocusMinutes: 25,
  soundEnabled: true,
  primeTimeWindow: 'manha',
  primeTimeBlocks: DEFAULT_PRIME_BLOCKS,
  stylus: DEFAULT_STYLUS_PREFS,
  cyclePresets: DEFAULT_CYCLE_PRESETS,
};

function loadAcademicState(): AcademicState {
  try {
    const raw = localStorage.getItem(ACADEMIC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AcademicState;
      if (
        parsed &&
        Array.isArray(parsed.semesters) &&
        Array.isArray(parsed.disciplines) &&
        Array.isArray(parsed.assessments) &&
        Array.isArray(parsed.tasks) &&
        Array.isArray(parsed.sessions)
      ) {
        const hydrated: AcademicState = {
          ...parsed,
          standaloneErrors: Array.isArray(parsed.standaloneErrors) ? parsed.standaloneErrors : [],
          dream: parsed.dream ?? createStudentVaultState().dream,
        };

        // One-time seamless update: mark OROC presentation as already completed
        const needsOrocUpdate =
          hydrated.assessments.some(
            (a) => a.id === 'ass_cs_oroc' && a.title.includes('slides até 15/12')
          ) ||
          hydrated.tasks.some((t) => t.id === 'task_cs_oroc_slides') ||
          hydrated.dream.milestones.some((m) => m.id === 'ms_oroc_ma');

        if (needsOrocUpdate) {
          const orocTopic = 'CP2 — Regulação Nacional e Setor Público (CNC, OCC, OROC, SNC-AP)';
          return {
            ...hydrated,
            disciplines: hydrated.disciplines.map((d) =>
              d.id === 'disc_cs'
                ? {
                    ...d,
                    completedTopics: d.completedTopics?.includes(orocTopic)
                      ? d.completedTopics
                      : [...(d.completedTopics ?? []), orocTopic],
                  }
                : d
            ),
            assessments: hydrated.assessments.map((a) =>
              a.id === 'ass_cs_oroc' && a.status === 'Agendada'
                ? {
                    ...a,
                    title: 'Apresentação OROC — Grupo 14 (realizada · nota pendente)',
                    date: '2026-11-28',
                  }
                : a
            ),
            tasks: hydrated.tasks.filter((t) => t.id !== 'task_cs_oroc_slides'),
            dream: {
              ...hydrated.dream,
              milestones: hydrated.dream.milestones.flatMap((m) =>
                m.id === 'ms_oroc_ma'
                  ? [
                      {
                        id: 'ms_oroc',
                        label: 'Apresentação OROC — Grupo 14 (Contabilidade e Sociedade)',
                        done: true,
                      },
                      {
                        id: 'ms_ma_2',
                        label: 'Fazer 2.ª Frequência de Matemática Aplicada (16/12 · mín. 8,0)',
                        done: false,
                      },
                    ]
                  : [m]
              ),
            },
          };
        }

        return hydrated;
      }
    }

    // Preserve any user-created v2 data if they had already added disciplines
    const prevRaw = localStorage.getItem(PREV_ACADEMIC_STORAGE_KEY);
    if (prevRaw) {
      const prev = JSON.parse(prevRaw) as AcademicState;
      if (
        prev &&
        Array.isArray(prev.disciplines) &&
        prev.disciplines.length > 0 &&
        Array.isArray(prev.assessments) &&
        Array.isArray(prev.tasks) &&
        Array.isArray(prev.sessions)
      ) {
        return {
          ...prev,
          standaloneErrors: Array.isArray(prev.standaloneErrors) ? prev.standaloneErrors : [],
          dream: prev.dream ?? createStudentVaultState().dream,
        };
      }
    }
  } catch {
    // Fallback to student's ESGT vault baseline if localStorage is unavailable or corrupted
  }
  return createStudentVaultState();
}

function loadUiPrefs(): UiPreferences {
  try {
    const raw = localStorage.getItem(UI_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_UI_PREFS;
    const parsed = JSON.parse(raw) as Partial<UiPreferences>;
    const theme: ThemeId =
      parsed.theme === 'papel' || parsed.theme === 'sepia' || parsed.theme === 'noite'
        ? parsed.theme
        : 'papel';
    const primeTimeWindow: PrimeTimeWindow =
      parsed.primeTimeWindow === 'manha' ||
      parsed.primeTimeWindow === 'meio-dia' ||
      parsed.primeTimeWindow === 'tarde' ||
      parsed.primeTimeWindow === 'noite'
        ? parsed.primeTimeWindow
        : 'manha';

    const validBlocks = Array.isArray(parsed.primeTimeBlocks)
      ? parsed.primeTimeBlocks.filter(
          (b): b is PrimeTimeBlock =>
            Boolean(b) &&
            typeof b.id === 'string' &&
            typeof b.startHour === 'number' &&
            typeof b.endHour === 'number' &&
            b.startHour >= 0 &&
            b.startHour <= 23 &&
            b.endHour > b.startHour &&
            b.endHour <= 24
        )
      : null;

    const fallbackCfg = PRIME_TIME_CONFIG[primeTimeWindow];
    const primeTimeBlocks =
      validBlocks !== null
        ? validBlocks
        : [{ id: `pt_${primeTimeWindow}`, startHour: fallbackCfg.startHour, endHour: fallbackCfg.endHour }];

    const rawStylus = parsed.stylus;
    const stylus: StylusPreferences = {
      strokeMode: rawStylus?.strokeMode === 'pressure' ? 'pressure' : 'uniform',
      smoothing:
        rawStylus?.smoothing === 'off' || rawStylus?.smoothing === 'firm'
          ? rawStylus.smoothing
          : 'soft',
      lowLatency: typeof rawStylus?.lowLatency === 'boolean' ? rawStylus.lowLatency : true,
      delegatedInk: typeof rawStylus?.delegatedInk === 'boolean' ? rawStylus.delegatedInk : true,
      prediction: typeof rawStylus?.prediction === 'boolean' ? rawStylus.prediction : true,
      palmRejection:
        rawStylus?.palmRejection === 'stylus-only' || rawStylus?.palmRejection === 'off'
          ? rawStylus.palmRejection
          : 'auto',
      penEraserButton:
        typeof rawStylus?.penEraserButton === 'boolean' ? rawStylus.penEraserButton : true,
      offsetX:
        typeof rawStylus?.offsetX === 'number'
          ? Math.max(-12, Math.min(12, Math.round(rawStylus.offsetX)))
          : 0,
      offsetY:
        typeof rawStylus?.offsetY === 'number'
          ? Math.max(-12, Math.min(12, Math.round(rawStylus.offsetY)))
          : 0,
    };

    const validCyclePresets = Array.isArray(parsed.cyclePresets)
      ? parsed.cyclePresets
          .filter(
            (p): p is FocusCyclePreset =>
              Boolean(p) &&
              typeof p.id === 'string' &&
              typeof p.focusMinutes === 'number' &&
              typeof p.breakMinutes === 'number' &&
              typeof p.repeats === 'number' &&
              p.focusMinutes >= 5 &&
              p.focusMinutes <= 120 &&
              p.breakMinutes >= 0 &&
              p.breakMinutes <= 30 &&
              p.repeats >= 0 &&
              p.repeats <= 8
          )
          .slice(0, 6)
      : null;

    return {
      theme,
      themeConfirmed: Boolean(parsed.themeConfirmed),
      defaultFocusMinutes:
        typeof parsed.defaultFocusMinutes === 'number' && parsed.defaultFocusMinutes >= 10
          ? parsed.defaultFocusMinutes
          : 25,
      soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
      primeTimeWindow,
      primeTimeBlocks,
      stylus,
      cyclePresets:
        validCyclePresets && validCyclePresets.length > 0
          ? validCyclePresets
          : DEFAULT_CYCLE_PRESETS,
    };
  } catch {
    return DEFAULT_UI_PREFS;
  }
}

export interface FocusTimerState {
  phase: 'focus' | 'break';
  mode: 'countdown' | 'stopwatch';
  studyMode: StudyMode;
  showBreakOffer: boolean;
  focusMinutes: number;
  breakMinutes: number;
  repeats: number;
  currentCycle: number;
  targetMinutes: number;
  secondsLeft: number;
  isRunning: boolean;
  hasStarted: boolean;
  elapsedSeconds: number;
  accumulatedMs: number;
  runStartedAtMs: number | null;
  selectedTaskId: string;
  selectedDisciplineId: string;
}

export function useCadernoStore() {
  const [academic, setAcademic] = useState<AcademicState>(loadAcademicState);
  const [uiPrefs, setUiPrefs] = useState<UiPreferences>(loadUiPrefs);
  const [activeSection, setActiveSection] = useState<SectionId>('hoje');

  // Continuity navigation focus pointers (ephemeral UI navigation state)
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string | null>(null);
  const [selectedReviewKey, setSelectedReviewKey] = useState<string | null>(null);
  const [selectedDisciplineId, setSelectedDisciplineId] = useState<string | null>(null);

  // Persistent live focus timer across views
  const [timer, setTimer] = useState<FocusTimerState>(() => {
    const prefs = loadUiPrefs();
    const initial = loadAcademicState();
    const inPrime = getActivePrimeTimeBlock(prefs.primeTimeBlocks) !== null;
    const todayPending = initial.tasks.filter((t) => t.inToday && !t.completed);
    const firstTodayTask =
      (inPrime
        ? todayPending.find((t) => (t.cognitiveLoad ?? 'nobre') === 'nobre')
        : undefined) ?? todayPending[0];
    return {
      phase: 'focus',
      mode: 'countdown',
      studyMode: 'output',
      showBreakOffer: false,
      focusMinutes: prefs.defaultFocusMinutes,
      breakMinutes: 10,
      repeats: 0,
      currentCycle: 1,
      targetMinutes: prefs.defaultFocusMinutes,
      secondsLeft: prefs.defaultFocusMinutes * 60,
      isRunning: false,
      hasStarted: false,
      elapsedSeconds: 0,
      accumulatedMs: 0,
      runStartedAtMs: null,
      selectedTaskId: firstTodayTask?.id ?? '',
      selectedDisciplineId:
        firstTodayTask?.disciplineId ?? initial.disciplines[0]?.id ?? '',
    };
  });

  // Sync academic state to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(ACADEMIC_STORAGE_KEY, JSON.stringify(academic));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }, [academic]);

  // Sync separate UI preferences, DOM theme attribute & PWA titlebar theme-color
  useEffect(() => {
    try {
      localStorage.setItem(UI_PREFS_STORAGE_KEY, JSON.stringify(uiPrefs));
    } catch {
      // Ignore storage quota errors
    }
    document.documentElement.setAttribute('data-theme', uiPrefs.theme);
    if (uiPrefs.theme === 'noite') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    const themeColorMap: Record<ThemeId, string> = {
      papel: '#F8F8F6',
      sepia: '#F3EFE6',
      noite: '#111214',
    };
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', themeColorMap[uiPrefs.theme]);
    }
  }, [uiPrefs]);

  // Wall-clock accurate Focus Timer Tick (countdown & open stopwatch)
  useEffect(() => {
    if (!timer.isRunning) return;
    const interval = window.setInterval(() => {
      setTimer((prev) => {
        if (!prev.isRunning || prev.runStartedAtMs === null) return prev;
        const totalElapsedMs = prev.accumulatedMs + Math.max(0, Date.now() - prev.runStartedAtMs);

        if (prev.mode === 'stopwatch') {
          const elapsedSeconds = Math.floor(totalElapsedMs / 1000);
          if (elapsedSeconds === prev.elapsedSeconds) return prev;
          return {
            ...prev,
            elapsedSeconds,
          };
        }

        const totalTargetSeconds = prev.targetMinutes * 60;
        const elapsedSeconds = Math.min(totalTargetSeconds, Math.floor(totalElapsedMs / 1000));
        const secondsLeft = Math.max(0, totalTargetSeconds - elapsedSeconds);

        if (secondsLeft <= 0) {
          return {
            ...prev,
            secondsLeft: 0,
            elapsedSeconds: totalTargetSeconds,
            accumulatedMs: totalTargetSeconds * 1000,
            runStartedAtMs: null,
            isRunning: false,
          };
        }
        if (elapsedSeconds === prev.elapsedSeconds && secondsLeft === prev.secondsLeft) {
          return prev;
        }
        return {
          ...prev,
          secondsLeft,
          elapsedSeconds,
        };
      });
    }, 250);
    return () => window.clearInterval(interval);
  }, [timer.isRunning]);

  const activeSemester = useMemo(
    () => academic.semesters.find((s) => s.active) ?? academic.semesters[0] ?? null,
    [academic.semesters]
  );

  const reviewItems = useMemo(() => deriveUnifiedReviewItems(academic), [academic]);

  // --- UI Prefs Actions (Strictly local) ---
  const setTheme = useCallback((theme: ThemeId) => {
    setUiPrefs((prev) => ({ ...prev, theme }));
  }, []);

  const confirmTheme = useCallback((theme?: ThemeId) => {
    setUiPrefs((prev) => ({
      ...prev,
      theme: theme ?? prev.theme,
      themeConfirmed: true,
    }));
  }, []);

  const resetThemePrompt = useCallback(() => {
    setUiPrefs((prev) => ({ ...prev, themeConfirmed: false }));
  }, []);

  const setDefaultFocusMinutes = useCallback((minutes: number) => {
    setUiPrefs((prev) => ({ ...prev, defaultFocusMinutes: minutes }));
    setTimer((prev) => {
      if (prev.hasStarted) return prev;
      return {
        ...prev,
        focusMinutes: minutes,
        targetMinutes: minutes,
        secondsLeft: minutes * 60,
        currentCycle: 1,
      };
    });
  }, []);

  const setSoundEnabled = useCallback((soundEnabled: boolean) => {
    setUiPrefs((prev) => ({ ...prev, soundEnabled }));
  }, []);

  const setPrimeTimeWindow = useCallback((primeTimeWindow: PrimeTimeWindow) => {
    const cfg = PRIME_TIME_CONFIG[primeTimeWindow];
    setUiPrefs((prev) => ({
      ...prev,
      primeTimeWindow,
      primeTimeBlocks: [{ id: `pt_${primeTimeWindow}`, startHour: cfg.startHour, endHour: cfg.endHour }],
    }));
  }, []);

  const addPrimeTimeBlock = useCallback((startHour: number, endHour: number) => {
    const start = Math.max(0, Math.min(23, Math.round(startHour)));
    const end = Math.max(start + 1, Math.min(24, Math.round(endHour)));
    setUiPrefs((prev) => {
      if (prev.primeTimeBlocks.length >= 4) return prev;
      const next = [...prev.primeTimeBlocks, { id: createId('pt'), startHour: start, endHour: end }].sort(
        (a, b) => a.startHour - b.startHour
      );
      return { ...prev, primeTimeBlocks: next };
    });
  }, []);

  const updatePrimeTimeBlock = useCallback(
    (id: string, patch: { startHour?: number; endHour?: number }) => {
      setUiPrefs((prev) => ({
        ...prev,
        primeTimeBlocks: prev.primeTimeBlocks
          .map((b) => {
            if (b.id !== id) return b;
            let start = patch.startHour !== undefined ? Math.max(0, Math.min(23, patch.startHour)) : b.startHour;
            let end = patch.endHour !== undefined ? Math.max(1, Math.min(24, patch.endHour)) : b.endHour;
            if (end <= start) {
              if (patch.startHour !== undefined) end = Math.min(24, start + 1);
              else start = Math.max(0, end - 1);
            }
            return { ...b, startHour: start, endHour: end };
          })
          .sort((a, b) => a.startHour - b.startHour),
      }));
    },
    []
  );

  const removePrimeTimeBlock = useCallback((id: string) => {
    setUiPrefs((prev) => ({
      ...prev,
      primeTimeBlocks: prev.primeTimeBlocks.filter((b) => b.id !== id),
    }));
  }, []);

  const togglePrimeTimePreset = useCallback((startHour: number, endHour: number) => {
    setUiPrefs((prev) => {
      const existing = prev.primeTimeBlocks.find(
        (b) => b.startHour === startHour && b.endHour === endHour
      );
      if (existing) {
        return {
          ...prev,
          primeTimeBlocks: prev.primeTimeBlocks.filter((b) => b.id !== existing.id),
        };
      }
      if (prev.primeTimeBlocks.length >= 4) return prev;
      const next = [
        ...prev.primeTimeBlocks,
        { id: createId('pt'), startHour, endHour },
      ].sort((a, b) => a.startHour - b.startHour);
      return { ...prev, primeTimeBlocks: next };
    });
  }, []);

  const updateStylusPrefs = useCallback((patch: Partial<StylusPreferences>) => {
    setUiPrefs((prev) => ({
      ...prev,
      stylus: {
        ...prev.stylus,
        ...patch,
        offsetX:
          patch.offsetX !== undefined
            ? Math.max(-12, Math.min(12, Math.round(patch.offsetX)))
            : prev.stylus.offsetX,
        offsetY:
          patch.offsetY !== undefined
            ? Math.max(-12, Math.min(12, Math.round(patch.offsetY)))
            : prev.stylus.offsetY,
      },
    }));
  }, []);

  const resetStylusPrefs = useCallback(() => {
    setUiPrefs((prev) => ({
      ...prev,
      stylus: DEFAULT_STYLUS_PREFS,
    }));
  }, []);

  // --- Navigation with Continuity Context ---
  const navigateToCorrection = useCallback((assessmentId: string) => {
    setSelectedAssessmentId(assessmentId);
    setActiveSection('correcao');
  }, []);

  const navigateToReview = useCallback((errorKey?: string) => {
    if (errorKey) setSelectedReviewKey(errorKey);
    setActiveSection('revisao');
  }, []);

  const navigateToMaterial = useCallback((disciplineId?: string) => {
    if (disciplineId) setSelectedDisciplineId(disciplineId);
    setActiveSection('material');
  }, []);

  // --- Semesters & Disciplines (Material) ---
  const setActiveSemester = useCallback((semesterId: string) => {
    setAcademic((prev) => ({
      ...prev,
      semesters: prev.semesters.map((s) => ({ ...s, active: s.id === semesterId })),
    }));
  }, []);

  const addSemester = useCallback((name: string, startDate: string, endDate: string) => {
    const newSem: Semester = {
      id: createId('sem'),
      name: name.trim(),
      active: true,
      startDate,
      endDate,
    };
    setAcademic((prev) => ({
      ...prev,
      semesters: [newSem, ...prev.semesters.map((s) => ({ ...s, active: false }))],
    }));
  }, []);

  const addDiscipline = useCallback(
    (input: { semesterId: string; name: string; code: string; ects: number; topics: string[] }) => {
      const newDisc: Discipline = {
        id: createId('disc'),
        semesterId: input.semesterId,
        name: input.name.trim(),
        code: input.code.trim().toUpperCase(),
        ects: input.ects,
        topics: input.topics.map((t) => t.trim()).filter(Boolean),
      };
      setAcademic((prev) => ({
        ...prev,
        disciplines: [...prev.disciplines, newDisc],
      }));
      setSelectedDisciplineId(newDisc.id);
      setTimer((prev) =>
        !prev.hasStarted && !prev.selectedDisciplineId
          ? { ...prev, selectedDisciplineId: newDisc.id }
          : prev
      );
      return newDisc.id;
    },
    []
  );

  const addTopicToDiscipline = useCallback((disciplineId: string, topic: string) => {
    const clean = topic.trim();
    if (!clean) return;
    setAcademic((prev) => ({
      ...prev,
      disciplines: prev.disciplines.map((d) =>
        d.id === disciplineId && !d.topics.includes(clean)
          ? { ...d, topics: [...d.topics, clean] }
          : d
      ),
    }));
  }, []);

  const removeTopicFromDiscipline = useCallback((disciplineId: string, topic: string) => {
    setAcademic((prev) => ({
      ...prev,
      disciplines: prev.disciplines.map((d) =>
        d.id === disciplineId
          ? {
              ...d,
              topics: d.topics.filter((t) => t !== topic),
              completedTopics: (d.completedTopics ?? []).filter((t) => t !== topic),
            }
          : d
      ),
    }));
  }, []);

  const toggleTopicCompleted = useCallback((disciplineId: string, topic: string) => {
    setAcademic((prev) => ({
      ...prev,
      disciplines: prev.disciplines.map((d) => {
        if (d.id !== disciplineId) return d;
        const current = d.completedTopics ?? [];
        const exists = current.includes(topic);
        return {
          ...d,
          completedTopics: exists
            ? current.filter((t) => t !== topic)
            : [...current, topic],
        };
      }),
    }));
  }, []);

  const updateDisciplineWeeklyTarget = useCallback((disciplineId: string, hours: number) => {
    const clamped = Math.min(20, Math.max(0.5, Number(hours) || 1));
    setAcademic((prev) => ({
      ...prev,
      disciplines: prev.disciplines.map((d) =>
        d.id === disciplineId ? { ...d, weeklyTargetHours: clamped } : d
      ),
    }));
  }, []);

  const deleteDiscipline = useCallback((disciplineId: string) => {
    setAcademic((prev) => {
      const nextDisciplines = prev.disciplines.filter((d) => d.id !== disciplineId);
      setTimer((tPrev) => {
        if (tPrev.selectedDisciplineId !== disciplineId) return tPrev;
        return {
          ...tPrev,
          selectedDisciplineId: nextDisciplines[0]?.id ?? '',
          selectedTaskId: '',
        };
      });
      return {
        ...prev,
        disciplines: nextDisciplines,
        assessments: prev.assessments.filter((a) => a.disciplineId !== disciplineId),
        tasks: prev.tasks.filter((t) => t.disciplineId !== disciplineId),
        standaloneErrors: prev.standaloneErrors.filter((e) => e.disciplineId !== disciplineId),
      };
    });
  }, []);

  // --- Assessments & Questions (Material <-> Plano <-> Correção <-> Revisão) ---
  const addAssessment = useCallback(
    (input: {
      disciplineId: string;
      title: string;
      type: Assessment['type'];
      date: string;
      weight: number;
      maxScale?: number;
    }) => {
      const newAss: Assessment = {
        id: createId('ass'),
        disciplineId: input.disciplineId,
        title: input.title.trim(),
        type: input.type,
        date: input.date,
        weight: input.weight,
        maxScale: input.maxScale ?? 20,
        status: 'Agendada',
        questions: [],
      };
      setAcademic((prev) => ({
        ...prev,
        assessments: [...prev.assessments, newAss],
      }));
      return newAss.id;
    },
    []
  );

  const updateAssessment = useCallback(
    (assessmentId: string, patch: Partial<Pick<Assessment, 'title' | 'type' | 'date' | 'weight' | 'status'>>) => {
      setAcademic((prev) => ({
        ...prev,
        assessments: prev.assessments.map((a) =>
          a.id === assessmentId ? { ...a, ...patch } : a
        ),
      }));
    },
    []
  );

  const deleteAssessment = useCallback((assessmentId: string) => {
    setAcademic((prev) => ({
      ...prev,
      assessments: prev.assessments.filter((a) => a.id !== assessmentId),
    }));
  }, []);

  const addQuestionToAssessment = useCallback(
    (
      assessmentId: string,
      input: {
        label: string;
        topic: string;
        maxPoints: number;
        earnedPoints: number;
        hasError?: boolean;
        errorCategory?: ErrorCategory;
        errorNote?: string;
        correctApproach?: string;
      }
    ) => {
      const hasError = Boolean(input.hasError);
      const q: QuestionItem = {
        id: createId('q'),
        label: input.label.trim() || '1',
        topic: input.topic.trim(),
        maxPoints: Math.max(0.5, input.maxPoints),
        earnedPoints: Math.min(Math.max(0, input.earnedPoints), Math.max(0.5, input.maxPoints)),
        hasError,
        errorCategory: input.errorCategory ?? 'Conceito',
        errorNote: input.errorNote?.trim() ?? '',
        correctApproach: input.correctApproach?.trim() ?? '',
        reviewStatus: hasError ? 'Por rever' : 'Consolidado',
        reviewCount: 0,
        nextReviewDate: hasError ? getTodayIso() : undefined,
      };
      setAcademic((prev) => ({
        ...prev,
        assessments: prev.assessments.map((a) => {
          if (a.id !== assessmentId) return a;
          return {
            ...a,
            status: 'Corrigida',
            questions: [...a.questions, q],
          };
        }),
      }));
    },
    []
  );

  const updateQuestion = useCallback(
    (assessmentId: string, questionId: string, patch: Partial<QuestionItem>) => {
      setAcademic((prev) => ({
        ...prev,
        assessments: prev.assessments.map((a) => {
          if (a.id !== assessmentId) return a;
          return {
            ...a,
            status: 'Corrigida',
            questions: a.questions.map((q) => {
              if (q.id !== questionId) return q;
              const next = { ...q, ...patch };
              // Clamp earnedPoints safely within [0, maxPoints]
              next.maxPoints = Math.max(0.5, next.maxPoints);
              next.earnedPoints = Math.min(Math.max(0, next.earnedPoints), next.maxPoints);
              // When flagging an error for the first time, put it cleanly in the Revisão queue
              if (patch.hasError === true && !q.hasError) {
                next.reviewStatus = 'Por rever';
                next.nextReviewDate = getTodayIso();
              }
              return next;
            }),
          };
        }),
      }));
    },
    []
  );

  const deleteQuestion = useCallback((assessmentId: string, questionId: string) => {
    setAcademic((prev) => ({
      ...prev,
      assessments: prev.assessments.map((a) =>
        a.id === assessmentId
          ? { ...a, questions: a.questions.filter((q) => q.id !== questionId) }
          : a
      ),
    }));
  }, []);

  // --- Revisão (Updates original source directly, zero duplication) ---
  const updateReviewItem = useCallback(
    (
      item: UnifiedReviewItem,
      patch: {
        reviewStatus?: ReviewStatus;
        errorNote?: string;
        correctApproach?: string;
        errorCategory?: ErrorCategory;
        incrementReview?: boolean;
        nextReviewDays?: number;
      }
    ) => {
      const today = getTodayIso();
      const nextDate =
        patch.nextReviewDays !== undefined ? addDaysIso(today, patch.nextReviewDays) : undefined;

      if (item.sourceType === 'assessment' && item.assessmentId && item.questionId) {
        setAcademic((prev) => ({
          ...prev,
          assessments: prev.assessments.map((a) => {
            if (a.id !== item.assessmentId) return a;
            return {
              ...a,
              questions: a.questions.map((q) => {
                if (q.id !== item.questionId) return q;
                return {
                  ...q,
                  reviewStatus: patch.reviewStatus ?? q.reviewStatus,
                  errorNote: patch.errorNote !== undefined ? patch.errorNote : q.errorNote,
                  correctApproach:
                    patch.correctApproach !== undefined ? patch.correctApproach : q.correctApproach,
                  errorCategory: patch.errorCategory ?? q.errorCategory,
                  reviewCount: patch.incrementReview ? q.reviewCount + 1 : q.reviewCount,
                  lastReviewedAt: patch.incrementReview ? today : q.lastReviewedAt,
                  nextReviewDate: nextDate ?? q.nextReviewDate,
                };
              }),
            };
          }),
        }));
      } else if (item.sourceType === 'standalone' && item.standaloneId) {
        setAcademic((prev) => ({
          ...prev,
          standaloneErrors: prev.standaloneErrors.map((e) => {
            if (e.id !== item.standaloneId) return e;
            return {
              ...e,
              reviewStatus: patch.reviewStatus ?? e.reviewStatus,
              errorNote: patch.errorNote !== undefined ? patch.errorNote : e.errorNote,
              correctApproach:
                patch.correctApproach !== undefined ? patch.correctApproach : e.correctApproach,
              errorCategory: patch.errorCategory ?? e.errorCategory,
              reviewCount: patch.incrementReview ? e.reviewCount + 1 : e.reviewCount,
              lastReviewedAt: patch.incrementReview ? today : e.lastReviewedAt,
              nextReviewDate: nextDate ?? e.nextReviewDate,
            };
          }),
        }));
      }
    },
    []
  );

  const gradeReviewItem = useCallback((item: UnifiedReviewItem, grade: SrsGrade) => {
    const today = getTodayIso();
    const schedule = computeSrsSchedule(
      {
        intervalDays: item.intervalDays,
        easeFactor: item.easeFactor,
        reviewCount: item.reviewCount,
      },
      grade
    );

    if (item.sourceType === 'assessment' && item.assessmentId && item.questionId) {
      setAcademic((prev) => ({
        ...prev,
        assessments: prev.assessments.map((a) => {
          if (a.id !== item.assessmentId) return a;
          return {
            ...a,
            questions: a.questions.map((q) =>
              q.id === item.questionId
                ? {
                    ...q,
                    reviewStatus: schedule.reviewStatus,
                    reviewCount: q.reviewCount + 1,
                    lastReviewedAt: today,
                    nextReviewDate: schedule.nextReviewDate,
                    intervalDays: schedule.nextIntervalDays,
                    easeFactor: schedule.nextEaseFactor,
                  }
                : q
            ),
          };
        }),
      }));
    } else if (item.sourceType === 'standalone' && item.standaloneId) {
      setAcademic((prev) => ({
        ...prev,
        standaloneErrors: prev.standaloneErrors.map((e) =>
          e.id === item.standaloneId
            ? {
                ...e,
                reviewStatus: schedule.reviewStatus,
                reviewCount: e.reviewCount + 1,
                lastReviewedAt: today,
                nextReviewDate: schedule.nextReviewDate,
                intervalDays: schedule.nextIntervalDays,
                easeFactor: schedule.nextEaseFactor,
              }
            : e
        ),
      }));
    }

    return schedule;
  }, []);

  const addStandaloneError = useCallback(
    (input: {
      disciplineId: string;
      topic: string;
      sourceLabel: string;
      errorCategory: ErrorCategory;
      errorNote: string;
      correctApproach: string;
    }) => {
      const today = getTodayIso();
      const newErr: StandaloneError = {
        id: createId('err'),
        disciplineId: input.disciplineId,
        topic: input.topic.trim(),
        sourceLabel: input.sourceLabel.trim() || 'Registo de estudo',
        errorCategory: input.errorCategory,
        errorNote: input.errorNote.trim(),
        correctApproach: input.correctApproach.trim(),
        reviewStatus: 'Por rever',
        reviewCount: 0,
        createdAt: today,
        nextReviewDate: today,
      };
      setAcademic((prev) => ({
        ...prev,
        standaloneErrors: [newErr, ...prev.standaloneErrors],
      }));
      setSelectedReviewKey(`standalone:${newErr.id}`);
    },
    []
  );

  // --- Tasks (Plano <-> Hoje <-> Revisão) ---
  const addTask = useCallback(
    (input: {
      title: string;
      disciplineId: string;
      dueDate: string;
      estimatedMinutes: number;
      inToday?: boolean;
      assessmentId?: string;
      linkedErrorKey?: string;
      cognitiveLoad?: CognitiveLoad;
    }) => {
      const today = getTodayIso();
      const newTask: StudyTask = {
        id: createId('task'),
        title: input.title.trim(),
        disciplineId: input.disciplineId,
        assessmentId: input.assessmentId,
        linkedErrorKey: input.linkedErrorKey,
        dueDate: input.dueDate,
        estimatedMinutes: Math.max(5, input.estimatedMinutes),
        completed: false,
        inToday: input.inToday ?? input.dueDate === today,
        cognitiveLoad: input.cognitiveLoad ?? 'nobre',
      };
      setAcademic((prev) => ({
        ...prev,
        tasks: [newTask, ...prev.tasks],
      }));
      return newTask.id;
    },
    []
  );

  const toggleTaskComplete = useCallback((taskId: string) => {
    setAcademic((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              completed: !t.completed,
              completedAt: !t.completed ? new Date().toISOString() : undefined,
            }
          : t
      ),
    }));
  }, []);

  const completeTaskWithNextStep = useCallback((taskId: string, nextStep?: string) => {
    const cleanNext = nextStep?.trim() || undefined;
    setAcademic((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              completed: true,
              completedAt: new Date().toISOString(),
              nextStep: cleanNext,
            }
          : t
      ),
    }));
  }, []);

  const toggleTaskInToday = useCallback((taskId: string) => {
    const today = getTodayIso();
    setAcademic((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              inToday: !t.inToday,
              dueDate: !t.inToday ? today : t.dueDate,
            }
          : t
      ),
    }));
  }, []);

  const toggleTaskCognitiveLoad = useCallback((taskId: string) => {
    setAcademic((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              cognitiveLoad: (t.cognitiveLoad ?? 'nobre') === 'nobre' ? 'leve' : 'nobre',
            }
          : t
      ),
    }));
  }, []);

  const deleteTask = useCallback((taskId: string) => {
    setAcademic((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }));
  }, []);

  const applyInterleavedPlanToToday = useCallback(
    (
      blocks: Array<{
        disciplineId: string;
        taskId?: string;
        title: string;
        estimatedMinutes: number;
        cognitiveLoad: CognitiveLoad;
      }>
    ) => {
      if (blocks.length === 0) return;
      const today = getTodayIso();

      setAcademic((prev) => {
        const taskById = new Map(prev.tasks.map((t) => [t.id, t]));
        const orderedIds = new Set<string>();
        const orderedTasks: StudyTask[] = [];

        for (const block of blocks) {
          if (block.taskId && taskById.has(block.taskId) && !orderedIds.has(block.taskId)) {
            const existing = taskById.get(block.taskId)!;
            orderedIds.add(existing.id);
            orderedTasks.push({
              ...existing,
              inToday: true,
              dueDate: existing.dueDate < today ? existing.dueDate : today,
            });
            continue;
          }

          // Avoid duplicate pending task with identical title & discipline
          const matchingExisting = prev.tasks.find(
            (t) =>
              !t.completed &&
              !orderedIds.has(t.id) &&
              t.disciplineId === block.disciplineId &&
              t.title.trim().toLowerCase() === block.title.trim().toLowerCase()
          );
          if (matchingExisting) {
            orderedIds.add(matchingExisting.id);
            orderedTasks.push({
              ...matchingExisting,
              inToday: true,
              dueDate: matchingExisting.dueDate < today ? matchingExisting.dueDate : today,
            });
            continue;
          }

          const created: StudyTask = {
            id: createId('task'),
            title: block.title.trim(),
            disciplineId: block.disciplineId,
            dueDate: today,
            estimatedMinutes: Math.max(5, Math.round(block.estimatedMinutes)),
            completed: false,
            inToday: true,
            cognitiveLoad: block.cognitiveLoad,
          };
          orderedIds.add(created.id);
          orderedTasks.push(created);
        }

        const remaining = prev.tasks.filter((t) => !orderedIds.has(t.id));
        return {
          ...prev,
          tasks: [...orderedTasks, ...remaining],
        };
      });
    },
    []
  );

  // --- Focus Sessions (Hoje -> Desempenho) ---
  const logFocusSession = useCallback(
    (input: {
      disciplineId: string;
      taskId?: string;
      durationMinutes: number;
      durationSeconds?: number;
      studyMode?: StudyMode;
      nextStep?: string;
      note?: string;
      interrupted?: boolean;
      interruptionReason?: string;
    }) => {
      const secs =
        typeof input.durationSeconds === 'number'
          ? Math.max(0, Math.round(input.durationSeconds))
          : Math.max(0, Math.round(input.durationMinutes * 60));
      if (secs <= 0) return;
      const mins = Number((secs / 60).toFixed(2));
      const newSession: FocusSession = {
        id: createId('ses'),
        disciplineId: input.disciplineId,
        taskId: input.taskId || undefined,
        startedAt: new Date().toISOString(),
        durationMinutes: mins,
        durationSeconds: secs,
        studyMode: input.studyMode ?? 'output',
        nextStep: input.nextStep?.trim() || undefined,
        note: input.note?.trim() || undefined,
        interrupted: input.interrupted || undefined,
        interruptionReason: input.interruptionReason?.trim() || undefined,
      };
      setAcademic((prev) => ({
        ...prev,
        sessions: [newSession, ...prev.sessions],
      }));
    },
    []
  );

  const clearDisciplineNextStep = useCallback((disciplineId: string) => {
    setAcademic((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) =>
        s.disciplineId === disciplineId && s.nextStep ? { ...s, nextStep: undefined } : s
      ),
      tasks: prev.tasks.map((t) =>
        t.disciplineId === disciplineId && t.nextStep ? { ...t, nextStep: undefined } : t
      ),
    }));
  }, []);

  // Handle natural countdown completion (multi-cycle Focus <-> Break + session logging)
  useEffect(() => {
    if (
      !timer.hasStarted ||
      timer.isRunning ||
      timer.mode !== 'countdown' ||
      timer.secondsLeft > 0
    ) {
      return;
    }

    if (uiPrefs.soundEnabled) {
      playSubtleChime();
    }

    const totalCycles = timer.repeats + 1;

    if (timer.phase === 'focus') {
      const exactSeconds = timer.targetMinutes * 60;
      const discId =
        timer.selectedDisciplineId || academic.disciplines[0]?.id || '';
      logFocusSession({
        disciplineId: discId,
        taskId: timer.selectedTaskId || undefined,
        durationMinutes: timer.targetMinutes,
        durationSeconds: exactSeconds,
        studyMode: timer.studyMode,
      });

      const hasMoreCycles = timer.currentCycle < totalCycles;

      if (hasMoreCycles && timer.breakMinutes > 0) {
        setTimer((prev) => ({
          ...prev,
          phase: 'break',
          mode: 'countdown',
          showBreakOffer: false,
          targetMinutes: prev.breakMinutes,
          secondsLeft: prev.breakMinutes * 60,
          isRunning: true,
          hasStarted: true,
          elapsedSeconds: 0,
          accumulatedMs: 0,
          runStartedAtMs: Date.now(),
        }));
      } else if (hasMoreCycles && timer.breakMinutes === 0) {
        setTimer((prev) => ({
          ...prev,
          phase: 'focus',
          mode: 'countdown',
          currentCycle: prev.currentCycle + 1,
          showBreakOffer: false,
          targetMinutes: prev.focusMinutes,
          secondsLeft: prev.focusMinutes * 60,
          isRunning: true,
          hasStarted: true,
          elapsedSeconds: 0,
          accumulatedMs: 0,
          runStartedAtMs: Date.now(),
        }));
      } else {
        setTimer((prev) => ({
          ...prev,
          phase: 'focus',
          currentCycle: 1,
          targetMinutes: prev.focusMinutes,
          secondsLeft: prev.focusMinutes * 60,
          isRunning: false,
          hasStarted: false,
          elapsedSeconds: 0,
          accumulatedMs: 0,
          runStartedAtMs: null,
          showBreakOffer: true,
        }));
      }
    } else {
      const hasNextCycle = timer.currentCycle < totalCycles;
      if (hasNextCycle) {
        setTimer((prev) => ({
          ...prev,
          phase: 'focus',
          mode: 'countdown',
          currentCycle: prev.currentCycle + 1,
          targetMinutes: prev.focusMinutes,
          secondsLeft: prev.focusMinutes * 60,
          isRunning: true,
          hasStarted: true,
          elapsedSeconds: 0,
          accumulatedMs: 0,
          runStartedAtMs: Date.now(),
          showBreakOffer: false,
        }));
      } else {
        setTimer((prev) => ({
          ...prev,
          phase: 'focus',
          mode: 'countdown',
          currentCycle: 1,
          targetMinutes: prev.focusMinutes,
          secondsLeft: prev.focusMinutes * 60,
          isRunning: false,
          hasStarted: false,
          elapsedSeconds: 0,
          accumulatedMs: 0,
          runStartedAtMs: null,
          showBreakOffer: false,
        }));
      }
    }
  }, [
    timer.hasStarted,
    timer.isRunning,
    timer.mode,
    timer.secondsLeft,
    timer.phase,
    timer.targetMinutes,
    timer.focusMinutes,
    timer.breakMinutes,
    timer.repeats,
    timer.currentCycle,
    timer.selectedDisciplineId,
    timer.selectedTaskId,
    timer.studyMode,
    academic.disciplines,
    uiPrefs.soundEnabled,
    logFocusSession,
  ]);

  const selectTimerDuration = useCallback((minutes: number) => {
    const clamped = Math.max(5, Math.min(120, Math.round(minutes)));
    setTimer((prev) => ({
      ...prev,
      phase: 'focus',
      mode: 'countdown',
      showBreakOffer: false,
      focusMinutes: clamped,
      currentCycle: 1,
      targetMinutes: clamped,
      secondsLeft: clamped * 60,
      isRunning: false,
      hasStarted: false,
      elapsedSeconds: 0,
      accumulatedMs: 0,
      runStartedAtMs: null,
    }));
  }, []);

  const configureFocusCycle = useCallback(
    (patch: { focusMinutes?: number; breakMinutes?: number; repeats?: number }) => {
      setTimer((prev) => {
        if (prev.hasStarted) return prev;
        const focusMinutes =
          patch.focusMinutes !== undefined
            ? Math.max(5, Math.min(120, Math.round(patch.focusMinutes)))
            : prev.focusMinutes;
        const breakMinutes =
          patch.breakMinutes !== undefined
            ? Math.max(0, Math.min(30, Math.round(patch.breakMinutes)))
            : prev.breakMinutes;
        const repeats =
          patch.repeats !== undefined
            ? Math.max(0, Math.min(8, Math.round(patch.repeats)))
            : prev.repeats;
        return {
          ...prev,
          phase: 'focus',
          mode: 'countdown',
          showBreakOffer: false,
          focusMinutes,
          breakMinutes,
          repeats,
          currentCycle: 1,
          targetMinutes: focusMinutes,
          secondsLeft: focusMinutes * 60,
          isRunning: false,
          hasStarted: false,
          elapsedSeconds: 0,
          accumulatedMs: 0,
          runStartedAtMs: null,
        };
      });
    },
    []
  );

  const applyFocusCyclePreset = useCallback(
    (preset: { focusMinutes: number; breakMinutes: number; repeats: number }) => {
      configureFocusCycle(preset);
    },
    [configureFocusCycle]
  );

  const saveFocusCyclePreset = useCallback(() => {
    setUiPrefs((prev) => {
      const exists = prev.cyclePresets.some(
        (p) =>
          p.focusMinutes === timer.focusMinutes &&
          p.breakMinutes === timer.breakMinutes &&
          p.repeats === timer.repeats
      );
      if (exists) return prev;
      const created: FocusCyclePreset = {
        id: createId('cy'),
        focusMinutes: timer.focusMinutes,
        breakMinutes: timer.breakMinutes,
        repeats: timer.repeats,
      };
      return {
        ...prev,
        cyclePresets: [created, ...prev.cyclePresets].slice(0, 6),
      };
    });
  }, [timer.focusMinutes, timer.breakMinutes, timer.repeats]);

  const removeFocusCyclePreset = useCallback((id: string) => {
    setUiPrefs((prev) => ({
      ...prev,
      cyclePresets: prev.cyclePresets.filter((p) => p.id !== id),
    }));
  }, []);

  const selectStopwatchMode = useCallback(() => {
    setTimer((prev) => ({
      ...prev,
      phase: 'focus',
      mode: 'stopwatch',
      showBreakOffer: false,
      currentCycle: 1,
      isRunning: false,
      hasStarted: false,
      elapsedSeconds: 0,
      accumulatedMs: 0,
      runStartedAtMs: null,
    }));
  }, []);

  const setTimerStudyMode = useCallback((studyMode: StudyMode) => {
    setTimer((prev) => ({
      ...prev,
      studyMode,
    }));
  }, []);

  const startBreakTimer = useCallback((minutes: number) => {
    const mins = Math.max(1, Math.min(30, Math.round(minutes)));
    setTimer((prev) => ({
      ...prev,
      phase: 'break',
      mode: 'countdown',
      showBreakOffer: false,
      targetMinutes: mins,
      secondsLeft: mins * 60,
      isRunning: true,
      hasStarted: true,
      elapsedSeconds: 0,
      accumulatedMs: 0,
      runStartedAtMs: Date.now(),
    }));
  }, []);

  const endBreakTimer = useCallback(() => {
    setTimer((prev) => {
      const totalCycles = prev.repeats + 1;
      const hasNextCycle = prev.currentCycle < totalCycles;
      if (hasNextCycle) {
        return {
          ...prev,
          phase: 'focus',
          mode: 'countdown',
          showBreakOffer: false,
          currentCycle: prev.currentCycle + 1,
          targetMinutes: prev.focusMinutes,
          secondsLeft: prev.focusMinutes * 60,
          isRunning: true,
          hasStarted: true,
          elapsedSeconds: 0,
          accumulatedMs: 0,
          runStartedAtMs: Date.now(),
        };
      }
      return {
        ...prev,
        phase: 'focus',
        mode: 'countdown',
        showBreakOffer: false,
        currentCycle: 1,
        targetMinutes: prev.focusMinutes,
        secondsLeft: prev.focusMinutes * 60,
        isRunning: false,
        hasStarted: false,
        elapsedSeconds: 0,
        accumulatedMs: 0,
        runStartedAtMs: null,
      };
    });
  }, []);

  const dismissBreakOffer = useCallback(() => {
    setTimer((prev) => ({
      ...prev,
      showBreakOffer: false,
    }));
  }, []);

  const focusDisciplineNow = useCallback((disciplineId: string, taskId?: string) => {
    setTimer((prev) => {
      if (prev.hasStarted) return prev;
      return {
        ...prev,
        selectedDisciplineId: disciplineId,
        selectedTaskId: taskId ?? '',
        showBreakOffer: false,
      };
    });
    setActiveSection('hoje');
  }, []);

  const selectTimerTask = useCallback(
    (taskId: string) => {
      const task = academic.tasks.find((t) => t.id === taskId);
      setTimer((prev) => ({
        ...prev,
        selectedTaskId: taskId,
        selectedDisciplineId: task ? task.disciplineId : prev.selectedDisciplineId,
      }));
    },
    [academic.tasks]
  );

  const selectTimerDiscipline = useCallback((disciplineId: string) => {
    setTimer((prev) => ({
      ...prev,
      selectedDisciplineId: disciplineId,
      selectedTaskId: '',
    }));
  }, []);

  const toggleTimerRunning = useCallback(() => {
    const now = Date.now();
    setTimer((prev) => {
      if (prev.isRunning) {
        const addedMs = prev.runStartedAtMs ? Math.max(0, now - prev.runStartedAtMs) : 0;
        const nextAccumMs = prev.accumulatedMs + addedMs;
        if (prev.mode === 'stopwatch') {
          return {
            ...prev,
            isRunning: false,
            accumulatedMs: nextAccumMs,
            runStartedAtMs: null,
            elapsedSeconds: Math.floor(nextAccumMs / 1000),
          };
        }
        const totalTargetSeconds = prev.targetMinutes * 60;
        const elapsedSeconds = Math.min(totalTargetSeconds, Math.floor(nextAccumMs / 1000));
        return {
          ...prev,
          isRunning: false,
          accumulatedMs: nextAccumMs,
          runStartedAtMs: null,
          elapsedSeconds,
          secondsLeft: Math.max(0, totalTargetSeconds - elapsedSeconds),
        };
      }
      return {
        ...prev,
        isRunning: true,
        hasStarted: true,
        showBreakOffer: false,
        runStartedAtMs: now,
      };
    });
  }, []);

  const pauseTimer = useCallback(() => {
    const now = Date.now();
    setTimer((prev) => {
      if (!prev.isRunning) return prev;
      const addedMs = prev.runStartedAtMs ? Math.max(0, now - prev.runStartedAtMs) : 0;
      const nextAccumMs = prev.accumulatedMs + addedMs;
      if (prev.mode === 'stopwatch') {
        return {
          ...prev,
          isRunning: false,
          accumulatedMs: nextAccumMs,
          runStartedAtMs: null,
          elapsedSeconds: Math.floor(nextAccumMs / 1000),
        };
      }
      const totalTargetSeconds = prev.targetMinutes * 60;
      const elapsedSeconds = Math.min(totalTargetSeconds, Math.floor(nextAccumMs / 1000));
      return {
        ...prev,
        isRunning: false,
        accumulatedMs: nextAccumMs,
        runStartedAtMs: null,
        elapsedSeconds,
        secondsLeft: Math.max(0, totalTargetSeconds - elapsedSeconds),
      };
    });
  }, []);

  const resetTimer = useCallback(() => {
    setTimer((prev) => ({
      ...prev,
      phase: 'focus',
      showBreakOffer: false,
      currentCycle: 1,
      targetMinutes: prev.focusMinutes,
      secondsLeft: prev.focusMinutes * 60,
      isRunning: false,
      hasStarted: false,
      elapsedSeconds: 0,
      accumulatedMs: 0,
      runStartedAtMs: null,
    }));
  }, []);

  const finishAndLogTimer = useCallback(
    (options?: {
      note?: string;
      nextStep?: string;
      interrupted?: boolean;
      interruptionReason?: string;
      completeSelectedTask?: boolean;
    }) => {
      if (timer.phase === 'break') {
        endBreakTimer();
        return 0;
      }

      const now = Date.now();
      const liveAddedMs =
        timer.isRunning && timer.runStartedAtMs ? Math.max(0, now - timer.runStartedAtMs) : 0;
      const totalElapsedMs = timer.accumulatedMs + liveAddedMs;
      const rawSeconds = Math.round(totalElapsedMs / 1000);
      const exactSeconds =
        timer.mode === 'stopwatch'
          ? rawSeconds
          : Math.min(timer.targetMinutes * 60, rawSeconds);

      if (exactSeconds > 0) {
        const discId =
          timer.selectedDisciplineId || academic.disciplines[0]?.id || '';
        logFocusSession({
          disciplineId: discId,
          taskId: timer.selectedTaskId || undefined,
          durationMinutes: exactSeconds / 60,
          durationSeconds: exactSeconds,
          studyMode: timer.studyMode,
          nextStep: options?.nextStep,
          note: options?.note,
          interrupted: options?.interrupted,
          interruptionReason: options?.interruptionReason,
        });
        if (uiPrefs.soundEnabled) {
          playSubtleChime();
        }
      }

      if (options?.completeSelectedTask && timer.selectedTaskId) {
        completeTaskWithNextStep(timer.selectedTaskId, options.nextStep);
      }

      setTimer((prev) => ({
        ...prev,
        phase: 'focus',
        currentCycle: 1,
        targetMinutes: prev.focusMinutes,
        secondsLeft: prev.focusMinutes * 60,
        isRunning: false,
        hasStarted: false,
        elapsedSeconds: 0,
        accumulatedMs: 0,
        runStartedAtMs: null,
        showBreakOffer: exactSeconds > 0,
      }));
      return exactSeconds;
    },
    [
      timer,
      academic.disciplines,
      logFocusSession,
      completeTaskWithNextStep,
      endBreakTimer,
      uiPrefs.soundEnabled,
    ]
  );

  // --- Dream Goal (Sonho) ---
  const updateDream = useCallback((patch: Partial<DreamGoal>) => {
    setAcademic((prev) => ({
      ...prev,
      dream: { ...prev.dream, ...patch },
    }));
  }, []);

  const toggleDreamMilestone = useCallback((milestoneId: string) => {
    setAcademic((prev) => ({
      ...prev,
      dream: {
        ...prev.dream,
        milestones: prev.dream.milestones.map((m) =>
          m.id === milestoneId ? { ...m, done: !m.done } : m
        ),
      },
    }));
  }, []);

  const addDreamMilestone = useCallback((label: string) => {
    const clean = label.trim();
    if (!clean) return;
    setAcademic((prev) => ({
      ...prev,
      dream: {
        ...prev.dream,
        milestones: [...prev.dream.milestones, { id: createId('ms'), label: clean, done: false }],
      },
    }));
  }, []);

  const removeDreamMilestone = useCallback((milestoneId: string) => {
    setAcademic((prev) => ({
      ...prev,
      dream: {
        ...prev.dream,
        milestones: prev.dream.milestones.filter((m) => m.id !== milestoneId),
      },
    }));
  }, []);

  // --- Data Management (Configurações) ---
  const exportAcademicJson = useCallback(() => {
    const payload = JSON.stringify(academic, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `caderno-dados-${getTodayIso()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [academic]);

  const importAcademicJson = useCallback((rawText: string): { ok: boolean; message: string } => {
    try {
      const parsed = JSON.parse(rawText) as AcademicState;
      if (
        !parsed ||
        !Array.isArray(parsed.semesters) ||
        !Array.isArray(parsed.disciplines) ||
        !Array.isArray(parsed.assessments) ||
        !Array.isArray(parsed.tasks) ||
        !Array.isArray(parsed.sessions)
      ) {
        return { ok: false, message: 'Formato de ficheiro inválido.' };
      }
      setAcademic({
        ...parsed,
        standaloneErrors: Array.isArray(parsed.standaloneErrors) ? parsed.standaloneErrors : [],
        dream: parsed.dream ?? createEmptyAcademicState().dream,
      });
      return { ok: true, message: 'Dados importados com sucesso.' };
    } catch {
      return { ok: false, message: 'Não foi possível ler o ficheiro JSON.' };
    }
  }, []);

  const clearAllAcademicData = useCallback(() => {
    setAcademic(createEmptyAcademicState());
    setSelectedDisciplineId(null);
    setSelectedAssessmentId(null);
    setSelectedReviewKey(null);
    setTimer((prev) => ({
      ...prev,
      selectedDisciplineId: '',
      selectedTaskId: '',
    }));
  }, []);

  const restoreStudentVaultData = useCallback(() => {
    const fresh = createStudentVaultState();
    setAcademic(fresh);
    setSelectedDisciplineId(fresh.disciplines[0]?.id ?? null);
    setSelectedAssessmentId(null);
    setSelectedReviewKey(null);
    const firstTodayTask = fresh.tasks.find((t) => t.inToday && !t.completed);
    setTimer((prev) =>
      prev.hasStarted
        ? prev
        : {
            ...prev,
            selectedTaskId: firstTodayTask?.id ?? '',
            selectedDisciplineId:
              firstTodayTask?.disciplineId ?? fresh.disciplines[0]?.id ?? '',
          }
    );
  }, []);

  return {
    academic,
    uiPrefs,
    activeSection,
    setActiveSection,
    activeSemester,
    reviewItems,
    selectedAssessmentId,
    setSelectedAssessmentId,
    selectedReviewKey,
    setSelectedReviewKey,
    selectedDisciplineId,
    setSelectedDisciplineId,
    navigateToCorrection,
    navigateToReview,
    navigateToMaterial,
    setTheme,
    confirmTheme,
    resetThemePrompt,
    setDefaultFocusMinutes,
    setSoundEnabled,
    setPrimeTimeWindow,
    addPrimeTimeBlock,
    updatePrimeTimeBlock,
    removePrimeTimeBlock,
    togglePrimeTimePreset,
    updateStylusPrefs,
    resetStylusPrefs,
    setActiveSemester,
    addSemester,
    addDiscipline,
    addTopicToDiscipline,
    removeTopicFromDiscipline,
    toggleTopicCompleted,
    updateDisciplineWeeklyTarget,
    deleteDiscipline,
    addAssessment,
    updateAssessment,
    deleteAssessment,
    addQuestionToAssessment,
    updateQuestion,
    deleteQuestion,
    updateReviewItem,
    gradeReviewItem,
    addStandaloneError,
    addTask,
    toggleTaskComplete,
    completeTaskWithNextStep,
    toggleTaskInToday,
    toggleTaskCognitiveLoad,
    deleteTask,
    applyInterleavedPlanToToday,
    logFocusSession,
    clearDisciplineNextStep,
    timer,
    selectTimerDuration,
    configureFocusCycle,
    applyFocusCyclePreset,
    saveFocusCyclePreset,
    removeFocusCyclePreset,
    selectStopwatchMode,
    setTimerStudyMode,
    startBreakTimer,
    endBreakTimer,
    dismissBreakOffer,
    focusDisciplineNow,
    selectTimerTask,
    selectTimerDiscipline,
    toggleTimerRunning,
    pauseTimer,
    resetTimer,
    finishAndLogTimer,
    updateDream,
    toggleDreamMilestone,
    addDreamMilestone,
    removeDreamMilestone,
    exportAcademicJson,
    importAcademicJson,
    clearAllAcademicData,
    restoreStudentVaultData,
  };
}

export type CadernoStore = ReturnType<typeof useCadernoStore>;
