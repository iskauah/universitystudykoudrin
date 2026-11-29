/**
 * Offline Procedural Ambient Sound Engine (Web Audio API)
 * Synthesizes 12 seamless, zero-dependency acoustic soundscapes in real time
 * with a 3-slot multi-layer mixer and smooth pop-free gain ramping.
 */

export type AmbientSoundId =
  | 'brown'
  | 'pink'
  | 'rain'
  | 'light-rain'
  | 'library'
  | 'cafe'
  | 'biosphere'
  | 'waterfall'
  | 'underwater'
  | 'rainforest'
  | 'airplane'
  | 'fireplace';

export interface AmbientSoundMeta {
  id: AmbientSoundId;
  name: string;
  category: 'Ruído' | 'Água' | 'Natureza' | 'Ambiente';
  description: string;
  /** Subtle muted editorial gradient for the catalog card (works in Papel, Sépia & Noite) */
  swatchFrom: string;
  swatchTo: string;
  accentTint: string;
}

export const AMBIENT_SOUNDS: AmbientSoundMeta[] = [
  {
    id: 'brown',
    name: 'Ruído Marrom',
    category: 'Ruído',
    description: 'Grave, quente e contínuo para bloqueio de distrações',
    swatchFrom: '#452C18',
    swatchTo: '#24160B',
    accentTint: 'rgba(138, 86, 40, 0.14)',
  },
  {
    id: 'pink',
    name: 'Ruído Rosa',
    category: 'Ruído',
    description: 'Equilibrado e suave para leitura prolongada',
    swatchFrom: '#5B3942',
    swatchTo: '#2E1C21',
    accentTint: 'rgba(155, 89, 106, 0.14)',
  },
  {
    id: 'rain',
    name: 'Chuva',
    category: 'Água',
    description: 'Chuva constante com textura de gotas suaves',
    swatchFrom: '#334652',
    swatchTo: '#1A262E',
    accentTint: 'rgba(65, 105, 128, 0.14)',
  },
  {
    id: 'light-rain',
    name: 'Chuva Leve',
    category: 'Água',
    description: 'Chuvisco leve na janela com ambiente calmo',
    swatchFrom: '#4E5D66',
    swatchTo: '#2A3339',
    accentTint: 'rgba(98, 120, 134, 0.14)',
  },
  {
    id: 'library',
    name: 'Biblioteca',
    category: 'Ambiente',
    description: 'Silêncio acústico quente de sala de estudo',
    swatchFrom: '#5C3A28',
    swatchTo: '#2D1B12',
    accentTint: 'rgba(132, 82, 54, 0.14)',
  },
  {
    id: 'cafe',
    name: 'Cafeteria',
    category: 'Ambiente',
    description: 'Murmúrio distante e fundo acolhedor de café',
    swatchFrom: '#524034',
    swatchTo: '#281E18',
    accentTint: 'rgba(116, 90, 72, 0.14)',
  },
  {
    id: 'biosphere',
    name: 'Biosfera',
    category: 'Natureza',
    description: 'Brisa orgânica e harmónicos subtis de floresta',
    swatchFrom: '#2F4A2B',
    swatchTo: '#172715',
    accentTint: 'rgba(64, 112, 58, 0.14)',
  },
  {
    id: 'waterfall',
    name: 'Cascata',
    category: 'Água',
    description: 'Fluxo amplo e contínuo de água corrente',
    swatchFrom: '#3B5C68',
    swatchTo: '#1E323A',
    accentTint: 'rgba(72, 126, 144, 0.14)',
  },
  {
    id: 'underwater',
    name: 'Embaixo da água',
    category: 'Água',
    description: 'Ondulação grave submersa com respiração lenta',
    swatchFrom: '#1C5B66',
    swatchTo: '#0D3138',
    accentTint: 'rgba(38, 126, 140, 0.14)',
  },
  {
    id: 'rainforest',
    name: 'Floresta tropical',
    category: 'Natureza',
    description: 'Folhagem húmida ao vento com chuva fina',
    swatchFrom: '#274336',
    swatchTo: '#12221B',
    accentTint: 'rgba(52, 102, 78, 0.14)',
  },
  {
    id: 'airplane',
    name: 'Cabine do Avião',
    category: 'Ambiente',
    description: 'Zumbido estável de cruzeiro em baixa frequência',
    swatchFrom: '#3E4B5E',
    swatchTo: '#1F2733',
    accentTint: 'rgba(80, 98, 126, 0.14)',
  },
  {
    id: 'fireplace',
    name: 'Lareira',
    category: 'Ambiente',
    description: 'Calor grave das brasas com estalidos suaves',
    swatchFrom: '#66341D',
    swatchTo: '#30160B',
    accentTint: 'rgba(154, 78, 42, 0.14)',
  },
];

export const AMBIENT_SOUND_MAP: Record<AmbientSoundId, AmbientSoundMeta> = Object.fromEntries(
  AMBIENT_SOUNDS.map((s) => [s.id, s])
) as Record<AmbientSoundId, AmbientSoundMeta>;

export interface AmbientSlot {
  soundId: AmbientSoundId;
  volume: number; // 0..1
}

interface ActiveVoice {
  soundId: AmbientSoundId;
  gainNode: GainNode;
  sources: AudioScheduledSourceNode[];
  nodes: AudioNode[];
}

function createNoiseBuffer(
  ctx: AudioContext,
  type: 'white' | 'pink' | 'brown' | 'crackle',
  durationSeconds = 6
): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSeconds);
  const buffer = ctx.createBuffer(2, length, sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);

    if (type === 'white') {
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
    } else if (type === 'pink') {
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
        b6 = white * 0.115926;
      }
    } else if (type === 'brown') {
      let lastOut = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        lastOut = (lastOut + 0.02 * white) / 1.02;
        data[i] = lastOut * 2.8;
      }
    } else if (type === 'crackle') {
      let env = 0;
      for (let i = 0; i < length; i++) {
        if (Math.random() < 0.00055) {
          env = 0.35 + Math.random() * 0.65;
        }
        data[i] = (Math.random() * 2 - 1) * env;
        env *= 0.985;
      }
    }

    // Crossfade last 0.15s with first 0.15s so the loop is 100% seamless
    const fadeSamples = Math.min(Math.floor(sampleRate * 0.15), Math.floor(length / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const t = i / fadeSamples;
      const tailIdx = length - fadeSamples + i;
      data[tailIdx] = data[tailIdx] * (1 - t) + data[i] * t;
    }
  }

  return buffer;
}

class ProceduralAmbientEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voices = new Map<AmbientSoundId, ActiveVoice>();
  private buffers = new Map<string, AudioBuffer>();
  private isPlaying = false;
  private masterVolume = 0.7;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
      this.masterGain.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private getBuffer(ctx: AudioContext, type: 'white' | 'pink' | 'brown' | 'crackle'): AudioBuffer {
    let buf = this.buffers.get(type);
    if (!buf) {
      buf = createNoiseBuffer(ctx, type, type === 'crackle' ? 8 : 6);
      this.buffers.set(type, buf);
    }
    return buf;
  }

  private buildVoice(ctx: AudioContext, soundId: AmbientSoundId, initialVolume: number): ActiveVoice {
    const outGain = ctx.createGain();
    outGain.gain.setValueAtTime(Math.max(0.0001, initialVolume * 0.45), ctx.currentTime);
    outGain.connect(this.masterGain!);

    const sources: AudioScheduledSourceNode[] = [];
    const nodes: AudioNode[] = [outGain];

    const addLoop = (
      noiseType: 'white' | 'pink' | 'brown' | 'crackle',
      playbackRate = 1
    ): AudioBufferSourceNode => {
      const src = ctx.createBufferSource();
      src.buffer = this.getBuffer(ctx, noiseType);
      src.loop = true;
      src.playbackRate.value = playbackRate;
      sources.push(src);
      nodes.push(src);
      return src;
    };

    const addFilter = (type: BiquadFilterType, freq: number, q = 0.7): BiquadFilterNode => {
      const flt = ctx.createBiquadFilter();
      flt.type = type;
      flt.frequency.value = freq;
      flt.Q.value = q;
      nodes.push(flt);
      return flt;
    };

    const addLfo = (rateHz: number, depth: number, target: AudioParam) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = rateHz;
      const g = ctx.createGain();
      g.gain.value = depth;
      osc.connect(g);
      g.connect(target);
      sources.push(osc);
      nodes.push(osc, g);
    };

    switch (soundId) {
      case 'brown': {
        const src = addLoop('brown');
        const lp = addFilter('lowpass', 270, 0.65);
        src.connect(lp);
        lp.connect(outGain);
        break;
      }
      case 'pink': {
        const src = addLoop('pink');
        const lp = addFilter('lowpass', 2200, 0.55);
        src.connect(lp);
        lp.connect(outGain);
        break;
      }
      case 'rain': {
        const body = addLoop('pink');
        const bp = addFilter('bandpass', 1100, 0.55);
        const bodyGain = ctx.createGain();
        bodyGain.gain.value = 0.85;
        body.connect(bp);
        bp.connect(bodyGain);
        bodyGain.connect(outGain);
        nodes.push(bodyGain);

        const drops = addLoop('white', 0.92);
        const hp = addFilter('bandpass', 3600, 0.9);
        const dropGain = ctx.createGain();
        dropGain.gain.value = 0.14;
        drops.connect(hp);
        hp.connect(dropGain);
        dropGain.connect(outGain);
        nodes.push(dropGain);

        addLfo(0.08, 180, bp.frequency);
        break;
      }
      case 'light-rain': {
        const drizzle = addLoop('pink', 1.05);
        const bp = addFilter('bandpass', 2200, 0.7);
        const g1 = ctx.createGain();
        g1.gain.value = 0.65;
        drizzle.connect(bp);
        bp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const softLow = addLoop('brown');
        const lp = addFilter('lowpass', 200, 0.6);
        const g2 = ctx.createGain();
        g2.gain.value = 0.25;
        softLow.connect(lp);
        lp.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);

        addLfo(0.11, 240, bp.frequency);
        break;
      }
      case 'library': {
        const room = addLoop('brown', 0.85);
        const lp = addFilter('lowpass', 175, 0.5);
        const g1 = ctx.createGain();
        g1.gain.value = 0.55;
        room.connect(lp);
        lp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const air = addLoop('pink', 0.9);
        const bp = addFilter('bandpass', 720, 1.1);
        const g2 = ctx.createGain();
        g2.gain.value = 0.18;
        air.connect(bp);
        bp.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);

        addLfo(0.05, 0.05, g2.gain);
        break;
      }
      case 'cafe': {
        const bed = addLoop('pink', 0.88);
        const bp = addFilter('bandpass', 540, 0.85);
        const g1 = ctx.createGain();
        g1.gain.value = 0.75;
        bed.connect(bp);
        bp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const warmth = addLoop('brown', 0.95);
        const lp = addFilter('lowpass', 240, 0.6);
        const g2 = ctx.createGain();
        g2.gain.value = 0.45;
        warmth.connect(lp);
        lp.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);

        addLfo(0.18, 110, bp.frequency);
        addLfo(0.27, 0.12, g1.gain);
        break;
      }
      case 'biosphere': {
        const wind = addLoop('pink', 0.94);
        const bp = addFilter('bandpass', 620, 1.4);
        const g1 = ctx.createGain();
        g1.gain.value = 0.65;
        wind.connect(bp);
        bp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const floor = addLoop('brown', 0.82);
        const lp = addFilter('lowpass', 220, 0.6);
        const g2 = ctx.createGain();
        g2.gain.value = 0.4;
        floor.connect(lp);
        lp.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);

        addLfo(0.07, 260, bp.frequency);
        addLfo(0.05, 0.14, g1.gain);
        break;
      }
      case 'waterfall': {
        const rush = addLoop('pink', 1.0);
        const lp = addFilter('lowpass', 3200, 0.5);
        const g1 = ctx.createGain();
        g1.gain.value = 0.75;
        rush.connect(lp);
        lp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const basin = addLoop('brown', 1.02);
        const lp2 = addFilter('lowpass', 340, 0.7);
        const g2 = ctx.createGain();
        g2.gain.value = 0.55;
        basin.connect(lp2);
        lp2.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);
        break;
      }
      case 'underwater': {
        const deep = addLoop('brown', 0.72);
        const lp = addFilter('lowpass', 180, 2.2);
        const g1 = ctx.createGain();
        g1.gain.value = 0.95;
        deep.connect(lp);
        lp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        addLfo(0.09, 75, lp.frequency);
        addLfo(0.06, 0.18, g1.gain);
        break;
      }
      case 'rainforest': {
        const foliage = addLoop('pink', 1.02);
        const bp = addFilter('bandpass', 1550, 0.65);
        const g1 = ctx.createGain();
        g1.gain.value = 0.72;
        foliage.connect(bp);
        bp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const canopy = addLoop('brown', 0.9);
        const lp = addFilter('lowpass', 260, 0.65);
        const g2 = ctx.createGain();
        g2.gain.value = 0.38;
        canopy.connect(lp);
        lp.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);

        addLfo(0.09, 320, bp.frequency);
        break;
      }
      case 'airplane': {
        const cabin = addLoop('brown', 0.92);
        const lp = addFilter('lowpass', 195, 1.3);
        const g1 = ctx.createGain();
        g1.gain.value = 0.85;
        cabin.connect(lp);
        lp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const vent = addLoop('pink', 1.0);
        const bp = addFilter('bandpass', 580, 1.0);
        const g2 = ctx.createGain();
        g2.gain.value = 0.24;
        vent.connect(bp);
        bp.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);
        break;
      }
      case 'fireplace': {
        const embers = addLoop('brown', 0.8);
        const lp = addFilter('lowpass', 150, 0.9);
        const g1 = ctx.createGain();
        g1.gain.value = 0.85;
        embers.connect(lp);
        lp.connect(g1);
        g1.connect(outGain);
        nodes.push(g1);

        const crackle = addLoop('crackle', 1.0);
        const hp = addFilter('bandpass', 2800, 1.1);
        const g2 = ctx.createGain();
        g2.gain.value = 0.35;
        crackle.connect(hp);
        hp.connect(g2);
        g2.connect(outGain);
        nodes.push(g2);

        addLfo(0.14, 35, lp.frequency);
        break;
      }
    }

    const now = ctx.currentTime;
    for (const s of sources) {
      s.start(now);
    }

    return { soundId, gainNode: outGain, sources, nodes };
  }

  private stopVoice(voice: ActiveVoice) {
    if (this.ctx) {
      try {
        voice.gainNode.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.04);
      } catch {
        // ignore
      }
    }
    window.setTimeout(() => {
      for (const s of voice.sources) {
        try {
          s.stop();
        } catch {
          // ignore
        }
      }
      for (const n of voice.nodes) {
        try {
          n.disconnect();
        } catch {
          // ignore
        }
      }
    }, 160);
  }

  sync(slots: AmbientSlot[], isPlaying: boolean, masterVolume: number): void {
    this.isPlaying = isPlaying;
    this.masterVolume = Math.max(0, Math.min(1, masterVolume));

    if (!isPlaying || slots.length === 0) {
      if (this.ctx && this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.06);
      }
      if (slots.length === 0) {
        for (const [, voice] of this.voices) {
          this.stopVoice(voice);
        }
        this.voices.clear();
      }
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const activeIds = new Set(slots.map((s) => s.soundId));

    // Remove sounds no longer in slots
    for (const [id, voice] of this.voices.entries()) {
      if (!activeIds.has(id)) {
        this.stopVoice(voice);
        this.voices.delete(id);
      }
    }

    // Add or update active slots
    for (const slot of slots) {
      const existing = this.voices.get(slot.soundId);
      const targetGain = Math.max(0.0001, Math.min(1, slot.volume) * 0.48);
      if (existing) {
        existing.gainNode.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.04);
      } else {
        const created = this.buildVoice(ctx, slot.soundId, slot.volume);
        this.voices.set(slot.soundId, created);
      }
    }

    this.masterGain.gain.setTargetAtTime(
      Math.max(0.0001, this.masterVolume),
      ctx.currentTime,
      0.06
    );
  }

  stopAll(): void {
    this.isPlaying = false;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.05);
    }
    for (const [, voice] of this.voices) {
      this.stopVoice(voice);
    }
    this.voices.clear();
  }
}

export const ambientEngine = new ProceduralAmbientEngine();
