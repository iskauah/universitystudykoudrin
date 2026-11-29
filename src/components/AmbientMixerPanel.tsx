import React, { useState } from 'react';
import {
  CloudDrizzle,
  CloudRain,
  Coffee,
  Flame,
  Headphones,
  Library,
  Pause,
  Plane,
  Play,
  Plus,
  Trees,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import {
  AMBIENT_SOUND_MAP,
  AMBIENT_SOUNDS,
  AmbientSoundId,
  AmbientSoundMeta,
} from '../store/ambientEngine';
import { AmbientMixerStore, MAX_AMBIENT_SLOTS } from '../store/useAmbientMixer';

interface AmbientMixerPanelProps {
  ambient: AmbientMixerStore;
}

type CategoryFilter = 'Todos' | AmbientSoundMeta['category'];

function SoundIcon({ id, className }: { id: AmbientSoundId; className?: string }) {
  switch (id) {
    case 'brown':
    case 'pink':
      return <Waves className={className} />;
    case 'rain':
      return <CloudRain className={className} />;
    case 'light-rain':
      return <CloudDrizzle className={className} />;
    case 'library':
      return <Library className={className} />;
    case 'cafe':
      return <Coffee className={className} />;
    case 'biosphere':
    case 'rainforest':
      return <Trees className={className} />;
    case 'waterfall':
    case 'underwater':
      return <Wind className={className} />;
    case 'airplane':
      return <Plane className={className} />;
    case 'fireplace':
      return <Flame className={className} />;
  }
}

export function AmbientMixerPanel({ ambient }: AmbientMixerPanelProps) {
  const [catalogOpen, setCatalogOpen] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('Todos');

  const activeIds = new Set(ambient.slots.map((s) => s.soundId));
  const emptySlotCount = Math.max(0, MAX_AMBIENT_SLOTS - ambient.slots.length);

  const visibleSounds =
    categoryFilter === 'Todos'
      ? AMBIENT_SOUNDS
      : AMBIENT_SOUNDS.filter((s) => s.category === categoryFilter);

  return (
    <section
      aria-label="Sons ambientes de foco"
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden"
    >
      {/* Top 3-Slot Ambie Mixer Bar */}
      <div className="px-4 sm:px-6 py-3.5 flex flex-col lg:flex-row lg:items-center gap-3.5">
        {/* Master Playback + Volume */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={ambient.togglePlay}
            aria-label={ambient.isPlaying ? 'Pausar sons ambientes' : 'Reproduzir sons ambientes'}
            className={`w-9 h-9 rounded-xl flex items-center justify-center transition-colors shrink-0 ${
              ambient.isPlaying
                ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                : 'border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] hover:border-[var(--border-strong)]'
            }`}
          >
            {ambient.isPlaying ? (
              <Pause className="w-4 h-4" />
            ) : (
              <Play className="w-4 h-4 ml-0.5" />
            )}
          </button>

          <div className="flex items-center gap-2 min-w-[110px]">
            <button
              type="button"
              onClick={() => ambient.setMasterVolume(ambient.masterVolume > 0 ? 0 : 0.7)}
              aria-label={ambient.masterVolume === 0 ? 'Repor volume' : 'Silenciar'}
              className="text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
            >
              {ambient.masterVolume === 0 ? (
                <VolumeX className="w-4 h-4" />
              ) : (
                <Volume2 className="w-4 h-4" />
              )}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={ambient.masterVolume}
              onChange={(e) => ambient.setMasterVolume(Number(e.target.value))}
              aria-label="Volume geral dos sons ambientes"
              className="w-20 sm:w-24 accent-[var(--accent)] cursor-pointer h-1.5"
            />
          </div>
        </div>

        {/* 3 Mix Slots (Active slots with per-sound sliders + empty dashed slots) */}
        <div className="flex-1 grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0">
          {ambient.slots.map((slot) => {
            const meta = AMBIENT_SOUND_MAP[slot.soundId];
            if (!meta) return null;
            return (
              <div
                key={slot.soundId}
                style={{ backgroundColor: meta.accentTint }}
                className="px-3 py-2 rounded-xl border border-[var(--border)] flex flex-col justify-center gap-1.5 min-w-0"
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <span className="text-xs font-medium text-[var(--ink)] truncate">
                    {meta.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => ambient.removeSound(slot.soundId)}
                    aria-label={`Remover ${meta.name}`}
                    className="p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.02}
                  value={slot.volume}
                  onChange={(e) => ambient.setSlotVolume(slot.soundId, Number(e.target.value))}
                  aria-label={`Volume de ${meta.name}`}
                  className="w-full accent-[var(--accent)] cursor-pointer h-1"
                />
              </div>
            );
          })}

          {Array.from({ length: emptySlotCount }).map((_, idx) => (
            <button
              key={`empty-${idx}`}
              type="button"
              onClick={() => setCatalogOpen(true)}
              className="px-3 py-2.5 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--bg)]/40 hover:bg-[var(--surface-subtle)]/60 hover:border-[var(--ink-3)] text-xs text-[var(--ink-3)] hover:text-[var(--ink)] flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Adicionar som</span>
            </button>
          ))}
        </div>

        {/* Catalog Toggle */}
        <button
          type="button"
          onClick={() => setCatalogOpen((v) => !v)}
          aria-expanded={catalogOpen}
          className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
            catalogOpen
              ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)]'
          }`}
        >
          <Headphones className="w-3.5 h-3.5" />
          Catálogo
        </button>
      </div>

      {/* Expandable Soundscape Catalog */}
      {catalogOpen && (
        <div className="px-4 sm:px-6 py-4 border-t border-[var(--border)] bg-[var(--bg)]/50 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div
                className="inline-flex p-0.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--border)]"
                role="group"
                aria-label="Filtrar sons por categoria"
              >
                {(['Todos', 'Ruído', 'Água', 'Ambiente', 'Natureza'] as CategoryFilter[]).map(
                  (cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategoryFilter(cat)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                        categoryFilter === cat
                          ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                          : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {cat}
                    </button>
                  )
                )}
              </div>
              <span className="text-xs text-[var(--ink-3)] tabular-nums">
                {ambient.slots.length}/{MAX_AMBIENT_SLOTS} em mistura · 100% offline
              </span>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-[var(--ink-2)] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={ambient.syncWithTimer}
                onChange={(e) => ambient.setSyncWithTimer(e.target.checked)}
                className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
              />
              <span>Sincronizar com o cronómetro</span>
            </label>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {visibleSounds.map((sound) => {
              const isSelected = activeIds.has(sound.id);
              return (
                <button
                  key={sound.id}
                  type="button"
                  onClick={() => ambient.toggleSound(sound.id)}
                  className={`group relative overflow-hidden rounded-xl border text-left transition-all ${
                    isSelected
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/35'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  {/* Atmospheric visual header */}
                  <div
                    className="h-20 px-3 py-2.5 flex flex-col justify-between text-white relative"
                    style={{
                      background: `linear-gradient(155deg, ${sound.swatchFrom} 0%, ${sound.swatchTo} 100%)`,
                    }}
                  >
                    <div className="flex items-center justify-between">
                      <SoundIcon id={sound.id} className="w-4 h-4 text-white/80" />
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'bg-white text-[#15171A]'
                            : 'bg-white/15 text-white group-hover:bg-white/25'
                        }`}
                      >
                        {isSelected && ambient.isPlaying ? (
                          <Pause className="w-3 h-3" />
                        ) : (
                          <Play className="w-3 h-3 ml-0.5" />
                        )}
                      </span>
                    </div>
                    <div className="text-xs font-medium tracking-tight truncate">
                      {sound.name}
                    </div>
                  </div>
                  <div className="px-3 py-2 bg-[var(--surface)]">
                    <p className="text-[11px] text-[var(--ink-3)] line-clamp-1">
                      {sound.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
