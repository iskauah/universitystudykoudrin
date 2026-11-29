import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import {
  computeOverallAverage,
  diffDaysFromToday,
  formatGradePt,
  formatShortDatePt,
} from '../store/helpers';

interface DreamViewProps {
  store: CadernoStore;
  editing: boolean;
  onSetEditing: (val: boolean) => void;
}

export function DreamView({ store, editing, onSetEditing }: DreamViewProps) {
  const { dream } = store.academic;
  const [title, setTitle] = useState(dream.title);
  const [institution, setInstitution] = useState(dream.institution);
  const [targetAverage, setTargetAverage] = useState(dream.targetAverage);
  const [horizonDate, setHorizonDate] = useState(dream.horizonDate);
  const [motivation, setMotivation] = useState(dream.motivation);
  const [newMilestone, setNewMilestone] = useState('');

  useEffect(() => {
    if (!editing) return;
    setTitle(dream.title);
    setInstitution(dream.institution);
    setTargetAverage(dream.targetAverage);
    setHorizonDate(dream.horizonDate);
    setMotivation(dream.motivation);
  }, [editing, dream]);

  const currentAverage = useMemo(
    () => computeOverallAverage(store.academic.disciplines, store.academic.assessments),
    [store.academic.disciplines, store.academic.assessments]
  );

  const daysRemaining = diffDaysFromToday(dream.horizonDate);
  const gap =
    currentAverage !== null ? Number((currentAverage - dream.targetAverage).toFixed(1)) : null;

  const progressPct = useMemo(() => {
    if (currentAverage === null || dream.targetAverage <= 0) return 0;
    return Math.min(100, Math.max(0, Math.round((currentAverage / dream.targetAverage) * 100)));
  }, [currentAverage, dream.targetAverage]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    store.updateDream({
      title: title.trim() || dream.title,
      institution: institution.trim(),
      targetAverage: Math.min(20, Math.max(10, targetAverage)),
      horizonDate,
      motivation: motivation.trim(),
    });
    onSetEditing(false);
  };

  const handleAddMilestone = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMilestone.trim()) return;
    store.addDreamMilestone(newMilestone);
    setNewMilestone('');
  };

  return (
    <div className="max-w-3xl mx-auto space-y-10">
      <header>
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">Sonho</h1>
      </header>

      {editing ? (
        <form
          onSubmit={handleSave}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 space-y-4"
        >
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Objetivo principal
            </span>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Contexto ou instituição (opcional)
            </span>
            <input
              type="text"
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                Média-alvo (0–20)
              </span>
              <input
                type="number"
                step="0.1"
                min={10}
                max={20}
                value={targetAverage}
                onChange={(e) => setTargetAverage(Number(e.target.value))}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
                Data-horizonte
              </span>
              <input
                type="date"
                value={horizonDate}
                onChange={(e) => setHorizonDate(e.target.value)}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
          </div>

          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Porque importa
            </span>
            <textarea
              rows={3}
              value={motivation}
              onChange={(e) => setMotivation(e.target.value)}
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => onSetEditing(false)}
              className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
            >
              Guardar objetivo
            </button>
          </div>
        </form>
      ) : (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            {dream.title.trim() ? (
              <>
                {dream.institution && (
                  <div className="text-xs text-[var(--ink-3)]">{dream.institution}</div>
                )}
                <h2 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">
                  {dream.title}
                </h2>
                {dream.motivation && (
                  <p className="text-sm leading-relaxed text-[var(--ink-2)] max-w-2xl">
                    {dream.motivation}
                  </p>
                )}
              </>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-[var(--ink)]">
                    Defina o seu objetivo académico
                  </h2>
                  <p className="text-sm text-[var(--ink-2)]">
                    Dê um nome, uma média-alvo e uma data-horizonte para acompanhar o progresso real do semestre.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onSetEditing(true)}
                  className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] whitespace-nowrap self-start sm:self-auto shrink-0"
                >
                  Definir objetivo
                </button>
              </div>
            )}
          </div>

          {/* Real metric bridge */}
          <div className="pt-6 border-t border-[var(--border)] space-y-4">
            <div className="grid grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-[var(--ink-3)]">Média atual</div>
                <div className="font-mono-num text-2xl font-semibold text-[var(--ink)] mt-0.5">
                  {currentAverage !== null ? formatGradePt(currentAverage) : '—'}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-3)]">Meta</div>
                <div className="font-mono-num text-2xl font-semibold text-[var(--ink)] mt-0.5">
                  {formatGradePt(dream.targetAverage)}
                </div>
              </div>
              <div>
                <div className="text-xs text-[var(--ink-3)]">Horizonte</div>
                <div className="font-mono-num text-2xl font-semibold text-[var(--ink)] mt-0.5">
                  {daysRemaining >= 0 ? `${daysRemaining} d` : formatShortDatePt(dream.horizonDate)}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="h-1.5 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--accent)] transition-all duration-300"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <div className="text-xs text-[var(--ink-2)] font-mono-num">
                {gap === null
                  ? 'Corrija avaliações para calcular a distância real até à meta.'
                  : gap >= 0
                  ? `Acima da meta por +${formatGradePt(gap)} valores.`
                  : `Faltam ${formatGradePt(Math.abs(gap))} valores para atingir a meta.`}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Concrete Milestones */}
      <section className="space-y-4">
        <h3 className="text-base font-semibold text-[var(--ink)]">Etapas até ao objetivo</h3>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          {dream.milestones.length === 0 ? (
            <div className="p-6 text-sm text-[var(--ink-2)]">
              Adicione pequenas etapas concretas que sustentem este objetivo ao longo do semestre.
            </div>
          ) : (
            dream.milestones.map((ms) => (
              <div
                key={ms.id}
                className="px-4 py-3.5 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => store.toggleDreamMilestone(ms.id)}
                    aria-label="Alternar etapa"
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition-colors ${
                      ms.done
                        ? 'bg-[var(--ok)] border-[var(--ok)] text-white'
                        : 'border-[var(--border-strong)] bg-[var(--bg)]'
                    }`}
                  >
                    {ms.done && <Check className="w-3.5 h-3.5" />}
                  </button>
                  <span
                    className={`text-sm ${
                      ms.done ? 'line-through text-[var(--ink-3)]' : 'text-[var(--ink)]'
                    }`}
                  >
                    {ms.label}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => store.removeDreamMilestone(ms.id)}
                  aria-label="Remover etapa"
                  className="p-1 text-[var(--ink-3)] hover:text-[var(--err)]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleAddMilestone} className="flex items-center gap-2">
          <input
            type="text"
            value={newMilestone}
            onChange={(e) => setNewMilestone(e.target.value)}
            placeholder="Adicionar etapa..."
            className="flex-1 text-sm px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
          />
          <button
            type="submit"
            disabled={!newMilestone.trim()}
            className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-45 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Adicionar
          </button>
        </form>
      </section>
    </div>
  );
}
