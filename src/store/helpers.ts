import {
  AcademicState,
  Assessment,
  CognitiveLoad,
  Discipline,
  FocusSession,
  PrimeTimeBlock,
  PrimeTimeWindow,
  ReviewStatus,
  SrsGrade,
  StudyTask,
  UnifiedReviewItem,
} from './types';

export function toIsoDate(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getTodayIso(): string {
  return toIsoDate(new Date());
}

export function addDaysIso(baseIso: string, deltaDays: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + deltaDays);
  return toIsoDate(dt);
}

export function diffDaysFromToday(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatLongDatePt(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const formatted = new Intl.DateTimeFormat('pt-PT', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(dt);
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

export function formatShortDatePt(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('pt-PT', {
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

export function formatRelativeDaysPt(isoDate: string): string {
  const diff = diffDaysFromToday(isoDate);
  if (diff === 0) return 'Hoje';
  if (diff === 1) return 'Amanhã';
  if (diff === -1) return 'Ontem';
  if (diff > 1) return `Em ${diff} dias`;
  return `Há ${Math.abs(diff)} dias`;
}

export function formatDurationPt(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} min`;
  if (m === 0) return `${h} h`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatDurationSecondsPt(totalSeconds: number): string {
  const secs = Math.max(0, Math.floor(totalSeconds));
  if (secs < 60) return `${secs} s`;
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h === 0) {
    return s > 0 && m < 10 ? `${m}m ${String(s).padStart(2, '0')}s` : `${m} min`;
  }
  if (m === 0) return `${h} h`;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function getSessionSeconds(session: {
  durationMinutes: number;
  durationSeconds?: number;
}): number {
  if (typeof session.durationSeconds === 'number' && session.durationSeconds >= 0) {
    return session.durationSeconds;
  }
  return Math.max(0, Math.round(session.durationMinutes * 60));
}

export function formatGradePt(grade: number | null): string {
  if (grade === null || Number.isNaN(grade)) return '—';
  return grade.toFixed(1).replace('.', ',');
}

export function computeAssessmentScore(assessment: Assessment): {
  grade: number | null;
  earnedTotal: number;
  maxTotal: number;
  errorCount: number;
} {
  if (!assessment.questions || assessment.questions.length === 0) {
    return { grade: null, earnedTotal: 0, maxTotal: 0, errorCount: 0 };
  }
  const maxTotal = assessment.questions.reduce((acc, q) => acc + Math.max(0, q.maxPoints), 0);
  const earnedTotal = assessment.questions.reduce(
    (acc, q) => acc + Math.min(Math.max(0, q.earnedPoints), Math.max(0, q.maxPoints)),
    0
  );
  const errorCount = assessment.questions.filter((q) => q.hasError).length;
  if (maxTotal <= 0) {
    return { grade: null, earnedTotal: 0, maxTotal: 0, errorCount };
  }
  const scale = assessment.maxScale > 0 ? assessment.maxScale : 20;
  const grade = (earnedTotal / maxTotal) * scale;
  return { grade, earnedTotal, maxTotal, errorCount };
}

export function computeDisciplineAverage(
  disciplineId: string,
  assessments: Assessment[]
): number | null {
  const graded = assessments
    .filter((a) => a.disciplineId === disciplineId && a.status === 'Corrigida')
    .map((a) => ({
      weight: Math.max(0, a.weight),
      score: computeAssessmentScore(a).grade,
    }))
    .filter((item): item is { weight: number; score: number } => item.score !== null);

  if (graded.length === 0) return null;

  const weightSum = graded.reduce((acc, g) => acc + g.weight, 0);
  if (weightSum > 0) {
    const weighted = graded.reduce((acc, g) => acc + g.score * g.weight, 0);
    return weighted / weightSum;
  }
  return graded.reduce((acc, g) => acc + g.score, 0) / graded.length;
}

export function computeOverallAverage(
  disciplines: Discipline[],
  assessments: Assessment[]
): number | null {
  const discAverages = disciplines
    .map((d) => ({
      ects: Math.max(1, d.ects),
      avg: computeDisciplineAverage(d.id, assessments),
    }))
    .filter((item): item is { ects: number; avg: number } => item.avg !== null);

  if (discAverages.length === 0) return null;

  const ectsSum = discAverages.reduce((acc, d) => acc + d.ects, 0);
  const total = discAverages.reduce((acc, d) => acc + d.avg * d.ects, 0);
  return total / ectsSum;
}

export function deriveUnifiedReviewItems(state: AcademicState): UnifiedReviewItem[] {
  const disciplineMap = new Map(state.disciplines.map((d) => [d.id, d]));
  const items: UnifiedReviewItem[] = [];

  for (const assessment of state.assessments) {
    const disc = disciplineMap.get(assessment.disciplineId);
    for (const q of assessment.questions) {
      if (!q.hasError) continue;
      items.push({
        key: `assessment:${assessment.id}:${q.id}`,
        sourceType: 'assessment',
        assessmentId: assessment.id,
        questionId: q.id,
        disciplineId: assessment.disciplineId,
        disciplineName: disc?.name ?? 'Disciplina',
        disciplineCode: disc?.code ?? '—',
        sourceTitle: `${assessment.title} · Alínea ${q.label}`,
        topic: q.topic || 'Sem tópico',
        errorCategory: q.errorCategory,
        errorNote: q.errorNote,
        correctApproach: q.correctApproach,
        reviewStatus: q.reviewStatus,
        reviewCount: q.reviewCount,
        lastReviewedAt: q.lastReviewedAt,
        nextReviewDate: q.nextReviewDate,
        intervalDays: q.intervalDays,
        easeFactor: q.easeFactor,
        lostPoints: Math.max(0, q.maxPoints - q.earnedPoints),
        maxPoints: q.maxPoints,
      });
    }
  }

  for (const err of state.standaloneErrors) {
    const disc = disciplineMap.get(err.disciplineId);
    items.push({
      key: `standalone:${err.id}`,
      sourceType: 'standalone',
      standaloneId: err.id,
      disciplineId: err.disciplineId,
      disciplineName: disc?.name ?? 'Disciplina',
      disciplineCode: disc?.code ?? '—',
      sourceTitle: err.sourceLabel || 'Registo de estudo',
      topic: err.topic || 'Sem tópico',
      errorCategory: err.errorCategory,
      errorNote: err.errorNote,
      correctApproach: err.correctApproach,
      reviewStatus: err.reviewStatus,
      reviewCount: err.reviewCount,
      lastReviewedAt: err.lastReviewedAt,
      nextReviewDate: err.nextReviewDate,
      intervalDays: err.intervalDays,
      easeFactor: err.easeFactor,
    });
  }

  const orderRank: Record<string, number> = {
    'Por rever': 0,
    'Em consolidação': 1,
    Consolidado: 2,
  };

  return items.sort((a, b) => {
    const statusDiff = orderRank[a.reviewStatus] - orderRank[b.reviewStatus];
    if (statusDiff !== 0) return statusDiff;
    return (a.nextReviewDate ?? '9999-99-99').localeCompare(b.nextReviewDate ?? '9999-99-99');
  });
}

export function createId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// --- Biological Prime Time Helpers ---

export const PRIME_TIME_CONFIG: Record<
  PrimeTimeWindow,
  { label: string; range: string; startHour: number; endHour: number }
> = {
  manha: { label: 'Manhã', range: '07h–12h', startHour: 7, endHour: 12 },
  'meio-dia': { label: 'Meio-dia', range: '11h–16h', startHour: 11, endHour: 16 },
  tarde: { label: 'Tarde', range: '14h–19h', startHour: 14, endHour: 19 },
  noite: { label: 'Noite', range: '19h–00h', startHour: 19, endHour: 24 },
};

export function isWithinPrimeTime(window: PrimeTimeWindow, date: Date = new Date()): boolean {
  const hour = date.getHours();
  const cfg = PRIME_TIME_CONFIG[window];
  return hour >= cfg.startHour && hour < cfg.endHour;
}

export function formatPrimeTimeRange(block: { startHour: number; endHour: number }): string {
  const s = String(block.startHour).padStart(2, '0');
  const e = block.endHour === 24 ? '00' : String(block.endHour).padStart(2, '0');
  return `${s}h–${e}h`;
}

export function getActivePrimeTimeBlock(
  blocks: PrimeTimeBlock[],
  date: Date = new Date()
): PrimeTimeBlock | null {
  if (!blocks || blocks.length === 0) return null;
  const hour = date.getHours();
  return blocks.find((b) => hour >= b.startHour && hour < b.endHour) ?? null;
}

export function getNextPrimeTimeBlock(
  blocks: PrimeTimeBlock[],
  date: Date = new Date()
): { block: PrimeTimeBlock; isToday: boolean } | null {
  if (!blocks || blocks.length === 0) return null;
  const sorted = [...blocks].sort((a, b) => a.startHour - b.startHour);
  const hour = date.getHours();
  const laterToday = sorted.find((b) => b.startHour > hour);
  if (laterToday) return { block: laterToday, isToday: true };
  return { block: sorted[0], isToday: false };
}

export function computePeakFocusWindow(
  sessions: FocusSession[]
): { window: PrimeTimeWindow; label: string; avgMinutes: number; count: number } | null {
  if (sessions.length < 3) return null;

  const buckets: Record<PrimeTimeWindow, { totalSecs: number; count: number }> = {
    manha: { totalSecs: 0, count: 0 },
    'meio-dia': { totalSecs: 0, count: 0 },
    tarde: { totalSecs: 0, count: 0 },
    noite: { totalSecs: 0, count: 0 },
  };

  for (const s of sessions) {
    const h = new Date(s.startedAt).getHours();
    const key: PrimeTimeWindow =
      h >= 5 && h < 11
        ? 'manha'
        : h >= 11 && h < 14
        ? 'meio-dia'
        : h >= 14 && h < 19
        ? 'tarde'
        : 'noite';
    const weight = s.interrupted ? 0.8 : 1;
    buckets[key].totalSecs += getSessionSeconds(s) * weight;
    buckets[key].count += 1;
  }

  let best: { window: PrimeTimeWindow; avgSecs: number; count: number } | null = null;
  (Object.keys(buckets) as PrimeTimeWindow[]).forEach((w) => {
    const b = buckets[w];
    if (b.count === 0) return;
    const avgSecs = b.totalSecs / b.count;
    if (
      !best ||
      avgSecs > best.avgSecs ||
      (Math.abs(avgSecs - best.avgSecs) < 60 && b.count > best.count)
    ) {
      best = { window: w, avgSecs, count: b.count };
    }
  });

  if (!best) return null;
  const resolved = best as { window: PrimeTimeWindow; avgSecs: number; count: number };
  return {
    window: resolved.window,
    label: PRIME_TIME_CONFIG[resolved.window].label,
    avgMinutes: Math.max(1, Math.round(resolved.avgSecs / 60)),
    count: resolved.count,
  };
}

// --- 4-Level Spaced Repetition (SRS) & Interleaving ---

export function computeSrsSchedule(
  current: { intervalDays?: number; easeFactor?: number; reviewCount: number },
  grade: SrsGrade
): {
  nextIntervalDays: number;
  nextEaseFactor: number;
  nextReviewDate: string;
  reviewStatus: ReviewStatus;
} {
  const ease = typeof current.easeFactor === 'number' ? current.easeFactor : 2.3;
  const prevInterval = typeof current.intervalDays === 'number' ? current.intervalDays : 0;

  let nextIntervalDays = 1;
  let nextEaseFactor = ease;
  let reviewStatus: ReviewStatus = 'Em consolidação';

  switch (grade) {
    case 'again':
      nextIntervalDays = 1;
      nextEaseFactor = Math.max(1.3, Number((ease - 0.25).toFixed(2)));
      reviewStatus = 'Por rever';
      break;
    case 'hard':
      nextIntervalDays =
        prevInterval <= 1 ? 2 : Math.max(2, Math.min(10, Math.round(prevInterval * 1.25)));
      nextEaseFactor = Math.max(1.3, Number((ease - 0.1).toFixed(2)));
      reviewStatus = 'Em consolidação';
      break;
    case 'good':
      nextIntervalDays =
        prevInterval <= 0
          ? 5
          : prevInterval === 1
          ? 4
          : Math.max(5, Math.min(45, Math.round(prevInterval * ease)));
      nextEaseFactor = Math.min(2.8, Number((ease + 0.05).toFixed(2)));
      reviewStatus = prevInterval >= 5 || current.reviewCount >= 2 ? 'Consolidado' : 'Em consolidação';
      break;
    case 'easy':
      nextIntervalDays =
        prevInterval <= 0
          ? 14
          : Math.max(14, Math.min(90, Math.round(prevInterval * (ease + 0.35))));
      nextEaseFactor = Math.min(3.0, Number((ease + 0.15).toFixed(2)));
      reviewStatus = 'Consolidado';
      break;
  }

  return {
    nextIntervalDays,
    nextEaseFactor,
    nextReviewDate: addDaysIso(getTodayIso(), nextIntervalDays),
    reviewStatus,
  };
}

export function interleaveReviewItems(items: UnifiedReviewItem[]): UnifiedReviewItem[] {
  if (items.length <= 2) return items;

  const byDisc = new Map<string, UnifiedReviewItem[]>();
  for (const item of items) {
    const list = byDisc.get(item.disciplineId) ?? [];
    list.push(item);
    byDisc.set(item.disciplineId, list);
  }

  // If all items belong to a single discipline, interleave across topics instead
  const buckets =
    byDisc.size > 1
      ? Array.from(byDisc.values())
      : Array.from(
          items
            .reduce((acc, item) => {
              const k = item.topic.trim().toLowerCase();
              const list = acc.get(k) ?? [];
              list.push(item);
              acc.set(k, list);
              return acc;
            }, new Map<string, UnifiedReviewItem[]>())
            .values()
        );

  const result: UnifiedReviewItem[] = [];
  let remaining = true;
  let index = 0;
  while (remaining) {
    remaining = false;
    for (const bucket of buckets) {
      if (index < bucket.length) {
        result.push(bucket[index]);
        remaining = true;
      }
    }
    index += 1;
  }
  return result;
}

// --- Required Grade Calculator (Material & Correção) ---

export interface RequiredGradeResult {
  status: 'achieved' | 'possible' | 'unreachable' | 'no_remaining' | 'no_graded';
  requiredGrade: number | null;
  remainingWeight: number;
  maxAchievable: number | null;
}

export function computeRequiredGrade(
  disciplineId: string,
  assessments: Assessment[],
  targetGrade: number,
  maxScale: number = 20
): RequiredGradeResult {
  const discAssessments = assessments.filter((a) => a.disciplineId === disciplineId);
  const graded = discAssessments
    .filter((a) => a.status === 'Corrigida')
    .map((a) => ({ weight: Math.max(0, a.weight), score: computeAssessmentScore(a).grade }))
    .filter((item): item is { weight: number; score: number } => item.score !== null);

  const scheduledWeight = discAssessments
    .filter((a) => a.status === 'Agendada')
    .reduce((acc, a) => acc + Math.max(0, a.weight), 0);

  const gradedWeight = graded.reduce((acc, g) => acc + g.weight, 0);

  if (graded.length === 0 || gradedWeight <= 0) {
    return {
      status: 'no_graded',
      requiredGrade: null,
      remainingWeight: scheduledWeight > 0 ? scheduledWeight : 100,
      maxAchievable: maxScale,
    };
  }

  const remainingWeight = scheduledWeight > 0 ? scheduledWeight : Math.max(0, 100 - gradedWeight);
  const currentWeightedPoints = graded.reduce((acc, g) => acc + g.score * g.weight, 0);

  if (remainingWeight <= 0) {
    return {
      status: 'no_remaining',
      requiredGrade: null,
      remainingWeight: 0,
      maxAchievable: currentWeightedPoints / gradedWeight,
    };
  }

  const totalWeight = gradedWeight + remainingWeight;
  const requiredGrade = (targetGrade * totalWeight - currentWeightedPoints) / remainingWeight;
  const maxAchievable = (currentWeightedPoints + maxScale * remainingWeight) / totalWeight;

  if (requiredGrade <= 0) {
    return { status: 'achieved', requiredGrade: 0, remainingWeight, maxAchievable };
  }
  if (requiredGrade > maxScale) {
    return { status: 'unreachable', requiredGrade, remainingWeight, maxAchievable };
  }
  return { status: 'possible', requiredGrade, remainingWeight, maxAchievable };
}

// --- Automatic Pre-Exam Topic Prioritization (Plano) ---

export interface PreExamTopicPriority {
  topic: string;
  reason: string;
  openErrors: number;
  accuracyPct: number | null;
  firstReviewKey?: string;
  score: number;
}

export function computePreExamTopicPriorities(
  discipline: Discipline | undefined,
  assessments: Assessment[],
  reviewItems: UnifiedReviewItem[]
): PreExamTopicPriority[] {
  if (!discipline) return [];

  const completedSet = new Set(
    (discipline.completedTopics ?? []).map((t) => t.trim().toLowerCase())
  );

  interface Acc {
    topic: string;
    openErrors: number;
    earned: number;
    max: number;
    firstReviewKey?: string;
    completed: boolean;
  }

  const map = new Map<string, Acc>();
  const ensure = (raw: string): Acc | null => {
    const clean = raw.trim();
    if (!clean) return null;
    const key = clean.toLowerCase();
    let entry = map.get(key);
    if (!entry) {
      entry = {
        topic: clean,
        openErrors: 0,
        earned: 0,
        max: 0,
        completed: completedSet.has(key),
      };
      map.set(key, entry);
    }
    return entry;
  };

  for (const t of discipline.topics) {
    ensure(t);
  }

  for (const a of assessments) {
    if (a.disciplineId !== discipline.id || a.status !== 'Corrigida') continue;
    for (const q of a.questions) {
      const entry = ensure(q.topic);
      if (!entry) continue;
      entry.earned += Math.max(0, q.earnedPoints);
      entry.max += Math.max(0, q.maxPoints);
    }
  }

  for (const r of reviewItems) {
    if (r.disciplineId !== discipline.id || r.reviewStatus === 'Consolidado') continue;
    const entry = ensure(r.topic);
    if (!entry) continue;
    entry.openErrors += 1;
    if (!entry.firstReviewKey) entry.firstReviewKey = r.key;
  }

  const ranked: PreExamTopicPriority[] = [];
  for (const entry of map.values()) {
    const accuracyPct = entry.max > 0 ? Math.round((entry.earned / entry.max) * 100) : null;
    const lowAccuracyPenalty = accuracyPct !== null && accuracyPct < 85 ? (100 - accuracyPct) * 0.6 : 0;
    const score = entry.openErrors * 45 + lowAccuracyPenalty + (!entry.completed ? 25 : 0);

    if (score <= 0) continue;

    const reasons: string[] = [];
    if (entry.openErrors > 0) {
      reasons.push(`${entry.openErrors} ${entry.openErrors === 1 ? 'erro' : 'erros'}`);
    }
    if (accuracyPct !== null && accuracyPct < 85) {
      reasons.push(`${accuracyPct}% acerto`);
    }
    if (!entry.completed && reasons.length < 2) {
      reasons.push('por estudar');
    }

    ranked.push({
      topic: entry.topic,
      reason: reasons.slice(0, 2).join(' · '),
      openErrors: entry.openErrors,
      accuracyPct,
      firstReviewKey: entry.firstReviewKey,
      score,
    });
  }

  return ranked
    .sort((a, b) => b.score - a.score || b.openErrors - a.openErrors)
    .slice(0, 3);
}

// --- Daily Discipline Interleaving (Anti-Fatigue Study Sequence in Plano) ---

export interface InterleavedStudyBlock {
  order: number;
  disciplineId: string;
  disciplineCode: string;
  disciplineName: string;
  taskId?: string;
  title: string;
  estimatedMinutes: number;
  cognitiveLoad: CognitiveLoad;
  reason: string;
  isInToday: boolean;
  isPrimeSlot: boolean;
}

export interface DailyInterleavedPlan {
  blocks: InterleavedStudyBlock[];
  totalMinutes: number;
  distinctDisciplines: number;
  monotonyWarning: string | null;
  lastStudiedDisciplineCode: string | null;
}

export function buildDailyInterleavedPlan(params: {
  disciplines: Discipline[];
  tasks: StudyTask[];
  assessments: Assessment[];
  sessions: FocusSession[];
  reviewItems: UnifiedReviewItem[];
  blockCount: number;
  defaultFocusMinutes: number;
  primeTimeBlocks: PrimeTimeBlock[];
  rotationOffset?: number;
  todayIso?: string;
}): DailyInterleavedPlan {
  const {
    disciplines,
    tasks,
    assessments,
    sessions,
    reviewItems,
    defaultFocusMinutes,
    primeTimeBlocks,
  } = params;
  const todayIso = params.todayIso ?? getTodayIso();
  const blockCount = Math.max(2, Math.min(6, Math.round(params.blockCount)));
  const rotationOffset = Math.max(0, Math.floor(params.rotationOffset ?? 0));

  if (disciplines.length < 2) {
    return {
      blocks: [],
      totalMinutes: 0,
      distinctDisciplines: disciplines.length,
      monotonyWarning: null,
      lastStudiedDisciplineCode: null,
    };
  }

  const disciplineMap = new Map(disciplines.map((d) => [d.id, d]));

  // 1. Inspect today's sessions for cognitive fatigue / monotony
  const todaySessions = sessions
    .filter((s) => toIsoDate(new Date(s.startedAt)) === todayIso)
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  let lastStudiedDisciplineId: string | null = null;
  let consecutiveSessionCount = 0;
  let consecutiveSeconds = 0;

  if (todaySessions.length > 0) {
    const last = todaySessions[todaySessions.length - 1];
    lastStudiedDisciplineId = last.disciplineId;
    for (let i = todaySessions.length - 1; i >= 0; i--) {
      if (todaySessions[i].disciplineId !== lastStudiedDisciplineId) break;
      consecutiveSessionCount += 1;
      consecutiveSeconds += getSessionSeconds(todaySessions[i]);
    }
  }

  const lastStudiedDisciplineCode = lastStudiedDisciplineId
    ? disciplineMap.get(lastStudiedDisciplineId)?.code ?? null
    : null;

  // 2. Inspect today's pending task queue for single-subject monotony
  const pendingTodayTasks = tasks.filter(
    (t) => !t.completed && (t.inToday || t.dueDate === todayIso)
  );
  const todayTaskDiscIds = new Set(pendingTodayTasks.map((t) => t.disciplineId));

  let monotonyWarning: string | null = null;
  if (lastStudiedDisciplineCode && (consecutiveSessionCount >= 2 || consecutiveSeconds >= 3600)) {
    const mins = Math.max(1, Math.round(consecutiveSeconds / 60));
    monotonyWarning = `${formatDurationPt(mins)} seguidos em ${lastStudiedDisciplineCode}`;
  } else if (pendingTodayTasks.length >= 2 && todayTaskDiscIds.size === 1) {
    const onlyDisc = disciplineMap.get(pendingTodayTasks[0].disciplineId);
    if (onlyDisc) {
      monotonyWarning = `Hoje só ${onlyDisc.code} (${pendingTodayTasks.length} tarefas)`;
    }
  } else if (pendingTodayTasks.length >= 2) {
    for (let i = 1; i < pendingTodayTasks.length; i++) {
      if (pendingTodayTasks[i].disciplineId === pendingTodayTasks[i - 1].disciplineId) {
        const rep = disciplineMap.get(pendingTodayTasks[i].disciplineId);
        if (rep) {
          monotonyWarning = `Tarefas seguidas de ${rep.code} em Hoje`;
        }
        break;
      }
    }
  }

  // 3. Score each discipline by weekly deficit, upcoming exams, open errors & due tasks
  const startIso = addDaysIso(todayIso, -6);
  const weeklySecsByDisc = new Map<string, number>();
  for (const s of sessions) {
    const iso = toIsoDate(new Date(s.startedAt));
    if (iso < startIso || iso > todayIso) continue;
    weeklySecsByDisc.set(
      s.disciplineId,
      (weeklySecsByDisc.get(s.disciplineId) ?? 0) + getSessionSeconds(s)
    );
  }

  const openReviewCountByDisc = new Map<string, number>();
  for (const r of reviewItems) {
    if (r.reviewStatus === 'Consolidado') continue;
    openReviewCountByDisc.set(
      r.disciplineId,
      (openReviewCountByDisc.get(r.disciplineId) ?? 0) + 1
    );
  }

  const nearestExamDaysByDisc = new Map<string, number>();
  for (const a of assessments) {
    if (a.status !== 'Agendada') continue;
    const days = diffDaysFromToday(a.date);
    if (days < 0) continue;
    const prev = nearestExamDaysByDisc.get(a.disciplineId);
    if (prev === undefined || days < prev) {
      nearestExamDaysByDisc.set(a.disciplineId, days);
    }
  }

  const pendingTasksByDisc = new Map<string, StudyTask[]>();
  for (const t of tasks) {
    if (t.completed) continue;
    const list = pendingTasksByDisc.get(t.disciplineId) ?? [];
    list.push(t);
    pendingTasksByDisc.set(t.disciplineId, list);
  }
  for (const list of pendingTasksByDisc.values()) {
    list.sort((a, b) => {
      const aToday = a.inToday || a.dueDate <= todayIso ? 0 : 1;
      const bToday = b.inToday || b.dueDate <= todayIso ? 0 : 1;
      if (aToday !== bToday) return aToday - bToday;
      return a.dueDate.localeCompare(b.dueDate);
    });
  }

  interface ScoredDisc {
    discipline: Discipline;
    baseScore: number;
    weeklyPct: number;
    nearestExamDays: number | null;
    openReviews: number;
  }

  const scored: ScoredDisc[] = disciplines.map((d) => {
    const targetMinutes = (d.weeklyTargetHours ?? 2) * 60;
    const loggedMinutes = Math.round((weeklySecsByDisc.get(d.id) ?? 0) / 60);
    const weeklyPct =
      targetMinutes > 0 ? Math.min(100, Math.round((loggedMinutes / targetMinutes) * 100)) : 0;
    const nearestExamDays = nearestExamDaysByDisc.get(d.id) ?? null;
    const openReviews = openReviewCountByDisc.get(d.id) ?? 0;
    const discTasks = pendingTasksByDisc.get(d.id) ?? [];
    const hasTodayTask = discTasks.some((t) => t.inToday || t.dueDate <= todayIso);

    const deficitScore = ((100 - weeklyPct) / 100) * 38;
    const examScore =
      nearestExamDays !== null && nearestExamDays <= 14 ? (15 - nearestExamDays) * 3.2 : 0;
    const taskScore = hasTodayTask ? 22 : discTasks.length > 0 ? 10 : 0;
    const reviewScore = Math.min(18, openReviews * 5);

    return {
      discipline: d,
      baseScore: deficitScore + examScore + taskScore + reviewScore,
      weeklyPct,
      nearestExamDays,
      openReviews,
    };
  });

  // Sort base candidates descending so rotationOffset cleanly shifts starting order
  scored.sort((a, b) => b.baseScore - a.baseScore || a.discipline.code.localeCompare(b.discipline.code));

  const rotatedOrder =
    rotationOffset > 0
      ? [
          ...scored.slice(rotationOffset % scored.length),
          ...scored.slice(0, rotationOffset % scored.length),
        ]
      : scored;

  // 4. Greedy non-adjacent block selection
  const usedDiscCounts = new Map<string, number>();
  const usedTaskIds = new Set<string>();
  const usedTopicKeys = new Set<string>();
  const blocks: InterleavedStudyBlock[] = [];
  const defaultBlockMins = Math.min(50, Math.max(25, Math.round(defaultFocusMinutes || 25)));
  const hasPrimeBlocks = primeTimeBlocks.length > 0;

  let prevDisciplineId: string | null = null;

  for (let slot = 0; slot < blockCount; slot++) {
    const candidates = rotatedOrder.filter((c) => c.discipline.id !== prevDisciplineId);
    const pool = candidates.length > 0 ? candidates : rotatedOrder;

    let chosen = pool[0];
    if (slot === 0 && rotationOffset > 0) {
      // Respect user's explicit rotation choice on slot 0 (still avoiding immediate repeat if possible)
      chosen =
        pool.find((c) => c.discipline.id !== lastStudiedDisciplineId) ?? pool[0];
    } else {
      let bestScore = -Infinity;
      for (const cand of pool) {
        const usedCount = usedDiscCounts.get(cand.discipline.id) ?? 0;
        const recentPenalty =
          slot === 0 && lastStudiedDisciplineId === cand.discipline.id ? 45 : 0;
        const repetitionPenalty = usedCount * 36;
        const effective = cand.baseScore - recentPenalty - repetitionPenalty;
        if (effective > bestScore) {
          bestScore = effective;
          chosen = cand;
        }
      }
    }

    const disc = chosen.discipline;
    prevDisciplineId = disc.id;
    usedDiscCounts.set(disc.id, (usedDiscCounts.get(disc.id) ?? 0) + 1);

    // Pick best unused pending task for this discipline
    const discTasks = (pendingTasksByDisc.get(disc.id) ?? []).filter(
      (t) => !usedTaskIds.has(t.id)
    );
    const preferNobre = slot < 2;
    const matchedTask =
      discTasks.find((t) =>
        preferNobre
          ? (t.cognitiveLoad ?? 'nobre') === 'nobre'
          : (t.cognitiveLoad ?? 'nobre') === 'leve'
      ) ?? discTasks[0];

    let title: string;
    let estimatedMinutes: number;
    let cognitiveLoad: CognitiveLoad;
    let taskId: string | undefined;
    let isInToday = false;

    if (matchedTask) {
      usedTaskIds.add(matchedTask.id);
      taskId = matchedTask.id;
      title = matchedTask.title;
      estimatedMinutes = matchedTask.estimatedMinutes;
      cognitiveLoad = matchedTask.cognitiveLoad ?? 'nobre';
      isInToday = matchedTask.inToday || matchedTask.dueDate === todayIso;
    } else {
      const completedSet = new Set(
        (disc.completedTopics ?? []).map((t) => t.trim().toLowerCase())
      );
      const nextTopic = disc.topics.find((t) => {
        const key = `${disc.id}:${t.trim().toLowerCase()}`;
        return !completedSet.has(t.trim().toLowerCase()) && !usedTopicKeys.has(key);
      });
      if (nextTopic) {
        usedTopicKeys.add(`${disc.id}:${nextTopic.trim().toLowerCase()}`);
        title = `Prática · ${nextTopic}`;
      } else {
        title = `Bloco ativo · ${disc.name}`;
      }
      estimatedMinutes = defaultBlockMins;
      cognitiveLoad = slot < 2 ? 'nobre' : 'leve';
    }

    // Liquid, short reason cue
    let reason = 'Alternância';
    if (chosen.nearestExamDays !== null && chosen.nearestExamDays <= 10) {
      reason =
        chosen.nearestExamDays === 0
          ? 'Prova hoje'
          : chosen.nearestExamDays === 1
          ? 'Prova amanhã'
          : `Prova em ${chosen.nearestExamDays}d`;
    } else if (isInToday) {
      reason = 'Em Hoje';
    } else if (chosen.openReviews > 0) {
      reason = `${chosen.openReviews} ${chosen.openReviews === 1 ? 'erro' : 'erros'}`;
    } else if (chosen.weeklyPct < 100) {
      reason = `Ciclo ${chosen.weeklyPct}%`;
    }

    blocks.push({
      order: slot + 1,
      disciplineId: disc.id,
      disciplineCode: disc.code,
      disciplineName: disc.name,
      taskId,
      title,
      estimatedMinutes,
      cognitiveLoad,
      reason,
      isInToday,
      isPrimeSlot: hasPrimeBlocks && slot === 0 && cognitiveLoad === 'nobre',
    });
  }

  return {
    blocks,
    totalMinutes: blocks.reduce((acc, b) => acc + b.estimatedMinutes, 0),
    distinctDisciplines: new Set(blocks.map((b) => b.disciplineId)).size,
    monotonyWarning,
    lastStudiedDisciplineCode,
  };
}

export function getDayInterleavingSuggestion(
  dayTasks: StudyTask[],
  disciplines: Discipline[],
  assessments: Assessment[]
): { repeatedDiscipline: Discipline; alternativeDiscipline: Discipline } | null {
  if (disciplines.length < 2) return null;
  const pending = dayTasks.filter((t) => !t.completed);
  if (pending.length < 2) return null;

  const uniqueDiscIds = new Set(pending.map((t) => t.disciplineId));
  if (uniqueDiscIds.size !== 1) return null;

  const repeatedId = pending[0].disciplineId;
  const repeatedDiscipline = disciplines.find((d) => d.id === repeatedId);
  if (!repeatedDiscipline) return null;

  const alternatives = disciplines.filter((d) => d.id !== repeatedId);
  if (alternatives.length === 0) return null;

  // Prefer an alternative discipline with the soonest upcoming scheduled assessment
  const nearestExam = (discId: string) => {
    const dates = assessments
      .filter((a) => a.disciplineId === discId && a.status === 'Agendada' && diffDaysFromToday(a.date) >= 0)
      .map((a) => diffDaysFromToday(a.date));
    return dates.length > 0 ? Math.min(...dates) : 9999;
  };

  alternatives.sort((a, b) => nearestExam(a.id) - nearestExam(b.id));
  return {
    repeatedDiscipline,
    alternativeDiscipline: alternatives[0],
  };
}


