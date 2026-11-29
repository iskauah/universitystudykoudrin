import React, { useRef, useState } from 'react';
import { Download, Plus, RotateCcw, Trash2, Upload, Volume2, VolumeX, X } from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import { formatPrimeTimeRange, getActivePrimeTimeBlock } from '../store/helpers';
import { playSubtleChime } from '../store/sound';
import { isDelegatedInkSupported } from '../store/stylusEngine';
import { PalmRejectionMode, StylusSmoothing, StylusStrokeMode, ThemeId } from '../store/types';
import { StylusCalibrationPad } from '../components/StylusCalibrationPad';
import { PWAInstallButton } from '../components/PWAInstallButton';

interface SettingsViewProps {
  store: CadernoStore;
}

const PRIME_PRESETS = [
  { label: 'Manhã', startHour: 8, endHour: 12 },
  { label: 'Meio-dia', startHour: 11, endHour: 15 },
  { label: 'Tarde', startHour: 14, endHour: 18 },
  { label: 'Noite', startHour: 20, endHour: 23 },
];

const START_HOURS = Array.from({ length: 24 }, (_, i) => i);
const END_HOURS = Array.from({ length: 24 }, (_, i) => i + 1);

const THEME_OPTIONS: Array<{
  id: ThemeId;
  name: string;
  description: string;
  bg: string;
  surface: string;
  ink: string;
  accent: string;
}> = [
  {
    id: 'papel',
    name: 'Papel',
    description: 'Claro neutro com elevado contraste.',
    bg: '#F8F8F6',
    surface: '#FFFFFF',
    ink: '#171715',
    accent: '#1D4ED8',
  },
  {
    id: 'sepia',
    name: 'Sépia',
    description: 'Tom quente suave para leitura prolongada.',
    bg: '#F3EFE6',
    surface: '#FAF8F2',
    ink: '#1F1C17',
    accent: '#2B4C7E',
  },
  {
    id: 'noite',
    name: 'Noite',
    description: 'Escuro calmo com luminosidade controlada.',
    bg: '#111214',
    surface: '#17191D',
    ink: '#F0F1F3',
    accent: '#7DA3FF',
  },
];

export function SettingsView({ store }: SettingsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const showStatus = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage(null), 3200);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = store.importAcademicJson(String(reader.result ?? ''));
      showStatus(result.message);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="max-w-3xl mx-auto space-y-10">
      <header>
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">
          Configurações
        </h1>
      </header>

      {statusMessage && (
        <div
          role="status"
          className="px-4 py-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-sm text-[var(--ink)]"
        >
          {statusMessage}
        </div>
      )}

      {/* Section 1: Local Visual & Session Preferences */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-[var(--ink)]">Aparência</h2>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {THEME_OPTIONS.map((t) => {
            const active = store.uiPrefs.theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => store.confirmTheme(t.id)}
                className={`text-left rounded-xl border p-4 transition-colors space-y-3 ${
                  active
                    ? 'border-[var(--accent)] bg-[var(--surface)]'
                    : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
                }`}
              >
                {/* Minimal swatch preview */}
                <div
                  className="h-14 rounded-lg border p-2.5 flex flex-col justify-between"
                  style={{ backgroundColor: t.bg, borderColor: 'rgba(128,128,128,0.22)' }}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className="h-1.5 w-10 rounded-full"
                      style={{ backgroundColor: t.ink, opacity: 0.8 }}
                    />
                    <span
                      className="h-2 w-5 rounded-full"
                      style={{ backgroundColor: t.accent }}
                    />
                  </div>
                  <div
                    className="h-4 rounded-sm border"
                    style={{
                      backgroundColor: t.surface,
                      borderColor: 'rgba(128,128,128,0.18)',
                    }}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-sm font-medium text-[var(--ink)]">
                    <span>{t.name}</span>
                    {active && <span className="text-xs text-[var(--accent)]">Ativo</span>}
                  </div>
                  <p className="text-xs text-[var(--ink-3)] mt-0.5">{t.description}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Local Study Rhythm & Session Preferences */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          {/* Default Focus Duration */}
          <div className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">
                Duração padrão de foco
              </div>
              <div className="text-xs text-[var(--ink-3)] mt-0.5">
                Bloco inicial em Hoje.
              </div>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
              {[25, 45, 50, 60].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => store.setDefaultFocusMinutes(mins)}
                  className={`px-3 py-1 font-mono-num text-xs font-medium rounded-md transition-colors ${
                    store.uiPrefs.defaultFocusMinutes === mins
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  {mins}m
                </button>
              ))}
            </div>
          </div>

          {/* Subtle Audio Chime */}
          <div className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Sinal sonoro</div>
              <div className="text-xs text-[var(--ink-3)] mt-0.5">
                Acorde subtil ao terminar foco ou pausa.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => store.setSoundEnabled(!store.uiPrefs.soundEnabled)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  store.uiPrefs.soundEnabled
                    ? 'border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--ink)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-3)] hover:text-[var(--ink)]'
                }`}
              >
                {store.uiPrefs.soundEnabled ? (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Ativo
                  </>
                ) : (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    Silenciado
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => playSubtleChime()}
                className="px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
              >
                Testar
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Section 2: Biological Prime Time (Horários nobres) */}
      <section className="space-y-4 pt-4 border-t border-[var(--border)]">
        {(() => {
          const activeBlock = getActivePrimeTimeBlock(store.uiPrefs.primeTimeBlocks);
          return (
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-[var(--ink)]">Horários nobres</h2>
                <p className="text-xs text-[var(--ink-3)] mt-0.5">
                  Blocos de pico cognitivo para sugerir Tarefas Nobres em Hoje.
                </p>
              </div>
              {activeBlock && (
                <span className="text-xs font-mono-num text-[var(--accent)]">
                  Ativo agora · {formatPrimeTimeRange(activeBlock)}
                </span>
              )}
            </div>
          );
        })()}

        {/* Quick Period Presets */}
        <div className="flex flex-wrap items-center gap-2">
          {PRIME_PRESETS.map((preset) => {
            const selected = store.uiPrefs.primeTimeBlocks.some(
              (b) => b.startHour === preset.startHour && b.endHour === preset.endHour
            );
            return (
              <button
                key={preset.label}
                type="button"
                onClick={() => store.togglePrimeTimePreset(preset.startHour, preset.endHour)}
                className={`px-3 py-1.5 rounded-lg border text-xs transition-colors whitespace-nowrap ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)] font-medium'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
                }`}
              >
                {preset.label}{' '}
                <span className="font-mono-num opacity-80">
                  {formatPrimeTimeRange(preset)}
                </span>
              </button>
            );
          })}
        </div>

        {/* Editable Time Blocks */}
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          {store.uiPrefs.primeTimeBlocks.length === 0 ? (
            <div className="p-4 text-xs text-[var(--ink-3)]">
              Sem blocos definidos. Escolha um período acima ou adicione um intervalo.
            </div>
          ) : (
            store.uiPrefs.primeTimeBlocks.map((block, idx) => (
              <div
                key={block.id}
                className="px-4 py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3">
                  <span className="text-xs text-[var(--ink-3)] font-mono-num w-14">
                    Bloco {idx + 1}
                  </span>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label={`Início do bloco ${idx + 1}`}
                      value={block.startHour}
                      onChange={(e) =>
                        store.updatePrimeTimeBlock(block.id, {
                          startHour: Number(e.target.value),
                        })
                      }
                      className="font-mono-num text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                    >
                      {START_HOURS.map((h) => (
                        <option key={h} value={h}>
                          {String(h).padStart(2, '0')}h00
                        </option>
                      ))}
                    </select>
                    <span className="text-xs text-[var(--ink-3)]">até</span>
                    <select
                      aria-label={`Fim do bloco ${idx + 1}`}
                      value={block.endHour}
                      onChange={(e) =>
                        store.updatePrimeTimeBlock(block.id, {
                          endHour: Number(e.target.value),
                        })
                      }
                      className="font-mono-num text-xs px-2.5 py-1.5 rounded-md border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
                    >
                      {END_HOURS.filter((h) => h > block.startHour).map((h) => (
                        <option key={h} value={h}>
                          {h === 24 ? '00h00' : `${String(h).padStart(2, '0')}h00`}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono-num text-xs text-[var(--ink-3)]">
                    {block.endHour - block.startHour}h
                  </span>
                  <button
                    type="button"
                    onClick={() => store.removePrimeTimeBlock(block.id)}
                    aria-label={`Remover bloco ${idx + 1}`}
                    className="p-1 text-[var(--ink-3)] hover:text-[var(--err)] transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}

          {store.uiPrefs.primeTimeBlocks.length < 4 && (
            <div className="px-4 py-2.5">
              <button
                type="button"
                onClick={() => {
                  const lastEnd =
                    store.uiPrefs.primeTimeBlocks[store.uiPrefs.primeTimeBlocks.length - 1]
                      ?.endHour ?? 8;
                  const nextStart = lastEnd <= 20 ? Math.max(lastEnd, 14) : 9;
                  store.addPrimeTimeBlock(nextStart, Math.min(24, nextStart + 3));
                }}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--accent)] hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Adicionar bloco
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Section 3: Digital Stylus Calibration & Low-Latency Preferences */}
      <section className="space-y-4 pt-4 border-t border-[var(--border)]">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-[var(--ink)]">Caneta digital</h2>
            <p className="text-xs text-[var(--ink-3)] mt-0.5">
              Calibração, estabilidade do traço e latência para escrita à mão livre em Material.
            </p>
          </div>
          <span className="text-xs text-[var(--ink-3)]">
            {isDelegatedInkSupported()
              ? 'Tinta nativa Windows suportada'
              : 'Motor de dupla camada ativo'}
          </span>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          {/* Stroke consistency (Uniform default vs Pressure) */}
          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Perfil do traço</div>
              <div className="text-xs text-[var(--ink-3)] mt-0.5">
                Uniforme mantém espessura constante sem variações de pressão.
              </div>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
              {(
                [
                  { id: 'uniform', label: 'Uniforme' },
                  { id: 'pressure', label: 'Pressão' },
                ] as { id: StylusStrokeMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => store.updateStylusPrefs({ strokeMode: opt.id })}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    store.uiPrefs.stylus.strokeMode === opt.id
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* MPP diagonal smoothing */}
          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Estabilização</div>
              <div className="text-xs text-[var(--ink-3)] mt-0.5">
                Suaviza micro-tremores diagonais da caneta sem criar arrasto.
              </div>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
              {(
                [
                  { id: 'off', label: 'Desligada' },
                  { id: 'soft', label: 'Suave' },
                  { id: 'firm', label: 'Firme' },
                ] as { id: StylusSmoothing; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => store.updateStylusPrefs({ smoothing: opt.id })}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    store.uiPrefs.stylus.smoothing === opt.id
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Palm rejection default */}
          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Rejeição de palma</div>
              <div className="text-xs text-[var(--ink-3)] mt-0.5">
                Automática bloqueia toques do pulso assim que a caneta aproxima do ecrã.
              </div>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
              {(
                [
                  { id: 'auto', label: 'Automática' },
                  { id: 'stylus-only', label: 'Só caneta' },
                  { id: 'off', label: 'Livre' },
                ] as { id: PalmRejectionMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => store.updateStylusPrefs({ palmRejection: opt.id })}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    store.uiPrefs.stylus.palmRejection === opt.id
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Low latency, Windows Delegated Ink, Tip prediction, Pen eraser button */}
          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Latência e atalhos da caneta</div>
              <div className="text-xs text-[var(--ink-3)] mt-0.5">
                Camada dessincronizada, predição de ponta, tinta do SO e botão borracha.
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    key: 'lowLatency' as const,
                    label: 'Baixa latência',
                    active: store.uiPrefs.stylus.lowLatency,
                  },
                  {
                    key: 'delegatedInk' as const,
                    label: 'Tinta Windows',
                    active: store.uiPrefs.stylus.delegatedInk,
                  },
                  {
                    key: 'prediction' as const,
                    label: 'Predição',
                    active: store.uiPrefs.stylus.prediction,
                  },
                  {
                    key: 'penEraserButton' as const,
                    label: 'Botão borracha',
                    active: store.uiPrefs.stylus.penEraserButton,
                  },
                ] as const
              ).map((toggle) => (
                <button
                  key={toggle.key}
                  type="button"
                  onClick={() =>
                    store.updateStylusPrefs({ [toggle.key]: !toggle.active })
                  }
                  className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                    toggle.active
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-3)] hover:text-[var(--ink)]'
                  }`}
                >
                  {toggle.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tip parallax offset calibration */}
          <div className="p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-[var(--ink)]">
                  Alinhamento da ponta (paralaxe)
                </div>
                <div className="text-xs text-[var(--ink-3)] mt-0.5">
                  Compensa pequenos desvios entre a ponta física da caneta e o traço no vidro.
                </div>
              </div>
              {(store.uiPrefs.stylus.offsetX !== 0 || store.uiPrefs.stylus.offsetY !== 0) && (
                <button
                  type="button"
                  onClick={() => store.updateStylusPrefs({ offsetX: 0, offsetY: 0 })}
                  className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                >
                  Centrar (0 px)
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-center gap-3 text-xs text-[var(--ink-2)]">
                <span className="w-16 shrink-0">Horizontal</span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={store.uiPrefs.stylus.offsetX}
                  onChange={(e) =>
                    store.updateStylusPrefs({ offsetX: Number(e.target.value) })
                  }
                  className="flex-1 accent-[var(--accent)]"
                />
                <span className="w-12 text-right font-mono-num tabular-nums text-[var(--ink)]">
                  {store.uiPrefs.stylus.offsetX > 0
                    ? `+${store.uiPrefs.stylus.offsetX}`
                    : store.uiPrefs.stylus.offsetX}{' '}
                  px
                </span>
              </label>

              <label className="flex items-center gap-3 text-xs text-[var(--ink-2)]">
                <span className="w-16 shrink-0">Vertical</span>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={1}
                  value={store.uiPrefs.stylus.offsetY}
                  onChange={(e) =>
                    store.updateStylusPrefs({ offsetY: Number(e.target.value) })
                  }
                  className="flex-1 accent-[var(--accent)]"
                />
                <span className="w-12 text-right font-mono-num tabular-nums text-[var(--ink)]">
                  {store.uiPrefs.stylus.offsetY > 0
                    ? `+${store.uiPrefs.stylus.offsetY}`
                    : store.uiPrefs.stylus.offsetY}{' '}
                  px
                </span>
              </label>
            </div>
          </div>
        </div>

        {/* Live Test & Calibration Surface */}
        <StylusCalibrationPad
          prefs={store.uiPrefs.stylus}
          onResetPrefs={() => {
            store.resetStylusPrefs();
            showStatus('Preferências da caneta digital repostas para o padrão.');
          }}
        />
      </section>

      {/* Section 4: Installable Offline PWA */}
      <section className="space-y-4 pt-4 border-t border-[var(--border)]">
        <div>
          <h2 className="text-base font-semibold text-[var(--ink)]">Aplicação local (PWA)</h2>
          <p className="text-xs text-[var(--ink-3)] mt-0.5">
            Instale no Windows ou tablet para abrir sem barra do navegador e estudar 100% offline.
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-medium text-[var(--ink)]">
              Modo janela autónoma e cache offline
            </div>
            <div className="text-xs text-[var(--ink-3)] mt-0.5">
              Mantém PDFs, anotações e dados académicos acessíveis mesmo sem ligação à internet.
            </div>
          </div>
          <PWAInstallButton variant="settings" />
        </div>
      </section>

      {/* Section 5: Local-first Academic Data */}
      <section className="space-y-4 pt-4 border-t border-[var(--border)]">
        <div>
          <h2 className="text-base font-semibold text-[var(--ink)]">
            Dados académicos locais
          </h2>
          <p className="text-xs text-[var(--ink-3)] mt-0.5 font-mono-num">
            {store.academic.disciplines.length} disciplinas ·{' '}
            {store.academic.assessments.length} avaliações · {store.academic.tasks.length} tarefas ·{' '}
            {store.academic.sessions.length} sessões
          </p>
        </div>

        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Cópia de segurança</div>
              <div className="text-xs text-[var(--ink-3)]">
                Exporte ou importe todo o estado académico em formato JSON.
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={store.exportAcademicJson}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Exportar JSON
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5" />
                Importar
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>

          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">
                Dados do 1.º semestre (ESGT 2026/27)
              </div>
              <div className="text-xs text-[var(--ink-3)]">
                Repõe as 6 UCs, 14 avaliações, revisões espaçadas e tarefas do seu vault.
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                store.restoreStudentVaultData();
                showStatus('Dados do 1.º semestre (ESGT 2026/27) carregados.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Repor semestre
            </button>
          </div>

          <div className="p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Começar de raiz</div>
              <div className="text-xs text-[var(--ink-3)]">
                Remove todas as disciplinas, avaliações, erros, tarefas e sessões.
              </div>
            </div>
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="px-3 py-1.5 text-xs text-[var(--ink-2)] hover:text-[var(--ink)]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    store.clearAllAcademicData();
                    setConfirmClear(false);
                    showStatus('Todos os dados académicos foram limpos.');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[var(--err)] text-white text-xs font-medium"
                >
                  Confirmar limpeza
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--err)] hover:border-[var(--err)] whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Limpar dados
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
