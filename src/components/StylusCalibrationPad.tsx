import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { InkPoint, PdfStroke } from '../store/pdfTypes';
import { StylusPreferences } from '../store/types';
import {
  computeLiveDirtyRect,
  DelegatedInkTrailPresenter,
  DirtyRect,
  drawPredictedTipOnCtx,
  drawStrokeOnCtx,
  getCalibratedNormalizedPoint,
  isPenEraserEvent,
  OneEuroInkFilter,
  requestDelegatedInkPresenter,
  simplifyStrokePoints,
  unionDirtyRects,
} from '../store/stylusEngine';

interface StylusCalibrationPadProps {
  prefs: StylusPreferences;
  onResetPrefs: () => void;
}

interface LiveStats {
  inputType: string;
  hz: number | null;
  latencyMs: number | null;
}

export function StylusCalibrationPad({ prefs, onResetPrefs }: StylusCalibrationPadProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const presenterRef = useRef<DelegatedInkTrailPresenter | null>(null);

  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const oneEuroFilterRef = useRef<OneEuroInkFilter>(new OneEuroInkFilter());
  const lastLiveDirtyRectRef = useRef<DirtyRect | null>(null);

  const strokesRef = useRef<PdfStroke[]>([]);
  const activePointerIdRef = useRef<number | null>(null);
  const strokeRectRef = useRef<DOMRect | null>(null);
  const activeStrokeRef = useRef<PdfStroke | null>(null);
  const predictedRef = useRef<InkPoint[]>([]);
  const erasingRef = useRef(false);
  const lastPenTsRef = useRef<number>(0);

  // Real measurement buffers (only populated from actual pointer events)
  const sampleIntervalsRef = useRef<number[]>([]);
  const lastEventTimeRef = useRef<number>(0);
  const pendingEventTimeRef = useRef<number>(0);
  const rafIdRef = useRef<number | null>(null);

  const [dims, setDims] = useState({ width: 640, height: 184 });
  const [strokeCount, setStrokeCount] = useState(0);
  const [stats, setStats] = useState<LiveStats>({
    inputType: '—',
    hz: null,
    latencyMs: null,
  });

  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  // Responsive canvas sizing
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const updateSize = () => {
      const w = Math.max(280, Math.round(el.clientWidth));
      setDims({ width: w, height: 184 });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Setup Windows/Chromium Delegated Ink Trail API when enabled
  useEffect(() => {
    let active = true;
    presenterRef.current = null;
    liveCtxRef.current = null;
    lastLiveDirtyRectRef.current = null;
    if (prefs.delegatedInk && liveCanvasRef.current) {
      requestDelegatedInkPresenter(liveCanvasRef.current).then((p) => {
        if (active) presenterRef.current = p;
      });
    }
    return () => {
      active = false;
      presenterRef.current = null;
    };
  }, [prefs.delegatedInk, prefs.lowLatency]);

  const redrawStatic = useCallback(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const tw = Math.round(dims.width * dpr);
    const th = Math.round(dims.height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, dims.width, dims.height);

    // Subtle dotted grid + center parallax crosshair target
    ctx.fillStyle = 'rgba(130, 130, 126, 0.28)';
    for (let x = 18; x < dims.width; x += 20) {
      for (let y = 18; y < dims.height; y += 20) {
        ctx.fillRect(x, y, 1.2, 1.2);
      }
    }
    const cx = Math.round(dims.width / 2);
    const cy = Math.round(dims.height / 2);
    ctx.strokeStyle = 'rgba(29, 78, 216, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 10, cy);
    ctx.lineTo(cx + 10, cy);
    ctx.moveTo(cx, cy - 10);
    ctx.lineTo(cx, cy + 10);
    ctx.stroke();

    const mode = prefsRef.current.strokeMode;
    for (const s of strokesRef.current) {
      drawStrokeOnCtx(ctx, s, dims.width, dims.height, mode);
    }
  }, [dims.width, dims.height]);

  const redrawLive = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const tw = Math.round(dims.width * dpr);
    const th = Math.round(dims.height * dpr);
    let resized = false;
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
      resized = true;
      lastLiveDirtyRectRef.current = null;
    }
    let ctx = liveCtxRef.current;
    if (!ctx || ctx.canvas !== canvas) {
      ctx = canvas.getContext('2d', {
        desynchronized: prefsRef.current.lowLatency,
      });
      liveCtxRef.current = ctx;
    }
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const active = activeStrokeRef.current;
    const nextDirty = computeLiveDirtyRect(
      active,
      predictedRef.current,
      null,
      null,
      0.02,
      dims.width,
      dims.height
    );
    if (!resized) {
      const clearArea = unionDirtyRects(lastLiveDirtyRectRef.current, nextDirty);
      if (clearArea && clearArea.w > 0 && clearArea.h > 0) {
        ctx.clearRect(clearArea.x, clearArea.y, clearArea.w, clearArea.h);
      } else if (!nextDirty && lastLiveDirtyRectRef.current) {
        ctx.clearRect(0, 0, dims.width, dims.height);
      }
    }
    lastLiveDirtyRectRef.current = nextDirty;

    if (!active) return;

    drawStrokeOnCtx(ctx, active, dims.width, dims.height, prefsRef.current.strokeMode, true);
    if (prefsRef.current.prediction && predictedRef.current.length > 0 && active.points.length > 0) {
      drawPredictedTipOnCtx(
        ctx,
        active.points[active.points.length - 1],
        predictedRef.current,
        active,
        dims.width,
        dims.height
      );
    }

    if (pendingEventTimeRef.current > 0) {
      const lat = Math.max(0.5, performance.now() - pendingEventTimeRef.current);
      pendingEventTimeRef.current = 0;
      const intervals = sampleIntervalsRef.current;
      let hz: number | null = null;
      if (intervals.length >= 3) {
        const avgDt = intervals.reduce((a, b) => a + b, 0) / intervals.length;
        if (avgDt > 0.5) hz = Math.min(480, Math.round(1000 / avgDt));
      }
      setStats((prev) => ({
        ...prev,
        hz: hz ?? prev.hz,
        latencyMs: Number(lat.toFixed(1)),
      }));
    }
  }, [dims.width, dims.height]);

  useEffect(() => {
    redrawStatic();
  }, [redrawStatic, prefs.strokeMode]);

  // Pre-allocate live canvas surface before first pen touch
  useEffect(() => {
    if (activePointerIdRef.current !== null) return;
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const tw = Math.round(dims.width * dpr);
    const th = Math.round(dims.height * dpr);
    if (canvas.width !== tw || canvas.height !== th) {
      canvas.width = tw;
      canvas.height = th;
    }
  }, [dims.width, dims.height, prefs.lowLatency]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null) cancelAnimationFrame(rafIdRef.current);
    };
  }, []);

  const scheduleLivePaint = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      redrawLive();
    });
  }, [redrawLive]);

  const shouldRejectTouch = (pointerType: string): boolean => {
    if (pointerType !== 'touch') return false;
    const mode = prefsRef.current.palmRejection;
    if (mode === 'stylus-only') return true;
    if (mode === 'auto' && performance.now() - lastPenTsRef.current < 15000) return true;
    return false;
  };

  const eraseNearby = (pt: InkPoint) => {
    const rSq = 0.028 * 0.028;
    const before = strokesRef.current.length;
    strokesRef.current = strokesRef.current.filter(
      (s) => !s.points.some((p) => (p.x - pt.x) ** 2 + (p.y - pt.y) ** 2 <= rSq)
    );
    if (strokesRef.current.length !== before) {
      setStrokeCount(strokesRef.current.length);
      redrawStatic();
    }
  };

  const handlePointerEnter = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') {
      lastPenTsRef.current = performance.now();
    }
  };

  const commitActivePadStroke = useCallback(() => {
    activePointerIdRef.current = null;
    strokeRectRef.current = null;
    if (erasingRef.current) {
      erasingRef.current = false;
      return;
    }
    const active = activeStrokeRef.current;
    if (!active) return;

    const committed: PdfStroke = {
      ...active,
      points: active.points.length > 4 ? simplifyStrokePoints(active.points, 0.00042) : active.points,
    };
    strokesRef.current = [...strokesRef.current, committed];
    activeStrokeRef.current = null;
    predictedRef.current = [];
    setStrokeCount(strokesRef.current.length);

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    redrawStatic();
    redrawLive();
  }, [redrawStatic, redrawLive]);

  useEffect(() => {
    const handleBlur = () => {
      if (activePointerIdRef.current !== null) {
        commitActivePadStroke();
      }
    };
    window.addEventListener('blur', handleBlur);
    return () => window.removeEventListener('blur', handleBlur);
  }, [commitActivePadStroke]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 5 && e.pointerType === 'mouse') return;
    if (e.pointerType === 'pen') lastPenTsRef.current = performance.now();
    if (shouldRejectTouch(e.pointerType)) return;
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      if (e.pointerType === 'pen') {
        commitActivePadStroke();
      } else {
        return;
      }
    }

    e.preventDefault();
    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Safe fallback
    }

    const rect = e.currentTarget.getBoundingClientRect();
    strokeRectRef.current = rect;
    const rawPt = getCalibratedNormalizedPoint(e, rect, prefsRef.current);
    const label =
      e.pointerType === 'pen' ? 'Caneta' : e.pointerType === 'touch' ? 'Toque' : 'Rato';
    setStats((prev) => ({ ...prev, inputType: label }));

    if (prefsRef.current.penEraserButton && isPenEraserEvent(e)) {
      erasingRef.current = true;
      eraseNearby(rawPt);
      return;
    }

    sampleIntervalsRef.current = [];
    lastEventTimeRef.current = e.timeStamp;
    pendingEventTimeRef.current = performance.now();
    predictedRef.current = [];
    oneEuroFilterRef.current.reset();
    const firstPt = oneEuroFilterRef.current.filter(rawPt, e.timeStamp, prefsRef.current.smoothing);

    activeStrokeRef.current = {
      id: `cal_${Date.now()}`,
      tool: 'pen',
      color: '#1D4ED8',
      width: 2.4,
      points: [firstPt],
    };

    if (prefsRef.current.delegatedInk && presenterRef.current) {
      try {
        presenterRef.current.updateInkTrailStartPoint(e.nativeEvent, {
          color: '#1D4ED8',
          diameter: Math.max(2, (2.4 * dims.width) / 800),
        });
      } catch {
        // Ignore presenter hint error if outside active frame
      }
    }

    redrawLive();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') lastPenTsRef.current = performance.now();
    if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) {
      return;
    }
    if (e.buttons === 0 && (e.pointerType === 'pen' || e.pointerType === 'mouse')) {
      finishStroke(e);
      return;
    }

    const rect = strokeRectRef.current ?? e.currentTarget.getBoundingClientRect();

    if (erasingRef.current) {
      e.preventDefault();
      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      for (const ce of coalesced) {
        eraseNearby(getCalibratedNormalizedPoint(ce, rect, prefsRef.current));
      }
      return;
    }

    const active = activeStrokeRef.current;
    if (!active) return;

    e.preventDefault();
    const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
    const pts = active.points;

    for (const ce of coalesced) {
      if (lastEventTimeRef.current > 0) {
        const dt = ce.timeStamp - lastEventTimeRef.current;
        if (dt > 0.5 && dt < 100) {
          sampleIntervalsRef.current.push(dt);
          if (sampleIntervalsRef.current.length > 24) sampleIntervalsRef.current.shift();
        }
      }
      lastEventTimeRef.current = ce.timeStamp;

      const rawPt = getCalibratedNormalizedPoint(ce, rect, prefsRef.current);
      const filtered = oneEuroFilterRef.current.filter(
        rawPt,
        ce.timeStamp,
        prefsRef.current.smoothing
      );
      const last = pts[pts.length - 1];
      const dx = filtered.x - last.x;
      const dy = filtered.y - last.y;
      if (dx * dx + dy * dy >= 0.000001) {
        pts.push(filtered);
      }
    }

    if (prefsRef.current.prediction && typeof e.nativeEvent.getPredictedEvents === 'function') {
      const predicted = e.nativeEvent.getPredictedEvents();
      predictedRef.current = predicted
        .slice(0, 2)
        .map((pe) => getCalibratedNormalizedPoint(pe, rect, prefsRef.current));
    } else {
      predictedRef.current = [];
    }

    if (prefsRef.current.delegatedInk && presenterRef.current) {
      try {
        presenterRef.current.updateInkTrailStartPoint(e.nativeEvent, {
          color: '#1D4ED8',
          diameter: Math.max(2, (2.4 * dims.width) / 800),
        });
      } catch {
        // Safe fallback
      }
    }

    pendingEventTimeRef.current = performance.now();
    scheduleLivePaint();
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) {
      return;
    }
    const pointerId = e.pointerId;
    if (e.type === 'pointerup' && activeStrokeRef.current) {
      const rect = strokeRectRef.current ?? e.currentTarget.getBoundingClientRect();
      const endPt = getCalibratedNormalizedPoint(e, rect, prefsRef.current);
      const pts = activeStrokeRef.current.points;
      const last = pts[pts.length - 1];
      if (last && (endPt.x - last.x) ** 2 + (endPt.y - last.y) ** 2 > 0.00000025) {
        pts.push(endPt);
      }
    }
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(pointerId)) {
        e.currentTarget.releasePointerCapture(pointerId);
      }
    } catch {
      // Safe cleanup
    }
    commitActivePadStroke();
  };

  const clearPad = () => {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    predictedRef.current = [];
    setStrokeCount(0);
    setStats({ inputType: '—', hz: null, latencyMs: null });
    redrawStatic();
    redrawLive();
  };

  return (
    <div className="space-y-2.5">
      <div
        ref={wrapRef}
        className="relative w-full h-[184px] rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden select-none"
      >
        <canvas
          ref={staticCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none"
        />
        <canvas
          key={prefs.lowLatency ? 'cal-low' : 'cal-std'}
          ref={liveCanvasRef}
          onPointerEnter={handlePointerEnter}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onLostPointerCapture={finishStroke}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          draggable={false}
          aria-label="Área de teste e calibração da caneta digital"
          className="absolute inset-0 w-full h-full cursor-crosshair"
          style={{
            touchAction: 'none',
          }}
        />
        {strokeCount === 0 && (
          <div className="pointer-events-none absolute inset-x-0 top-3 text-center text-xs text-[var(--ink-3)]">
            Escreva aqui com a caneta digital para testar fluidez, suavização e alinhamento na mira central
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-[var(--ink-3)] font-mono-num tabular-nums">
          <span>
            Entrada: <strong className="font-medium text-[var(--ink)]">{stats.inputType}</strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Amostragem:{' '}
            <strong className="font-medium text-[var(--ink)]">
              {stats.hz !== null ? `${stats.hz} Hz` : '—'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            Frame:{' '}
            <strong className="font-medium text-[var(--ink)]">
              {stats.latencyMs !== null ? `${stats.latencyMs} ms` : '—'}
            </strong>
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={clearPad}
            disabled={strokeCount === 0}
            className="px-2.5 py-1 rounded-md border border-[var(--border)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-40 whitespace-nowrap"
          >
            Limpar teste
          </button>
          <button
            type="button"
            onClick={() => {
              onResetPrefs();
              clearPad();
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--border)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            Repor padrão
          </button>
        </div>
      </div>
    </div>
  );
}
