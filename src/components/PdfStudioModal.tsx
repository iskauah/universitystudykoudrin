import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  ArrowDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Columns2,
  Download,
  Eraser,
  Expand,
  FilePlus2,
  Hand,
  Highlighter,
  History,
  Layers,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  MousePointer2,
  MoveUpRight,
  PanelLeft,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Scissors,
  Shrink,
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { createId } from '../store/helpers';
import {
  cloneAnnotationsMap,
  cloneSideSheetsMap,
  countPageAnnotations,
  emptyPageAnnotations,
  PdfAnnotationsMap,
  PdfDocumentRecord,
  PdfDocumentSummary,
  PdfPageAnnotations,
  PdfPageTemplate,
  PdfShapeKind,
  PdfSideSheet,
  PdfSideSheetsMap,
  PdfTool,
} from '../store/pdfTypes';
import { PalmRejectionMode, StylusPreferences } from '../store/types';
import {
  createPdfDocument,
  formatBytesPt,
  getPdfDocument,
  restorePdfVersion,
  savePdfAnnotationsQuietly,
  updatePdfDocumentInPlace,
} from '../store/pdfLibraryDb';
import {
  appendBlankPageToPdf,
  deletePdfPage,
  exportAnnotatedPdf,
  extractPdfPages,
  mergePdfDocuments,
  reorderPdfPages,
  rotatePdfPage,
  triggerPdfDownload,
} from '../store/pdfOperations';
import { isGlobalPenRecentlyActive, PdfPageCanvas } from './PdfPageCanvas';
import { SideSheetCanvas } from './SideSheetCanvas';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

interface PdfStudioModalProps {
  documentId: string;
  disciplineId: string;
  disciplineCode: string;
  siblingPdfs: PdfDocumentSummary[];
  stylusPrefs: StylusPreferences;
  onUpdateStylusPrefs: (patch: Partial<StylusPreferences>) => void;
  onClose: () => void;
  onLibraryChanged: () => void;
}

interface HistorySnapshot {
  annotations: PdfAnnotationsMap;
  sideSheets: PdfSideSheetsMap;
}

const PEN_COLORS = [
  { id: 'ink', hex: '#171717', label: 'Preto' },
  { id: 'blue', hex: '#1D4ED8', label: 'Azul' },
  { id: 'red', hex: '#DC2626', label: 'Vermelho' },
  { id: 'green', hex: '#15803D', label: 'Verde' },
  { id: 'amber', hex: '#D97706', label: 'Âmbar' },
];

const HIGHLIGHT_COLORS = [
  { id: 'yellow', hex: '#FACC15', label: 'Amarelo' },
  { id: 'green', hex: '#4ADE80', label: 'Verde' },
  { id: 'blue', hex: '#60A5FA', label: 'Azul' },
  { id: 'pink', hex: '#F472B6', label: 'Rosa' },
];

const PAGE_TEMPLATES: { id: PdfPageTemplate; label: string }[] = [
  { id: 'dotted', label: 'Pontilhado' },
  { id: 'grid', label: 'Quadriculado' },
  { id: 'lined', label: 'Pautado' },
  { id: 'exercise', label: 'Folha de exercício' },
  { id: 'blank', label: 'Branco' },
];

const MIN_ZOOM = 0.55;
const MAX_ZOOM = 2.5;

// Frozen module-level singletons preserve React.memo across untouched pages on every stroke
const EMPTY_PAGE_ANN: PdfPageAnnotations = Object.freeze({
  strokes: [],
  shapes: [],
  texts: [],
  notes: [],
});
const EMPTY_SIDE_SHEETS: PdfSideSheet[] = Object.freeze([]) as unknown as PdfSideSheet[];

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Number(z.toFixed(2))));
}

function formatVersionTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('pt-PT', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function remapSideSheetsAfterDelete(
  map: PdfSideSheetsMap,
  deletedIndex: number,
  oldPageCount: number
): PdfSideSheetsMap {
  const next: PdfSideSheetsMap = {};
  let newIdx = 0;
  for (let i = 0; i < oldPageCount; i++) {
    if (i === deletedIndex) continue;
    if (map[String(i)]) next[String(newIdx)] = map[String(i)];
    newIdx++;
  }
  return next;
}

function remapSideSheetsAfterReorder(
  map: PdfSideSheetsMap,
  newOrder: number[]
): PdfSideSheetsMap {
  const next: PdfSideSheetsMap = {};
  newOrder.forEach((oldIdx, newIdx) => {
    if (map[String(oldIdx)]) {
      next[String(newIdx)] = map[String(oldIdx)];
    }
  });
  return next;
}

interface ThumbnailProps {
  pdfDoc: PDFDocumentProxy;
  pageIndex: number;
  isCurrent: boolean;
  isSelected: boolean;
  totalPages: number;
  onSelectCurrent: () => void;
  onToggleSelected: () => void;
  onRotate: (delta: 90 | -90) => void;
  onDelete: () => void;
  onMove: (delta: -1 | 1) => void;
  onDragStart: () => void;
  onDropOnMe: () => void;
}

const PdfThumbnailItem = React.memo(function PdfThumbnailItem({
  pdfDoc,
  pageIndex,
  isCurrent,
  isSelected,
  totalPages,
  onSelectCurrent,
  onToggleSelected,
  onRotate,
  onDelete,
  onMove,
  onDragStart,
  onDropOnMe,
}: ThumbnailProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;

    async function drawThumb() {
      try {
        const page = await pdfDoc.getPage(pageIndex + 1);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const scale = 128 / base.width;
        const vp = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        renderTask = page.render({ canvas, canvasContext: ctx, viewport: vp });
        await renderTask.promise;
      } catch {
        // Ignore cancelled thumbnail renders
      }
    }

    drawThumb();
    return () => {
      cancelled = true;
      try {
        renderTask?.cancel();
      } catch {
        // Safe cleanup
      }
    };
  }, [pdfDoc, pageIndex]);

  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        onDropOnMe();
      }}
      className={`rounded-lg border p-2 space-y-2 transition-colors ${
        isCurrent
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50'
          : 'border-[var(--border)] bg-[var(--surface)] hover:border-[var(--border-strong)]'
      }`}
    >
      <div className="flex items-center justify-between gap-1 text-[11px]">
        <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--ink-2)]">
          <input
            type="checkbox"
            checked={isSelected}
            onChange={onToggleSelected}
            aria-label={`Selecionar página ${pageIndex + 1}`}
            className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
          />
          <span className="font-mono-num font-medium">Pág. {pageIndex + 1}</span>
        </label>
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={pageIndex === 0}
            onClick={() => onMove(-1)}
            title="Mover página para cima"
            className="p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] disabled:opacity-30"
          >
            <ArrowUp className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={pageIndex >= totalPages - 1}
            onClick={() => onMove(1)}
            title="Mover página para baixo"
            className="p-0.5 text-[var(--ink-3)] hover:text-[var(--ink)] disabled:opacity-30"
          >
            <ArrowDown className="w-3 h-3" />
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={onSelectCurrent}
        className="block w-full bg-white rounded border border-[var(--border)] overflow-hidden"
      >
        <canvas ref={canvasRef} className="w-full h-auto block" />
      </button>

      <div className="flex items-center justify-between gap-1 pt-0.5">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRotate(-90)}
            title="Rodar 90° à esquerda"
            className="p-1 rounded text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onRotate(90)}
            title="Rodar 90° à direita"
            className="p-1 rounded text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
        </div>
        <button
          type="button"
          disabled={totalPages <= 1}
          onClick={onDelete}
          title="Eliminar página"
          className="p-1 rounded text-[var(--ink-3)] hover:text-[var(--err)] hover:bg-[var(--surface-subtle)] disabled:opacity-30"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
});

export function PdfStudioModal({
  documentId,
  disciplineId,
  disciplineCode,
  siblingPdfs,
  stylusPrefs,
  onUpdateStylusPrefs,
  onClose,
  onLibraryChanged,
}: PdfStudioModalProps) {
  const [record, setRecord] = useState<PdfDocumentRecord | null>(null);
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [structureVersion, setStructureVersion] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editing tool state (defaults to Pen for immediate digital stylus readiness)
  const [tool, setTool] = useState<PdfTool>('pen');
  const [shapeKind, setShapeKind] = useState<PdfShapeKind>('rect');
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [highlightColor, setHighlightColor] = useState<string>(HIGHLIGHT_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(2.4);
  const [fontSize, setFontSize] = useState<number>(16);
  const [autoShape, setAutoShape] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);
  const [pinchAbortSignal, setPinchAbortSignal] = useState<number>(0);

  // Panels, clean-screen, full-screen & side-by-side sheet
  const [focusCanvas, setFocusCanvas] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [fullscreenToolbarVisible, setFullscreenToolbarVisible] = useState<boolean>(true);
  const [showSideSheet, setShowSideSheet] = useState<boolean>(false);
  const [sideSheetPosition, setSideSheetPosition] = useState<'right' | 'left'>('right');
  const [showThumbnails, setShowThumbnails] = useState<boolean>(true);
  const [showVersions, setShowVersions] = useState<boolean>(false);
  const [showMergePicker, setShowMergePicker] = useState<boolean>(false);
  const [showAddPageMenu, setShowAddPageMenu] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [pageDimsMap, setPageDimsMap] = useState<
    Record<number, { width: number; height: number }>
  >({});

  // Annotations, Side Sheets & Combined Undo/Redo stacks
  const [annotations, setAnnotations] = useState<PdfAnnotationsMap>({});
  const [sideSheets, setSideSheets] = useState<PdfSideSheetsMap>({});
  const annotationsStateRef = useRef<PdfAnnotationsMap>({});
  annotationsStateRef.current = annotations;
  const sideSheetsStateRef = useRef<PdfSideSheetsMap>({});
  sideSheetsStateRef.current = sideSheets;

  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Document name & Save status
  const [docName, setDocName] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyOp, setBusyOp] = useState(false);

  // Stable refs for zero-stutter auto-save & touch/pinch gestures
  const studioRootRef = useRef<HTMLDivElement | null>(null);
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);
  const canvasInnerRef = useRef<HTMLDivElement | null>(null);
  const headerZoomLabelRef = useRef<HTMLButtonElement | null>(null);
  const fsZoomLabelRef = useRef<HTMLSpanElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const isDrawingRef = useRef<boolean>(false);
  const isPenDrawingRef = useRef<boolean>(false);
  const dirtySinceOpenRef = useRef<boolean>(false);
  const pendingSaveRef = useRef<{
    annotations: PdfAnnotationsMap;
    sideSheets: PdfSideSheetsMap;
  } | null>(null);
  const mergeFileInputRef = useRef<HTMLInputElement | null>(null);
  const loadingTaskRef = useRef<ReturnType<typeof pdfjsLib.getDocument> | null>(null);
  const onLibraryChangedRef = useRef(onLibraryChanged);
  onLibraryChangedRef.current = onLibraryChanged;

  const focusCanvasRef = useRef(focusCanvas);
  focusCanvasRef.current = focusCanvas;
  const isFullscreenRef = useRef(isFullscreen);
  isFullscreenRef.current = isFullscreen;
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const toolRef = useRef(tool);
  toolRef.current = tool;
  const stylusPrefsRef = useRef(stylusPrefs);
  stylusPrefsRef.current = stylusPrefs;

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => setStatusMessage(null), 2600);
  }, []);

  // Load PDF binary into pdfjs-dist safely via cloned Uint8Array
  const loadPdfProxy = useCallback(async (bytes: ArrayBuffer) => {
    const prevTask = loadingTaskRef.current;
    const cloned = new Uint8Array(bytes.slice(0));
    const task = pdfjsLib.getDocument({ data: cloned });
    loadingTaskRef.current = task;
    const loaded = await task.promise;
    setPdfDoc(loaded);
    if (prevTask && prevTask !== task) {
      prevTask.destroy().catch(() => undefined);
    }
  }, []);

  // Initial load from IndexedDB
  useEffect(() => {
    let active = true;
    async function init() {
      setLoading(true);
      setError(null);
      try {
        const doc = await getPdfDocument(documentId);
        if (!active) return;
        if (!doc) {
          setError('Documento PDF não encontrado.');
          setLoading(false);
          return;
        }
        setRecord(doc);
        setDocName(doc.name);
        const loadedAnn = cloneAnnotationsMap(doc.annotations);
        const loadedSide = cloneSideSheetsMap(doc.sideSheets);
        setAnnotations(loadedAnn);
        setSideSheets(loadedSide);

        // If the document already has written side sheets, surface them automatically
        const hasWrittenSideSheets = Object.values(loadedSide).some((list) =>
          list.some((s) => countPageAnnotations(s.annotations) > 0)
        );
        if (hasWrittenSideSheets) {
          setShowSideSheet(true);
        }

        await loadPdfProxy(doc.pdfBytes);
      } catch {
        if (active) setError('Não foi possível abrir o ficheiro PDF.');
      } finally {
        if (active) setLoading(false);
      }
    }
    init();
    return () => {
      active = false;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [documentId, loadPdfProxy]);

  // Destroy pdfjs loading task on unmount
  useEffect(() => {
    return () => {
      loadingTaskRef.current?.destroy().catch(() => undefined);
      loadingTaskRef.current = null;
    };
  }, []);

  // Sync browser Fullscreen API exit (e.g. Escape key) with React state
  useEffect(() => {
    const onFsChange = () => {
      const activeEl = document.fullscreenElement;
      if (!activeEl && isFullscreenRef.current) {
        setIsFullscreen(false);
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const enterFullscreen = useCallback(async () => {
    setIsFullscreen(true);
    setFocusCanvas(true);
    setFullscreenToolbarVisible(true);
    try {
      if (studioRootRef.current && !document.fullscreenElement) {
        await studioRootRef.current.requestFullscreen();
      }
    } catch {
      // Fallback gracefully inside sandboxed iframes: full-bleed viewport overlay still fills 100%
    }
  }, []);

  const exitFullscreen = useCallback(async () => {
    setIsFullscreen(false);
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Safe fallback
    }
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreenRef.current) {
      void exitFullscreen();
    } else {
      void enterFullscreen();
    }
  }, [enterFullscreen, exitFullscreen]);

  // Serialized quiet persistence: guarantees in-order IDB writes and zero lost strokes
  const flushQuietSaveNow = useCallback((): Promise<void> => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const payload = pendingSaveRef.current;
    if (!payload) return saveQueueRef.current;
    pendingSaveRef.current = null;

    const nextWrite = saveQueueRef.current
      .catch(() => undefined)
      .then(async () => {
        try {
          await savePdfAnnotationsQuietly(
            documentId,
            payload.annotations,
            payload.sideSheets
          );
          if (!pendingSaveRef.current) {
            setSaveStatus('saved');
          }
        } catch {
          // Preserve unsaved payload so a retry or close flush persists it
          if (!pendingSaveRef.current) {
            pendingSaveRef.current = payload;
          }
        }
      });
    saveQueueRef.current = nextWrite;
    return nextWrite;
  }, [documentId]);

  // Ultra-lightweight, zero-stutter debounced auto-save:
  // - Never fires while pen/finger is actively touching the screen
  // - Uses serialized single IDB transactions without cloning multi-MB pdfBytes
  // - Never triggers setRecord() or thumbnail remounts or background library reloads mid-writing
  const scheduleAnnotationAutoSave = useCallback(
    (nextAnn: PdfAnnotationsMap, nextSide: PdfSideSheetsMap) => {
      pendingSaveRef.current = { annotations: nextAnn, sideSheets: nextSide };
      dirtySinceOpenRef.current = true;
      setSaveStatus('saving');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (isDrawingRef.current) return;

      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        if (isDrawingRef.current) return;
        void flushQuietSaveNow();
      }, 1200);
    },
    [flushQuietSaveNow]
  );

  // Immediately persist pending strokes if user switches tab, closes lid, or reloads PWA
  useEffect(() => {
    const flushOnHide = () => {
      if (document.visibilityState === 'hidden' && pendingSaveRef.current) {
        void flushQuietSaveNow();
      }
    };
    const flushOnPageHide = () => {
      if (pendingSaveRef.current) {
        void flushQuietSaveNow();
      }
    };
    document.addEventListener('visibilitychange', flushOnHide);
    window.addEventListener('pagehide', flushOnPageHide);
    return () => {
      document.removeEventListener('visibilitychange', flushOnHide);
      window.removeEventListener('pagehide', flushOnPageHide);
    };
  }, [flushQuietSaveNow]);

  const handleDrawingStateChange = useCallback(
    (drawing: boolean, pointerType?: string) => {
      isDrawingRef.current = drawing;
      if (drawing) {
        if (pointerType === 'pen' || pointerType === 'mouse') {
          isPenDrawingRef.current = true;
        }
        // Pause any pending auto-save timer while the stylus is actively moving
        if (saveTimerRef.current) {
          window.clearTimeout(saveTimerRef.current);
          saveTimerRef.current = null;
        }
        return;
      }
      isPenDrawingRef.current = false;
      if (pendingSaveRef.current) {
        scheduleAnnotationAutoSave(
          pendingSaveRef.current.annotations,
          pendingSaveRef.current.sideSheets
        );
      }
    },
    [scheduleAnnotationAutoSave]
  );

  // Excalidraw / GoodNotes O(1) Structural-Sharing Undo Stack:
  // All annotation/side-sheet updates are immutable, so snapshotting stores object refs directly
  // with 0ms latency (zero JSON.parse/stringify main-thread stalls on pen-up) and 80-step depth.
  const pushUndoSnapshot = useCallback(() => {
    undoStackRef.current = [
      ...undoStackRef.current.slice(-79),
      {
        annotations: annotationsStateRef.current,
        sideSheets: sideSheetsStateRef.current,
      },
    ];
    redoStackRef.current = [];
    setCanUndo(true);
    setCanRedo(false);
  }, []);

  const handlePageAnnotationsChange = useCallback(
    (pageIndex: number, nextPageAnn: PdfPageAnnotations, commitHistory: boolean = true) => {
      if (commitHistory) {
        pushUndoSnapshot();
      }
      const nextMap: PdfAnnotationsMap = {
        ...annotationsStateRef.current,
        [String(pageIndex)]: nextPageAnn,
      };
      annotationsStateRef.current = nextMap;
      setAnnotations(nextMap);
      if (commitHistory) {
        scheduleAnnotationAutoSave(nextMap, sideSheetsStateRef.current);
      }
    },
    [pushUndoSnapshot, scheduleAnnotationAutoSave]
  );

  const handleSideSheetAnnotationsChange = useCallback(
    (
      pageIndex: number,
      sheetIndex: number,
      nextPageAnn: PdfPageAnnotations,
      commitHistory: boolean = true
    ) => {
      if (commitHistory) {
        pushUndoSnapshot();
      }
      const key = String(pageIndex);
      const existingList = sideSheetsStateRef.current[key] ?? [
        {
          id: createId('side'),
          template: 'dotted' as PdfPageTemplate,
          annotations: emptyPageAnnotations(),
        },
      ];
      const nextList = existingList.map((sheet, idx) =>
        idx === sheetIndex ? { ...sheet, annotations: nextPageAnn } : sheet
      );
      const nextSide: PdfSideSheetsMap = {
        ...sideSheetsStateRef.current,
        [key]: nextList,
      };
      sideSheetsStateRef.current = nextSide;
      setSideSheets(nextSide);
      if (commitHistory) {
        scheduleAnnotationAutoSave(annotationsStateRef.current, nextSide);
      }
    },
    [pushUndoSnapshot, scheduleAnnotationAutoSave]
  );

  const handleSideSheetTemplateChange = useCallback(
    (pageIndex: number, sheetIndex: number, template: PdfPageTemplate) => {
      const key = String(pageIndex);
      const existingList = sideSheetsStateRef.current[key] ?? [
        {
          id: createId('side'),
          template,
          annotations: emptyPageAnnotations(),
        },
      ];
      const nextList = existingList.map((sheet, idx) =>
        idx === sheetIndex ? { ...sheet, template } : sheet
      );
      const nextSide: PdfSideSheetsMap = {
        ...sideSheetsStateRef.current,
        [key]: nextList,
      };
      sideSheetsStateRef.current = nextSide;
      setSideSheets(nextSide);
      scheduleAnnotationAutoSave(annotationsStateRef.current, nextSide);
    },
    [scheduleAnnotationAutoSave]
  );

  const handleAddSideSheet = useCallback(
    (pageIndex: number, template: PdfPageTemplate) => {
      pushUndoSnapshot();
      const key = String(pageIndex);
      const existingList: PdfSideSheet[] = sideSheetsStateRef.current[key] ?? [
        {
          id: createId('side'),
          template,
          annotations: emptyPageAnnotations(),
        },
      ];
      const nextList: PdfSideSheet[] = [
        ...existingList,
        {
          id: createId('side'),
          template,
          annotations: emptyPageAnnotations(),
        },
      ];
      const nextSide: PdfSideSheetsMap = {
        ...sideSheetsStateRef.current,
        [key]: nextList,
      };
      sideSheetsStateRef.current = nextSide;
      setSideSheets(nextSide);
      scheduleAnnotationAutoSave(annotationsStateRef.current, nextSide);
      flashStatus(`Folha lateral #${nextList.length} adicionada à página ${pageIndex + 1}.`);
    },
    [pushUndoSnapshot, scheduleAnnotationAutoSave, flashStatus]
  );

  const handleRemoveOrClearSideSheet = useCallback(
    (pageIndex: number, sheetIndex: number) => {
      pushUndoSnapshot();
      const key = String(pageIndex);
      const existingList = sideSheetsStateRef.current[key] ?? [];
      let nextList: PdfSideSheet[];
      if (existingList.length > 1) {
        nextList = existingList.filter((_, idx) => idx !== sheetIndex);
      } else {
        const tpl = existingList[0]?.template ?? 'dotted';
        nextList = [
          {
            id: existingList[0]?.id ?? createId('side'),
            template: tpl,
            annotations: emptyPageAnnotations(),
          },
        ];
      }
      const nextSide: PdfSideSheetsMap = {
        ...sideSheetsStateRef.current,
        [key]: nextList,
      };
      sideSheetsStateRef.current = nextSide;
      setSideSheets(nextSide);
      scheduleAnnotationAutoSave(annotationsStateRef.current, nextSide);
    },
    [pushUndoSnapshot, scheduleAnnotationAutoSave]
  );

  const handlePageDimsChange = useCallback(
    (pageIndex: number, dims: { width: number; height: number }) => {
      setPageDimsMap((prev) => {
        const cur = prev[pageIndex];
        if (cur && cur.width === dims.width && cur.height === dims.height) return prev;
        return { ...prev, [pageIndex]: dims };
      });
    },
    []
  );

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const previous = undoStackRef.current.pop()!;
    redoStackRef.current.push({
      annotations: annotationsStateRef.current,
      sideSheets: sideSheetsStateRef.current,
    });
    annotationsStateRef.current = previous.annotations;
    sideSheetsStateRef.current = previous.sideSheets;
    setAnnotations(previous.annotations);
    setSideSheets(previous.sideSheets);
    setCanUndo(undoStackRef.current.length > 0);
    setCanRedo(true);
    scheduleAnnotationAutoSave(previous.annotations, previous.sideSheets);
  }, [scheduleAnnotationAutoSave]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const next = redoStackRef.current.pop()!;
    undoStackRef.current.push({
      annotations: annotationsStateRef.current,
      sideSheets: sideSheetsStateRef.current,
    });
    annotationsStateRef.current = next.annotations;
    sideSheetsStateRef.current = next.sideSheets;
    setAnnotations(next.annotations);
    setSideSheets(next.sideSheets);
    setCanUndo(true);
    setCanRedo(redoStackRef.current.length > 0);
    scheduleAnnotationAutoSave(next.annotations, next.sideSheets);
  }, [scheduleAnnotationAutoSave]);

  // Two-finger Pinch-to-Zoom + Pan (ONLY in Modo Tela Limpa / focusCanvas)
  // + smooth 1-finger touch scroll when canvas rejects touch (Só Caneta / Palma Auto)
  useEffect(() => {
    const scrollEl = canvasScrollRef.current;
    if (!scrollEl) return;

    const activeTouches = new Map<number, { x: number; y: number }>();
    // GoodNotes-style kinetic momentum scroll state for 1-finger touch panning in Só Caneta mode
    let panVelX = 0;
    let panVelY = 0;
    let lastPanTs = 0;
    let didPanDrag = false;
    let inertiaRafId: number | null = null;

    const stopInertia = () => {
      if (inertiaRafId !== null) {
        cancelAnimationFrame(inertiaRafId);
        inertiaRafId = null;
      }
      panVelX = 0;
      panVelY = 0;
    };

    const startInertia = () => {
      if (Math.hypot(panVelX, panVelY) < 0.08) {
        panVelX = 0;
        panVelY = 0;
        return;
      }
      let prevTime = performance.now();
      const step = (now: number) => {
        if (isPenDrawingRef.current || activeTouches.size > 0) {
          stopInertia();
          return;
        }
        const dt = Math.min(32, Math.max(4, now - prevTime));
        prevTime = now;
        scrollEl.scrollLeft -= panVelX * dt;
        scrollEl.scrollTop -= panVelY * dt;
        // Exponential frame-rate-independent deceleration (natural iPadOS/GoodNotes friction)
        const friction = Math.pow(0.925, dt / 16.67);
        panVelX *= friction;
        panVelY *= friction;
        if (Math.hypot(panVelX, panVelY) < 0.04) {
          stopInertia();
          return;
        }
        inertiaRafId = requestAnimationFrame(step);
      };
      inertiaRafId = requestAnimationFrame(step);
    };

    let pinchState: {
      startDist: number;
      startZoom: number;
      liveZoom: number;
      originX: number;
      originY: number;
      startMidX: number;
      startMidY: number;
      currMidX: number;
      currMidY: number;
    } | null = null;

    const updateZoomLabelsDirect = (z: number) => {
      const text = `${Math.round(z * 100)}%`;
      if (headerZoomLabelRef.current) headerZoomLabelRef.current.textContent = text;
      if (fsZoomLabelRef.current) fsZoomLabelRef.current.textContent = text;
    };

    const resetPinchVisuals = () => {
      if (canvasInnerRef.current) {
        canvasInnerRef.current.style.transform = '';
        canvasInnerRef.current.style.transformOrigin = '';
        canvasInnerRef.current.style.willChange = '';
      }
      pinchState = null;
      updateZoomLabelsDirect(zoomRef.current);
    };

    const getTwoTouches = () => {
      const vals = Array.from(activeTouches.values());
      return vals.length === 2 ? ([vals[0], vals[1]] as const) : null;
    };

    const isTouchRejectedForDrawing = () => {
      const isDrawingTool =
        toolRef.current === 'pen' ||
        toolRef.current === 'highlighter' ||
        toolRef.current === 'shape' ||
        toolRef.current === 'eraser';
      if (!isDrawingTool) return false;
      const mode = stylusPrefsRef.current.palmRejection;
      if (mode === 'stylus-only') return true;
      if (mode === 'auto' && isGlobalPenRecentlyActive(15000)) return true;
      return false;
    };

    const onPointerDown = (e: PointerEvent) => {
      // Stop any ongoing kinetic momentum scroll immediately when pen or finger touches down
      stopInertia();
      if (e.pointerType !== 'touch') return;
      // Never process finger gestures while the physical stylus is actively drawing
      if (isPenDrawingRef.current) return;

      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      didPanDrag = false;
      lastPanTs = performance.now();

      // Start two-finger pinch-to-zoom ONLY in Modo Tela Limpa (focusCanvas === true)
      if (activeTouches.size === 2 && focusCanvasRef.current) {
        // Abort any accidental 1-finger touch stroke started in Caneta+toque mode
        setPinchAbortSignal((n) => n + 1);
        const pair = getTwoTouches();
        if (!pair) return;
        const [a, b] = pair;
        const dist = Math.max(12, Math.hypot(b.x - a.x, b.y - a.y));
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        const rect = scrollEl.getBoundingClientRect();
        const originX = scrollEl.scrollLeft + (midX - rect.left);
        const originY = scrollEl.scrollTop + (midY - rect.top);
        pinchState = {
          startDist: dist,
          startZoom: zoomRef.current,
          liveZoom: zoomRef.current,
          originX,
          originY,
          startMidX: midX,
          startMidY: midY,
          currMidX: midX,
          currMidY: midY,
        };
        if (canvasInnerRef.current) {
          canvasInnerRef.current.style.willChange = 'transform';
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      if (!activeTouches.has(e.pointerId)) return;

      // Cancel any ongoing touch pan/pinch immediately if the physical stylus begins drawing
      if (isPenDrawingRef.current) {
        activeTouches.clear();
        stopInertia();
        if (pinchState) resetPinchVisuals();
        return;
      }

      const prev = activeTouches.get(e.pointerId)!;
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      activeTouches.set(e.pointerId, { x: e.clientX, y: e.clientY });

      // Case A: Active 2-finger pinch + pan in Modo Tela Limpa (0 React re-renders during gesture)
      if (pinchState && activeTouches.size === 2 && focusCanvasRef.current) {
        e.preventDefault();
        const pair = getTwoTouches();
        if (!pair) return;
        const [a, b] = pair;
        const dist = Math.max(12, Math.hypot(b.x - a.x, b.y - a.y));
        const midX = (a.x + b.x) / 2;
        const midY = (a.y + b.y) / 2;
        pinchState.currMidX = midX;
        pinchState.currMidY = midY;

        const rawTarget = pinchState.startZoom * (dist / pinchState.startDist);
        const clampedTarget = clampZoom(rawTarget);
        pinchState.liveZoom = clampedTarget;
        const scaleRatio = clampedTarget / pinchState.startZoom;
        const panDx = midX - pinchState.startMidX;
        const panDy = midY - pinchState.startMidY;

        if (canvasInnerRef.current) {
          canvasInnerRef.current.style.transformOrigin = `${pinchState.originX}px ${pinchState.originY}px`;
          canvasInnerRef.current.style.transform = `translate3d(${panDx}px, ${panDy}px, 0) scale(${scaleRatio})`;
        }
        updateZoomLabelsDirect(clampedTarget);
        return;
      }

      // Case B: Smooth 1-finger touch scroll with velocity tracking for kinetic momentum
      if (activeTouches.size === 1 && !pinchState && isTouchRejectedForDrawing()) {
        scrollEl.scrollLeft -= dx;
        scrollEl.scrollTop -= dy;
        const nowTs = performance.now();
        const dt = Math.max(4, Math.min(64, nowTs - lastPanTs));
        lastPanTs = nowTs;
        panVelX = panVelX * 0.45 + (dx / dt) * 0.55;
        panVelY = panVelY * 0.45 + (dy / dt) * 0.55;
        didPanDrag = true;
      }
    };

    const finishTouch = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      if (!activeTouches.has(e.pointerId)) return;
      activeTouches.delete(e.pointerId);

      if (pinchState && activeTouches.size < 2) {
        didPanDrag = false;
        stopInertia();
        const committedZoom = pinchState.liveZoom;
        const ratio = committedZoom / pinchState.startZoom;
        const rect = scrollEl.getBoundingClientRect();
        const targetScrollLeft =
          pinchState.originX * ratio - (pinchState.currMidX - rect.left);
        const targetScrollTop =
          pinchState.originY * ratio - (pinchState.currMidY - rect.top);

        if (canvasInnerRef.current) {
          canvasInnerRef.current.style.transform = '';
          canvasInnerRef.current.style.transformOrigin = '';
          canvasInnerRef.current.style.willChange = '';
        }
        pinchState = null;

        if (Math.abs(committedZoom - zoomRef.current) >= 0.01) {
          setZoom(committedZoom);
          requestAnimationFrame(() => {
            scrollEl.scrollLeft = Math.max(0, targetScrollLeft);
            scrollEl.scrollTop = Math.max(0, targetScrollTop);
          });
        } else {
          // Even if zoom didn't change, apply any 2-finger pan offset smoothly
          scrollEl.scrollLeft = Math.max(0, targetScrollLeft);
          scrollEl.scrollTop = Math.max(0, targetScrollTop);
          updateZoomLabelsDirect(zoomRef.current);
        }
        return;
      }

      // Launch smooth kinetic momentum glide when single finger lifts after scrolling
      if (activeTouches.size === 0 && didPanDrag && !isPenDrawingRef.current) {
        didPanDrag = false;
        if (performance.now() - lastPanTs < 90) {
          startInertia();
        } else {
          stopInertia();
        }
      }
    };

    // Excalidraw-style smooth Ctrl + Wheel / Trackpad pinch zoom anchored around cursor
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      stopInertia();
      const prevZoom = zoomRef.current;
      const factor = Math.exp(-e.deltaY * 0.0022);
      const nextZoom = clampZoom(prevZoom * factor);
      if (Math.abs(nextZoom - prevZoom) < 0.01) return;

      const rect = scrollEl.getBoundingClientRect();
      const pointerX = e.clientX - rect.left;
      const pointerY = e.clientY - rect.top;
      const contentX = scrollEl.scrollLeft + pointerX;
      const contentY = scrollEl.scrollTop + pointerY;
      const ratio = nextZoom / prevZoom;

      setZoom(nextZoom);
      requestAnimationFrame(() => {
        scrollEl.scrollLeft = Math.max(0, contentX * ratio - pointerX);
        scrollEl.scrollTop = Math.max(0, contentY * ratio - pointerY);
      });
    };

    const handleWindowBlur = () => {
      activeTouches.clear();
      stopInertia();
      if (pinchState) resetPinchVisuals();
    };

    // Prevent browser native page-level zoom hijack during 2-finger pinch inside Tela Limpa
    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length >= 2 && focusCanvasRef.current) {
        e.preventDefault();
      }
    };

    // Capture pointerdown on scrollEl, and listen on window for pointerup/cancel so fingers
    // lifted outside scrollEl NEVER leak stale entries into activeTouches.
    scrollEl.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
    scrollEl.addEventListener('pointermove', onPointerMove, { passive: false });
    scrollEl.addEventListener('touchmove', onTouchMove, { passive: false });
    scrollEl.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointerup', finishTouch, { passive: true });
    window.addEventListener('pointercancel', finishTouch, { passive: true });
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      stopInertia();
      scrollEl.removeEventListener('pointerdown', onPointerDown, { capture: true });
      scrollEl.removeEventListener('pointermove', onPointerMove);
      scrollEl.removeEventListener('touchmove', onTouchMove);
      scrollEl.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointerup', finishTouch);
      window.removeEventListener('pointercancel', finishTouch);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [loading]);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y, Escape exits fullscreen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y' && !inInput) {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'Escape' && isFullscreenRef.current && !inInput) {
        e.preventDefault();
        void exitFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo, exitFullscreen]);

  // Helper to commit structural PDF mutation in-place with version snapshot
  const commitStructuralUpdate = useCallback(
    async (
      nextBytes: ArrayBuffer,
      nextAnn: PdfAnnotationsMap,
      nextSide: PdfSideSheetsMap,
      nextPageCount: number,
      snapshotLabel: string
    ) => {
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      pendingSaveRef.current = null;
      setBusyOp(true);
      setSaveStatus('saving');
      try {
        const updated = await updatePdfDocumentInPlace(documentId, {
          pdfBytes: nextBytes,
          annotations: nextAnn,
          sideSheets: nextSide,
          pageCount: nextPageCount,
          snapshotLabel,
        });
        if (updated) {
          setRecord(updated);
          const clonedAnn = cloneAnnotationsMap(updated.annotations);
          const clonedSide = cloneSideSheetsMap(updated.sideSheets);
          annotationsStateRef.current = clonedAnn;
          sideSheetsStateRef.current = clonedSide;
          setAnnotations(clonedAnn);
          setSideSheets(clonedSide);
          setStructureVersion((v) => v + 1);
          undoStackRef.current = [];
          redoStackRef.current = [];
          setCanUndo(false);
          setCanRedo(false);
          setSelectedPages([]);
          await loadPdfProxy(updated.pdfBytes);
          onLibraryChangedRef.current();
          flashStatus(snapshotLabel);
        }
      } finally {
        setBusyOp(false);
        setSaveStatus('saved');
      }
    },
    [documentId, loadPdfProxy, flashStatus]
  );

  // Phase 2: Page operations
  const handleRotatePage = async (pageIndex: number, delta: 90 | -90) => {
    if (!record || busyOp) return;
    const res = await rotatePdfPage(record.pdfBytes, annotationsStateRef.current, pageIndex, delta);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      sideSheetsStateRef.current,
      record.pageCount,
      `Página ${pageIndex + 1} rodada ${delta > 0 ? '+90°' : '-90°'}`
    );
  };

  const handleDeletePage = async (pageIndex: number) => {
    if (!record || record.pageCount <= 1 || busyOp) return;
    const res = await deletePdfPage(record.pdfBytes, annotationsStateRef.current, pageIndex);
    const remappedSide = remapSideSheetsAfterDelete(
      sideSheetsStateRef.current,
      pageIndex,
      record.pageCount
    );
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      remappedSide,
      res.pageCount,
      `Página ${pageIndex + 1} eliminada`
    );
    setCurrentPage((p) => Math.max(0, Math.min(p, res.pageCount - 1)));
  };

  const handleReorderPages = async (fromIdx: number, toIdx: number) => {
    if (!record || busyOp || fromIdx === toIdx) return;
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= record.pageCount || toIdx >= record.pageCount) return;
    const order = Array.from({ length: record.pageCount }, (_, i) => i);
    const [moved] = order.splice(fromIdx, 1);
    order.splice(toIdx, 0, moved);
    const res = await reorderPdfPages(record.pdfBytes, annotationsStateRef.current, order);
    const remappedSide = remapSideSheetsAfterReorder(sideSheetsStateRef.current, order);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      remappedSide,
      res.pageCount,
      `Página ${fromIdx + 1} movida para ${toIdx + 1}`
    );
    setCurrentPage(toIdx);
  };

  const handleExtractSelectedPages = async () => {
    if (!record || selectedPages.length === 0 || busyOp) return;
    setBusyOp(true);
    try {
      const res = await extractPdfPages(
        record.pdfBytes,
        annotationsStateRef.current,
        selectedPages
      );
      const baseName = record.name.replace(/\.pdf$/i, '');
      const pageList = [...selectedPages]
        .sort((a, b) => a - b)
        .map((i) => i + 1)
        .join('-');
      const extractedName = `${baseName} (págs ${pageList}).pdf`;
      await createPdfDocument({
        disciplineId,
        name: extractedName,
        pdfBytes: res.pdfBytes,
        pageCount: res.pageCount,
        annotations: res.annotations,
        initialLabel: `Extraído de ${record.name}`,
      });
      setSelectedPages([]);
      onLibraryChangedRef.current();
      flashStatus(`Novo PDF criado em Material: ${extractedName}`);
    } finally {
      setBusyOp(false);
    }
  };

  const handleAddBlankPage = async (template: PdfPageTemplate = 'dotted') => {
    if (!record || busyOp) return;
    setShowAddPageMenu(false);
    const tplLabel = PAGE_TEMPLATES.find((t) => t.id === template)?.label ?? 'Pontilhado';
    const res = await appendBlankPageToPdf(record.pdfBytes, template);
    await commitStructuralUpdate(
      res.pdfBytes,
      annotationsStateRef.current,
      sideSheetsStateRef.current,
      res.pageCount,
      `Página (${tplLabel.toLowerCase()}) adicionada (${res.pageCount} págs)`
    );
    setCurrentPage(res.pageCount - 1);
  };

  const handleMergeWithSibling = async (otherId: string) => {
    if (!record || busyOp) return;
    const other = await getPdfDocument(otherId);
    if (!other) return;
    setShowMergePicker(false);
    const res = await mergePdfDocuments([
      { pdfBytes: record.pdfBytes, annotations: annotationsStateRef.current },
      { pdfBytes: other.pdfBytes, annotations: other.annotations },
    ]);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      sideSheetsStateRef.current,
      res.pageCount,
      `Fundido com ${other.name}`
    );
  };

  const handleMergeLocalFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !record || busyOp) return;
    setShowMergePicker(false);
    const bytes = await file.arrayBuffer();
    const res = await mergePdfDocuments([
      { pdfBytes: record.pdfBytes, annotations: annotationsStateRef.current },
      { pdfBytes: bytes },
    ]);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      sideSheetsStateRef.current,
      res.pageCount,
      `Fundido com ${file.name}`
    );
  };

  // Phase 4: Save version snapshot & restore version
  const handleSaveVersionSnapshot = async () => {
    if (!record || busyOp) return;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    pendingSaveRef.current = null;
    setSaveStatus('saving');
    const updated = await updatePdfDocumentInPlace(documentId, {
      name: docName,
      annotations: annotationsStateRef.current,
      sideSheets: sideSheetsStateRef.current,
      snapshotLabel: 'Anotações guardadas',
    });
    if (updated) {
      setRecord(updated);
      onLibraryChangedRef.current();
      flashStatus(`Versão v${updated.versions.length} guardada.`);
    }
    setSaveStatus('saved');
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (busyOp) return;
    setBusyOp(true);
    setSaveStatus('saving');
    try {
      const updated = await restorePdfVersion(documentId, versionId);
      if (updated) {
        setRecord(updated);
        const clonedAnn = cloneAnnotationsMap(updated.annotations);
        const clonedSide = cloneSideSheetsMap(updated.sideSheets);
        annotationsStateRef.current = clonedAnn;
        sideSheetsStateRef.current = clonedSide;
        setAnnotations(clonedAnn);
        setSideSheets(clonedSide);
        setStructureVersion((v) => v + 1);
        undoStackRef.current = [];
        redoStackRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        await loadPdfProxy(updated.pdfBytes);
        onLibraryChangedRef.current();
        flashStatus('Versão anterior restaurada.');
      }
    } finally {
      setBusyOp(false);
      setSaveStatus('saved');
    }
  };

  const handleExportPdf = async () => {
    if (!record || busyOp) return;
    setBusyOp(true);
    try {
      const baked = await exportAnnotatedPdf(
        record.pdfBytes,
        annotationsStateRef.current,
        sideSheetsStateRef.current,
        stylusPrefs.strokeMode
      );
      triggerPdfDownload(baked, docName || record.name);
      flashStatus('PDF exportado com anotações e folhas laterais.');
    } finally {
      setBusyOp(false);
    }
  };

  const handleRenameBlur = async () => {
    if (!record || !docName.trim() || docName.trim() === record.name) return;
    const updated = await updatePdfDocumentInPlace(documentId, { name: docName.trim() });
    if (updated) {
      setRecord(updated);
      onLibraryChangedRef.current();
    }
  };

  const handleCloseStudio = async () => {
    // Blur any open text annotation box so its final characters commit before flushing
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (pendingSaveRef.current || dirtySinceOpenRef.current) {
      pendingSaveRef.current = {
        annotations: annotationsStateRef.current,
        sideSheets: sideSheetsStateRef.current,
      };
      await flushQuietSaveNow();
      onLibraryChangedRef.current();
    }
    if (document.fullscreenElement) {
      try {
        await document.exitFullscreen();
      } catch {
        // Safe cleanup
      }
    }
    onClose();
  };

  const cyclePalmRejection = () => {
    const order: PalmRejectionMode[] = ['auto', 'stylus-only', 'off'];
    const nextMode = order[(order.indexOf(stylusPrefs.palmRejection) + 1) % order.length];
    onUpdateStylusPrefs({ palmRejection: nextMode });
  };

  const activeColor = tool === 'highlighter' ? highlightColor : penColor;
  const activePalette = tool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS;
  const mergeableSiblings = siblingPdfs.filter((s) => s.id !== documentId);
  const displayedZoomPct = Math.round(zoom * 100);

  const scrollToPage = (idx: number) => {
    setCurrentPage(idx);
    const el = document.getElementById(`pdf-page-${idx}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      ref={studioRootRef}
      role="dialog"
      aria-modal="true"
      aria-label="Estúdio PDF com caneta digital"
      className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--ink)] flex flex-col"
    >
      {/* Top Studio Header Bar (hidden in Fullscreen so the entire PDF fills 100% of screen) */}
      {!isFullscreen && (
        <header className="shrink-0 h-14 px-4 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3">
          {/* Left: Back + Editable Title + Live Save Status */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={handleCloseStudio}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              Material
            </button>

            <span className="text-[var(--border-strong)]" aria-hidden="true">
              /
            </span>

            <span className="hidden sm:inline text-xs font-mono-num text-[var(--ink-3)] shrink-0">
              {disciplineCode}
            </span>

            <input
              type="text"
              value={docName}
              onChange={(e) => setDocName(e.target.value)}
              onBlur={handleRenameBlur}
              aria-label="Nome do documento PDF"
              className="min-w-0 max-w-[200px] sm:max-w-[280px] text-sm font-medium bg-transparent text-[var(--ink)] px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--border)] focus:border-[var(--accent)] focus:outline-none truncate"
            />

            <span className="hidden lg:inline text-xs text-[var(--ink-3)] whitespace-nowrap shrink-0 tabular-nums">
              {saveStatus === 'saving'
                ? 'A guardar…'
                : statusMessage ?? (record ? `Guardado · v${record.versions.length}` : '')}
            </span>
          </div>

          {/* Right: Undo/Redo, Page Nav, Zoom, Tela limpa, Tela cheia, Panels, Export */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={!canUndo}
              onClick={handleUndo}
              title="Desfazer (Ctrl+Z)"
              className="p-1.5 rounded-lg text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-35"
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={handleRedo}
              title="Refazer (Ctrl+Shift+Z)"
              className="p-1.5 rounded-lg text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-35"
            >
              <Redo2 className="w-4 h-4" />
            </button>

            {record && (
              <div className="flex items-center gap-0.5 ml-1 pl-1.5 border-l border-[var(--border)]">
                <button
                  type="button"
                  disabled={currentPage <= 0}
                  onClick={() => scrollToPage(Math.max(0, currentPage - 1))}
                  aria-label="Página anterior"
                  title="Página anterior"
                  className="p-1 rounded text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-30"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-1 font-mono-num text-xs text-[var(--ink-2)] tabular-nums whitespace-nowrap">
                  {currentPage + 1}/{record.pageCount}
                </span>
                <button
                  type="button"
                  disabled={currentPage >= record.pageCount - 1}
                  onClick={() => scrollToPage(Math.min(record.pageCount - 1, currentPage + 1))}
                  aria-label="Página seguinte"
                  title="Página seguinte"
                  className="p-1 rounded text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] disabled:opacity-30"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="hidden sm:flex items-center gap-0.5 mx-1 border-x border-[var(--border)] px-1.5">
              <button
                type="button"
                onClick={() => setZoom((z) => clampZoom(z - 0.15))}
                aria-label="Reduzir zoom"
                className="p-1 rounded text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                ref={headerZoomLabelRef}
                type="button"
                onClick={() => setZoom(1)}
                title="Repor zoom (100%)"
                className="px-1.5 py-0.5 font-mono-num text-xs text-[var(--ink-2)] hover:text-[var(--ink)]"
              >
                {displayedZoomPct}%
              </button>
              <button
                type="button"
                onClick={() => setZoom((z) => clampZoom(z + 0.15))}
                aria-label="Aumentar zoom"
                className="p-1 rounded text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => setFocusCanvas((v) => !v)}
              title={
                focusCanvas
                  ? 'Sair da tela limpa'
                  : 'Modo tela limpa (oculta painéis e ativa pinça com 2 dedos para zoom)'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                focusCanvas
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              {focusCanvas ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden md:inline">{focusCanvas ? 'Sair limpa' : 'Tela limpa'}</span>
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              title="Tela cheia do PDF inteiro (com pinça de zoom e barra flutuante)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors whitespace-nowrap"
            >
              <Expand className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Tela cheia</span>
            </button>

            {!focusCanvas && (
              <>
                <button
                  type="button"
                  onClick={() => setShowThumbnails((v) => !v)}
                  title="Organizar páginas"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    showThumbnails
                      ? 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <PanelLeft className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Páginas</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowVersions((v) => !v)}
                  title="Histórico de versões"
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                    showVersions
                      ? 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span className="hidden md:inline">Versões</span>
                </button>

                <button
                  type="button"
                  disabled={busyOp}
                  onClick={handleSaveVersionSnapshot}
                  className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] transition-colors whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  Guardar versão
                </button>
              </>
            )}

            <button
              type="button"
              disabled={busyOp}
              onClick={handleExportPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium hover:opacity-90 transition-opacity whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Exportar
            </button>
          </div>
        </header>
      )}

      {/* Phase 3: Digital Stylus & Annotation Toolbar (hidden in Fullscreen — replaced by compact floating bar) */}
      {!isFullscreen && (
        <div className="shrink-0 px-4 py-2 border-b border-[var(--border)] bg-[var(--bg)] flex flex-wrap items-center justify-between gap-3">
          {/* Primary tools */}
          <div
            role="toolbar"
            aria-label="Ferramentas de anotação"
            className="inline-flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-[var(--surface)] border border-[var(--border)]"
          >
            {(
              [
                { id: 'select', label: 'Mover', icon: MousePointer2 },
                { id: 'pen', label: 'Caneta', icon: PenTool },
                { id: 'highlighter', label: 'Marcador', icon: Highlighter },
                { id: 'text', label: 'Texto', icon: Type },
                { id: 'shape', label: 'Formas', icon: Square },
                { id: 'note', label: 'Nota', icon: MessageSquare },
                { id: 'eraser', label: 'Borracha', icon: Eraser },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = tool === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTool(item.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[var(--ink)] text-[var(--surface)]'
                      : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                </button>
              );
            })}
          </div>

          {/* Contextual styling controls + Side Sheet + Palm Rejection */}
          <div className="flex flex-wrap items-center gap-2.5">
            {tool === 'shape' && (
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                {(
                  [
                    { id: 'rect', icon: Square, label: 'Retângulo' },
                    { id: 'ellipse', icon: Circle, label: 'Elipse' },
                    { id: 'line', icon: Minus, label: 'Linha' },
                    { id: 'arrow', icon: MoveUpRight, label: 'Seta' },
                  ] as const
                ).map((sh) => {
                  const Icon = sh.icon;
                  const active = shapeKind === sh.id;
                  return (
                    <button
                      key={sh.id}
                      type="button"
                      onClick={() => setShapeKind(sh.id)}
                      title={sh.label}
                      className={`p-1.5 rounded-md transition-colors ${
                        active
                          ? 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                          : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  );
                })}
              </div>
            )}

            {(tool === 'pen' || tool === 'highlighter' || tool === 'text' || tool === 'shape') && (
              <div className="flex items-center gap-1.5" role="group" aria-label="Cor">
                {activePalette.map((swatch) => {
                  const selected = activeColor === swatch.hex;
                  return (
                    <button
                      key={swatch.id}
                      type="button"
                      title={swatch.label}
                      aria-label={swatch.label}
                      onClick={() =>
                        tool === 'highlighter'
                          ? setHighlightColor(swatch.hex)
                          : setPenColor(swatch.hex)
                      }
                      className={`w-5 h-5 rounded-full border transition-transform ${
                        selected
                          ? 'scale-110 ring-2 ring-[var(--accent)] ring-offset-1 ring-offset-[var(--bg)] border-transparent'
                          : 'border-black/15 hover:scale-105'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  );
                })}
              </div>
            )}

            {(tool === 'pen' || tool === 'highlighter' || tool === 'shape') && (
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                {[
                  { label: 'Fino', value: 1.5 },
                  { label: 'Médio', value: 2.4 },
                  { label: 'Grosso', value: 4.2 },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setStrokeWidth(opt.value)}
                    className={`px-2 py-1 rounded-md text-[11px] font-medium transition-colors whitespace-nowrap ${
                      strokeWidth === opt.value
                        ? 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                        : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {tool === 'text' && (
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                {[13, 16, 22].map((sz) => (
                  <button
                    key={sz}
                    type="button"
                    onClick={() => setFontSize(sz)}
                    className={`px-2 py-1 rounded-md font-mono-num text-[11px] font-medium transition-colors whitespace-nowrap ${
                      fontSize === sz
                        ? 'bg-[var(--surface-subtle)] text-[var(--ink)]'
                        : 'text-[var(--ink-3)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {sz}px
                  </button>
                ))}
              </div>
            )}

            {tool === 'pen' && (
              <button
                type="button"
                onClick={() => setAutoShape((v) => !v)}
                title="Segurar a caneta no fim do traço para ajustar automaticamente em linha, retângulo ou elipse"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  autoShape
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span className="hidden lg:inline">Auto-forma</span>
              </button>
            )}

            {/* Side-by-Side Writable Sheet Toggle (write beside the enunciado without inserting pages above/below) */}
            <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowSideSheet((v) => !v)}
                title="Abrir folha de rascunho ao lado de cada página do PDF para resolver exercícios junto ao enunciado"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  showSideSheet
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                Folha ao lado
              </button>
              {showSideSheet && (
                <button
                  type="button"
                  onClick={() =>
                    setSideSheetPosition((pos) => (pos === 'right' ? 'left' : 'right'))
                  }
                  title={
                    sideSheetPosition === 'right'
                      ? 'Mover folha para a esquerda do PDF'
                      : 'Mover folha para a direita do PDF'
                  }
                  className="px-2 py-1.5 border-l border-[var(--border)] text-[var(--ink-3)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Palm rejection toggle synced with Configurações (auto / stylus-only / off) */}
            <button
              type="button"
              onClick={cyclePalmRejection}
              title="Alternar rejeição de palma: Automática, Só caneta (1 dedo desliza, caneta escreve), ou Caneta + toque"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                stylusPrefs.palmRejection !== 'off'
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)]'
              }`}
            >
              <Hand className="w-3.5 h-3.5" />
              {stylusPrefs.palmRejection === 'auto'
                ? 'Palma auto'
                : stylusPrefs.palmRejection === 'stylus-only'
                ? 'Só caneta'
                : 'Caneta + toque'}
            </button>
          </div>
        </div>
      )}

      {/* Floating Compact Bar in Full-Screen Mode (entire PDF fills 100% of screen) */}
      {isFullscreen && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 flex items-center gap-1.5 max-w-[96vw]">
          {fullscreenToolbarVisible ? (
            <div className="flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)]/95 backdrop-blur-md shadow-md">
              {(
                [
                  { id: 'select', icon: MousePointer2, label: 'Mover' },
                  { id: 'pen', icon: PenTool, label: 'Caneta' },
                  { id: 'highlighter', icon: Highlighter, label: 'Marcador' },
                  { id: 'eraser', icon: Eraser, label: 'Borracha' },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const active = tool === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setTool(item.id)}
                    title={item.label}
                    className={`p-1.5 rounded-lg transition-colors ${
                      active
                        ? 'bg-[var(--ink)] text-[var(--surface)]'
                        : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                  </button>
                );
              })}

              {(tool === 'pen' || tool === 'highlighter') && (
                <div className="flex items-center gap-1 px-1.5 border-x border-[var(--border)]">
                  {activePalette.map((swatch) => (
                    <button
                      key={swatch.id}
                      type="button"
                      title={swatch.label}
                      onClick={() =>
                        tool === 'highlighter'
                          ? setHighlightColor(swatch.hex)
                          : setPenColor(swatch.hex)
                      }
                      className={`w-4 h-4 rounded-full border transition-transform ${
                        activeColor === swatch.hex
                          ? 'scale-115 ring-2 ring-[var(--accent)] border-transparent'
                          : 'border-black/15'
                      }`}
                      style={{ backgroundColor: swatch.hex }}
                    />
                  ))}
                </div>
              )}

              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                title="Desfazer"
                className="p-1.5 rounded-lg text-[var(--ink-2)] hover:text-[var(--ink)] disabled:opacity-30"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title="Refazer"
                className="p-1.5 rounded-lg text-[var(--ink-2)] hover:text-[var(--ink)] disabled:opacity-30"
              >
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowSideSheet((v) => !v)}
                title="Folha ao lado do enunciado"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  showSideSheet
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Folha ao lado</span>
              </button>

              <button
                type="button"
                onClick={cyclePalmRejection}
                title="Modo de rejeição de palma"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                  stylusPrefs.palmRejection !== 'off'
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span className="hidden md:inline">
                  {stylusPrefs.palmRejection === 'auto'
                    ? 'Palma auto'
                    : stylusPrefs.palmRejection === 'stylus-only'
                    ? 'Só caneta'
                    : 'Toque'}
                </span>
              </button>

              <span
                ref={fsZoomLabelRef}
                className="font-mono-num text-[11px] text-[var(--ink-3)] px-1 tabular-nums"
              >
                {displayedZoomPct}%
              </span>

              <button
                type="button"
                onClick={() => setFullscreenToolbarVisible(false)}
                title="Ocultar barra flutuante"
                className="px-1.5 py-1 rounded-lg text-[11px] text-[var(--ink-3)] hover:text-[var(--ink)]"
              >
                Ocultar
              </button>

              <button
                type="button"
                onClick={exitFullscreen}
                title="Sair de tela cheia (Esc)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[var(--ink)] text-[var(--surface)] text-xs font-medium hover:opacity-90 whitespace-nowrap"
              >
                <Shrink className="w-3.5 h-3.5" />
                Sair
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl border border-[var(--border)] bg-[var(--surface)]/90 backdrop-blur-md shadow-sm">
              <button
                type="button"
                onClick={() => setFullscreenToolbarVisible(true)}
                className="text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] px-1"
              >
                Ferramentas
              </button>
              <span className="text-[var(--border-strong)]">·</span>
              <button
                type="button"
                onClick={exitFullscreen}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline px-1"
              >
                <Shrink className="w-3 h-3" />
                Sair
              </button>
            </div>
          )}
        </div>
      )}

      {/* Main 3-Pane Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Phase 2: Left Page Organizer Sidebar */}
        {!focusCanvas && !isFullscreen && showThumbnails && record && pdfDoc && (
          <aside
            aria-label="Organizador de páginas"
            className="w-56 shrink-0 border-r border-[var(--border)] bg-[var(--surface)]/70 flex flex-col"
          >
            <div className="p-3 border-b border-[var(--border)] space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[var(--ink)]">
                  Páginas ({record.pageCount})
                </span>
                <span className="font-mono-num text-[11px] text-[var(--ink-3)]">
                  {currentPage + 1}/{record.pageCount}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={busyOp}
                  onClick={() => {
                    setShowAddPageMenu((v) => !v);
                    setShowMergePicker(false);
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[11px] font-medium text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
                >
                  <FilePlus2 className="w-3 h-3" />
                  + Página
                </button>
                <button
                  type="button"
                  disabled={busyOp}
                  onClick={() => {
                    setShowMergePicker((v) => !v);
                    setShowAddPageMenu(false);
                  }}
                  className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[11px] font-medium text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
                >
                  <Layers className="w-3 h-3" />
                  Fundir
                </button>
              </div>

              {showAddPageMenu && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-1.5 space-y-0.5 text-xs">
                  <div className="px-2 py-1 text-[11px] text-[var(--ink-3)]">Modelo da folha</div>
                  {PAGE_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      disabled={busyOp}
                      onClick={() => handleAddBlankPage(tpl.id)}
                      className="w-full text-left px-2 py-1 rounded hover:bg-[var(--surface-subtle)] text-[var(--ink)]"
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              )}

              {selectedPages.length > 0 && (
                <button
                  type="button"
                  disabled={busyOp}
                  onClick={handleExtractSelectedPages}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] whitespace-nowrap"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  Extrair {selectedPages.length}{' '}
                  {selectedPages.length === 1 ? 'página' : 'páginas'}
                </button>
              )}

              {showMergePicker && (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 space-y-1.5 text-xs">
                  <div className="text-[11px] text-[var(--ink-3)]">Fundir no final deste PDF</div>
                  {mergeableSiblings.map((sib) => (
                    <button
                      key={sib.id}
                      type="button"
                      onClick={() => handleMergeWithSibling(sib.id)}
                      className="w-full text-left px-2 py-1 rounded hover:bg-[var(--surface-subtle)] text-[var(--ink)] truncate"
                    >
                      + {sib.name}
                    </button>
                  ))}
                  <input
                    ref={mergeFileInputRef}
                    type="file"
                    accept="application/pdf"
                    onChange={handleMergeLocalFile}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => mergeFileInputRef.current?.click()}
                    className="w-full text-left px-2 py-1 rounded text-[var(--accent)] hover:bg-[var(--surface-subtle)] inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" />
                    Escolher PDF do dispositivo
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              {Array.from({ length: record.pageCount }, (_, idx) => (
                <PdfThumbnailItem
                  key={`${structureVersion}-${idx}`}
                  pdfDoc={pdfDoc}
                  pageIndex={idx}
                  totalPages={record.pageCount}
                  isCurrent={currentPage === idx}
                  isSelected={selectedPages.includes(idx)}
                  onSelectCurrent={() => scrollToPage(idx)}
                  onToggleSelected={() =>
                    setSelectedPages((prev) =>
                      prev.includes(idx) ? prev.filter((p) => p !== idx) : [...prev, idx]
                    )
                  }
                  onRotate={(delta) => handleRotatePage(idx, delta)}
                  onDelete={() => handleDeletePage(idx)}
                  onMove={(delta) => handleReorderPages(idx, idx + delta)}
                  onDragStart={() => setDragFromIdx(idx)}
                  onDropOnMe={() => {
                    if (dragFromIdx !== null && dragFromIdx !== idx) {
                      handleReorderPages(dragFromIdx, idx);
                    }
                    setDragFromIdx(null);
                  }}
                />
              ))}
            </div>
          </aside>
        )}

        {/* Center: Scrollable Multi-Page Document Canvas (+ Optional Side-by-Side Writable Sheet) */}
        <div
          ref={canvasScrollRef}
          className={`flex-1 min-w-0 overflow-auto bg-[var(--surface-subtle)]/40 ${
            isFullscreen ? 'px-4 py-14 sm:px-8 sm:py-16' : 'p-6 sm:p-10'
          }`}
          style={{
            touchAction: focusCanvas ? 'none' : 'pan-x pan-y',
          }}
        >
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm text-[var(--ink-3)]">
              A abrir documento PDF…
            </div>
          ) : error || !pdfDoc || !record ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-sm text-[var(--ink-2)]">
              <p>{error ?? 'Não foi possível carregar o PDF.'}</p>
              <button
                type="button"
                onClick={handleCloseStudio}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                Voltar ao Material
              </button>
            </div>
          ) : (
            <div
              ref={canvasInnerRef}
              className="flex flex-col items-center gap-14 min-w-max mx-auto pb-12"
            >
              {Array.from({ length: record.pageCount }, (_, idx) => {
                const dims = pageDimsMap[idx] ?? {
                  width: Math.round(760 * zoom),
                  height: Math.round(1075 * zoom),
                };
                const pageSideSheets = sideSheets[String(idx)] ?? EMPTY_SIDE_SHEETS;
                const sideWidth = Math.round(dims.width * 0.86);

                const pdfNode = (
                  <PdfPageCanvas
                    key={`pdf-${record.id}-${structureVersion}-${idx}`}
                    pdfDoc={pdfDoc}
                    pageIndex={idx}
                    zoom={zoom}
                    tool={tool}
                    shapeKind={shapeKind}
                    color={activeColor}
                    strokeWidth={strokeWidth}
                    fontSize={fontSize}
                    stylusPrefs={stylusPrefs}
                    autoShape={autoShape}
                    annotations={annotations[String(idx)] ?? EMPTY_PAGE_ANN}
                    onChangePageAnnotations={handlePageAnnotationsChange}
                    onVisible={setCurrentPage}
                    onDrawingStateChange={handleDrawingStateChange}
                    onPageDimsChange={handlePageDimsChange}
                    pinchAbortSignal={pinchAbortSignal}
                  />
                );

                const sideNode = showSideSheet ? (
                  <SideSheetCanvas
                    key={`side-${record.id}-${structureVersion}-${idx}`}
                    pageIndex={idx}
                    width={sideWidth}
                    height={dims.height}
                    sheets={pageSideSheets}
                    tool={tool}
                    shapeKind={shapeKind}
                    color={activeColor}
                    strokeWidth={strokeWidth}
                    fontSize={fontSize}
                    stylusPrefs={stylusPrefs}
                    autoShape={autoShape}
                    onChangeSideSheet={handleSideSheetAnnotationsChange}
                    onChangeTemplate={handleSideSheetTemplateChange}
                    onAddSideSheet={handleAddSideSheet}
                    onRemoveOrClearSideSheet={handleRemoveOrClearSideSheet}
                    onDrawingStateChange={handleDrawingStateChange}
                    pinchAbortSignal={pinchAbortSignal}
                  />
                ) : null;

                return (
                  <div
                    key={`row-${record.id}-${structureVersion}-${idx}`}
                    className={`flex items-start justify-center gap-6 ${
                      showSideSheet ? 'pt-7' : ''
                    }`}
                  >
                    {sideSheetPosition === 'left' && sideNode}
                    {pdfNode}
                    {sideSheetPosition === 'right' && sideNode}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Phase 4: Right Version History Drawer */}
        {!focusCanvas && !isFullscreen && showVersions && record && (
          <aside
            aria-label="Histórico de versões"
            className="w-72 shrink-0 border-l border-[var(--border)] bg-[var(--surface)] flex flex-col"
          >
            <div className="p-4 border-b border-[var(--border)] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)]">Versões</h2>
                <p className="text-xs text-[var(--ink-3)] tabular-nums mt-0.5">
                  Ficheiro único · {formatBytesPt(record.sizeBytes)}
                </p>
              </div>
              <button
                type="button"
                disabled={busyOp}
                onClick={handleSaveVersionSnapshot}
                className="px-2.5 py-1 rounded-md border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
              >
                Guardar agora
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[var(--border)]">
              {record.versions.map((ver, idx) => {
                const versionNumber = record.versions.length - idx;
                return (
                  <div key={ver.id} className="p-3.5 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-medium text-[var(--ink)] truncate">
                        v{versionNumber} · {ver.label}
                      </span>
                      {idx === 0 ? (
                        <span className="text-[11px] text-[var(--ok)] shrink-0">Atual</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busyOp}
                          onClick={() => handleRestoreVersion(ver.id)}
                          className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0"
                        >
                          Restaurar
                        </button>
                      )}
                    </div>
                    <div className="text-[11px] font-mono-num text-[var(--ink-3)]">
                      {formatVersionTime(ver.savedAt)} · {ver.pageCount}{' '}
                      {ver.pageCount === 1 ? 'pág' : 'págs'} · {formatBytesPt(ver.sizeBytes)}
                    </div>
                  </div>
                );
              })}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
