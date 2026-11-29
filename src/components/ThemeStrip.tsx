import React from 'react';
import { ThemeId } from '../store/types';

interface ThemeStripProps {
  theme: ThemeId;
  onSelectTheme: (theme: ThemeId) => void;
  onConfirm: () => void;
}

const THEMES: Array<{ id: ThemeId; label: string; dotBg: string; dotBorder: string }> = [
  { id: 'papel', label: 'Papel', dotBg: '#F8F8F6', dotBorder: '#D0D0C8' },
  { id: 'sepia', label: 'Sépia', dotBg: '#F3EFE6', dotBorder: '#C8BEA9' },
  { id: 'noite', label: 'Noite', dotBg: '#17191D', dotBorder: '#3C424E' },
];

/**
 * Simplified theme-only onboarding bar.
 * Local presentation preference only — never blocks the first task or asks academic setup questions.
 */
export function ThemeStrip({ theme, onSelectTheme, onConfirm }: ThemeStripProps) {
  return (
    <div
      className="border-b border-[var(--border)] bg-[var(--surface)] px-5 sm:px-8 py-2.5"
      role="region"
      aria-label="Escolha inicial de tema"
    >
      <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-[var(--ink-2)]">
          Escolha o tema do seu espaço
        </span>
        <div className="flex items-center gap-3">
          <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]">
            {THEMES.map((item) => {
              const active = theme === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTheme(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full border shrink-0"
                    style={{ backgroundColor: item.dotBg, borderColor: item.dotBorder }}
                    aria-hidden="true"
                  />
                  {item.label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={onConfirm}
            className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] transition-colors whitespace-nowrap shrink-0"
          >
            Confirmar
          </button>
        </div>
      </div>
    </div>
  );
}
