import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
} from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import {
  computeAssessmentScore,
  computeRequiredGrade,
  formatGradePt,
  formatShortDatePt,
  getTodayIso,
} from '../store/helpers';
import { AssessmentType, ErrorCategory } from '../store/types';
import { Modal } from '../components/Modal';

interface CorrectionViewProps {
  store: CadernoStore;
  openNewAssessment: boolean;
  onCloseNewAssessment: () => void;
}

const ERROR_CATEGORIES: ErrorCategory[] = [
  'Conceito',
  'Cálculo',
  'Interpretação',
  'Gestão de tempo',
  'Omissão',
];

export function CorrectionView({
  store,
  openNewAssessment,
  onCloseNewAssessment,
}: CorrectionViewProps) {
  const disciplineMap = useMemo(
    () => new Map(store.academic.disciplines.map((d) => [d.id, d])),
    [store.academic.disciplines]
  );

  const sortedAssessments = useMemo(() => {
    return [...store.academic.assessments].sort((a, b) => b.date.localeCompare(a.date));
  }, [store.academic.assessments]);

  const selectedAssessment = useMemo(() => {
    if (store.selectedAssessmentId) {
      const found = sortedAssessments.find((a) => a.id === store.selectedAssessmentId);
      if (found) return found;
    }
    return sortedAssessments[0] ?? null;
  }, [sortedAssessments, store.selectedAssessmentId]);

  const selectedDiscipline = selectedAssessment
    ? disciplineMap.get(selectedAssessment.disciplineId) ?? null
    : null;

  const [expandedQuestionId, setExpandedQuestionId] = useState<string | null>(null);

  // Quick add question state
  const [showAddQuestion, setShowAddQuestion] = useState(false);
  const [qLabel, setQLabel] = useState('');
  const [qTopic, setQTopic] = useState('');
  const [qMax, setQMax] = useState(4);
  const [qEarned, setQEarned] = useState(4);
  const [qHasError, setQHasError] = useState(false);
  const [qCategory, setQCategory] = useState<ErrorCategory>('Conceito');
  const [qErrorNote, setQErrorNote] = useState('');
  const [qApproach, setQApproach] = useState('');

  // New assessment modal state
  const [newAssDiscId, setNewAssDiscId] = useState(store.academic.disciplines[0]?.id ?? '');
  const [newAssTitle, setNewAssTitle] = useState('');
  const [newAssType, setNewAssType] = useState<AssessmentType>('Frequência');
  const [newAssDate, setNewAssDate] = useState(getTodayIso());
  const [newAssWeight, setNewAssWeight] = useState(40);

  useEffect(() => {
    if (!openNewAssessment) return;
    if (!newAssDiscId || !store.academic.disciplines.some((d) => d.id === newAssDiscId)) {
      setNewAssDiscId(store.academic.disciplines[0]?.id ?? '');
    }
  }, [openNewAssessment, newAssDiscId, store.academic.disciplines]);

  const scoreSummary = selectedAssessment
    ? computeAssessmentScore(selectedAssessment)
    : null;

  const targetAverage = store.academic.dream.targetAverage;
  const requiredForTarget = useMemo(
    () =>
      selectedAssessment && selectedAssessment.status === 'Agendada'
        ? computeRequiredGrade(
            selectedAssessment.disciplineId,
            store.academic.assessments,
            targetAverage,
            selectedAssessment.maxScale
          )
        : null,
    [selectedAssessment, store.academic.assessments, targetAverage]
  );
  const requiredForPass = useMemo(
    () =>
      selectedAssessment && selectedAssessment.status === 'Agendada'
        ? computeRequiredGrade(
            selectedAssessment.disciplineId,
            store.academic.assessments,
            10,
            selectedAssessment.maxScale
          )
        : null,
    [selectedAssessment, store.academic.assessments]
  );

  const handleAddQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAssessment) return;
    const nextNumber = String(selectedAssessment.questions.length + 1);
    store.addQuestionToAssessment(selectedAssessment.id, {
      label: qLabel.trim() || nextNumber,
      topic: qTopic.trim() || selectedDiscipline?.topics[0] || 'Geral',
      maxPoints: qMax,
      earnedPoints: qEarned,
      hasError: qHasError,
      errorCategory: qCategory,
      errorNote: qErrorNote,
      correctApproach: qApproach,
    });
    setQLabel('');
    setQTopic('');
    setQMax(4);
    setQEarned(4);
    setQHasError(false);
    setQErrorNote('');
    setQApproach('');
    setShowAddQuestion(false);
  };

  const handleCreateAssessment = (e: React.FormEvent) => {
    e.preventDefault();
    const discId = newAssDiscId || store.academic.disciplines[0]?.id;
    if (!discId || !newAssTitle.trim()) return;
    const id = store.addAssessment({
      disciplineId: discId,
      title: newAssTitle,
      type: newAssType,
      date: newAssDate,
      weight: newAssWeight,
      maxScale: 20,
    });
    store.setSelectedAssessmentId(id);
    setNewAssTitle('');
    onCloseNewAssessment();
  };

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <header>
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">Correção</h1>
      </header>

      {sortedAssessments.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-2">
          <p className="text-sm text-[var(--ink-2)]">
            Ainda não existem avaliações para corrigir.
          </p>
          <button
            type="button"
            onClick={() => store.setActiveSection('material')}
            className="text-sm font-medium text-[var(--accent)] hover:underline"
          >
            Criar disciplina e avaliação no Material
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left: Assessments Selector (4 cols) */}
          <aside className="lg:col-span-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {sortedAssessments.map((ass) => {
              const disc = disciplineMap.get(ass.disciplineId);
              const { grade, errorCount } = computeAssessmentScore(ass);
              const active = selectedAssessment?.id === ass.id;

              return (
                <button
                  key={ass.id}
                  type="button"
                  onClick={() => {
                    store.setSelectedAssessmentId(ass.id);
                    setExpandedQuestionId(null);
                  }}
                  className={`w-full text-left px-4 py-3.5 transition-colors flex items-center justify-between gap-3 ${
                    active ? 'bg-[var(--surface-subtle)]' : 'hover:bg-[var(--surface-subtle)]/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)] truncate">
                      {ass.title}
                    </div>
                    <div className="text-xs text-[var(--ink-3)] mt-0.5 truncate">
                      {disc?.code ?? '—'} · {formatShortDatePt(ass.date)} · {ass.status}
                      {errorCount > 0 ? ` · ${errorCount} erros` : ''}
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-medium text-[var(--ink)] shrink-0">
                    {grade !== null ? formatGradePt(grade) : '—'}
                  </div>
                </button>
              );
            })}
          </aside>

          {/* Right: Active Assessment Grading Workspace (8 cols) */}
          {selectedAssessment && scoreSummary && (
            <section className="lg:col-span-8 space-y-6">
              {/* Assessment heading + unboxed summary figures */}
              <div className="pb-5 border-b border-[var(--border)] space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="text-xs text-[var(--ink-3)]">
                      {selectedDiscipline?.name ?? 'Disciplina'} · {selectedAssessment.type} ·{' '}
                      {formatShortDatePt(selectedAssessment.date)} · peso {selectedAssessment.weight}%
                    </div>
                    <h2 className="text-xl font-semibold text-[var(--ink)] mt-0.5">
                      {selectedAssessment.title}
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => store.deleteAssessment(selectedAssessment.id)}
                    className="text-xs text-[var(--ink-3)] hover:text-[var(--err)] inline-flex items-center gap-1 py-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar
                  </button>
                </div>

                {/* Unboxed typographic metrics */}
                <div className="grid grid-cols-3 gap-6 pt-2">
                  <div>
                    <div className="text-xs text-[var(--ink-3)]">Nota apurada</div>
                    <div className="font-mono-num text-2xl font-semibold text-[var(--ink)] mt-0.5">
                      {scoreSummary.grade !== null
                        ? `${formatGradePt(scoreSummary.grade)} / ${selectedAssessment.maxScale}`
                        : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--ink-3)]">Cotação obtida</div>
                    <div className="font-mono-num text-2xl font-semibold text-[var(--ink)] mt-0.5">
                      {scoreSummary.maxTotal > 0
                        ? `${scoreSummary.earnedTotal.toFixed(1).replace('.', ',')} / ${scoreSummary.maxTotal
                            .toFixed(1)
                            .replace('.', ',')}`
                        : '0,0'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[var(--ink-3)]">Erros sinalizados</div>
                    <div className="font-mono-num text-2xl font-semibold text-[var(--ink)] mt-0.5">
                      {scoreSummary.errorCount}
                    </div>
                  </div>
                </div>

                {requiredForTarget &&
                  requiredForTarget.status !== 'no_graded' &&
                  requiredForTarget.status !== 'no_remaining' && (
                    <div className="text-xs tabular-nums pt-1 text-[var(--ink-2)]">
                      {requiredForTarget.status === 'achieved' && (
                        <span className="text-[var(--ok)]">
                          Meta {formatGradePt(targetAverage)} garantida
                        </span>
                      )}
                      {requiredForTarget.status === 'possible' && (
                        <>
                          Precisa de{' '}
                          <span className="font-medium text-[var(--ink)]">
                            {formatGradePt(requiredForTarget.requiredGrade)}
                          </span>{' '}
                          nos {requiredForTarget.remainingWeight}% restantes para{' '}
                          {formatGradePt(targetAverage)}
                          {requiredForPass?.status === 'possible' &&
                            requiredForPass.requiredGrade !== null &&
                            requiredForPass.requiredGrade > 0 && (
                              <span className="text-[var(--ink-3)]">
                                {' '}
                                · {formatGradePt(requiredForPass.requiredGrade)} p/ aprovar
                              </span>
                            )}
                        </>
                      )}
                      {requiredForTarget.status === 'unreachable' && (
                        <>
                          <span className="text-[var(--warn)]">
                            Máximo possível: {formatGradePt(requiredForTarget.maxAchievable)} /{' '}
                            {selectedAssessment.maxScale}
                          </span>
                          {requiredForPass?.status === 'possible' &&
                            requiredForPass.requiredGrade !== null && (
                              <span className="text-[var(--ink-3)]">
                                {' '}
                                · {formatGradePt(requiredForPass.requiredGrade)} p/ aprovar
                              </span>
                            )}
                        </>
                      )}
                    </div>
                  )}
              </div>

              {/* Questions & Alíneas list */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--ink)]">
                    Questões e alíneas
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowAddQuestion((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Adicionar alínea
                  </button>
                </div>

                {selectedAssessment.questions.length === 0 && !showAddQuestion ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center space-y-2.5">
                    <p className="text-sm text-[var(--ink-2)]">
                      Esta avaliação ainda não tem questões lançadas.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAddQuestion(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
                    >
                      <Plus className="w-4 h-4" />
                      Lançar primeira questão
                    </button>
                  </div>
                ) : (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
                    {selectedAssessment.questions.map((q) => {
                      const expanded = expandedQuestionId === q.id;
                      const reviewKey = `assessment:${selectedAssessment.id}:${q.id}`;

                      return (
                        <div key={q.id} className="p-4 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="font-mono-num text-sm font-semibold text-[var(--ink)] w-10 shrink-0">
                                {q.label}
                              </span>
                              <div className="min-w-0">
                                <div className="text-sm text-[var(--ink)] truncate">
                                  {q.topic || 'Sem tópico'}
                                </div>
                                {q.hasError && (
                                  <div className="text-xs text-[var(--err)] flex items-center gap-1.5 mt-0.5">
                                    <span>
                                      Erro ({q.errorCategory}) · {q.reviewStatus}
                                    </span>
                                  </div>
                                )}
                              </div>
                            </div>

                            {/* Inline live point inputs */}
                            <div className="flex items-center gap-2 shrink-0">
                              <div className="flex items-center gap-1 font-mono-num text-sm">
                                <input
                                  type="number"
                                  step="0.1"
                                  min={0}
                                  max={q.maxPoints}
                                  aria-label={`Cotação obtida na alínea ${q.label}`}
                                  value={q.earnedPoints}
                                  onChange={(e) =>
                                    store.updateQuestion(selectedAssessment.id, q.id, {
                                      earnedPoints: Number(e.target.value),
                                    })
                                  }
                                  className="w-16 px-2 py-1 text-right rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                                />
                                <span className="text-[var(--ink-3)]">/</span>
                                <input
                                  type="number"
                                  step="0.5"
                                  min={0.5}
                                  aria-label={`Cotação máxima na alínea ${q.label}`}
                                  value={q.maxPoints}
                                  onChange={(e) =>
                                    store.updateQuestion(selectedAssessment.id, q.id, {
                                      maxPoints: Number(e.target.value),
                                    })
                                  }
                                  className="w-16 px-2 py-1 text-right rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--ink-2)]"
                                />
                              </div>

                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedQuestionId(expanded ? null : q.id)
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
                              >
                                {q.hasError ? 'Detalhes do erro' : 'Analisar'}
                                {expanded ? (
                                  <ChevronUp className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          </div>

                          {/* Progressive Disclosure: Topic, Error Capture & Direct Link to Revisão */}
                          {expanded && (
                            <div className="pt-3 border-t border-[var(--border)] space-y-4">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <label className="block">
                                  <span className="block text-xs text-[var(--ink-2)] mb-1">
                                    Tópico
                                  </span>
                                  <input
                                    type="text"
                                    list="discipline-topics-list"
                                    value={q.topic}
                                    onChange={(e) =>
                                      store.updateQuestion(selectedAssessment.id, q.id, {
                                        topic: e.target.value,
                                      })
                                    }
                                    className="w-full text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                                  />
                                </label>

                                <div className="flex items-end justify-between gap-2 pb-1">
                                  <label className="inline-flex items-center gap-2 text-sm text-[var(--ink)] cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={q.hasError}
                                      onChange={(e) =>
                                        store.updateQuestion(selectedAssessment.id, q.id, {
                                          hasError: e.target.checked,
                                        })
                                      }
                                      className="rounded border-[var(--border-strong)]"
                                    />
                                    Enviar erro para Revisão
                                  </label>

                                  <button
                                    type="button"
                                    onClick={() =>
                                      store.deleteQuestion(selectedAssessment.id, q.id)
                                    }
                                    className="text-xs text-[var(--ink-3)] hover:text-[var(--err)]"
                                  >
                                    Remover alínea
                                  </button>
                                </div>
                              </div>

                              {q.hasError && (
                                <div className="space-y-3 pt-1">
                                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                    <label className="block">
                                      <span className="block text-xs text-[var(--ink-2)] mb-1">
                                        Tipo de erro
                                      </span>
                                      <select
                                        value={q.errorCategory}
                                        onChange={(e) =>
                                          store.updateQuestion(selectedAssessment.id, q.id, {
                                            errorCategory: e.target.value as ErrorCategory,
                                          })
                                        }
                                        className="w-full text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                                      >
                                        {ERROR_CATEGORIES.map((cat) => (
                                          <option key={cat} value={cat}>
                                            {cat}
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                    <div className="flex items-end justify-end">
                                      <button
                                        type="button"
                                        onClick={() => store.navigateToReview(reviewKey)}
                                        className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 pb-2"
                                      >
                                        Abrir na Revisão
                                        <ArrowRight className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  <label className="block">
                                    <span className="block text-xs text-[var(--ink-2)] mb-1">
                                      O que falhou
                                    </span>
                                    <textarea
                                      rows={2}
                                      value={q.errorNote}
                                      onChange={(e) =>
                                        store.updateQuestion(selectedAssessment.id, q.id, {
                                          errorNote: e.target.value,
                                        })
                                      }
                                      placeholder="Descreva objetivamente o erro cometido..."
                                      className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                                    />
                                  </label>

                                  <label className="block">
                                    <span className="block text-xs text-[var(--ink-2)] mb-1">
                                      Como resolver corretamente
                                    </span>
                                    <textarea
                                      rows={2}
                                      value={q.correctApproach}
                                      onChange={(e) =>
                                        store.updateQuestion(selectedAssessment.id, q.id, {
                                          correctApproach: e.target.value,
                                        })
                                      }
                                      placeholder="Passo-chave ou regra para acertar da próxima vez..."
                                      className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                                    />
                                  </label>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add Question Form */}
                {showAddQuestion && (
                  <form
                    onSubmit={handleAddQuestion}
                    className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 space-y-4"
                  >
                    <div className="text-sm font-semibold text-[var(--ink)]">
                      Nova questão / alínea
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                      <label className="sm:col-span-2 block">
                        <span className="block text-xs text-[var(--ink-2)] mb-1">Alínea</span>
                        <input
                          type="text"
                          value={qLabel}
                          onChange={(e) => setQLabel(e.target.value)}
                          placeholder={`${selectedAssessment.questions.length + 1}.a`}
                          className="w-full font-mono-num text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                        />
                      </label>
                      <label className="sm:col-span-6 block">
                        <span className="block text-xs text-[var(--ink-2)] mb-1">Tópico</span>
                        <input
                          type="text"
                          list="discipline-topics-list"
                          value={qTopic}
                          onChange={(e) => setQTopic(e.target.value)}
                          placeholder={selectedDiscipline?.topics[0] ?? 'Tópico da questão'}
                          className="w-full text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                        />
                      </label>
                      <label className="sm:col-span-2 block">
                        <span className="block text-xs text-[var(--ink-2)] mb-1">Obtida</span>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={qMax}
                          value={qEarned}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setQEarned(val);
                            if (val < qMax) setQHasError(true);
                          }}
                          className="w-full font-mono-num text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                        />
                      </label>
                      <label className="sm:col-span-2 block">
                        <span className="block text-xs text-[var(--ink-2)] mb-1">Máxima</span>
                        <input
                          type="number"
                          step="0.5"
                          min={0.5}
                          value={qMax}
                          onChange={(e) => setQMax(Number(e.target.value))}
                          className="w-full font-mono-num text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                        />
                      </label>
                    </div>

                    <label className="inline-flex items-center gap-2 text-sm text-[var(--ink)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={qHasError}
                        onChange={(e) => setQHasError(e.target.checked)}
                        className="rounded border-[var(--border-strong)]"
                      />
                      Registar erro para consolidação na Revisão
                    </label>

                    {qHasError && (
                      <div className="space-y-3 pt-1">
                        <label className="block max-w-xs">
                          <span className="block text-xs text-[var(--ink-2)] mb-1">
                            Tipo de erro
                          </span>
                          <select
                            value={qCategory}
                            onChange={(e) => setQCategory(e.target.value as ErrorCategory)}
                            className="w-full text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                          >
                            {ERROR_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="block text-xs text-[var(--ink-2)] mb-1">
                            O que falhou
                          </span>
                          <textarea
                            rows={2}
                            value={qErrorNote}
                            onChange={(e) => setQErrorNote(e.target.value)}
                            placeholder="Qual foi o erro exato?"
                            className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                          />
                        </label>
                        <label className="block">
                          <span className="block text-xs text-[var(--ink-2)] mb-1">
                            Abordagem correta
                          </span>
                          <textarea
                            rows={2}
                            value={qApproach}
                            onChange={(e) => setQApproach(e.target.value)}
                            placeholder="Regra ou passo para não repetir o erro"
                            className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                          />
                        </label>
                      </div>
                    )}

                    <div className="flex justify-end gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => setShowAddQuestion(false)}
                        className="px-3.5 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
                      >
                        Guardar alínea
                      </button>
                    </div>
                  </form>
                )}

                <datalist id="discipline-topics-list">
                  {selectedDiscipline?.topics.map((topic) => (
                    <option key={topic} value={topic} />
                  ))}
                </datalist>
              </div>
            </section>
          )}
        </div>
      )}

      {/* New Assessment Modal from top bar */}
      <Modal
        open={openNewAssessment}
        onClose={onCloseNewAssessment}
        title="Nova avaliação"
        subtitle="Fica disponível simultaneamente no Material, no Plano e na Correção."
      >
        {store.academic.disciplines.length === 0 ? (
          <div className="space-y-4">
            <p className="text-sm text-[var(--ink-2)]">
              Crie primeiro uma disciplina no Material para associar avaliações e calcular médias.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onCloseNewAssessment}
                className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => {
                  onCloseNewAssessment();
                  store.setActiveSection('material');
                }}
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
              >
                Ir para Material
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateAssessment} className="space-y-4">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                Disciplina
              </span>
              <select
                value={newAssDiscId}
                onChange={(e) => setNewAssDiscId(e.target.value)}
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
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Título</span>
              <input
                type="text"
                required
                value={newAssTitle}
                onChange={(e) => setNewAssTitle(e.target.value)}
                placeholder="Ex: Frequência 2"
                className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <div className="grid grid-cols-3 gap-3">
              <label className="block">
                <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Tipo</span>
                <select
                  value={newAssType}
                  onChange={(e) => setNewAssType(e.target.value as AssessmentType)}
                  className="w-full text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                >
                  <option value="Frequência">Frequência</option>
                  <option value="Exame">Exame</option>
                  <option value="Mini-teste">Mini-teste</option>
                  <option value="Trabalho">Trabalho</option>
                </select>
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Data</span>
                <input
                  type="date"
                  value={newAssDate}
                  onChange={(e) => setNewAssDate(e.target.value)}
                  className="w-full font-mono-num text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                />
              </label>
              <label className="block">
                <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Peso (%)</span>
                <input
                  type="number"
                  min={5}
                  max={100}
                  value={newAssWeight}
                  onChange={(e) => setNewAssWeight(Number(e.target.value))}
                  className="w-full font-mono-num text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onCloseNewAssessment}
                className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
              >
                Criar avaliação
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
