import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { createId } from '../store/helpers';
import {
  emptyPageAnnotations,
  InkPoint,
  PdfPageAnnotations,
  PdfPageTemplate,
  PdfShapeItem,
  PdfShapeKind,
  PdfSideSheet,
  PdfStickyNote,
  PdfStroke,
  PdfTextBox,
  PdfTool,
} from '../store/pdfTypes';
import { StylusPreferences } from '../store/types';
import {
  computeLiveDirtyRect,
  DelegatedInkTrailPresenter,
  DirtyRect,
  doesEraserSweepHitStroke,
  drawEraserCursorOnCtx,
  drawPredictedTipOnCtx,
  drawShapeOnCtx,
  drawStrokeOnCtx,
  getCalibratedNormalizedPoint,
  isPenEraserEvent,
  OneEuroInkFilter,
  requestDelegatedInkPresenter,
  simplifyStrokePoints,
  unionDirtyRects,
} from '../store/stylusEngine';
import {
  isGlobalPenRecentlyActive,
  markGlobalPenActivity,
  pointToSegmentDistSq,
  recognizeHeldShape,
  snapStraightHighlighter,
} from './PdfPageCanvas';

const SHEET_TEMPLATES: { id: PdfPageTemplate; label: string }[] = [
  { id: 'dotted', label: 'Pontilhado' },
  { id: 'grid', label: 'Quadriculado' },
  { id: 'lined', label: 'Pautado' },
  { id: 'exercise', label: 'Exercício' },
  { id: 'blank', label: 'Branco' },
];

interface SideSheetCanvasProps {
  pageIndex: number;
  width: number;
  height: number;
  sheets: PdfSideSheet[];
  tool: PdfTool;
  shapeKind: PdfShapeKind;
  color: string;
  strokeWidth: number;
  fontSize: number;
  stylusPrefs: StylusPreferences;
  autoShape: boolean;
  onChangeSideSheet: (
    pageIndex: number,
    sheetIndex: number,
    next: PdfPageAnnotations,
    commitHistory?: boolean
  ) => void;
  onChangeTemplate: (
    pageIndex: number,
    sheetIndex: number,
    template: PdfPageTemplate
  ) => void;
  onAddSideSheet: (pageIndex: number, template: PdfPageTemplate) => void;
  onRemoveOrClearSideSheet: (pageIndex: number, sheetIndex: number) => void;
  onDrawingStateChange?: (drawing: boolean, pointerType?: string) => void;
  pinchAbortSignal?: number;
}

function drawPaperBackground(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  template: PdfPageTemplate
) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const targetW = Math.round(width * dpr);
  const targetH = Math.round(height * dpr);
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Subtle warm paper white that remains gentle on the eyes next to the PDF
  ctx.fillStyle = '#FCFBF8';
  ctx.fillRect(0, 0, width, height);

  const scale = width / 600;
  const margin = Math.round(34 * scale);

  if (template === 'blank') return;

  if (template === 'lined') {
    const step = Math.max(18, Math.round(28 * scale));
    ctx.strokeStyle = 'rgba(120, 128, 140, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = margin + step; y <= height - margin; y += step) {
      ctx.moveTo(margin, y + 0.5);
      ctx.lineTo(width - margin, y + 0.5);
    }
    ctx.stroke();

    // Subtle vertical margin guide
    ctx.strokeStyle = 'rgba(180, 90, 75, 0.16)';
    ctx.beginPath();
    ctx.moveTo(margin + Math.round(26 * scale) + 0.5, margin);
    ctx.lineTo(margin + Math.round(26 * scale) + 0.5, height - margin);
    ctx.stroke();
    return;
  }

  if (template === 'dotted') {
    const step = Math.max(14, Math.round(22 * scale));
    ctx.fillStyle = 'rgba(110, 118, 130, 0.34)';
    const r = Math.max(0.85, 1.05 * scale);
    for (let y = margin; y <= height - margin; y += step) {
      for (let x = margin; x <= width - margin; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    return;
  }

  if (template === 'grid') {
    const step = Math.max(14, Math.round(22 * scale));
    ctx.strokeStyle = 'rgba(120, 128, 140, 0.19)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const maxY = margin + Math.floor((height - margin * 2) / step) * step;
    const maxX = margin + Math.floor((width - margin * 2) / step) * step;
    for (let y = margin; y <= maxY; y += step) {
      ctx.moveTo(margin, y + 0.5);
      ctx.lineTo(maxX, y + 0.5);
    }
    for (let x = margin; x <= maxX; x += step) {
      ctx.moveTo(x + 0.5, margin);
      ctx.lineTo(x + 0.5, maxY);
    }
    ctx.stroke();
    return;
  }

  if (template === 'exercise') {
    const innerW = width - margin * 2;
    const topBandH = Math.round(height * 0.12);
    const answerH = Math.round(height * 0.14);
    const gap = Math.round(16 * scale);

    ctx.strokeStyle = 'rgba(120, 128, 140, 0.28)';
    ctx.lineWidth = 1;
    ctx.strokeRect(margin + 0.5, margin + 0.5, innerW, topBandH);

    ctx.fillStyle = 'rgba(110, 118, 130, 0.65)';
    ctx.font = `500 ${Math.max(9, Math.round(10 * scale))}px ui-sans-serif, system-ui, sans-serif`;
    ctx.fillText('RESOLUÇÃO / RASCUNHO', margin + 10 * scale, margin + 16 * scale);

    // Dotted working grid in middle
    const workTop = margin + topBandH + gap;
    const workBottom = height - margin - answerH - gap;
    const step = Math.max(14, Math.round(22 * scale));
    ctx.fillStyle = 'rgba(110, 118, 130, 0.30)';
    const r = Math.max(0.85, 1.0 * scale);
    for (let y = workTop + 8; y <= workBottom - 8; y += step) {
      for (let x = margin + 4; x <= width - margin - 4; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Final Answer Box
    const ansTop = height - margin - answerH;
    ctx.strokeStyle = 'rgba(120, 128, 140, 0.35)';
    ctx.strokeRect(margin + 0.5, ansTop + 0.5, innerW, answerH);
    ctx.fillStyle = 'rgba(110, 118, 130, 0.65)';
    ctx.fillText('RESPOSTA FINAL', margin + 10 * scale, ansTop + 16 * scale);
  }
}

export const SideSheetCanvas = React.memo(function SideSheetCanvas({
  pageIndex,
  width,
  height,
  sheets,
  tool,
  shapeKind,
  color,
  strokeWidth,
  fontSize,
  stylusPrefs,
  autoShape,
  onChangeSideSheet,
  onChangeTemplate,
  onAddSideSheet,
  onRemoveOrClearSideSheet,
  onDrawingStateChange,
  pinchAbortSignal,
}: SideSheetCanvasProps) {
  const [activeSheetIdx, setActiveSheetIdx] = useState(0);
  const clampedIdx = Math.min(activeSheetIdx, Math.max(0, sheets.length - 1));
  const currentSheet: PdfSideSheet = sheets[clampedIdx] ?? {
    id: `side-default-${pageIndex}`,
    template: 'dotted',
    annotations: emptyPageAnnotations(),
  };

  useEffect(() => {
    if (activeSheetIdx >= sheets.length && sheets.length > 0) {
      setActiveSheetIdx(sheets.length - 1);
    }
  }, [activeSheetIdx, sheets.length]);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const presenterRef = useRef<DelegatedInkTrailPresenter | null>(null);

  const staticCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const liveCtxRef = useRef<CanvasRenderingContext2D | null>(null);
  const oneEuroFilterRef = useRef<OneEuroInkFilter>(new OneEuroInkFilter());
  const lastLiveDirtyRectRef = useRef<DirtyRect | null>(null);
  const lastEraserPtRef = useRef<InkPoint | null>(null);
  const eraserCursorPtRef = useRef<InkPoint | null>(null);

  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const strokeRectRef = useRef<DOMRect | null>(null);
  const activeStrokeRef = useRef<PdfStroke | null>(null);
  const predictedPointsRef = useRef<InkPoint[]>([]);
  const activeShapeRef = useRef<PdfShapeItem | null>(null);
  const snappedFromHoldRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const isErasingRef = useRef(false);
  const erasedAnyRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);
  const lastStaticStateRef = useRef<{
    sheetId: string;
    w: number;
    h: number;
    mode: StylusPreferences['strokeMode'];
    strokeCount: number;
    lastStrokeId: string | null;
    shapeCount: number;
    lastShapeId: string | null;
  } | null>(null);

  const [isNearViewport, setIsNearViewport] = useState<boolean>(pageIndex < 3);
  const annotations = currentSheet.annotations;
  const annotationsRef = useRef<PdfPageAnnotations>(annotations);
  annotationsRef.current = annotations;
  const stylusPrefsRef = useRef<StylusPreferences>(stylusPrefs);
  stylusPrefsRef.current = stylusPrefs;
  const onDrawingStateChangeRef = useRef(onDrawingStateChange);
  onDrawingStateChangeRef.current = onDrawingStateChange;

  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const [draggingItem, setDraggingItem] = useState<{
    type: 'text' | 'note';
    id: string;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const onChangeAnnotations = useCallback(
    (next: PdfPageAnnotations, commitHistory?: boolean) => {
      annotationsRef.current = next;
      onChangeSideSheet(pageIndex, clampedIdx, next, commitHistory);
    },
    [onChangeSideSheet, pageIndex, clampedIdx]
  );

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdAnchorRef.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearHoldTimer();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      if (activePointerIdRef.current !== null) {
        activePointerIdRef.current = null;
        activePointerTypeRef.current = null;
        onDrawingStateChangeRef.current?.(false);
      }
    };
  }, [clearHoldTimer]);

  // Bidirectional virtualization so large multi-page PDFs with side sheets never exhaust GPU VRAM
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsNearViewport(true);
          } else if (activePointerIdRef.current === null) {
            setIsNearViewport(false);
          }
        }
      },
      { rootMargin: '1600px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Release far-offscreen canvas backing buffers
  useEffect(() => {
    if (isNearViewport || activePointerIdRef.current !== null) return;
    lastStaticStateRef.current = null;
    lastLiveDirtyRectRef.current = null;
    if (bgCanvasRef.current) {
      bgCanvasRef.current.width = 1;
      bgCanvasRef.current.height = 1;
    }
    if (staticCanvasRef.current) {
      staticCanvasRef.current.width = 1;
      staticCanvasRef.current.height = 1;
    }
    if (liveCanvasRef.current) {
      liveCanvasRef.current.width = 1;
      liveCanvasRef.current.height = 1;
    }
  }, [isNearViewport]);

  // Delegated Ink Trail API + invalidate cached live context when canvas remounts
  useEffect(() => {
    let active = true;
    presenterRef.current = null;
    liveCtxRef.current = null;
    lastLiveDirtyRectRef.current = null;
    if (stylusPrefs.delegatedInk && isNearViewport && liveCanvasRef.current) {
      requestDelegatedInkPresenter(liveCanvasRef.current).then((presenter) => {
        if (active) presenterRef.current = presenter;
      });
    }
    return () => {
      active = false;
      presenterRef.current = null;
    };
  }, [stylusPrefs.delegatedInk, stylusPrefs.lowLatency, isNearViewport]);

  // Paper background template redraw
  useEffect(() => {
    if (!isNearViewport || !bgCanvasRef.current) return;
    drawPaperBackground(bgCanvasRef.current, width, height, currentSheet.template);
  }, [width, height, currentSheet.template, isNearViewport]);

  // Layer 1: O(1) incremental static ink cache + full replay on sheet switch/erase/undo/zoom
  const redrawStaticInkLayer = useCallback(
    (forceFull = false) => {
      const canvas = staticCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      let resized = false;
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        resized = true;
      }
      let ctx = staticCtxRef.current;
      if (!ctx || ctx.canvas !== canvas) {
        ctx = canvas.getContext('2d');
        staticCtxRef.current = ctx;
      }
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const ann = annotationsRef.current ?? emptyPageAnnotations();
      const mode = stylusPrefsRef.current.strokeMode;
      const lastStroke = ann.strokes[ann.strokes.length - 1] ?? null;
      const lastShape = ann.shapes[ann.shapes.length - 1] ?? null;
      const prev = lastStaticStateRef.current;

      if (
        !forceFull &&
        !resized &&
        prev &&
        prev.sheetId === currentSheet.id &&
        prev.w === width &&
        prev.h === height &&
        prev.mode === mode &&
        prev.strokeCount === ann.strokes.length &&
        prev.lastStrokeId === (lastStroke?.id ?? null) &&
        prev.shapeCount === ann.shapes.length &&
        prev.lastShapeId === (lastShape?.id ?? null)
      ) {
        return;
      }

      if (
        !forceFull &&
        !resized &&
        prev &&
        prev.sheetId === currentSheet.id &&
        prev.w === width &&
        prev.h === height &&
        prev.mode === mode &&
        prev.shapeCount === ann.shapes.length &&
        prev.lastShapeId === (lastShape?.id ?? null) &&
        ann.strokes.length === prev.strokeCount + 1 &&
        lastStroke &&
        lastStroke.tool === 'pen' &&
        (prev.strokeCount === 0 || ann.strokes[prev.strokeCount - 1]?.id === prev.lastStrokeId)
      ) {
        drawStrokeOnCtx(ctx, lastStroke, width, height, mode);
        lastStaticStateRef.current = {
          sheetId: currentSheet.id,
          w: width,
          h: height,
          mode,
          strokeCount: ann.strokes.length,
          lastStrokeId: lastStroke.id,
          shapeCount: ann.shapes.length,
          lastShapeId: lastShape?.id ?? null,
        };
        return;
      }

      ctx.clearRect(0, 0, width, height);
      for (const s of ann.strokes) {
        if (s.tool === 'highlighter') drawStrokeOnCtx(ctx, s, width, height, mode);
      }
      for (const s of ann.strokes) {
        if (s.tool === 'pen') drawStrokeOnCtx(ctx, s, width, height, mode);
      }
      for (const sh of ann.shapes) {
        drawShapeOnCtx(ctx, sh, width, height);
      }

      lastStaticStateRef.current = {
        sheetId: currentSheet.id,
        w: width,
        h: height,
        mode,
        strokeCount: ann.strokes.length,
        lastStrokeId: lastStroke?.id ?? null,
        shapeCount: ann.shapes.length,
        lastShapeId: lastShape?.id ?? null,
      };
    },
    [width, height, currentSheet.id]
  );

  const paintCommittedStrokeImmediately = useCallback(
    (stroke: PdfStroke) => {
      if (stroke.tool !== 'pen') return;
      const canvas = staticCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) return;
      let ctx = staticCtxRef.current;
      if (!ctx || ctx.canvas !== canvas) {
        ctx = canvas.getContext('2d');
        staticCtxRef.current = ctx;
      }
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawStrokeOnCtx(ctx, stroke, width, height, stylusPrefsRef.current.strokeMode);
      if (lastStaticStateRef.current && lastStaticStateRef.current.sheetId === currentSheet.id) {
        lastStaticStateRef.current = {
          ...lastStaticStateRef.current,
          strokeCount: lastStaticStateRef.current.strokeCount + 1,
          lastStrokeId: stroke.id,
        };
      }
    },
    [width, height, currentSheet.id]
  );

  const paintCommittedShapeImmediately = useCallback(
    (shape: PdfShapeItem) => {
      const canvas = staticCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) return;
      let ctx = staticCtxRef.current;
      if (!ctx || ctx.canvas !== canvas) {
        ctx = canvas.getContext('2d');
        staticCtxRef.current = ctx;
      }
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawShapeOnCtx(ctx, shape, width, height);
      if (lastStaticStateRef.current && lastStaticStateRef.current.sheetId === currentSheet.id) {
        lastStaticStateRef.current = {
          ...lastStaticStateRef.current,
          shapeCount: lastStaticStateRef.current.shapeCount + 1,
          lastShapeId: shape.id,
        };
      }
    },
    [width, height, currentSheet.id]
  );

  useEffect(() => {
    if (!isNearViewport) return;
    redrawStaticInkLayer(false);
  }, [annotations, stylusPrefs.strokeMode, isNearViewport, redrawStaticInkLayer]);

  // Pre-allocate live canvas buffer when near viewport for zero-stutter first stroke
  useEffect(() => {
    if (!isNearViewport || activePointerIdRef.current !== null) return;
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }, [isNearViewport, width, height, stylusPrefs.lowLatency]);

  // Layer 2: Sketchpad dirty-rect clearing + cached desynchronized 2D context
  const redrawLiveInkLayer = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);
    let resized = false;
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      resized = true;
      lastLiveDirtyRectRef.current = null;
    }

    let ctx = liveCtxRef.current;
    if (!ctx || ctx.canvas !== canvas) {
      ctx = canvas.getContext('2d', {
        desynchronized: stylusPrefsRef.current.lowLatency,
      });
      liveCtxRef.current = ctx;
    }
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const activeStroke = activeStrokeRef.current;
    const activeShape = activeShapeRef.current;
    const eraserPt = eraserCursorPtRef.current;
    const nextDirty = computeLiveDirtyRect(
      activeStroke,
      predictedPointsRef.current,
      activeShape,
      eraserPt,
      0.02,
      width,
      height
    );

    if (!resized) {
      const clearArea = unionDirtyRects(lastLiveDirtyRectRef.current, nextDirty);
      if (clearArea && clearArea.w > 0 && clearArea.h > 0) {
        ctx.clearRect(clearArea.x, clearArea.y, clearArea.w, clearArea.h);
      } else if (!nextDirty && lastLiveDirtyRectRef.current) {
        ctx.clearRect(0, 0, width, height);
      }
    }
    lastLiveDirtyRectRef.current = nextDirty;

    if (activeStroke) {
      drawStrokeOnCtx(ctx, activeStroke, width, height, stylusPrefsRef.current.strokeMode, true);
      if (
        stylusPrefsRef.current.prediction &&
        predictedPointsRef.current.length > 0 &&
        activeStroke.points.length > 0
      ) {
        drawPredictedTipOnCtx(
          ctx,
          activeStroke.points[activeStroke.points.length - 1],
          predictedPointsRef.current,
          activeStroke,
          width,
          height
        );
      }
    }
    if (activeShape) {
      drawShapeOnCtx(ctx, activeShape, width, height);
    }
    if (eraserPt) {
      drawEraserCursorOnCtx(ctx, eraserPt, 0.02, width, height);
    }
  }, [width, height]);

  const scheduleLiveRedraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      redrawLiveInkLayer();
    });
  }, [redrawLiveInkLayer]);

  useEffect(() => {
    if (!pinchAbortSignal) return;
    if (activePointerTypeRef.current === 'touch' && activePointerIdRef.current !== null) {
      const ptrId = activePointerIdRef.current;
      activePointerIdRef.current = null;
      activePointerTypeRef.current = null;
      strokeRectRef.current = null;
      try {
        if (liveCanvasRef.current?.hasPointerCapture(ptrId)) {
          liveCanvasRef.current.releasePointerCapture(ptrId);
        }
      } catch {
        // Safe cleanup
      }
      clearHoldTimer();
      snappedFromHoldRef.current = false;
      predictedPointsRef.current = [];
      activeStrokeRef.current = null;
      activeShapeRef.current = null;
      isErasingRef.current = false;
      erasedAnyRef.current = false;
      lastEraserPtRef.current = null;
      eraserCursorPtRef.current = null;
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      redrawLiveInkLayer();
      onDrawingStateChange?.(false, 'touch');
    }
  }, [pinchAbortSignal, clearHoldTimer, redrawLiveInkLayer, onDrawingStateChange]);

  const shouldRejectTouch = (pointerType: string): boolean => {
    if (pointerType !== 'touch') return false;
    const mode = stylusPrefsRef.current.palmRejection;
    if (mode === 'stylus-only') return true;
    if (mode === 'auto' && isGlobalPenRecentlyActive(15000)) return true;
    return false;
  };

  const getPointWithRect = (e: PointerEvent | React.PointerEvent, rect: DOMRect): InkPoint => {
    return getCalibratedNormalizedPoint(e, rect, stylusPrefsRef.current);
  };

  const updateDelegatedTrail = (e: PointerEvent, stroke: PdfStroke) => {
    if (!stylusPrefsRef.current.delegatedInk || !presenterRef.current) return;
    if (stroke.tool !== 'pen') return;
    try {
      const scaleFactor = width / 800;
      presenterRef.current.updateInkTrailStartPoint(e, {
        color: stroke.color,
        diameter: Math.max(1.5, stroke.width * scaleFactor),
      });
    } catch {
      // Safe fallback
    }
  };

  // Spatial AABB-culled swept-segment eraser (GoodNotes stroke eraser)
  const eraseAtPoints = (pts: InkPoint[]) => {
    if (pts.length === 0) return;
    const sweepPts = lastEraserPtRef.current ? [lastEraserPtRef.current, ...pts] : pts;
    lastEraserPtRef.current = pts[pts.length - 1];
    eraserCursorPtRef.current = pts[pts.length - 1];

    const ann = annotationsRef.current;
    const hitRadius = 0.02;
    const hitSq = hitRadius * hitRadius;

    let sweepMinX = Infinity;
    let sweepMinY = Infinity;
    let sweepMaxX = -Infinity;
    let sweepMaxY = -Infinity;
    for (let i = 0; i < sweepPts.length; i++) {
      const p = sweepPts[i];
      if (p.x < sweepMinX) sweepMinX = p.x;
      if (p.x > sweepMaxX) sweepMaxX = p.x;
      if (p.y < sweepMinY) sweepMinY = p.y;
      if (p.y > sweepMaxY) sweepMaxY = p.y;
    }

    const remainingStrokes = ann.strokes.filter(
      (s) =>
        !doesEraserSweepHitStroke(
          s,
          sweepPts,
          sweepMinX,
          sweepMinY,
          sweepMaxX,
          sweepMaxY,
          hitRadius
        )
    );

    const remainingShapes = ann.shapes.filter((sh) => {
      const minX = Math.min(sh.x1, sh.x2) - hitRadius;
      const maxX = Math.max(sh.x1, sh.x2) + hitRadius;
      const minY = Math.min(sh.y1, sh.y2) - hitRadius;
      const maxY = Math.max(sh.y1, sh.y2) + hitRadius;
      if (maxX < sweepMinX || minX > sweepMaxX || maxY < sweepMinY || minY > sweepMaxY) {
        return true;
      }
      for (const pt of sweepPts) {
        if (sh.kind === 'line' || sh.kind === 'arrow') {
          if (pointToSegmentDistSq(pt.x, pt.y, sh.x1, sh.y1, sh.x2, sh.y2) <= hitSq) {
            return false;
          }
        } else if (pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY) {
          return false;
        }
      }
      return true;
    });

    const remainingTexts = ann.texts.filter((tb) => {
      const lines = (tb.text || 'Texto').split('\n');
      const maxChars = Math.max(...lines.map((l) => l.length), 4);
      const estW = Math.min(0.46, Math.max(0.075, (maxChars * tb.fontSize * 0.56) / 800));
      const estH = Math.max(0.032, (lines.length * tb.fontSize * 1.45) / 1100);
      for (const pt of sweepPts) {
        if (
          pt.x >= tb.x - hitRadius &&
          pt.x <= tb.x + estW + hitRadius &&
          pt.y >= tb.y - hitRadius &&
          pt.y <= tb.y + estH + hitRadius
        ) {
          return false;
        }
      }
      return true;
    });

    const remainingNotes = ann.notes.filter((n) =>
      sweepPts.every((pt) => Math.hypot(pt.x - n.x, pt.y - n.y) > 0.032)
    );

    if (
      remainingStrokes.length !== ann.strokes.length ||
      remainingShapes.length !== ann.shapes.length ||
      remainingTexts.length !== ann.texts.length ||
      remainingNotes.length !== ann.notes.length
    ) {
      erasedAnyRef.current = true;
      onChangeAnnotations(
        {
          ...ann,
          strokes: remainingStrokes,
          shapes: remainingShapes,
          texts: remainingTexts,
          notes: remainingNotes,
        },
        false
      );
    }
  };

  const commitAndResetActiveDrawing = useCallback(() => {
    const prevType = activePointerTypeRef.current ?? undefined;
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;
    strokeRectRef.current = null;
    lastEraserPtRef.current = null;
    eraserCursorPtRef.current = null;
    clearHoldTimer();
    snappedFromHoldRef.current = false;
    predictedPointsRef.current = [];

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    onDrawingStateChange?.(false, prevType);

    if (isErasingRef.current) {
      isErasingRef.current = false;
      redrawLiveInkLayer();
      if (erasedAnyRef.current) {
        onChangeAnnotations(annotationsRef.current, true);
        erasedAnyRef.current = false;
      }
      return;
    }

    if (activeStrokeRef.current) {
      const rawStroke = activeStrokeRef.current;
      activeStrokeRef.current = null;
      const committed: PdfStroke = {
        ...rawStroke,
        points:
          rawStroke.points.length > 4
            ? simplifyStrokePoints(rawStroke.points, 0.00042)
            : rawStroke.points,
      };
      const nextAnn: PdfPageAnnotations = {
        ...annotationsRef.current,
        strokes: [...annotationsRef.current.strokes, committed],
      };
      if (committed.tool === 'pen') {
        paintCommittedStrokeImmediately(committed);
      } else {
        annotationsRef.current = nextAnn;
        redrawStaticInkLayer(true);
      }
      redrawLiveInkLayer();
      onChangeAnnotations(nextAnn, true);
      return;
    }

    if (activeShapeRef.current) {
      const committed = activeShapeRef.current;
      activeShapeRef.current = null;
      if (Math.hypot(committed.x2 - committed.x1, committed.y2 - committed.y1) > 0.005) {
        const nextAnn: PdfPageAnnotations = {
          ...annotationsRef.current,
          shapes: [...annotationsRef.current.shapes, committed],
        };
        paintCommittedShapeImmediately(committed);
        redrawLiveInkLayer();
        onChangeAnnotations(nextAnn, true);
      } else {
        redrawLiveInkLayer();
      }
    }
  }, [
    clearHoldTimer,
    onDrawingStateChange,
    onChangeAnnotations,
    paintCommittedStrokeImmediately,
    paintCommittedShapeImmediately,
    redrawStaticInkLayer,
    redrawLiveInkLayer,
  ]);

  useEffect(() => {
    const handleBlur = () => {
      if (activePointerIdRef.current !== null) {
        commitAndResetActiveDrawing();
      }
    };
    window.addEventListener('blur', handleBlur);
    return () => window.removeEventListener('blur', handleBlur);
  }, [commitAndResetActiveDrawing]);

  const handlePointerEnter = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') markGlobalPenActivity();
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 5 && e.pointerType === 'mouse') return;
    if (e.pointerType === 'pen') markGlobalPenActivity();
    if (shouldRejectTouch(e.pointerType)) return;
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      if (e.pointerType === 'pen') {
        commitAndResetActiveDrawing();
      } else {
        return;
      }
    }

    const penBarrelErase = stylusPrefsRef.current.penEraserButton && isPenEraserEvent(e);
    if (tool === 'select' && !penBarrelErase) {
      setEditingTextId(null);
      setOpenNoteId(null);
      return;
    }

    e.preventDefault();
    const rect = liveCanvasRef.current!.getBoundingClientRect();
    const pt = getPointWithRect(e, rect);

    if (tool === 'text' && !penBarrelErase) {
      const newText: PdfTextBox = {
        id: createId('txt'),
        x: pt.x,
        y: pt.y,
        text: '',
        color,
        fontSize,
      };
      onChangeAnnotations(
        { ...annotationsRef.current, texts: [...annotationsRef.current.texts, newText] },
        true
      );
      setEditingTextId(newText.id);
      return;
    }

    if (tool === 'note' && !penBarrelErase) {
      const newNote: PdfStickyNote = {
        id: createId('note'),
        x: pt.x,
        y: pt.y,
        text: '',
        color: '#EAB308',
        createdAt: new Date().toISOString(),
      };
      onChangeAnnotations(
        { ...annotationsRef.current, notes: [...annotationsRef.current.notes, newNote] },
        true
      );
      setOpenNoteId(newNote.id);
      return;
    }

    activePointerIdRef.current = e.pointerId;
    activePointerTypeRef.current = e.pointerType;
    strokeRectRef.current = rect;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Safe fallback
    }
    onDrawingStateChange?.(true, e.pointerType);

    if (tool === 'eraser' || penBarrelErase) {
      isErasingRef.current = true;
      erasedAnyRef.current = false;
      lastEraserPtRef.current = null;
      eraseAtPoints([pt]);
      redrawLiveInkLayer();
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      clearHoldTimer();
      snappedFromHoldRef.current = false;
      predictedPointsRef.current = [];
      oneEuroFilterRef.current.reset();
      const firstPt = oneEuroFilterRef.current.filter(
        pt,
        e.timeStamp,
        stylusPrefsRef.current.smoothing
      );
      const stroke: PdfStroke = {
        id: createId('stk'),
        tool,
        color,
        width: tool === 'highlighter' ? Math.max(14, strokeWidth * 5) : strokeWidth,
        points: [firstPt],
      };
      activeStrokeRef.current = stroke;
      updateDelegatedTrail(e.nativeEvent, stroke);
      redrawLiveInkLayer();
      return;
    }

    if (tool === 'shape') {
      clearHoldTimer();
      snappedFromHoldRef.current = false;
      activeShapeRef.current = {
        id: createId('shp'),
        kind: shapeKind,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        color,
        strokeWidth: Math.max(2, strokeWidth),
      };
      redrawLiveInkLayer();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') markGlobalPenActivity();
    if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) {
      return;
    }
    if (e.buttons === 0 && (e.pointerType === 'pen' || e.pointerType === 'mouse')) {
      finishActiveDrawing(e);
      return;
    }

    const rect = strokeRectRef.current ?? liveCanvasRef.current!.getBoundingClientRect();

    if (isErasingRef.current) {
      e.preventDefault();
      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      eraseAtPoints(coalesced.map((ce) => getPointWithRect(ce, rect)));
      scheduleLiveRedraw();
      return;
    }

    if (activeStrokeRef.current) {
      e.preventDefault();
      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      const pts = activeStrokeRef.current.points;
      let latestPt = pts[pts.length - 1];
      const smoothing = stylusPrefsRef.current.smoothing;

      for (const ce of coalesced) {
        const rawPt = getPointWithRect(ce, rect);
        const filtered = oneEuroFilterRef.current.filter(rawPt, ce.timeStamp, smoothing);
        latestPt = filtered;
        const last = pts[pts.length - 1];
        const dx = filtered.x - last.x;
        const dy = filtered.y - last.y;
        if (dx * dx + dy * dy >= 0.000001) {
          pts.push(filtered);
        }
      }

      if (
        stylusPrefsRef.current.prediction &&
        typeof e.nativeEvent.getPredictedEvents === 'function'
      ) {
        const predicted = e.nativeEvent.getPredictedEvents();
        predictedPointsRef.current = predicted.slice(0, 2).map((pe) => getPointWithRect(pe, rect));
      } else {
        predictedPointsRef.current = [];
      }

      updateDelegatedTrail(e.nativeEvent, activeStrokeRef.current);

      if (autoShape) {
        const anchor = holdAnchorRef.current;
        const movedFromAnchor = anchor
          ? Math.hypot(latestPt.x - anchor.x, latestPt.y - anchor.y)
          : Infinity;
        if (!anchor || movedFromAnchor > 0.008) {
          holdAnchorRef.current = { x: latestPt.x, y: latestPt.y };
          if (holdTimerRef.current !== null) window.clearTimeout(holdTimerRef.current);
          const holdDelay = activeStrokeRef.current.tool === 'highlighter' ? 320 : 420;
          holdTimerRef.current = window.setTimeout(() => {
            holdTimerRef.current = null;
            const currentStroke = activeStrokeRef.current;
            if (!currentStroke) return;
            if (currentStroke.tool === 'highlighter') {
              const straight = snapStraightHighlighter(currentStroke.points);
              if (!straight) return;
              activeStrokeRef.current = { ...currentStroke, points: straight };
              predictedPointsRef.current = [];
              redrawLiveInkLayer();
              return;
            }
            const recognized = recognizeHeldShape(currentStroke.points);
            if (!recognized) return;
            activeStrokeRef.current = null;
            predictedPointsRef.current = [];
            snappedFromHoldRef.current = true;
            activeShapeRef.current = {
              id: createId('shp'),
              ...recognized,
              color: currentStroke.color,
              strokeWidth: Math.max(2, currentStroke.width),
            };
            redrawLiveInkLayer();
          }, holdDelay);
        }
      }

      scheduleLiveRedraw();
      return;
    }

    if (activeShapeRef.current) {
      e.preventDefault();
      if (snappedFromHoldRef.current && activeShapeRef.current.kind !== 'line') return;
      const pt = getPointWithRect(e, rect);
      activeShapeRef.current = { ...activeShapeRef.current, x2: pt.x, y2: pt.y };
      scheduleLiveRedraw();
    }
  };

  const finishActiveDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) {
      return;
    }
    const pointerId = e.pointerId;
    if (e.type === 'pointerup' && activeStrokeRef.current) {
      const rect = strokeRectRef.current ?? liveCanvasRef.current!.getBoundingClientRect();
      const endPt = getPointWithRect(e, rect);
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
    commitAndResetActiveDrawing();
  };

  useEffect(() => {
    if (!draggingItem) return;
    const stopDrag = () => {
      setDraggingItem(null);
      onChangeAnnotations(annotationsRef.current, true);
    };
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    return () => {
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
    };
  }, [draggingItem, onChangeAnnotations]);

  const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingItem || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = Math.max(0.01, Math.min(0.95, (e.clientX - rect.left) / rect.width - draggingItem.offsetX));
    const ny = Math.max(0.01, Math.min(0.95, (e.clientY - rect.top) / rect.height - draggingItem.offsetY));

    if (draggingItem.type === 'text') {
      onChangeAnnotations(
        {
          ...annotationsRef.current,
          texts: annotationsRef.current.texts.map((t) =>
            t.id === draggingItem.id ? { ...t, x: nx, y: ny } : t
          ),
        },
        false
      );
    } else {
      onChangeAnnotations(
        {
          ...annotationsRef.current,
          notes: annotationsRef.current.notes.map((n) =>
            n.id === draggingItem.id ? { ...n, x: nx, y: ny } : n
          ),
        },
        false
      );
    }
  };

  const handleContainerPointerUp = () => {
    if (draggingItem) {
      setDraggingItem(null);
      onChangeAnnotations(annotationsRef.current, true);
    }
  };

  const scaleFactor = width / 800;
  const isDrawingTool =
    tool === 'pen' || tool === 'highlighter' || tool === 'shape' || tool === 'eraser';
  const cursorClass =
    tool === 'pen' || tool === 'highlighter' || tool === 'shape'
      ? 'cursor-crosshair'
      : tool === 'text'
      ? 'cursor-text'
      : tool === 'eraser'
      ? 'cursor-cell'
      : tool === 'note'
      ? 'cursor-copy'
      : 'cursor-default';

  const totalSheets = Math.max(1, sheets.length);

  return (
    <div className="relative shrink-0 select-none" style={{ width }}>
      {/* Quiet floating micro-header right above the side sheet */}
      <div className="absolute -top-7 inset-x-0 flex items-center justify-between gap-2 text-[11px] text-[var(--ink-3)]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="font-medium text-[var(--ink-2)] truncate">
            Folha ao lado
          </span>
          {totalSheets > 1 && (
            <div className="inline-flex items-center gap-0.5 font-mono-num">
              <button
                type="button"
                disabled={clampedIdx <= 0}
                onClick={() => setActiveSheetIdx((i) => Math.max(0, i - 1))}
                aria-label="Folha lateral anterior"
                className="p-0.5 rounded hover:text-[var(--ink)] disabled:opacity-30"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <span>
                {clampedIdx + 1}/{totalSheets}
              </span>
              <button
                type="button"
                disabled={clampedIdx >= totalSheets - 1}
                onClick={() => setActiveSheetIdx((i) => Math.min(totalSheets - 1, i + 1))}
                aria-label="Folha lateral seguinte"
                className="p-0.5 rounded hover:text-[var(--ink)] disabled:opacity-30"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <select
            aria-label="Modelo da folha ao lado"
            value={currentSheet.template}
            onChange={(e) =>
              onChangeTemplate(pageIndex, clampedIdx, e.target.value as PdfPageTemplate)
            }
            className="text-[11px] bg-transparent text-[var(--ink-2)] hover:text-[var(--ink)] focus:outline-none cursor-pointer"
          >
            {SHEET_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id} className="bg-[var(--surface)] text-[var(--ink)]">
                {tpl.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              onAddSideSheet(pageIndex, currentSheet.template);
              setActiveSheetIdx(totalSheets);
            }}
            title="Adicionar outra folha ao lado desta página"
            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] text-[var(--ink-2)] hover:text-[var(--accent)] hover:bg-[var(--surface)] transition-colors"
          >
            <Plus className="w-3 h-3" />
            Folha
          </button>

          <button
            type="button"
            onClick={() => onRemoveOrClearSideSheet(pageIndex, clampedIdx)}
            title={totalSheets > 1 ? 'Eliminar esta folha lateral' : 'Limpar esta folha'}
            className="p-0.5 rounded text-[var(--ink-3)] hover:text-[var(--err)] transition-colors"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {/* Writable Paper Sheet Surface */}
      <div
        ref={containerRef}
        onPointerMove={handleContainerPointerMove}
        onPointerUp={handleContainerPointerUp}
        className="relative bg-[#FCFBF8] shadow-sm border border-[var(--border)] overflow-hidden"
        style={{ width, height }}
      >
        <canvas
          ref={bgCanvasRef}
          className="block w-full h-full pointer-events-none"
        />
        <canvas
          ref={staticCanvasRef}
          className="absolute inset-0 w-full h-full pointer-events-none mix-blend-multiply"
        />
        <canvas
          key={stylusPrefs.lowLatency ? 'side-ink-low' : 'side-ink-std'}
          ref={liveCanvasRef}
          onPointerEnter={handlePointerEnter}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishActiveDrawing}
          onPointerCancel={finishActiveDrawing}
          onLostPointerCapture={finishActiveDrawing}
          onContextMenu={(e) => e.preventDefault()}
          onDragStart={(e) => e.preventDefault()}
          draggable={false}
          className={`absolute inset-0 w-full h-full ${cursorClass}`}
          style={{
            touchAction: isDrawingTool ? 'none' : 'pan-x pan-y',
          }}
        />

        {/* Free Text Boxes */}
        {annotations.texts.map((tb) => {
          const isEditing = editingTextId === tb.id;
          return (
            <div
              key={tb.id}
              style={{ left: `${tb.x * 100}%`, top: `${tb.y * 100}%` }}
              onPointerDown={(e) => {
                if (tool !== 'select' || isEditing) return;
                e.stopPropagation();
                const rect = containerRef.current!.getBoundingClientRect();
                setDraggingItem({
                  type: 'text',
                  id: tb.id,
                  offsetX: (e.clientX - rect.left) / rect.width - tb.x,
                  offsetY: (e.clientY - rect.top) / rect.height - tb.y,
                });
              }}
              className={`absolute z-10 ${tool === 'select' && !isEditing ? 'cursor-move' : ''} ${
                isDrawingTool ? 'pointer-events-none' : ''
              }`}
            >
              {isEditing ? (
                <div className="flex items-start gap-1 bg-white/95 border border-[var(--accent)] rounded-md p-1 shadow-sm">
                  <textarea
                    autoFocus
                    rows={Math.max(1, tb.text.split('\n').length)}
                    value={tb.text}
                    onChange={(e) =>
                      onChangeAnnotations(
                        {
                          ...annotationsRef.current,
                          texts: annotationsRef.current.texts.map((item) =>
                            item.id === tb.id ? { ...item, text: e.target.value } : item
                          ),
                        },
                        false
                      )
                    }
                    onBlur={() => {
                      setEditingTextId(null);
                      if (!tb.text.trim()) {
                        onChangeAnnotations(
                          {
                            ...annotationsRef.current,
                            texts: annotationsRef.current.texts.filter((item) => item.id !== tb.id),
                          },
                          true
                        );
                      } else {
                        onChangeAnnotations(annotationsRef.current, true);
                      }
                    }}
                    placeholder="Escrever..."
                    style={{
                      color: tb.color,
                      fontSize: `${Math.max(11, tb.fontSize * scaleFactor)}px`,
                      lineHeight: 1.35,
                    }}
                    className="min-w-[120px] max-w-[320px] bg-transparent resize outline-none font-sans"
                  />
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setEditingTextId(null);
                      onChangeAnnotations(
                        {
                          ...annotationsRef.current,
                          texts: annotationsRef.current.texts.filter((item) => item.id !== tb.id),
                        },
                        true
                      );
                    }}
                    aria-label="Eliminar caixa de texto"
                    className="p-0.5 text-neutral-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    if (tool === 'eraser') {
                      onChangeAnnotations(
                        {
                          ...annotationsRef.current,
                          texts: annotationsRef.current.texts.filter((item) => item.id !== tb.id),
                        },
                        true
                      );
                    } else if (tool === 'select' || tool === 'text') {
                      setEditingTextId(tb.id);
                    }
                  }}
                  style={{
                    color: tb.color,
                    fontSize: `${Math.max(11, tb.fontSize * scaleFactor)}px`,
                    lineHeight: 1.35,
                  }}
                  className="px-1 py-0.5 rounded whitespace-pre-wrap max-w-[340px] border border-transparent hover:border-[var(--accent)]/50 transition-colors"
                >
                  {tb.text || 'Texto'}
                </div>
              )}
            </div>
          );
        })}

        {/* Contextual Sticky Notes */}
        {annotations.notes.map((note, idx) => {
          const isOpen = openNoteId === note.id;
          return (
            <div
              key={note.id}
              style={{ left: `${note.x * 100}%`, top: `${note.y * 100}%` }}
              className={`absolute z-20 -translate-x-1/2 -translate-y-1/2 ${
                isDrawingTool ? 'pointer-events-none' : ''
              }`}
            >
              <button
                type="button"
                onPointerDown={(e) => {
                  if (tool !== 'select') return;
                  e.stopPropagation();
                  const rect = containerRef.current!.getBoundingClientRect();
                  setDraggingItem({
                    type: 'note',
                    id: note.id,
                    offsetX: (e.clientX - rect.left) / rect.width - note.x,
                    offsetY: (e.clientY - rect.top) / rect.height - note.y,
                  });
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (tool === 'eraser') {
                    onChangeAnnotations(
                      {
                        ...annotationsRef.current,
                        notes: annotationsRef.current.notes.filter((n) => n.id !== note.id),
                      },
                      true
                    );
                    return;
                  }
                  setOpenNoteId(isOpen ? null : note.id);
                }}
                title={note.text || `Nota ${idx + 1}`}
                className="w-7 h-7 rounded-lg bg-amber-100 border border-amber-400 text-amber-900 shadow-xs flex items-center justify-center hover:scale-105 transition-transform"
              >
                <MessageSquare className="w-3.5 h-3.5" />
              </button>

              {isOpen && (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="absolute right-8 top-0 w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-lg p-3 space-y-2 z-30"
                >
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-3)]">
                    <span>Nota #{idx + 1}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setOpenNoteId(null);
                          onChangeAnnotations(
                            {
                              ...annotationsRef.current,
                              notes: annotationsRef.current.notes.filter((n) => n.id !== note.id),
                            },
                            true
                          );
                        }}
                        aria-label="Remover nota"
                        className="p-0.5 text-[var(--ink-3)] hover:text-[var(--err)]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setOpenNoteId(null);
                          onChangeAnnotations(annotationsRef.current, true);
                        }}
                        aria-label="Fechar nota"
                        className="p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)]"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <textarea
                    autoFocus
                    rows={3}
                    value={note.text}
                    onChange={(e) =>
                      onChangeAnnotations(
                        {
                          ...annotationsRef.current,
                          notes: annotationsRef.current.notes.map((n) =>
                            n.id === note.id ? { ...n, text: e.target.value } : n
                          ),
                        },
                        false
                      )
                    }
                    onBlur={() => onChangeAnnotations(annotationsRef.current, true)}
                    placeholder="Comentário..."
                    className="w-full text-xs px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--ink-3)] resize-none focus:outline-none focus:border-[var(--accent)]"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Subtle footer matching PDF page number */}
      <div className="pointer-events-none absolute -bottom-6 right-0 font-mono-num text-[11px] text-[var(--ink-3)]">
        Rascunho · Pág. {pageIndex + 1}
        {totalSheets > 1 ? ` (${clampedIdx + 1}/${totalSheets})` : ''}
      </div>
    </div>
  );
});
