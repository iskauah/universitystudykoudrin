import React, { useMemo, useState } from 'react';
import { ArrowRight, Check, Plus, Trash2, X } from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import {
  addDaysIso,
  computeAssessmentScore,
  computeDisciplineAverage,
  computeRequiredGrade,
  formatGradePt,
  formatShortDatePt,
  getTodayIso,
} from '../store/helpers';
import { AssessmentType } from '../store/types';
import { Modal } from '../components/Modal';

interface MaterialViewProps {
  store: CadernoStore;
  openNewDiscipline: boolean;
  onCloseNewDiscipline: () => void;
  onOpenNewDiscipline: () => void;
}

export function MaterialView({
  store,
  openNewDiscipline,
  onCloseNewDiscipline,
  onOpenNewDiscipline,
}: MaterialViewProps) {
  const activeSemester = store.activeSemester;
  const semesterDisciplines = useMemo(
    () =>
      store.academic.disciplines.filter(
        (d) => !activeSemester || d.semesterId === activeSemester.id
      ),
    [store.academic.disciplines, activeSemester]
  );

  const selectedDiscipline = useMemo(() => {
    if (store.selectedDisciplineId) {
      const found = semesterDisciplines.find((d) => d.id === store.selectedDisciplineId);
      if (found) return found;
    }
    return semesterDisciplines[0] ?? null;
  }, [semesterDisciplines, store.selectedDisciplineId]);

  const [newTopic, setNewTopic] = useState('');
  const [semesterModalOpen, setSemesterModalOpen] = useState(false);
  const [assessmentModalOpen, setAssessmentModalOpen] = useState(false);

  // Semester form state
  const [semName, setSemName] = useState('');
  const [semStart, setSemStart] = useState(getTodayIso());
  const [semEnd, setSemEnd] = useState(addDaysIso(getTodayIso(), 130));

  // Discipline form state
  const [discName, setDiscName] = useState('');
  const [discCode, setDiscCode] = useState('');
  const [discEcts, setDiscEcts] = useState(6);
  const [discTopicsRaw, setDiscTopicsRaw] = useState('');

  // Assessment form state
  const [assTitle, setAssTitle] = useState('');
  const [assType, setAssType] = useState<AssessmentType>('Frequência');
  const [assDate, setAssDate] = useState(addDaysIso(getTodayIso(), 14));
  const [assWeight, setAssWeight] = useState(40);

  const disciplineAssessments = useMemo(() => {
    if (!selectedDiscipline) return [];
    return store.academic.assessments
      .filter((a) => a.disciplineId === selectedDiscipline.id)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [store.academic.assessments, selectedDiscipline]);

  const activeErrorsByTopic = useMemo(() => {
    const map = new Map<string, { count: number; firstKey: string }>();
    if (!selectedDiscipline) return map;
    for (const item of store.reviewItems) {
      if (item.disciplineId !== selectedDiscipline.id || item.reviewStatus === 'Consolidado') {
        continue;
      }
      const key = item.topic.trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { count: 1, firstKey: item.key });
      }
    }
    return map;
  }, [store.reviewItems, selectedDiscipline]);

  const completedTopicsSet = useMemo(
    () => new Set(selectedDiscipline?.completedTopics ?? []),
    [selectedDiscipline]
  );

  const selectedTopicsDone = selectedDiscipline
    ? selectedDiscipline.topics.filter((t) => completedTopicsSet.has(t)).length
    : 0;
  const selectedTopicsTotal = selectedDiscipline?.topics.length ?? 0;
  const selectedTopicsPct =
    selectedTopicsTotal > 0 ? Math.round((selectedTopicsDone / selectedTopicsTotal) * 100) : 0;

  const targetAverage = store.academic.dream.targetAverage;
  const requiredForTarget = useMemo(
    () =>
      selectedDiscipline
        ? computeRequiredGrade(selectedDiscipline.id, store.academic.assessments, targetAverage)
        : null,
    [selectedDiscipline, store.academic.assessments, targetAverage]
  );
  const requiredForPass = useMemo(
    () =>
      selectedDiscipline
        ? computeRequiredGrade(selectedDiscipline.id, store.academic.assessments, 10)
        : null,
    [selectedDiscipline, store.academic.assessments]
  );

  const handleAddSemester = (e: React.FormEvent) => {
    e.preventDefault();
    if (!semName.trim()) return;
    store.addSemester(semName, semStart, semEnd);
    setSemName('');
    setSemesterModalOpen(false);
  };

  const handleAddDiscipline = (e: React.FormEvent) => {
    e.preventDefault();
    if (!discName.trim() || !activeSemester) return;
    const topics = discTopicsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    store.addDiscipline({
      semesterId: activeSemester.id,
      name: discName,
      code: discCode || discName.slice(0, 3),
      ects: discEcts,
      topics,
    });
    setDiscName('');
    setDiscCode('');
    setDiscEcts(6);
    setDiscTopicsRaw('');
    onCloseNewDiscipline();
  };

  const handleAddAssessment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assTitle.trim() || !selectedDiscipline) return;
    store.addAssessment({
      disciplineId: selectedDiscipline.id,
      title: assTitle,
      type: assType,
      date: assDate,
      weight: assWeight,
      maxScale: 20,
    });
    setAssTitle('');
    setAssWeight(40);
    setAssessmentModalOpen(false);
  };

  const handleAddTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDiscipline || !newTopic.trim()) return;
    store.addTopicToDiscipline(selectedDiscipline.id, newTopic);
    setNewTopic('');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header + Semester selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">Material</h1>

        <div className="flex items-center gap-2">
          <select
            aria-label="Selecionar semestre"
            value={activeSemester?.id ?? ''}
            onChange={(e) => store.setActiveSemester(e.target.value)}
            className="text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
          >
            {store.academic.semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSemesterModalOpen(true)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
          >
            Novo semestre
          </button>
        </div>
      </div>

      {semesterDisciplines.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-3">
          <p className="text-sm text-[var(--ink-2)]">
            Este semestre ainda não tem disciplinas registadas.
          </p>
          <button
            type="button"
            onClick={onOpenNewDiscipline}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
          >
            <Plus className="w-4 h-4" />
            Adicionar primeira disciplina
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Discipline list (4 cols) */}
          <div className="lg:col-span-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {semesterDisciplines.map((disc) => {
              const avg = computeDisciplineAverage(disc.id, store.academic.assessments);
              const doneTopics = disc.topics.filter((t) =>
                (disc.completedTopics ?? []).includes(t)
              ).length;
              const isSelected = selectedDiscipline?.id === disc.id;

              return (
                <button
                  key={disc.id}
                  type="button"
                  onClick={() => store.setSelectedDisciplineId(disc.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-[var(--surface-subtle)]'
                      : 'hover:bg-[var(--surface-subtle)]/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)] truncate">
                      {disc.name}
                    </div>
                    <div className="text-xs text-[var(--ink-3)] mt-0.5 tabular-nums">
                      {disc.code} · {disc.ects} ECTS
                      {disc.topics.length > 0 && ` · ${doneTopics}/${disc.topics.length} tópicos`}
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-medium text-[var(--ink)] shrink-0">
                    {avg !== null ? formatGradePt(avg) : '—'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected discipline detail (8 cols) */}
          {selectedDiscipline && (
            <div className="lg:col-span-8 space-y-8">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--border)]">
                <div>
                  <div className="text-xs tabular-nums text-[var(--ink-3)]">
                    {selectedDiscipline.code} · {selectedDiscipline.ects} ECTS
                  </div>
                  <h2 className="text-xl font-semibold text-[var(--ink)] mt-0.5">
                    {selectedDiscipline.name}
                  </h2>
                  {requiredForTarget &&
                    requiredForTarget.status !== 'no_graded' &&
                    requiredForTarget.status !== 'no_remaining' && (
                      <div className="text-xs tabular-nums mt-1.5 text-[var(--ink-2)]">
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
                              Máximo possível: {formatGradePt(requiredForTarget.maxAchievable)} / 20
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
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-3)]">
                    <span>Meta semanal</span>
                    <input
                      type="number"
                      min={0.5}
                      max={20}
                      step={0.5}
                      value={selectedDiscipline.weeklyTargetHours ?? 2}
                      onChange={(e) =>
                        store.updateDisciplineWeeklyTarget(
                          selectedDiscipline.id,
                          Number(e.target.value)
                        )
                      }
                      aria-label="Meta semanal em horas"
                      className="w-14 text-right tabular-nums text-xs font-medium px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                    />
                    <span>h</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => store.deleteDiscipline(selectedDiscipline.id)}
                    className="text-xs text-[var(--ink-3)] hover:text-[var(--err)] inline-flex items-center gap-1 py-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover
                  </button>
                </div>
              </div>

              {/* Assessments table */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--ink)]">Avaliações</h3>
                  <button
                    type="button"
                    onClick={() => setAssessmentModalOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nova avaliação
                  </button>
                </div>

                {disciplineAssessments.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--ink-2)]">
                    Sem avaliações definidas. Crie uma avaliação para que o prazo surja no Plano e fique pronta para Correção.
                  </div>
                ) : (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-xs text-[var(--ink-3)]">
                          <th className="py-2.5 px-4 font-medium">Avaliação</th>
                          <th className="py-2.5 px-3 font-medium">Data</th>
                          <th className="py-2.5 px-3 font-medium text-right">Peso</th>
                          <th className="py-2.5 px-3 font-medium text-right">Nota</th>
                          <th className="py-2.5 px-4 font-medium text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)] text-sm">
                        {disciplineAssessments.map((ass) => {
                          const { grade, errorCount } = computeAssessmentScore(ass);
                          return (
                            <tr
                              key={ass.id}
                              className="hover:bg-[var(--surface-subtle)]/40 transition-colors"
                            >
                              <td className="py-3 px-4">
                                <div className="font-medium text-[var(--ink)]">{ass.title}</div>
                                <div className="text-xs text-[var(--ink-3)]">
                                  {ass.type} · {ass.status}
                                  {errorCount > 0 ? ` · ${errorCount} erros` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-3 font-mono-num text-xs text-[var(--ink-2)] whitespace-nowrap">
                                {formatShortDatePt(ass.date)}
                              </td>
                              <td className="py-3 px-3 font-mono-num text-xs text-[var(--ink-2)] text-right whitespace-nowrap">
                                {ass.weight}%
                              </td>
                              <td className="py-3 px-3 font-mono-num text-sm font-medium text-[var(--ink)] text-right whitespace-nowrap">
                                {grade !== null ? `${formatGradePt(grade)} / 20` : '—'}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => store.navigateToCorrection(ass.id)}
                                  className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                                >
                                  Corrigir
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Verticalized syllabus checklist */}
              <section className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">
                      Programa
                    </h3>
                    {selectedTopicsTotal > 0 && (
                      <span className="text-xs tabular-nums text-[var(--ink-3)]">
                        <span className="text-[var(--ink)] font-medium">
                          {selectedTopicsDone}/{selectedTopicsTotal}
                        </span>
                        {' · '}
                        <span className={selectedTopicsPct === 100 ? 'text-[var(--ok)] font-medium' : ''}>
                          {selectedTopicsPct}%
                        </span>
                      </span>
                    )}
                  </div>
                  {selectedTopicsTotal > 0 && (
                    <div
                      className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden"
                      role="progressbar"
                      aria-label="Cobertura do programa"
                      aria-valuenow={selectedTopicsPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          selectedTopicsPct === 100 ? 'bg-[var(--ok)]' : 'bg-[var(--accent)]'
                        }`}
                        style={{ width: `${selectedTopicsPct}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
                  {selectedDiscipline.topics.length === 0 ? (
                    <p className="text-sm text-[var(--ink-2)]">
                      Sem tópicos registados.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--border)]">
                      {selectedDiscipline.topics.map((topic) => {
                        const isDone = completedTopicsSet.has(topic);
                        const errInfo = activeErrorsByTopic.get(topic.trim().toLowerCase());
                        return (
                          <li
                            key={topic}
                            className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-sm"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  store.toggleTopicCompleted(selectedDiscipline.id, topic)
                                }
                                aria-label={
                                  isDone
                                    ? `Desmarcar tópico ${topic}`
                                    : `Marcar tópico ${topic} como estudado`
                                }
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  isDone
                                    ? 'bg-[var(--ok)] border-[var(--ok)] text-white'
                                    : 'border-[var(--border-strong)] hover:border-[var(--accent)] bg-[var(--bg)]'
                                }`}
                              >
                                {isDone && <Check className="w-3 h-3" />}
                              </button>
                              <span
                                className={`truncate ${
                                  isDone ? 'line-through text-[var(--ink-3)]' : 'text-[var(--ink)]'
                                }`}
                              >
                                {topic}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              {errInfo && (
                                <button
                                  type="button"
                                  onClick={() => store.navigateToReview(errInfo.firstKey)}
                                  className="text-xs tabular-nums text-[var(--warn)] hover:underline whitespace-nowrap"
                                >
                                  {errInfo.count} {errInfo.count === 1 ? 'erro' : 'erros'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  store.removeTopicFromDiscipline(selectedDiscipline.id, topic)
                                }
                                aria-label={`Remover tópico ${topic}`}
                                className="p-1 text-[var(--ink-3)] hover:text-[var(--err)] transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <form
                    onSubmit={handleAddTopic}
                    className="pt-3 border-t border-[var(--border)] flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={newTopic}
                      onChange={(e) => setNewTopic(e.target.value)}
                      placeholder="Adicionar tópico..."
                      className="flex-1 text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
                    />
                    <button
                      type="submit"
                      disabled={!newTopic.trim()}
                      className="px-3.5 py-2 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-45 whitespace-nowrap"
                    >
                      Adicionar
                    </button>
                  </form>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* New Semester Modal */}
      <Modal
        open={semesterModalOpen}
        onClose={() => setSemesterModalOpen(false)}
        title="Novo semestre"
        subtitle="O novo semestre passa a ser o contexto ativo."
      >
        <form onSubmit={handleAddSemester} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Nome do semestre
            </span>
            <input
              type="text"
              required
              value={semName}
              onChange={(e) => setSemName(e.target.value)}
              placeholder="Ex: 2.º Semestre 2026/27"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Início</span>
              <input
                type="date"
                value={semStart}
                onChange={(e) => setSemStart(e.target.value)}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Fim</span>
              <input
                type="date"
                value={semEnd}
                onChange={(e) => setSemEnd(e.target.value)}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSemesterModalOpen(false)}
              className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
            >
              Criar semestre
            </button>
          </div>
        </form>
      </Modal>

      {/* New Discipline Modal */}
      <Modal
        open={openNewDiscipline}
        onClose={onCloseNewDiscipline}
        title="Nova disciplina"
        subtitle={activeSemester ? `Será criada em ${activeSemester.name}.` : undefined}
      >
        <form onSubmit={handleAddDiscipline} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Nome da disciplina
            </span>
            <input
              type="text"
              required
              value={discName}
              onChange={(e) => setDiscName(e.target.value)}
              placeholder="Ex: Sistemas Operativos"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Sigla</span>
              <input
                type="text"
                maxLength={8}
                value={discCode}
                onChange={(e) => setDiscCode(e.target.value)}
                placeholder="Ex: SO"
                className="w-full font-mono-num uppercase text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">ECTS</span>
              <input
                type="number"
                min={1}
                max={30}
                value={discEcts}
                onChange={(e) => setDiscEcts(Number(e.target.value))}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
          </div>
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Tópicos iniciais (opcional, separados por vírgula)
            </span>
            <input
              type="text"
              value={discTopicsRaw}
              onChange={(e) => setDiscTopicsRaw(e.target.value)}
              placeholder="Processos, Concorrência, Memória"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCloseNewDiscipline}
              className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
            >
              Guardar disciplina
            </button>
          </div>
        </form>
      </Modal>

      {/* New Assessment Modal */}
      <Modal
        open={assessmentModalOpen}
        onClose={() => setAssessmentModalOpen(false)}
        title="Nova avaliação"
        subtitle={
          selectedDiscipline
            ? `${selectedDiscipline.name} — o prazo entra automaticamente no Plano.`
            : undefined
        }
      >
        <form onSubmit={handleAddAssessment} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Título</span>
            <input
              type="text"
              required
              value={assTitle}
              onChange={(e) => setAssTitle(e.target.value)}
              placeholder="Ex: Exame Normal"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Tipo</span>
              <select
                value={assType}
                onChange={(e) => setAssType(e.target.value as AssessmentType)}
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
                required
                value={assDate}
                onChange={(e) => setAssDate(e.target.value)}
                className="w-full font-mono-num text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Peso (%)</span>
              <input
                type="number"
                min={5}
                max={100}
                value={assWeight}
                onChange={(e) => setAssWeight(Number(e.target.value))}
                className="w-full font-mono-num text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssessmentModalOpen(false)}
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
      </Modal>
    </div>
  );
}
