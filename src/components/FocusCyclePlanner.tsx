import React, { useEffect, useState } from 'react';
import { Clock, Moon, Plus, Target, Timer, X } from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';

interface FocusCyclePlannerProps {
  store: CadernoStore;
}

function formatHm(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function formatClockEnd(totalMinutesFromNow: number, nowMs: number): string {
  const end = new Date(nowMs + totalMinutesFromNow * 60_000);
  return `${String(end.getHours()).padStart(2, '0')}:${String(end.getMinutes()).padStart(2, '0')}`;
}

function MiniRing({
  value,
  max,
  label,
  tone,
}: {
  value: number;
  max: number;
  label: string;
  tone: 'accent' | 'ok' | 'ink';
}) {
  const size = 40;
  const r = 16;
  const c = 2 * Math.PI * r;
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  const offset = c * (1 - ratio);
  const strokeVar =
    tone === 'accent'
      ? 'var(--accent)'
      : tone === 'ok'
      ? 'var(--ok)'
      : 'var(--warn)';

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative w-10 h-10 flex items-center justify-center">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="absolute inset-0 -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--border)"
            strokeWidth="2.5"
          />
          {value > 0 && (
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={strokeVar}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={c}
              strokeDashoffset={offset}
            />
          )}
        </svg>
        <span className="relative z-10 font-mono-num text-xs font-semibold text-[var(--ink)]">
          {value}
        </span>
      </div>
      <span className="text-[10px] text-[var(--ink-3)]">{label}</span>
    </div>
  );
}

export function FocusCyclePlanner({ store }: FocusCyclePlannerProps) {
  const { focusMinutes, breakMinutes, repeats } = store.timer;
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Refresh projected finish clock every 30s
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const totalCycles = repeats + 1;
  const totalFocusMinutes = focusMinutes * totalCycles;
  const totalBreakMinutes = breakMinutes * totalCycles;
  const totalDurationMinutes = totalFocusMinutes + totalBreakMinutes;
  const projectedEnd = formatClockEnd(totalDurationMinutes, nowMs);

  const isPresetSaved = store.uiPrefs.cyclePresets.some(
    (p) =>
      p.focusMinutes === focusMinutes &&
      p.breakMinutes === breakMinutes &&
      p.repeats === repeats
  );

  return (
    <div className="px-6 sm:px-8 py-5 border-t border-[var(--border)] bg-[var(--bg)]/45 rounded-b-2xl space-y-5">
      {/* Main 2-column Ambie Planner: Sliders left, Live Forecast right */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
        {/* Left: 3 Sliders */}
        <div className="md:col-span-7 space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--ink-2)]">Minutos de foco</span>
              <span className="font-mono-num text-sm font-semibold text-[var(--ink)]">
                {focusMinutes}
              </span>
            </div>
            <input
              type="range"
              min={5}
              max={120}
              step={5}
              value={focusMinutes}
              onChange={(e) =>
                store.configureFocusCycle({ focusMinutes: Number(e.target.value) })
              }
              aria-label="Minutos de foco"
              className="w-full accent-[var(--accent)] cursor-pointer h-1.5"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--ink-2)]">Minutos de descanso</span>
              <span className="font-mono-num text-sm font-semibold text-[var(--ink)]">
                {breakMinutes}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={30}
              step={1}
              value={breakMinutes}
              onChange={(e) =>
                store.configureFocusCycle({ breakMinutes: Number(e.target.value) })
              }
              aria-label="Minutos de descanso"
              className="w-full accent-[var(--ok)] cursor-pointer h-1.5"
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[var(--ink-2)]">Repete</span>
              <span className="font-mono-num text-sm font-semibold text-[var(--ink)]">
                {repeats}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={8}
              step={1}
              value={repeats}
              onChange={(e) =>
                store.configureFocusCycle({ repeats: Number(e.target.value) })
              }
              aria-label="Repetições"
              className="w-full accent-[var(--warn)] cursor-pointer h-1.5"
            />
          </div>
        </div>

        {/* Right: 2x2 Live Session Forecast (Fim / Foco / Duração / Descanso) */}
        <div className="md:col-span-5 grid grid-cols-2 gap-x-6 gap-y-5 md:pl-6 md:border-l border-[var(--border)]">
          <div>
            <div className="flex items-center gap-1.5 text-xs text-[var(--ink-3)]">
              <Clock className="w-3.5 h-3.5" />
              <span>Fim</span>
            </div>
            <div className="font-mono-num text-xl font-semibold text-[var(--ink)] mt-0.5">
              {projectedEnd}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-[var(--ink-3)]">
              <Target className="w-3.5 h-3.5" />
              <span>Foco</span>
            </div>
            <div className="font-mono-num text-xl font-semibold text-[var(--ink)] mt-0.5">
              {formatHm(totalFocusMinutes)}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-[var(--ink-3)]">
              <Timer className="w-3.5 h-3.5" />
              <span>Duração</span>
            </div>
            <div className="font-mono-num text-xl font-semibold text-[var(--ink)] mt-0.5">
              {formatHm(totalDurationMinutes)}
            </div>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-xs text-[var(--ink-3)]">
              <Moon className="w-3.5 h-3.5" />
              <span>Descanso</span>
            </div>
            <div className="font-mono-num text-xl font-semibold text-[var(--ink)] mt-0.5">
              {formatHm(totalBreakMinutes)}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom: Saved Cycle Presets with Mini Progress Rings */}
      <div className="pt-4 border-t border-[var(--border)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs text-[var(--ink-3)]">
            Ciclos rápidos ({totalCycles} {totalCycles === 1 ? 'bloco' : 'blocos'})
          </span>
          {!isPresetSaved && (
            <button
              type="button"
              onClick={store.saveFocusCyclePreset}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Guardar combinação
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {store.uiPrefs.cyclePresets.map((preset) => {
            const selected =
              preset.focusMinutes === focusMinutes &&
              preset.breakMinutes === breakMinutes &&
              preset.repeats === repeats;
            return (
              <div
                key={preset.id}
                className={`group relative rounded-xl border transition-colors ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--surface)]'
                    : 'border-[var(--border)] bg-[var(--surface)]/70 hover:border-[var(--border-strong)] hover:bg-[var(--surface)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => store.applyFocusCyclePreset(preset)}
                  className="px-3.5 py-2.5 flex items-center gap-3 text-left"
                >
                  <MiniRing value={preset.focusMinutes} max={120} label="Foco" tone="accent" />
                  <MiniRing value={preset.breakMinutes} max={30} label="Descanso" tone="ok" />
                  <MiniRing value={preset.repeats} max={8} label="Repete" tone="ink" />
                </button>
                {store.uiPrefs.cyclePresets.length > 2 && (
                  <button
                    type="button"
                    onClick={() => store.removeFocusCyclePreset(preset.id)}
                    aria-label="Remover combinação"
                    className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-3)] hover:text-[var(--err)] flex items-center justify-center transition-opacity"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
