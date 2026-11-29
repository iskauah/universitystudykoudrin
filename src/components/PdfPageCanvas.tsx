import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { MessageSquare, Trash2, X } from 'lucide-react';
import { createId } from '../store/helpers';
import {
  emptyPageAnnotations,
  InkPoint,
  PdfPageAnnotations,
  PdfShapeItem,
  PdfShapeKind,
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

interface PdfPageCanvasProps {
  pdfDoc: PDFDocumentProxy;
  pageIndex: number; // 0-based
  zoom: number; // e.g. 1.0 = 760px base width
  tool: PdfTool;
  shapeKind: PdfShapeKind;
  color: string;
  strokeWidth: number;
  fontSize: number;
  stylusPrefs: StylusPreferences;
  autoShape: boolean;
  annotations: PdfPageAnnotations;
  onChangePageAnnotations: (
    pageIndex: number,
    next: PdfPageAnnotations,
    commitHistory?: boolean
  ) => void;
  onVisible?: (pageIndex: number) => void;
  onDrawingStateChange?: (drawing: boolean, pointerType?: string) => void;
  onPageDimsChange?: (pageIndex: number, dims: { width: number; height: number }) => void;
  pinchAbortSignal?: number;
}

export function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return (px - ax) ** 2 + (py - ay) ** 2;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return (px - projX) ** 2 + (py - projY) ** 2;
}

/**
 * Deterministic Pencil-to-Shape detector (Goodnotes "Draw & Hold to Snap"):
 * Recognizes straight lines, ellipses, and rectangles from a held freehand pen stroke.
 */
export function recognizeHeldShape(
  points: InkPoint[]
): Omit<PdfShapeItem, 'id' | 'color' | 'strokeWidth'> | null {
  if (points.length < 6) return null;

  let pathLen = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
    if (i > 0) {
      pathLen += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    }
  }

  if (pathLen < 0.045) return null;

  const p0 = points[0];
  const pN = points[points.length - 1];
  const chord = Math.hypot(pN.x - p0.x, pN.y - p0.y);
  const bw = maxX - minX;
  const bh = maxY - minY;

  // 1. Straight line check (with GoodNotes-style ±4.5° horizontal/vertical axis leveling)
  if (chord >= 0.045 && pathLen <= chord * 1.18) {
    let maxDistSq = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const dSq = pointToSegmentDistSq(points[i].x, points[i].y, p0.x, p0.y, pN.x, pN.y);
      if (dSq > maxDistSq) maxDistSq = dSq;
    }
    const maxAllowed = Math.max(0.016, chord * 0.065);
    if (Math.sqrt(maxDistSq) <= maxAllowed) {
      let x2 = pN.x;
      let y2 = pN.y;
      const absDx = Math.abs(pN.x - p0.x);
      const absDy = Math.abs(pN.y - p0.y);
      // Snap nearly horizontal/vertical lines to crisp 0° / 90° (tan(4.5°) ≈ 0.0787)
      if (absDx > 0 && absDy / absDx < 0.078) {
        y2 = p0.y;
      } else if (absDy > 0 && absDx / absDy < 0.078) {
        x2 = p0.x;
      }
      return { kind: 'line', x1: p0.x, y1: p0.y, x2, y2 };
    }
  }

  // 2. Closed loop check (ellipse vs rectangle, with near-circle / near-square proportion snap)
  if (
    bw >= 0.032 &&
    bh >= 0.032 &&
    chord <= Math.max(0.075, pathLen * 0.26) &&
    pathLen >= 1.55 * (bw + bh)
  ) {
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const rx = bw / 2;
    const ry = bh / 2;

    let ellipseErrSum = 0;
    let rectErrSum = 0;
    for (const p of points) {
      const nx = (p.x - cx) / rx;
      const ny = (p.y - cy) / ry;
      ellipseErrSum += Math.abs(Math.hypot(nx, ny) - 1);

      const distToEdge = Math.min(
        Math.abs(p.x - minX) / rx,
        Math.abs(maxX - p.x) / rx,
        Math.abs(p.y - minY) / ry,
        Math.abs(maxY - p.y) / ry
      );
      rectErrSum += distToEdge;
    }

    const avgEllipseErr = ellipseErrSum / points.length;
    const avgRectErr = rectErrSum / points.length;

    if (avgEllipseErr < 0.26 && avgEllipseErr <= avgRectErr * 1.05) {
      return { kind: 'ellipse', x1: minX, y1: minY, x2: maxX, y2: maxY };
    }
    if (avgRectErr < 0.26) {
      return { kind: 'rect', x1: minX, y1: minY, x2: maxX, y2: maxY };
    }
  }

  return null;
}

/**
 * GoodNotes-style straight highlighter snap: when the user pauses briefly at the end
 * of a highlighter sweep, straightens and levels nearly-horizontal highlights into a crisp bar.
 */
export function snapStraightHighlighter(points: InkPoint[]): InkPoint[] | null {
  if (points.length < 5) return null;
  const p0 = points[0];
  const pN = points[points.length - 1];
  const chord = Math.hypot(pN.x - p0.x, pN.y - p0.y);
  if (chord < 0.04) return null;

  let pathLen = 0;
  for (let i = 1; i < points.length; i++) {
    pathLen += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  }
  if (pathLen > chord * 1.24) return null;

  const absDx = Math.abs(pN.x - p0.x);
  const absDy = Math.abs(pN.y - p0.y);
  let y1 = p0.y;
  let y2 = pN.y;
  let x1 = p0.x;
  let x2 = pN.x;

  // Level nearly-horizontal text highlights within ±5.5° to the average vertical centerline
  if (absDx > 0 && absDy / absDx < 0.096) {
    const avgY = (p0.y + pN.y) * 0.5;
    y1 = avgY;
    y2 = avgY;
  } else if (absDy > 0 && absDx / absDy < 0.085) {
    const avgX = (p0.x + pN.x) * 0.5;
    x1 = avgX;
    x2 = avgX;
  }

  return [
    { x: x1, y: y1, pressure: 0.5 },
    { x: x2, y: y2, pressure: 0.5 },
  ];
}

// Shared pen-proximity timestamp across all pages so palm rejection stays locked seamlessly while scrolling
let globalLastPenActivityTs = 0;

export function markGlobalPenActivity() {
  globalLastPenActivityTs = performance.now();
}

export function isGlobalPenRecentlyActive(windowMs = 15000): boolean {
  return performance.now() - globalLastPenActivityTs < windowMs;
}

export const PdfPageCanvas = React.memo(function PdfPageCanvas({
  pdfDoc,
  pageIndex,
  zoom,
  tool,
  shapeKind,
  color,
  strokeWidth,
  fontSize,
  stylusPrefs,
  autoShape,
  annotations,
  onChangePageAnnotations,
  onVisible,
  onDrawingStateChange,
  onPageDimsChange,
  pinchAbortSignal,
}: PdfPageCanvasProps) {
  const onChangeAnnotations = useCallback(
    (next: PdfPageAnnotations, commitHistory?: boolean) => {
      // Update ref synchronously BEFORE parent state update so rapid back-to-back strokes
      // (dots, accents, math symbols) or coalesced eraser passes never read stale annotations.
      annotationsRef.current = next;
      onChangePageAnnotations(pageIndex, next, commitHistory);
    },
    [onChangePageAnnotations, pageIndex]
  );

  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const presenterRef = useRef<DelegatedInkTrailPresenter | null>(null);

  const [isNearViewport, setIsNearViewport] = useState<boolean>(pageIndex < 3);
  const [aspectRatio, setAspectRatio] = useState<number>(1075 / 760);
  // Derive CSS dimensions synchronously from zoom so pinch-zoom commits land on the exact pixel
  const pageDims = {
    width: Math.round(760 * zoom),
    height: Math.round(Math.round(760 * zoom) * aspectRatio),
  };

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
    w: number;
    h: number;
    mode: StylusPreferences['strokeMode'];
    strokeCount: number;
    lastStrokeId: string | null;
    shapeCount: number;
    lastShapeId: string | null;
  } | null>(null);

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

  const clearHoldTimer = useCallback(() => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdAnchorRef.current = null;
  }, []);

  useEffect(() => {
    onPageDimsChange?.(pageIndex, { width: pageDims.width, height: pageDims.height });
  }, [pageIndex, pageDims.width, pageDims.height, onPageDimsChange]);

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

  // Delegated Ink Trail API + invalidate cached live 2D context whenever liveCanvas remounts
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

  // Bidirectional virtualization observer: rasterize within 1600px of viewport and release
  // far-offscreen canvas GPU memory so large 50-100+ page PDFs stay fluid on integrated GPUs.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const nearObserver = new IntersectionObserver(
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
    nearObserver.observe(el);
    return () => nearObserver.disconnect();
  }, []);

  // Release far-offscreen canvas backing buffers to prevent GPU memory exhaustion
  useEffect(() => {
    if (isNearViewport || activePointerIdRef.current !== null) return;
    lastStaticStateRef.current = null;
    lastLiveDirtyRectRef.current = null;
    if (pdfCanvasRef.current) {
      pdfCanvasRef.current.width = 1;
      pdfCanvasRef.current.height = 1;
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

  // Active page indicator observer
  useEffect(() => {
    if (!onVisible || !containerRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.45) {
            onVisible(pageIndex);
          }
        }
      },
      { threshold: [0.45] }
    );
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, [pageIndex, onVisible]);

  // Render underlying PDF page via pdfjs-dist when near viewport
  useEffect(() => {
    if (!isNearViewport) return;
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    async function renderPdfPage() {
      try {
        const page = await pdfDoc.getPage(pageIndex + 1);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const naturalRatio = baseViewport.height / Math.max(1, baseViewport.width);
        setAspectRatio((prev) => (Math.abs(prev - naturalRatio) > 0.0005 ? naturalRatio : prev));

        const targetCssWidth = Math.round(760 * zoom);
        const cssScale = targetCssWidth / baseViewport.width;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const canvas = pdfCanvasRef.current;
        if (!canvas || cancelled) return;
        canvas.width = Math.round(renderViewport.width);
        canvas.height = Math.round(renderViewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport: renderViewport,
        });
        await renderTask.promise;
      } catch {
        // Ignore cancellation errors during rapid zoom / page switch
      }
    }

    renderPdfPage();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Safe cleanup
      }
    };
  }, [pdfDoc, pageIndex, zoom, isNearViewport]);

  // LAYER 1 (Static Cache): O(1) incremental append for pen/shape + full replay on erase/undo/zoom
  const redrawStaticInkLayer = useCallback(
    (forceFull = false) => {
      const canvas = staticCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(pageDims.width * dpr);
      const targetH = Math.round(pageDims.height * dpr);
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

      // Fast path 1: Already synchronously painted on pointerup — skip O(N) redraw
      if (
        !forceFull &&
        !resized &&
        prev &&
        prev.w === pageDims.width &&
        prev.h === pageDims.height &&
        prev.mode === mode &&
        prev.strokeCount === ann.strokes.length &&
        prev.lastStrokeId === (lastStroke?.id ?? null) &&
        prev.shapeCount === ann.shapes.length &&
        prev.lastShapeId === (lastShape?.id ?? null)
      ) {
        return;
      }

      // Fast path 2: Single newly appended pen stroke (O(1) append)
      if (
        !forceFull &&
        !resized &&
        prev &&
        prev.w === pageDims.width &&
        prev.h === pageDims.height &&
        prev.mode === mode &&
        prev.shapeCount === ann.shapes.length &&
        prev.lastShapeId === (lastShape?.id ?? null) &&
        ann.strokes.length === prev.strokeCount + 1 &&
        lastStroke &&
        lastStroke.tool === 'pen' &&
        (prev.strokeCount === 0 || ann.strokes[prev.strokeCount - 1]?.id === prev.lastStrokeId)
      ) {
        drawStrokeOnCtx(ctx, lastStroke, pageDims.width, pageDims.height, mode);
        lastStaticStateRef.current = {
          w: pageDims.width,
          h: pageDims.height,
          mode,
          strokeCount: ann.strokes.length,
          lastStrokeId: lastStroke.id,
          shapeCount: ann.shapes.length,
          lastShapeId: lastShape?.id ?? null,
        };
        return;
      }

      // Full replay (on zoom, undo, erase, highlighter layer ordering, or strokeMode change)
      ctx.clearRect(0, 0, pageDims.width, pageDims.height);
      for (const s of ann.strokes) {
        if (s.tool === 'highlighter') {
          drawStrokeOnCtx(ctx, s, pageDims.width, pageDims.height, mode);
        }
      }
      for (const s of ann.strokes) {
        if (s.tool === 'pen') {
          drawStrokeOnCtx(ctx, s, pageDims.width, pageDims.height, mode);
        }
      }
      for (const sh of ann.shapes) {
        drawShapeOnCtx(ctx, sh, pageDims.width, pageDims.height);
      }

      lastStaticStateRef.current = {
        w: pageDims.width,
        h: pageDims.height,
        mode,
        strokeCount: ann.strokes.length,
        lastStrokeId: lastStroke?.id ?? null,
        shapeCount: ann.shapes.length,
        lastShapeId: lastShape?.id ?? null,
      };
    },
    [pageDims.width, pageDims.height]
  );

  // Synchronous zero-flicker paint onto static canvas BEFORE clearing live canvas on pointerup
  const paintCommittedStrokeImmediately = useCallback(
    (stroke: PdfStroke) => {
      if (stroke.tool !== 'pen') return;
      const canvas = staticCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(pageDims.width * dpr);
      const targetH = Math.round(pageDims.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) return;
      let ctx = staticCtxRef.current;
      if (!ctx || ctx.canvas !== canvas) {
        ctx = canvas.getContext('2d');
        staticCtxRef.current = ctx;
      }
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawStrokeOnCtx(
        ctx,
        stroke,
        pageDims.width,
        pageDims.height,
        stylusPrefsRef.current.strokeMode
      );
      if (lastStaticStateRef.current) {
        lastStaticStateRef.current = {
          ...lastStaticStateRef.current,
          strokeCount: lastStaticStateRef.current.strokeCount + 1,
          lastStrokeId: stroke.id,
        };
      }
    },
    [pageDims.width, pageDims.height]
  );

  const paintCommittedShapeImmediately = useCallback(
    (shape: PdfShapeItem) => {
      const canvas = staticCanvasRef.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const targetW = Math.round(pageDims.width * dpr);
      const targetH = Math.round(pageDims.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) return;
      let ctx = staticCtxRef.current;
      if (!ctx || ctx.canvas !== canvas) {
        ctx = canvas.getContext('2d');
        staticCtxRef.current = ctx;
      }
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawShapeOnCtx(ctx, shape, pageDims.width, pageDims.height);
      if (lastStaticStateRef.current) {
        lastStaticStateRef.current = {
          ...lastStaticStateRef.current,
          shapeCount: lastStaticStateRef.current.shapeCount + 1,
          lastShapeId: shape.id,
        };
      }
    },
    [pageDims.width, pageDims.height]
  );

  useEffect(() => {
    if (!isNearViewport) return;
    redrawStaticInkLayer(false);
  }, [annotations, stylusPrefs.strokeMode, isNearViewport, redrawStaticInkLayer]);

  // Pre-size live ink canvas when near viewport so first pen touch never allocates GPU buffers mid-stroke
  useEffect(() => {
    if (!isNearViewport || activePointerIdRef.current !== null) return;
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(pageDims.width * dpr);
    const targetH = Math.round(pageDims.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
  }, [isNearViewport, pageDims.width, pageDims.height, stylusPrefs.lowLatency]);

  // LAYER 2 (Live Active): Sketchpad dirty-rect clearing + cached desynchronized 2D context
  // Clears only the active stroke/eraser bounding box (~2% of canvas pixels) instead of full 4K wipe.
  const redrawLiveInkLayer = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(pageDims.width * dpr);
    const targetH = Math.round(pageDims.height * dpr);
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
      0.018,
      pageDims.width,
      pageDims.height
    );

    if (!resized) {
      const clearArea = unionDirtyRects(lastLiveDirtyRectRef.current, nextDirty);
      if (clearArea && clearArea.w > 0 && clearArea.h > 0) {
        ctx.clearRect(clearArea.x, clearArea.y, clearArea.w, clearArea.h);
      } else if (!nextDirty && lastLiveDirtyRectRef.current) {
        ctx.clearRect(0, 0, pageDims.width, pageDims.height);
      }
    }
    lastLiveDirtyRectRef.current = nextDirty;

    if (activeStroke) {
      drawStrokeOnCtx(
        ctx,
        activeStroke,
        pageDims.width,
        pageDims.height,
        stylusPrefsRef.current.strokeMode,
        true
      );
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
          pageDims.width,
          pageDims.height
        );
      }
    }

    if (activeShape) {
      drawShapeOnCtx(ctx, activeShape, pageDims.width, pageDims.height);
    }

    if (eraserPt) {
      drawEraserCursorOnCtx(ctx, eraserPt, 0.018, pageDims.width, pageDims.height);
    }
  }, [pageDims.width, pageDims.height]);

  const scheduleLiveRedraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      redrawLiveInkLayer();
    });
  }, [redrawLiveInkLayer]);

  // Discard accidental 1-finger touch stroke when a 2-finger pinch begins in Tela Limpa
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
      const scaleFactor = pageDims.width / 800;
      presenterRef.current.updateInkTrailStartPoint(e, {
        color: stroke.color,
        diameter: Math.max(1.5, stroke.width * scaleFactor),
      });
    } catch {
      // Safe fallback when pointer leaves presentation area
    }
  };

  // Spatial AABB-culled swept-segment eraser (GoodNotes stroke eraser: fast swipes never miss thin lines)
  const eraseAtPoints = (pts: InkPoint[]) => {
    if (pts.length === 0) return;
    const sweepPts = lastEraserPtRef.current ? [lastEraserPtRef.current, ...pts] : pts;
    lastEraserPtRef.current = pts[pts.length - 1];
    eraserCursorPtRef.current = pts[pts.length - 1];

    const ann = annotationsRef.current;
    const hitRadius = 0.018;
    const hitSq = hitRadius * hitRadius;
    const noteHitRadius = 0.03;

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
      sweepPts.every((pt) => Math.hypot(pt.x - n.x, pt.y - n.y) > noteHitRadius)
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
      // Excalidraw/GoodNotes RDP lossless simplification shrinks 240Hz strokes ~60% on commit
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
      // Paint synchronously onto static canvas BEFORE clearing live canvas -> zero 1-frame blink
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
      const dist = Math.hypot(committed.x2 - committed.x1, committed.y2 - committed.y1);
      if (dist > 0.005) {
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

  // Recover gracefully if window loses focus or tablet sleeps mid-stroke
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
    if (e.pointerType === 'pen') {
      markGlobalPenActivity();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 5 && e.pointerType === 'mouse') return;

    if (e.pointerType === 'pen') {
      markGlobalPenActivity();
    }

    // Palm rejection (auto on pen proximity, or always in stylus-only mode)
    // Do NOT preventDefault or capture so parent scroll/pinch controller handles touch smoothly.
    if (shouldRejectTouch(e.pointerType)) {
      return;
    }

    // If a new physical pen touches down while an older pointer was stuck, flush cleanly
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      if (e.pointerType === 'pen') {
        commitAndResetActiveDrawing();
      } else {
        return;
      }
    }

    // ASUS Pen / MPP side or tail eraser button temporarily engages unified eraser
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
        {
          ...annotationsRef.current,
          texts: [...annotationsRef.current.texts, newText],
        },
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
        {
          ...annotationsRef.current,
          notes: [...annotationsRef.current.notes, newNote],
        },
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
      // Safe fallback if browser declines pointer capture
    }
    onDrawingStateChange?.(true, e.pointerType);

    if (tool === 'eraser' || penBarrelErase) {
      isErasingRef.current = true;
      erasedAnyRef.current = false;
      lastEraserPtRef.current = null;
      eraseAtPoints([pt]);
      // 0ms immediate halo feedback on pen touchdown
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
      // 0ms synchronous initial nib paint (GoodNotes/Sketchpad zero-frame pen-down latency)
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
    if (e.pointerType === 'pen') {
      markGlobalPenActivity();
    }
    if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) {
      return;
    }
    // Recover instantaneously if Windows Ink dropped pointerup (pen hovering with buttons === 0)
    if (e.buttons === 0 && (e.pointerType === 'pen' || e.pointerType === 'mouse')) {
      finishActiveDrawing(e);
      return;
    }

    // Use cached rect (zero forced layout thrash across 240Hz coalesced + predicted events)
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

      // GoodNotes "Draw & Hold to Snap": shapes for pen, straight leveled bar for highlighter
      if (autoShape) {
        const anchor = holdAnchorRef.current;
        const movedFromAnchor = anchor
          ? Math.hypot(latestPt.x - anchor.x, latestPt.y - anchor.y)
          : Infinity;
        if (!anchor || movedFromAnchor > 0.008) {
          holdAnchorRef.current = { x: latestPt.x, y: latestPt.y };
          if (holdTimerRef.current !== null) {
            window.clearTimeout(holdTimerRef.current);
          }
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
      if (snappedFromHoldRef.current && activeShapeRef.current.kind !== 'line') {
        return;
      }
      const pt = getPointWithRect(e, rect);
      activeShapeRef.current = {
        ...activeShapeRef.current,
        x2: pt.x,
        y2: pt.y,
      };
      scheduleLiveRedraw();
    }
  };

  const finishActiveDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    // CRITICAL: Ignore pointerup/cancel from palm or secondary fingers so active pen strokes never break!
    if (activePointerIdRef.current === null || e.pointerId !== activePointerIdRef.current) {
      return;
    }
    const pointerId = e.pointerId;
    // Append exact lift point on pointerup so smoothing never clips tiny accents, dots, or commas
    if (e.type === 'pointerup' && activeStrokeRef.current) {
      const rect = strokeRectRef.current ?? liveCanvasRef.current!.getBoundingClientRect();
      const endPt = getPointWithRect(e, rect);
      const pts = activeStrokeRef.current.points;
      const last = pts[pts.length - 1];
      if (last && (endPt.x - last.x) ** 2 + (endPt.y - last.y) ** 2 > 0.00000025) {
        pts.push(endPt);
      }
    }
    // Clear pointerId BEFORE releasing pointer capture to make re-entrant lostpointercapture a no-op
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

  // Release dragged text/note cleanly even if pointer lifts outside the page container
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

  // Dragging text boxes or sticky notes in Select mode
  const handleContainerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingItem || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const nx = Math.max(
      0.01,
      Math.min(0.95, (e.clientX - rect.left) / rect.width - draggingItem.offsetX)
    );
    const ny = Math.max(
      0.01,
      Math.min(0.95, (e.clientY - rect.top) / rect.height - draggingItem.offsetY)
    );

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

  const scaleFactor = pageDims.width / 800;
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

  return (
    <div
      id={`pdf-page-${pageIndex}`}
      ref={containerRef}
      onPointerMove={handleContainerPointerMove}
      onPointerUp={handleContainerPointerUp}
      className="relative shrink-0 bg-white shadow-sm border border-[var(--border)] select-none"
      style={{ width: pageDims.width, height: pageDims.height }}
    >
      {/* Underlying crisp PDF page (virtualized near viewport) */}
      <canvas
        ref={pdfCanvasRef}
        className="block w-full h-full pointer-events-none"
      />

      {/* Layer 1: Cached committed ink & shapes with GoodNotes multiply compositing so highlighters never wash out PDF text */}
      <canvas
        ref={staticCanvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none mix-blend-multiply"
      />

      {/* Layer 2: Low-latency active stylus canvas (desynchronized + Delegated Ink Trail) */}
      {/* touch-action: none guarantees Windows Ink / Chromium never cancels pen strokes mid-draw */}
      <canvas
        key={stylusPrefs.lowLatency ? 'ink-low' : 'ink-std'}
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

      {/* Free Text Boxes overlay */}
      {annotations.texts.map((tb) => {
        const isEditing = editingTextId === tb.id;
        return (
          <div
            key={tb.id}
            style={{
              left: `${tb.x * 100}%`,
              top: `${tb.y * 100}%`,
            }}
            onPointerDown={(e) => {
              if (tool !== 'select' || isEditing) return;
              e.stopPropagation();
              const rect = containerRef.current!.getBoundingClientRect();
              const px = (e.clientX - rect.left) / rect.width;
              const py = (e.clientY - rect.top) / rect.height;
              setDraggingItem({
                type: 'text',
                id: tb.id,
                offsetX: px - tb.x,
                offsetY: py - tb.y,
              });
            }}
            className={`absolute z-10 group ${
              tool === 'select' && !isEditing ? 'cursor-move' : ''
            } ${isDrawingTool ? 'pointer-events-none' : ''}`}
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
                  className="min-w-[140px] max-w-[360px] bg-transparent resize outline-none font-sans"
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
                className="px-1 py-0.5 rounded whitespace-pre-wrap max-w-[380px] border border-transparent hover:border-[var(--accent)]/50 transition-colors"
              >
                {tb.text || 'Texto'}
              </div>
            )}
          </div>
        );
      })}

      {/* Contextual Sticky Notes overlay */}
      {annotations.notes.map((note, idx) => {
        const isOpen = openNoteId === note.id;
        return (
          <div
            key={note.id}
            style={{
              left: `${note.x * 100}%`,
              top: `${note.y * 100}%`,
            }}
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
                const px = (e.clientX - rect.left) / rect.width;
                const py = (e.clientY - rect.top) / rect.height;
                setDraggingItem({
                  type: 'note',
                  id: note.id,
                  offsetX: px - note.x,
                  offsetY: py - note.y,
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
                className="absolute left-8 top-0 w-60 rounded-xl border border-[var(--border)] bg-[var(--surface)] shadow-lg p-3 space-y-2 z-30"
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
                  placeholder="Comentário contextual..."
                  className="w-full text-xs px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--ink-3)] resize-none focus:outline-none focus:border-[var(--accent)]"
                />
              </div>
            )}
          </div>
        );
      })}

      {/* Quiet page number footer outside canvas print area */}
      <div className="pointer-events-none absolute -bottom-6 right-0 font-mono-num text-[11px] text-[var(--ink-3)]">
        Página {pageIndex + 1}
      </div>
    </div>
  );
});

