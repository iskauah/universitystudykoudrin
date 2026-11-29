import React, { useRef, useState } from 'react';
import { Download, RotateCcw, Trash2, Upload, Volume2, VolumeX } from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import { PRIME_TIME_CONFIG } from '../store/helpers';
import { playSubtleChime } from '../store/sound';
import { PrimeTimeWindow, ThemeId } from '../store/types';

interface SettingsViewProps {
  store: CadernoStore;
}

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

          {/* Biological Prime Time */}
          <div className="p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-[var(--ink)]">Horário nobre</div>
              <div className="text-xs text-[var(--ink-3)] mt-0.5 tabular-nums">
                Prioriza tarefas Nobres em Hoje ({PRIME_TIME_CONFIG[store.uiPrefs.primeTimeWindow].range}).
              </div>
            </div>
            <div className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
              {(['manha', 'meio-dia', 'tarde', 'noite'] as PrimeTimeWindow[]).map((win) => (
                <button
                  key={win}
                  type="button"
                  onClick={() => store.setPrimeTimeWindow(win)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    store.uiPrefs.primeTimeWindow === win
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  {PRIME_TIME_CONFIG[win].label}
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

      {/* Section 2: Local-first Academic Data */}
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
              <div className="text-sm font-medium text-[var(--ink)]">Dados de exemplo</div>
              <div className="text-xs text-[var(--ink-3)]">
                Repor disciplinas, avaliações e sessões de demonstração.
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                store.restoreDemoData();
                showStatus('Dados de exemplo repostos.');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Repor exemplo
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
