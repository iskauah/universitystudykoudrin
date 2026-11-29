export type SectionId =
  | 'hoje'
  | 'plano'
  | 'material'
  | 'correcao'
  | 'revisao'
  | 'desempenho'
  | 'sonho'
  | 'configuracoes';

export type ThemeId = 'papel' | 'sepia' | 'noite';

export type AssessmentType = 'Exame' | 'Frequência' | 'Trabalho' | 'Mini-teste';

export type ErrorCategory =
  | 'Conceito'
  | 'Cálculo'
  | 'Interpretação'
  | 'Gestão de tempo'
  | 'Omissão';

export type ReviewStatus = 'Por rever' | 'Em consolidação' | 'Consolidado';

export type PrimeTimeWindow = 'manha' | 'meio-dia' | 'tarde' | 'noite';

export interface PrimeTimeBlock {
  id: string;
  startHour: number; // 0..23
  endHour: number; // 1..24 (> startHour)
}

export type StudyMode = 'output' | 'input';

export type CognitiveLoad = 'nobre' | 'leve';

export type SrsGrade = 'again' | 'hard' | 'good' | 'easy';

export interface Semester {
  id: string;
  name: string;
  active: boolean;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface Discipline {
  id: string;
  semesterId: string;
  name: string;
  code: string;
  ects: number;
  topics: string[];
  completedTopics?: string[];
  weeklyTargetHours?: number;
}

export interface QuestionItem {
  id: string;
  label: string; // e.g., "1.a", "2.b", "3"
  topic: string;
  maxPoints: number;
  earnedPoints: number;
  hasError: boolean;
  errorCategory: ErrorCategory;
  errorNote: string;
  correctApproach: string;
  reviewStatus: ReviewStatus;
  reviewCount: number;
  lastReviewedAt?: string;
  nextReviewDate?: string; // YYYY-MM-DD
  intervalDays?: number;
  easeFactor?: number;
}

export interface Assessment {
  id: string;
  disciplineId: string;
  title: string;
  type: AssessmentType;
  date: string; // YYYY-MM-DD
  weight: number; // percentage 0-100
  maxScale: number; // typically 20
  status: 'Agendada' | 'Corrigida';
  questions: QuestionItem[];
}

export interface StandaloneError {
  id: string;
  disciplineId: string;
  topic: string;
  sourceLabel: string; // e.g., "Ficha 4 · Ex. 3"
  errorCategory: ErrorCategory;
  errorNote: string;
  correctApproach: string;
  reviewStatus: ReviewStatus;
  reviewCount: number;
  createdAt: string;
  lastReviewedAt?: string;
  nextReviewDate?: string;
  intervalDays?: number;
  easeFactor?: number;
}

export interface StudyTask {
  id: string;
  title: string;
  disciplineId: string;
  assessmentId?: string;
  linkedErrorKey?: string; // "assessment:<assessmentId>:<questionId>" or "standalone:<id>"
  dueDate: string; // YYYY-MM-DD
  estimatedMinutes: number;
  completed: boolean;
  completedAt?: string;
  nextStep?: string;
  inToday: boolean;
  cognitiveLoad?: CognitiveLoad;
}

export interface FocusSession {
  id: string;
  disciplineId: string;
  taskId?: string;
  startedAt: string; // ISO
  durationMinutes: number;
  durationSeconds?: number;
  studyMode?: StudyMode;
  nextStep?: string;
  note?: string;
  interrupted?: boolean;
  interruptionReason?: string;
}

export interface DreamMilestone {
  id: string;
  label: string;
  done: boolean;
}

export interface DreamGoal {
  title: string;
  institution: string;
  targetAverage: number; // 0-20
  horizonDate: string; // YYYY-MM-DD
  motivation: string;
  milestones: DreamMilestone[];
}

export interface AcademicState {
  semesters: Semester[];
  disciplines: Discipline[];
  assessments: Assessment[];
  standaloneErrors: StandaloneError[];
  tasks: StudyTask[];
  sessions: FocusSession[];
  dream: DreamGoal;
}

export type StylusStrokeMode = 'uniform' | 'pressure';

export type StylusSmoothing = 'off' | 'soft' | 'firm';

export type PalmRejectionMode = 'auto' | 'stylus-only' | 'off';

export interface StylusPreferences {
  strokeMode: StylusStrokeMode;
  smoothing: StylusSmoothing;
  lowLatency: boolean;
  delegatedInk: boolean;
  prediction: boolean;
  palmRejection: PalmRejectionMode;
  penEraserButton: boolean;
  offsetX: number; // -12..12 CSS px parallax calibration
  offsetY: number; // -12..12 CSS px parallax calibration
}

export interface FocusCyclePreset {
  id: string;
  focusMinutes: number;
  breakMinutes: number;
  repeats: number;
}

/**
 * Strictly local visual/ephemeral preferences.
 * Never mixed into academic data or sync payloads.
 */
export interface UiPreferences {
  theme: ThemeId;
  themeConfirmed: boolean;
  defaultFocusMinutes: number;
  soundEnabled: boolean;
  primeTimeWindow: PrimeTimeWindow;
  primeTimeBlocks: PrimeTimeBlock[];
  stylus: StylusPreferences;
  cyclePresets: FocusCyclePreset[];
}

/**
 * Unified read-model for Revisão derived directly from Correção questions + standalone errors.
 * Prevents creating a parallel store for errors.
 */
export interface UnifiedReviewItem {
  key: string; // "assessment:<assessmentId>:<questionId>" | "standalone:<id>"
  sourceType: 'assessment' | 'standalone';
  assessmentId?: string;
  questionId?: string;
  standaloneId?: string;
  disciplineId: string;
  disciplineName: string;
  disciplineCode: string;
  sourceTitle: string; // e.g. "Frequência 1 · Alínea 2.b"
  topic: string;
  errorCategory: ErrorCategory;
  errorNote: string;
  correctApproach: string;
  reviewStatus: ReviewStatus;
  reviewCount: number;
  lastReviewedAt?: string;
  nextReviewDate?: string;
  intervalDays?: number;
  easeFactor?: number;
  lostPoints?: number;
  maxPoints?: number;
}
