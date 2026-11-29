import type React from 'react';
import { InkPoint, PdfShapeItem, PdfStroke } from './pdfTypes';
import { StylusPreferences, StylusSmoothing, StylusStrokeMode } from './types';

export const DEFAULT_STYLUS_PREFS: StylusPreferences = {
  strokeMode: 'uniform',
  smoothing: 'soft',
  lowLatency: true,
  delegatedInk: true,
  prediction: true,
  palmRejection: 'auto',
  penEraserButton: true,
  offsetX: 0,
  offsetY: 0,
};

export const SMOOTHING_ALPHA: Record<StylusSmoothing, number> = {
  off: 1,
  soft: 0.48,
  firm: 0.26,
};

/**
 * Delegated Ink Trail API (Chromium on Windows 11 / DirectComposition & Android).
 * Hands ink trail presentation directly to the OS compositor for minimal latency.
 */
export interface DelegatedInkTrailPresenter {
  updateInkTrailStartPoint(
    event: PointerEvent,
    style: { color: string; diameter: number }
  ): void;
}

interface NavigatorInk {
  requestPresenter(param?: {
    presentationArea?: HTMLElement | null;
  }): Promise<DelegatedInkTrailPresenter>;
}

export function isDelegatedInkSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { ink?: NavigatorInk };
  return Boolean(nav.ink && typeof nav.ink.requestPresenter === 'function');
}

export async function requestDelegatedInkPresenter(
  element: HTMLElement | null
): Promise<DelegatedInkTrailPresenter | null> {
  if (!isDelegatedInkSupported() || !element) return null;
  try {
    const nav = navigator as Navigator & { ink?: NavigatorInk };
    return (await nav.ink!.requestPresenter({ presentationArea: element })) ?? null;
  } catch {
    return null;
  }
}

/**
 * Detects Microsoft Pen Protocol (ASUS Pen / Surface Pen) barrel eraser button or tail eraser.
 */
export function isPenEraserEvent(e: PointerEvent | React.PointerEvent): boolean {
  if (e.pointerType !== 'pen') return false;
  return (e.buttons & 32) !== 0 || e.button === 5;
}

/**
 * Extracts normalized [0..1] canvas coordinates with user-calibrated parallax offset (CSS px).
 */
export function getCalibratedNormalizedPoint(
  e: PointerEvent | React.PointerEvent,
  rect: DOMRect,
  prefs: Pick<StylusPreferences, 'offsetX' | 'offsetY'>
): InkPoint {
  const safeW = rect.width || 1;
  const safeH = rect.height || 1;
  const applyOffset = e.pointerType === 'pen';
  const ox = applyOffset ? prefs.offsetX : 0;
  const oy = applyOffset ? prefs.offsetY : 0;
  const x = Math.max(0, Math.min(1, (e.clientX + ox - rect.left) / safeW));
  const y = Math.max(0, Math.min(1, (e.clientY + oy - rect.top) / safeH));
  const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.5;
  return { x, y, pressure };
}

/**
 * Lightweight exponential moving average filter that removes MPP diagonal jitter
 * without introducing noticeable drag.
 */
export function smoothInkPoint(
  prev: InkPoint | null,
  raw: InkPoint,
  smoothing: StylusSmoothing
): InkPoint {
  if (!prev || smoothing === 'off') return raw;
  const alpha = SMOOTHING_ALPHA[smoothing];
  return {
    x: prev.x + (raw.x - prev.x) * alpha,
    y: prev.y + (raw.y - prev.y) * alpha,
    pressure: prev.pressure + (raw.pressure - prev.pressure) * alpha,
  };
}

/**
 * Renders a complete stroke onto a 2D canvas context.
 * Defaults to consistent monoline ('uniform') width for predictable handwriting.
 */
export function drawStrokeOnCtx(
  ctx: CanvasRenderingContext2D,
  stroke: PdfStroke,
  w: number,
  h: number,
  strokeMode: StylusStrokeMode = 'uniform'
) {
  if (stroke.points.length === 0) return;
  const scaleFactor = w / 800;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.34 : 0.96;

  if (stroke.points.length === 1) {
    const pt = stroke.points[0];
    const r = Math.max(1, (stroke.width * scaleFactor) / 2);
    ctx.beginPath();
    ctx.arc(pt.x * w, pt.y * h, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // Uniform monoline pen or highlighter: single smooth continuous quadratic path (fast + crisp)
  if (stroke.tool === 'highlighter' || strokeMode === 'uniform') {
    ctx.lineWidth =
      stroke.tool === 'highlighter'
        ? Math.max(4, stroke.width * scaleFactor)
        : Math.max(1.1, stroke.width * scaleFactor);
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
    for (let i = 1; i < stroke.points.length; i++) {
      const prev = stroke.points[i - 1];
      const curr = stroke.points[i];
      const midX = ((prev.x + curr.x) / 2) * w;
      const midY = ((prev.y + curr.y) / 2) * h;
      ctx.quadraticCurveTo(prev.x * w, prev.y * h, midX, midY);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Optional pressure-sensitive segments when explicitly enabled
  for (let i = 1; i < stroke.points.length; i++) {
    const prev = stroke.points[i - 1];
    const curr = stroke.points[i];
    const prev2 = i >= 2 ? stroke.points[i - 2] : prev;
    const p1x = ((prev2.x + prev.x) / 2) * w;
    const p1y = ((prev2.y + prev.y) / 2) * h;
    const p2x = ((prev.x + curr.x) / 2) * w;
    const p2y = ((prev.y + curr.y) / 2) * h;

    const avgPressure = (prev.pressure + curr.pressure) / 2;
    const pressureMult = 0.55 + Math.min(1, Math.max(0.1, avgPressure)) * 0.9;
    ctx.lineWidth = Math.max(1, stroke.width * scaleFactor * pressureMult);
    ctx.beginPath();
    ctx.moveTo(p1x, p1y);
    ctx.quadraticCurveTo(prev.x * w, prev.y * h, p2x, p2y);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Draws an ephemeral predicted pen tip extension from getPredictedEvents()
 * so ink visually stays glued to the physical stylus tip during fast strokes.
 */
export function drawPredictedTipOnCtx(
  ctx: CanvasRenderingContext2D,
  lastPoint: InkPoint,
  predictedPoints: InkPoint[],
  stroke: PdfStroke,
  w: number,
  h: number
) {
  if (predictedPoints.length === 0) return;
  const scaleFactor = w / 800;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = stroke.color;
  ctx.globalAlpha = stroke.tool === 'highlighter' ? 0.28 : 0.85;
  ctx.lineWidth =
    stroke.tool === 'highlighter'
      ? Math.max(4, stroke.width * scaleFactor)
      : Math.max(1.1, stroke.width * scaleFactor);

  ctx.beginPath();
  ctx.moveTo(lastPoint.x * w, lastPoint.y * h);
  for (const p of predictedPoints) {
    ctx.lineTo(p.x * w, p.y * h);
  }
  ctx.stroke();
  ctx.restore();
}

export function drawShapeOnCtx(
  ctx: CanvasRenderingContext2D,
  shape: PdfShapeItem,
  w: number,
  h: number
) {
  const scaleFactor = w / 800;
  const x1 = shape.x1 * w;
  const y1 = shape.y1 * h;
  const x2 = shape.x2 * w;
  const y2 = shape.y2 * h;
  const lw = Math.max(1.25, shape.strokeWidth * scaleFactor);

  ctx.save();
  ctx.strokeStyle = shape.color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (shape.kind === 'rect') {
    ctx.strokeRect(
      Math.min(x1, x2),
      Math.min(y1, y2),
      Math.abs(x2 - x1),
      Math.abs(y2 - y1)
    );
  } else if (shape.kind === 'ellipse') {
    ctx.beginPath();
    ctx.ellipse(
      (x1 + x2) / 2,
      (y1 + y2) / 2,
      Math.abs(x2 - x1) / 2,
      Math.abs(y2 - y1) / 2,
      0,
      0,
      Math.PI * 2
    );
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (shape.kind === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = Math.max(9, lw * 4.5);
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6)
      );
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6)
      );
      ctx.stroke();
    }
  }
  ctx.restore();
}
