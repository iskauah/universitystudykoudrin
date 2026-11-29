import React, { useMemo, useState } from 'react';
import { Menu, Plus } from 'lucide-react';
import { useCadernoStore } from './store/useCadernoStore';
import { useAmbientMixer } from './store/useAmbientMixer';
import { getTodayIso } from './store/helpers';
import { SectionId } from './store/types';
import { Sidebar } from './components/Sidebar';
import { ThemeStrip } from './components/ThemeStrip';
import { NewTaskModal, TaskModalPreset } from './components/NewTaskModal';
import { OfflineIndicator } from './components/PWAInstallButton';
import { TodayView } from './views/TodayView';
import { PlanView } from './views/PlanView';
import { MaterialView } from './views/MaterialView';
import { CorrectionView } from './views/CorrectionView';
import { ReviewView } from './views/ReviewView';
import { PerformanceView } from './views/PerformanceView';
import { DreamView } from './views/DreamView';
import { SettingsView } from './views/SettingsView';

const SECTION_TITLES: Record<SectionId, string> = {
  hoje: 'Hoje',
  plano: 'Plano',
  material: 'Material',
  correcao: 'Correção',
  revisao: 'Revisão',
  desempenho: 'Desempenho',
  sonho: 'Sonho',
  configuracoes: 'Configurações',
};

export function App() {
  const store = useCadernoStore();
  const ambient = useAmbientMixer(store.timer.isRunning);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Focused modal / inline triggers for the single primary top-bar CTA per surface
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [taskPreset, setTaskPreset] = useState<TaskModalPreset | undefined>(undefined);
  const [newDisciplineOpen, setNewDisciplineOpen] = useState(false);
  const [newAssessmentOpen, setNewAssessmentOpen] = useState(false);
  const [newErrorOpen, setNewErrorOpen] = useState(false);
  const [editingDream, setEditingDream] = useState(false);

  const todayIso = getTodayIso();

  const todayPendingCount = useMemo(
    () =>
      store.academic.tasks.filter(
        (t) => !t.completed && (t.inToday || t.dueDate === todayIso)
      ).length,
    [store.academic.tasks, todayIso]
  );

  const pendingReviewCount = useMemo(
    () => store.reviewItems.filter((r) => r.reviewStatus !== 'Consolidado').length,
    [store.reviewItems]
  );

  const openTaskModal = (preset?: TaskModalPreset) => {
    setTaskPreset(preset);
    setTaskModalOpen(true);
  };

  // Exactly ONE primary action per surface in the top bar
  const primaryAction = useMemo((): { label: string; onClick: () => void } | null => {
    switch (store.activeSection) {
      case 'hoje':
        return {
          label: 'Nova tarefa',
          onClick: () => openTaskModal({ dueDate: todayIso, inToday: true }),
        };
      case 'plano':
        return {
          label: 'Agendar tarefa',
          onClick: () => openTaskModal({ dueDate: todayIso, inToday: false }),
        };
      case 'material':
        return {
          label: 'Nova disciplina',
          onClick: () => setNewDisciplineOpen(true),
        };
      case 'correcao':
        return {
          label: 'Nova avaliação',
          onClick: () => setNewAssessmentOpen(true),
        };
      case 'revisao':
        return {
          label: 'Registar erro',
          onClick: () => setNewErrorOpen(true),
        };
      case 'desempenho':
        return {
          label: 'Exportar dados',
          onClick: store.exportAcademicJson,
        };
      case 'sonho':
        return {
          label: editingDream
            ? 'Fechar edição'
            : store.academic.dream.title.trim()
            ? 'Editar objetivo'
            : 'Definir objetivo',
          onClick: () => setEditingDream((v) => !v),
        };
      case 'configuracoes':
        return null;
    }
  }, [
    store.activeSection,
    store.exportAcademicJson,
    store.academic.dream.title,
    todayIso,
    editingDream,
  ]);

  const activeTimerClock = useMemo(() => {
    const secs =
      store.timer.phase === 'focus' && store.timer.mode === 'stopwatch'
        ? store.timer.elapsedSeconds
        : store.timer.secondsLeft;
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    if (h > 0) {
      return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }, [store.timer.phase, store.timer.mode, store.timer.elapsedSeconds, store.timer.secondsLeft]);

  return (
    <div className="min-h-screen flex bg-[var(--bg)] text-[var(--ink)]">
      <Sidebar
        activeSection={store.activeSection}
        onSelectSection={(sec) => {
          store.setActiveSection(sec);
          setEditingDream(false);
        }}
        pendingReviewCount={pendingReviewCount}
        todayPendingCount={todayPendingCount}
        timer={store.timer}
        ambient={ambient}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Top Bar: Contextual breadcrumb + active timer pulse + 1 primary action */}
        <header className="h-14 sticky top-0 z-20 bg-[var(--bg)]/95 backdrop-blur-xs border-b border-[var(--border)] px-5 sm:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir navegação"
              className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              {store.activeSemester && (
                <>
                  <span className="hidden sm:inline text-[var(--ink-3)] truncate">
                    {store.activeSemester.name}
                  </span>
                  <span className="hidden sm:inline text-[var(--border-strong)]" aria-hidden="true">
                    /
                  </span>
                </>
              )}
              <span className="font-medium text-[var(--ink)] whitespace-nowrap">
                {SECTION_TITLES[store.activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            {store.timer.isRunning && (
              <button
                type="button"
                onClick={() => store.setActiveSection('hoje')}
                title={
                  store.timer.phase === 'break'
                    ? 'Pausa em curso — abrir Hoje'
                    : 'Bloco de estudo em curso — abrir Hoje'
                }
                aria-label={`${
                  store.timer.phase === 'break' ? 'Pausa em curso' : 'Bloco de estudo em curso'
                }, ${activeTimerClock}. Abrir Hoje.`}
                className="inline-flex items-center gap-2 text-xs text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors whitespace-nowrap shrink-0"
              >
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full animate-focus-dot shrink-0 ${
                    store.timer.phase === 'break' ? 'bg-[var(--ok)]' : 'bg-[var(--accent)]'
                  }`}
                />
                <span className="hidden sm:inline">
                  {store.timer.phase === 'break' ? 'Em pausa' : 'Em foco'}
                </span>
                <span
                  className={`font-mono-num font-medium ${
                    store.timer.phase === 'break' ? 'text-[var(--ok)]' : 'text-[var(--accent)]'
                  }`}
                >
                  {activeTimerClock}
                </span>
              </button>
            )}

            {primaryAction && (
              <button
                type="button"
                onClick={primaryAction.onClick}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                {store.activeSection !== 'desempenho' && store.activeSection !== 'sonho' && (
                  <Plus className="w-3.5 h-3.5" />
                )}
                {primaryAction.label}
              </button>
            )}
          </div>

          {store.timer.isRunning && (
            <span
              aria-hidden="true"
              className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] animate-focus-bar ${
                store.timer.phase === 'break' ? 'bg-[var(--ok)]' : 'bg-[var(--accent)]'
              }`}
            />
          )}
        </header>

        {/* Simplified Theme-Only Onboarding Strip (local visual preference only) */}
        {!store.uiPrefs.themeConfirmed && (
          <ThemeStrip
            theme={store.uiPrefs.theme}
            onSelectTheme={store.setTheme}
            onConfirm={() => store.confirmTheme()}
          />
        )}

        {/* Active Surface Canvas */}
        <main className="flex-1 px-5 sm:px-8 py-8 sm:py-10">
          {store.activeSection === 'hoje' && (
            <TodayView
              store={store}
              ambient={ambient}
              onOpenNewTaskModal={(preset) =>
                openTaskModal({ dueDate: todayIso, inToday: true, ...preset })
              }
            />
          )}

          {store.activeSection === 'plano' && (
            <PlanView store={store} onOpenNewTaskModal={openTaskModal} />
          )}

          {store.activeSection === 'material' && (
            <MaterialView
              store={store}
              openNewDiscipline={newDisciplineOpen}
              onCloseNewDiscipline={() => setNewDisciplineOpen(false)}
              onOpenNewDiscipline={() => setNewDisciplineOpen(true)}
            />
          )}

          {store.activeSection === 'correcao' && (
            <CorrectionView
              store={store}
              openNewAssessment={newAssessmentOpen}
              onCloseNewAssessment={() => setNewAssessmentOpen(false)}
            />
          )}

          {store.activeSection === 'revisao' && (
            <ReviewView
              store={store}
              openNewError={newErrorOpen}
              onCloseNewError={() => setNewErrorOpen(false)}
            />
          )}

          {store.activeSection === 'desempenho' && <PerformanceView store={store} />}

          {store.activeSection === 'sonho' && (
            <DreamView
              store={store}
              editing={editingDream}
              onSetEditing={setEditingDream}
            />
          )}

          {store.activeSection === 'configuracoes' && <SettingsView store={store} />}
        </main>
      </div>

      <NewTaskModal
        open={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        store={store}
        preset={taskPreset}
      />

      <OfflineIndicator />
    </div>
  );
}

export default App;
