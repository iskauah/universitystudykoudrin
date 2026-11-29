import React, { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { CadernoStore } from '../store/useCadernoStore';
import { getTodayIso } from '../store/helpers';
import { CognitiveLoad } from '../store/types';

export interface TaskModalPreset {
  dueDate?: string;
  disciplineId?: string;
  assessmentId?: string;
  title?: string;
  inToday?: boolean;
  cognitiveLoad?: CognitiveLoad;
}

interface NewTaskModalProps {
  open: boolean;
  onClose: () => void;
  store: CadernoStore;
  preset?: TaskModalPreset;
}

export function NewTaskModal({ open, onClose, store, preset }: NewTaskModalProps) {
  const todayIso = getTodayIso();
  const [title, setTitle] = useState('');
  const [disciplineId, setDisciplineId] = useState(store.academic.disciplines[0]?.id ?? '');
  const [quickDiscName, setQuickDiscName] = useState('');
  const [quickDiscCode, setQuickDiscCode] = useState('');
  const [assessmentId, setAssessmentId] = useState('');
  const [dueDate, setDueDate] = useState(todayIso);
  const [estimatedMinutes, setEstimatedMinutes] = useState(40);
  const [inToday, setInToday] = useState(true);
  const [cognitiveLoad, setCognitiveLoad] = useState<CognitiveLoad>('nobre');

  const hasDisciplines = store.academic.disciplines.length > 0;

  useEffect(() => {
    if (!open) return;
    setTitle(preset?.title ?? '');
    setDisciplineId(preset?.disciplineId || store.academic.disciplines[0]?.id || '');
    setQuickDiscName('');
    setQuickDiscCode('');
    setAssessmentId(preset?.assessmentId ?? '');
    const targetDate = preset?.dueDate ?? todayIso;
    setDueDate(targetDate);
    setInToday(preset?.inToday ?? targetDate === todayIso);
    setEstimatedMinutes(40);
    setCognitiveLoad(preset?.cognitiveLoad ?? 'nobre');
  }, [open, preset, store.academic.disciplines, todayIso]);

  const disciplineAssessments = store.academic.assessments.filter(
    (a) => a.disciplineId === disciplineId
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;

    let targetDisc = disciplineId || store.academic.disciplines[0]?.id || '';
    if (!targetDisc) {
      const cleanName = quickDiscName.trim();
      if (!cleanName) return;
      const derivedCode =
        quickDiscCode.trim().toUpperCase() ||
        cleanName
          .split(/\s+/)
          .map((w) => w[0] ?? '')
          .join('')
          .slice(0, 4)
          .toUpperCase() ||
        cleanName.slice(0, 3).toUpperCase();
      targetDisc = store.addDiscipline({
        semesterId: store.activeSemester?.id ?? store.academic.semesters[0]?.id ?? 'sem_default',
        name: cleanName,
        code: derivedCode,
        ects: 6,
        topics: [],
      });
    }

    store.addTask({
      title,
      disciplineId: targetDisc,
      assessmentId: assessmentId || undefined,
      dueDate,
      estimatedMinutes,
      inToday,
      cognitiveLoad,
    });
    onClose();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nova tarefa de estudo"
      subtitle="Fica disponível no Plano e, se marcada para hoje, entra imediatamente em Hoje."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <label className="block">
          <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
            O que vai estudar ou praticar
          </span>
          <input
            type="text"
            required
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex: Resolver ficha de séries alternadas"
            className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
          />
        </label>

        {hasDisciplines ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                Disciplina
              </span>
              <select
                value={disciplineId}
                onChange={(e) => {
                  setDisciplineId(e.target.value);
                  setAssessmentId('');
                }}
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
                Avaliação associada (opcional)
              </span>
              <select
                value={assessmentId}
                onChange={(e) => setAssessmentId(e.target.value)}
                className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              >
                <option value="">Nenhuma</option>
                {disciplineAssessments.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : (
          <div className="space-y-2.5 p-3.5 rounded-lg border border-[var(--border)] bg-[var(--bg)]/60">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[var(--ink-2)]">
                Criar primeira disciplina
              </span>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  store.setActiveSection('material');
                }}
                className="text-xs text-[var(--accent)] hover:underline whitespace-nowrap"
              >
                Gerir em Material
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <label className="sm:col-span-2 block">
                <span className="block text-[11px] text-[var(--ink-3)] mb-1">
                  Nome da disciplina
                </span>
                <input
                  type="text"
                  required
                  value={quickDiscName}
                  onChange={(e) => setQuickDiscName(e.target.value)}
                  placeholder="Ex: Cálculo II"
                  className="w-full text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] text-[var(--ink-3)] mb-1">
                  Sigla (opcional)
                </span>
                <input
                  type="text"
                  maxLength={8}
                  value={quickDiscCode}
                  onChange={(e) => setQuickDiscCode(e.target.value)}
                  placeholder="Ex: C2"
                  className="w-full font-mono-num uppercase text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                />
              </label>
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Data</span>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Tempo estimado (min)
            </span>
            <input
              type="number"
              min={5}
              max={240}
              step={5}
              value={estimatedMinutes}
              onChange={(e) => setEstimatedMinutes(Number(e.target.value))}
              className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <label className="inline-flex items-center gap-2 text-sm text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={inToday}
              onChange={(e) => setInToday(e.target.checked)}
            />
            Incluir em Hoje
          </label>

          <div
            className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]"
            role="group"
            aria-label="Exigência cognitiva"
          >
            {(['nobre', 'leve'] as CognitiveLoad[]).map((load) => (
              <button
                key={load}
                type="button"
                onClick={() => setCognitiveLoad(load)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  cognitiveLoad === load
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {load === 'nobre' ? 'Nobre' : 'Leve'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={!title.trim() || (!hasDisciplines && !quickDiscName.trim())}
            className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)] disabled:opacity-45"
          >
            Guardar tarefa
          </button>
        </div>
      </form>
    </Modal>
  );
}
