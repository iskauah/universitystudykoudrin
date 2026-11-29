import React from 'react';
import {
  Calendar,
  CheckSquare,
  Compass,
  FolderOpen,
  Pause,
  RotateCcw,
  Settings,
  Sun,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import { SectionId } from '../store/types';
import { FocusTimerState } from '../store/useCadernoStore';
import { AMBIENT_SOUND_MAP } from '../store/ambientEngine';
import { AmbientMixerStore } from '../store/useAmbientMixer';
import { PWAInstallButton } from './PWAInstallButton';

interface SidebarProps {
  activeSection: SectionId;
  onSelectSection: (section: SectionId) => void;
  pendingReviewCount: number;
  todayPendingCount: number;
  timer: FocusTimerState;
  ambient: AmbientMixerStore;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const PRIMARY_ITEMS: Array<{
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'hoje', label: 'Hoje', icon: Sun },
  { id: 'plano', label: 'Plano', icon: Calendar },
  { id: 'material', label: 'Material', icon: FolderOpen },
  { id: 'correcao', label: 'Correção', icon: CheckSquare },
  { id: 'revisao', label: 'Revisão', icon: RotateCcw },
  { id: 'desempenho', label: 'Desempenho', icon: TrendingUp },
];

const SECONDARY_ITEMS: Array<{
  id: SectionId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'sonho', label: 'Sonho', icon: Compass },
  { id: 'configuracoes', label: 'Configurações', icon: Settings },
];

function formatTimerClock(seconds: number): string {
  const secs = Math.max(0, Math.floor(seconds));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function Sidebar({
  activeSection,
  onSelectSection,
  pendingReviewCount,
  todayPendingCount,
  timer,
  ambient,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (id: SectionId) => {
    onSelectSection(id);
    onCloseMobile();
  };

  const navContent = (
    <div className="flex flex-col h-full bg-[var(--surface)] border-r border-[var(--border)] select-none">
      {/* Wordmark */}
      <div className="h-14 px-5 flex items-center justify-between border-b border-[var(--border)]">
        <button
          type="button"
          onClick={() => handleSelect('hoje')}
          className="font-display text-lg font-semibold tracking-tight text-[var(--ink)] whitespace-nowrap shrink-0"
        >
          Caderno
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fechar menu"
          className="lg:hidden p-1.5 rounded-lg text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Primary cycle navigation */}
      <nav aria-label="Navegação principal" className="flex-1 px-3 py-4 flex flex-col justify-between overflow-y-auto">
        <div className="space-y-0.5">
          {PRIMARY_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            const count =
              item.id === 'revisao' && pendingReviewCount > 0
                ? pendingReviewCount
                : item.id === 'hoje' && todayPendingCount > 0
                ? todayPendingCount
                : null;

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelect(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--surface-subtle)] text-[var(--ink)] font-medium'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]/60 font-normal'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--ink-3)]'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {count !== null && (
                  <span className="font-mono-num text-xs text-[var(--ink-3)] pl-2">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Bottom area: active timer continuity (only when active & outside Hoje) + secondary links */}
        <div className="pt-4 mt-4 border-t border-[var(--border)] space-y-2">
          {timer.hasStarted && activeSection !== 'hoje' && (
            <button
              type="button"
              onClick={() => handleSelect('hoje')}
              className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-left hover:border-[var(--border-strong)] transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-[var(--ink-2)]">
                <span>
                  {timer.phase === 'break'
                    ? timer.isRunning
                      ? 'Em pausa'
                      : 'Pausa parada'
                    : timer.isRunning
                    ? 'Em foco'
                    : 'Foco pausado'}
                </span>
                <span
                  className={`font-display tabular-nums font-semibold ${
                    timer.phase === 'break' ? 'text-[var(--ok)]' : 'text-[var(--accent)]'
                  }`}
                >
                  {formatTimerClock(
                    timer.phase === 'focus' && timer.mode === 'stopwatch'
                      ? timer.elapsedSeconds
                      : timer.secondsLeft
                  )}
                </span>
              </div>
            </button>
          )}

          {ambient.isPlaying && ambient.slots.length > 0 && activeSection !== 'hoje' && (
            <div className="w-full px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => handleSelect('hoje')}
                className="flex items-center gap-2 min-w-0 text-left text-xs text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors"
                title="Abrir misturador de som ambiente em Hoje"
              >
                <Volume2 className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
                <span className="truncate">
                  {ambient.slots
                    .map((s) => AMBIENT_SOUND_MAP[s.soundId]?.name)
                    .filter(Boolean)
                    .join(' + ')}
                </span>
              </button>
              <button
                type="button"
                onClick={() => ambient.togglePlay()}
                aria-label="Pausar som ambiente"
                title="Pausar som ambiente"
                className="p-1 rounded-md text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors shrink-0"
              >
                <Pause className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="space-y-0.5">
            {SECONDARY_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--surface-subtle)] text-[var(--ink)] font-medium'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]/60 font-normal'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[var(--accent)]' : 'text-[var(--ink-3)]'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>

          <PWAInstallButton variant="compact" />
        </div>
      </nav>
    </div>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block w-[236px] shrink-0 h-screen sticky top-0">
        {navContent}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 lg:hidden flex bg-black/35"
          onClick={onCloseMobile}
        >
          <div
            className="w-[248px] max-w-[82vw] h-full"
            onClick={(e) => e.stopPropagation()}
          >
            {navContent}
          </div>
        </div>
      )}
    </>
  );
}
