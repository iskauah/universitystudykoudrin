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
  DelegatedInkTrailPresenter,
  drawPredictedTipOnCtx,
  drawShapeOnCtx,
  drawStrokeOnCtx,
  getCalibratedNormalizedPoint,
  isPenEraserEvent,
  requestDelegatedInkPresenter,
  smoothInkPoint,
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
  onChangeAnnotations: (next: PdfPageAnnotations, commitHistory?: boolean) => void;
  onVisible?: (pageIndex: number) => void;
  onDrawingStateChange?: (drawing: boolean) => void;
}

function pointToSegmentDistSq(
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
function recognizeHeldShape(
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

  // 1. Straight line check
  if (chord >= 0.045 && pathLen <= chord * 1.18) {
    let maxDistSq = 0;
    for (let i = 1; i < points.length - 1; i++) {
      const dSq = pointToSegmentDistSq(points[i].x, points[i].y, p0.x, p0.y, pN.x, pN.y);
      if (dSq > maxDistSq) maxDistSq = dSq;
    }
    const maxAllowed = Math.max(0.016, chord * 0.065);
    if (Math.sqrt(maxDistSq) <= maxAllowed) {
      return { kind: 'line', x1: p0.x, y1: p0.y, x2: pN.x, y2: pN.y };
    }
  }

  // 2. Closed loop check (ellipse vs rectangle)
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

// Shared pen-proximity timestamp across all pages so palm rejection stays locked seamlessly while scrolling
let globalLastPenActivityTs = 0;

export function PdfPageCanvas({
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
  onChangeAnnotations,
  onVisible,
  onDrawingStateChange,
}: PdfPageCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const presenterRef = useRef<DelegatedInkTrailPresenter | null>(null);

  const [isNearViewport, setIsNearViewport] = useState<boolean>(pageIndex < 3);
  const [pageDims, setPageDims] = useState<{ width: number; height: number }>({
    width: Math.round(760 * zoom),
    height: Math.round(1075 * zoom),
  });

  const activeStrokeRef = useRef<PdfStroke | null>(null);
  const predictedPointsRef = useRef<InkPoint[]>([]);
  const activeShapeRef = useRef<PdfShapeItem | null>(null);
  const snappedFromHoldRef = useRef(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const isErasingRef = useRef(false);
  const erasedAnyRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);

  const annotationsRef = useRef<PdfPageAnnotations>(annotations);
  annotationsRef.current = annotations;
  const stylusPrefsRef = useRef<StylusPreferences>(stylusPrefs);
  stylusPrefsRef.current = stylusPrefs;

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
    return () => {
      clearHoldTimer();
      if (rafIdRef.current !== null) {
        cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
  }, [clearHoldTimer]);

  // Delegated Ink Trail API (DirectComposition low-latency trail on Windows 11 Chromium)
  useEffect(() => {
    let active = true;
    presenterRef.current = null;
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

  // Virtualization observer: rasterize pages only when within 900px of viewport for RAM/GPU stability
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const nearObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setIsNearViewport(true);
          }
        }
      },
      { rootMargin: '900px 0px' }
    );
    nearObserver.observe(el);
    return () => nearObserver.disconnect();
  }, []);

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
        const targetCssWidth = Math.round(760 * zoom);
        const cssScale = targetCssWidth / baseViewport.width;
        const cssViewport = page.getViewport({ scale: cssScale });
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const renderViewport = page.getViewport({ scale: cssScale * dpr });

        const cssW = Math.round(cssViewport.width);
        const cssH = Math.round(cssViewport.height);
        setPageDims({ width: cssW, height: cssH });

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

  // LAYER 1 (Static Cache): Committed strokes & shapes — never redrawn during active pen movement!
  const redrawStaticInkLayer = useCallback(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(pageDims.width * dpr);
    const targetH = Math.round(pageDims.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, pageDims.width, pageDims.height);

    const ann = annotationsRef.current ?? emptyPageAnnotations();
    const mode = stylusPrefsRef.current.strokeMode;

    // Highlighters below pen ink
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
  }, [pageDims.width, pageDims.height]);

  useEffect(() => {
    redrawStaticInkLayer();
  }, [annotations, stylusPrefs.strokeMode, redrawStaticInkLayer]);

  // LAYER 2 (Live Active): O(1) active stroke + predicted tip + live snapped shape with desynchronized ctx
  const redrawLiveInkLayer = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const targetW = Math.round(pageDims.width * dpr);
    const targetH = Math.round(pageDims.height * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d', {
      desynchronized: stylusPrefsRef.current.lowLatency,
    });
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, pageDims.width, pageDims.height);

    const activeStroke = activeStrokeRef.current;
    if (activeStroke) {
      drawStrokeOnCtx(
        ctx,
        activeStroke,
        pageDims.width,
        pageDims.height,
        stylusPrefsRef.current.strokeMode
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

    if (activeShapeRef.current) {
      drawShapeOnCtx(ctx, activeShapeRef.current, pageDims.width, pageDims.height);
    }
  }, [pageDims.width, pageDims.height]);

  const scheduleLiveRedraw = useCallback(() => {
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      redrawLiveInkLayer();
    });
  }, [redrawLiveInkLayer]);

  const shouldRejectTouch = (pointerType: string): boolean => {
    if (pointerType !== 'touch') return false;
    const mode = stylusPrefsRef.current.palmRejection;
    if (mode === 'stylus-only') return true;
    if (mode === 'auto' && performance.now() - globalLastPenActivityTs < 15000) return true;
    return false;
  };

  const getPoint = (e: PointerEvent | React.PointerEvent): InkPoint => {
    const rect = liveCanvasRef.current!.getBoundingClientRect();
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

  const eraseAtPoint = (pt: InkPoint) => {
    const ann = annotationsRef.current;
    const hitRadius = 0.018;
    const hitSq = hitRadius * hitRadius;

    const remainingStrokes = ann.strokes.filter((s) => {
      if (s.points.length === 1) {
        const dx = pt.x - s.points[0].x;
        const dy = pt.y - s.points[0].y;
        return dx * dx + dy * dy > hitSq;
      }
      for (let i = 1; i < s.points.length; i++) {
        const a = s.points[i - 1];
        const b = s.points[i];
        if (pointToSegmentDistSq(pt.x, pt.y, a.x, a.y, b.x, b.y) <= hitSq) {
          return false;
        }
      }
      return true;
    });

    const remainingShapes = ann.shapes.filter((sh) => {
      if (sh.kind === 'line' || sh.kind === 'arrow') {
        return pointToSegmentDistSq(pt.x, pt.y, sh.x1, sh.y1, sh.x2, sh.y2) > hitSq;
      }
      const minX = Math.min(sh.x1, sh.x2) - hitRadius;
      const maxX = Math.max(sh.x1, sh.x2) + hitRadius;
      const minY = Math.min(sh.y1, sh.y2) - hitRadius;
      const maxY = Math.max(sh.y1, sh.y2) + hitRadius;
      const inside = pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY;
      return !inside;
    });

    const remainingTexts = ann.texts.filter((tb) => {
      const lines = (tb.text || 'Texto').split('\n');
      const maxChars = Math.max(...lines.map((l) => l.length), 4);
      const estW = Math.min(0.46, Math.max(0.075, (maxChars * tb.fontSize * 0.56) / 800));
      const estH = Math.max(0.032, (lines.length * tb.fontSize * 1.45) / 1100);
      const inside =
        pt.x >= tb.x - hitRadius &&
        pt.x <= tb.x + estW + hitRadius &&
        pt.y >= tb.y - hitRadius &&
        pt.y <= tb.y + estH + hitRadius;
      return !inside;
    });

    const noteHitRadius = 0.03;
    const remainingNotes = ann.notes.filter(
      (n) => Math.hypot(pt.x - n.x, pt.y - n.y) > noteHitRadius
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

  const handlePointerEnter = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') {
      globalLastPenActivityTs = performance.now();
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 5 && e.pointerType === 'mouse') return;

    if (e.pointerType === 'pen') {
      globalLastPenActivityTs = performance.now();
    }

    // Palm rejection (auto on pen proximity, or always in stylus-only mode)
    if (shouldRejectTouch(e.pointerType)) {
      return;
    }

    // ASUS Pen / MPP side or tail eraser button temporarily engages unified eraser
    const penBarrelErase = stylusPrefsRef.current.penEraserButton && isPenEraserEvent(e);

    if (tool === 'select' && !penBarrelErase) {
      setEditingTextId(null);
      setOpenNoteId(null);
      return;
    }

    e.preventDefault();
    const pt = getPoint(e);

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

    e.currentTarget.setPointerCapture(e.pointerId);
    onDrawingStateChange?.(true);

    if (tool === 'eraser' || penBarrelErase) {
      isErasingRef.current = true;
      erasedAnyRef.current = false;
      eraseAtPoint(pt);
      return;
    }

    if (tool === 'pen' || tool === 'highlighter') {
      clearHoldTimer();
      snappedFromHoldRef.current = false;
      predictedPointsRef.current = [];
      const stroke: PdfStroke = {
        id: createId('stk'),
        tool,
        color,
        width: tool === 'highlighter' ? Math.max(14, strokeWidth * 5) : strokeWidth,
        points: [pt],
      };
      activeStrokeRef.current = stroke;
      updateDelegatedTrail(e.nativeEvent, stroke);
      scheduleLiveRedraw();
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
      scheduleLiveRedraw();
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') {
      globalLastPenActivityTs = performance.now();
    }
    if (shouldRejectTouch(e.pointerType)) return;

    if (isErasingRef.current) {
      e.preventDefault();
      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      for (const ce of coalesced) {
        eraseAtPoint(getPoint(ce));
      }
      return;
    }

    if (activeStrokeRef.current) {
      e.preventDefault();
      const coalesced = e.nativeEvent.getCoalescedEvents?.() ?? [e.nativeEvent];
      const pts = activeStrokeRef.current.points;
      let latestPt = pts[pts.length - 1];
      const smoothing = stylusPrefsRef.current.smoothing;

      for (const ce of coalesced) {
        const rawPt = getPoint(ce);
        const last = pts[pts.length - 1];
        const filtered = smoothInkPoint(last, rawPt, smoothing);
        latestPt = filtered;
        const dx = filtered.x - last.x;
        const dy = filtered.y - last.y;
        if (dx * dx + dy * dy >= 0.0000012) {
          pts.push(filtered);
        }
      }

      if (
        stylusPrefsRef.current.prediction &&
        typeof e.nativeEvent.getPredictedEvents === 'function'
      ) {
        const predicted = e.nativeEvent.getPredictedEvents();
        predictedPointsRef.current = predicted.slice(0, 2).map((pe) => getPoint(pe));
      } else {
        predictedPointsRef.current = [];
      }

      updateDelegatedTrail(e.nativeEvent, activeStrokeRef.current);

      // Pencil-to-Shape ("Draw & Hold to Snap") when pen pauses briefly at stroke end
      if (autoShape && activeStrokeRef.current.tool === 'pen') {
        const anchor = holdAnchorRef.current;
        const movedFromAnchor = anchor
          ? Math.hypot(latestPt.x - anchor.x, latestPt.y - anchor.y)
          : Infinity;
        if (!anchor || movedFromAnchor > 0.008) {
          holdAnchorRef.current = { x: latestPt.x, y: latestPt.y };
          if (holdTimerRef.current !== null) {
            window.clearTimeout(holdTimerRef.current);
          }
          holdTimerRef.current = window.setTimeout(() => {
            holdTimerRef.current = null;
            const currentStroke = activeStrokeRef.current;
            if (!currentStroke || currentStroke.tool !== 'pen') return;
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
          }, 420);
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
      const pt = getPoint(e);
      activeShapeRef.current = {
        ...activeShapeRef.current,
        x2: pt.x,
        y2: pt.y,
      };
      scheduleLiveRedraw();
    }
  };

  const finishActiveDrawing = (e: React.PointerEvent<HTMLCanvasElement>) => {
    clearHoldTimer();
    snappedFromHoldRef.current = false;
    predictedPointsRef.current = [];

    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    onDrawingStateChange?.(false);

    if (isErasingRef.current) {
      isErasingRef.current = false;
      if (erasedAnyRef.current) {
        onChangeAnnotations(annotationsRef.current, true);
        erasedAnyRef.current = false;
      }
      return;
    }

    if (activeStrokeRef.current) {
      const committed = activeStrokeRef.current;
      activeStrokeRef.current = null;
      redrawLiveInkLayer();
      onChangeAnnotations(
        {
          ...annotationsRef.current,
          strokes: [...annotationsRef.current.strokes, committed],
        },
        true
      );
      return;
    }

    if (activeShapeRef.current) {
      const committed = activeShapeRef.current;
      activeShapeRef.current = null;
      redrawLiveInkLayer();
      const dist = Math.hypot(committed.x2 - committed.x1, committed.y2 - committed.y1);
      if (dist > 0.005) {
        onChangeAnnotations(
          {
            ...annotationsRef.current,
            shapes: [...annotationsRef.current.shapes, committed],
          },
          true
        );
      }
    }
  };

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
  const allowTouchScroll = stylusPrefs.palmRejection !== 'off';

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
      className="relative mx-auto bg-white shadow-sm border border-[var(--border)] select-none"
      style={{ width: pageDims.width, height: pageDims.height }}
    >
      {/* Underlying crisp PDF page (virtualized near viewport) */}
      <canvas
        ref={pdfCanvasRef}
        className="block w-full h-full pointer-events-none"
      />

      {/* Layer 1: Cached committed ink & shapes (zero redraw cost while writing) */}
      <canvas
        ref={staticCanvasRef}
        className="absolute inset-0 w-full h-full pointer-events-none"
      />

      {/* Layer 2: Low-latency active stylus canvas (desynchronized + Delegated Ink Trail) */}
      <canvas
        key={stylusPrefs.lowLatency ? 'ink-low' : 'ink-std'}
        ref={liveCanvasRef}
        onPointerEnter={handlePointerEnter}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishActiveDrawing}
        onPointerCancel={finishActiveDrawing}
        className={`absolute inset-0 w-full h-full ${cursorClass}`}
        style={{
          touchAction:
            isDrawingTool && !allowTouchScroll ? 'none' : 'pan-x pan-y pinch-zoom',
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
}
