import { useCallback, useEffect, useState } from 'react';
import { ambientEngine, AmbientSlot, AmbientSoundId } from './ambientEngine';

const AMBIENT_STORAGE_KEY = 'caderno.ambient.v1';
export const MAX_AMBIENT_SLOTS = 3;

interface PersistedAmbientState {
  slots: AmbientSlot[];
  masterVolume: number;
  syncWithTimer: boolean;
}

const DEFAULT_AMBIENT_STATE: PersistedAmbientState = {
  slots: [{ soundId: 'brown', volume: 0.65 }],
  masterVolume: 0.72,
  syncWithTimer: true,
};

function loadAmbientState(): PersistedAmbientState {
  try {
    const raw = localStorage.getItem(AMBIENT_STORAGE_KEY);
    if (!raw) return DEFAULT_AMBIENT_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedAmbientState>;
    const slots = Array.isArray(parsed.slots)
      ? parsed.slots
          .filter(
            (s): s is AmbientSlot =>
              Boolean(s) && typeof s.soundId === 'string' && typeof s.volume === 'number'
          )
          .slice(0, MAX_AMBIENT_SLOTS)
      : DEFAULT_AMBIENT_STATE.slots;
    return {
      slots,
      masterVolume:
        typeof parsed.masterVolume === 'number'
          ? Math.max(0, Math.min(1, parsed.masterVolume))
          : DEFAULT_AMBIENT_STATE.masterVolume,
      syncWithTimer:
        typeof parsed.syncWithTimer === 'boolean'
          ? parsed.syncWithTimer
          : DEFAULT_AMBIENT_STATE.syncWithTimer,
    };
  } catch {
    return DEFAULT_AMBIENT_STATE;
  }
}

export function useAmbientMixer(timerRunning: boolean) {
  const [persisted, setPersisted] = useState<PersistedAmbientState>(loadAmbientState);
  const [isPlaying, setIsPlaying] = useState(false);

  // Persist slots, masterVolume, syncWithTimer locally
  useEffect(() => {
    try {
      localStorage.setItem(AMBIENT_STORAGE_KEY, JSON.stringify(persisted));
    } catch {
      // ignore quota errors
    }
  }, [persisted]);

  // Sync Web Audio engine with current state
  useEffect(() => {
    ambientEngine.sync(persisted.slots, isPlaying, persisted.masterVolume);
  }, [persisted.slots, persisted.masterVolume, isPlaying]);

  // Optional auto-sync with focus timer start/pause
  useEffect(() => {
    if (!persisted.syncWithTimer) return;
    if (timerRunning && persisted.slots.length > 0) {
      setIsPlaying(true);
    } else if (!timerRunning) {
      setIsPlaying(false);
    }
  }, [timerRunning, persisted.syncWithTimer, persisted.slots.length]);

  // Stop audio cleanly on unmount
  useEffect(() => {
    return () => {
      ambientEngine.stopAll();
    };
  }, []);

  const togglePlay = useCallback(() => {
    setIsPlaying((prev) => {
      if (!prev && persisted.slots.length === 0) {
        setPersisted((p) => ({
          ...p,
          slots: [{ soundId: 'brown', volume: 0.65 }],
        }));
      }
      return !prev;
    });
  }, [persisted.slots.length]);

  const setMasterVolume = useCallback((volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setPersisted((prev) => ({ ...prev, masterVolume: clamped }));
  }, []);

  const setSyncWithTimer = useCallback((syncWithTimer: boolean) => {
    setPersisted((prev) => ({ ...prev, syncWithTimer }));
  }, []);

  const toggleSound = useCallback((soundId: AmbientSoundId) => {
    setPersisted((prev) => {
      const exists = prev.slots.some((s) => s.soundId === soundId);
      if (exists) {
        const nextSlots = prev.slots.filter((s) => s.soundId !== soundId);
        if (nextSlots.length === 0) {
          setIsPlaying(false);
        }
        return { ...prev, slots: nextSlots };
      }
      const nextSlots =
        prev.slots.length >= MAX_AMBIENT_SLOTS
          ? [...prev.slots.slice(1), { soundId, volume: 0.6 }]
          : [...prev.slots, { soundId, volume: 0.6 }];
      setIsPlaying(true);
      return { ...prev, slots: nextSlots };
    });
  }, []);

  const removeSound = useCallback((soundId: AmbientSoundId) => {
    setPersisted((prev) => {
      const nextSlots = prev.slots.filter((s) => s.soundId !== soundId);
      if (nextSlots.length === 0) {
        setIsPlaying(false);
      }
      return { ...prev, slots: nextSlots };
    });
  }, []);

  const setSlotVolume = useCallback((soundId: AmbientSoundId, volume: number) => {
    const clamped = Math.max(0, Math.min(1, volume));
    setPersisted((prev) => ({
      ...prev,
      slots: prev.slots.map((s) => (s.soundId === soundId ? { ...s, volume: clamped } : s)),
    }));
  }, []);

  return {
    slots: persisted.slots,
    masterVolume: persisted.masterVolume,
    syncWithTimer: persisted.syncWithTimer,
    isPlaying,
    togglePlay,
    setMasterVolume,
    setSyncWithTimer,
    toggleSound,
    removeSound,
    setSlotVolume,
  };
}

export type AmbientMixerStore = ReturnType<typeof useAmbientMixer>;
