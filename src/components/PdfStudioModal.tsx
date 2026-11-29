import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  Eraser,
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
  Sparkles,
  Square,
  Trash2,
  Type,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  cloneAnnotationsMap,
  emptyPageAnnotations,
  PdfAnnotationsMap,
  PdfDocumentRecord,
  PdfDocumentSummary,
  PdfPageAnnotations,
  PdfPageTemplate,
  PdfShapeKind,
  PdfTool,
} from '../store/pdfTypes';
import { PalmRejectionMode, StylusPreferences } from '../store/types';
import {
  createPdfDocument,
  formatBytesPt,
  getPdfDocument,
  restorePdfVersion,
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
import { PdfPageCanvas } from './PdfPageCanvas';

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

function PdfThumbnailItem({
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
}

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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Editing tool state (defaults to Pen for immediate digital stylus readiness)
  const [tool, setTool] = useState<PdfTool>('pen');
  const [shapeKind, setShapeKind] = useState<PdfShapeKind>('rect');
  const [penColor, setPenColor] = useState<string>(PEN_COLORS[0].hex);
  const [highlightColor, setHighlightColor] = useState<string>(HIGHLIGHT_COLORS[0].hex);
  const [strokeWidth, setStrokeWidth] = useState<number>(2.5);
  const [fontSize, setFontSize] = useState<number>(16);
  const [autoShape, setAutoShape] = useState<boolean>(true);
  const [zoom, setZoom] = useState<number>(1);

  // Panels & selection
  const [focusCanvas, setFocusCanvas] = useState<boolean>(false);
  const [showThumbnails, setShowThumbnails] = useState<boolean>(true);
  const [showVersions, setShowVersions] = useState<boolean>(false);
  const [showMergePicker, setShowMergePicker] = useState<boolean>(false);
  const [showAddPageMenu, setShowAddPageMenu] = useState<boolean>(false);
  const [currentPage, setCurrentPage] = useState<number>(0);
  const [selectedPages, setSelectedPages] = useState<number[]>([]);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);

  // Annotations & Undo/Redo stacks
  const [annotations, setAnnotations] = useState<PdfAnnotationsMap>({});
  const undoStackRef = useRef<PdfAnnotationsMap[]>([]);
  const redoStackRef = useRef<PdfAnnotationsMap[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  // Document name & Save status
  const [docName, setDocName] = useState('');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyOp, setBusyOp] = useState(false);

  const saveTimerRef = useRef<number | null>(null);
  const isDrawingRef = useRef<boolean>(false);
  const pendingSaveMapRef = useRef<PdfAnnotationsMap | null>(null);
  const mergeFileInputRef = useRef<HTMLInputElement | null>(null);
  const loadingTaskRef = useRef<ReturnType<typeof pdfjsLib.getDocument> | null>(null);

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
        setAnnotations(cloneAnnotationsMap(doc.annotations));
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

  // Continuous debounced in-place auto-save that never interrupts an active stylus stroke
  const scheduleAnnotationAutoSave = useCallback(
    (nextMap: PdfAnnotationsMap) => {
      pendingSaveMapRef.current = nextMap;
      setSaveStatus('saving');
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (isDrawingRef.current) return;
      saveTimerRef.current = window.setTimeout(async () => {
        if (isDrawingRef.current) return;
        const payload = pendingSaveMapRef.current;
        if (!payload) return;
        pendingSaveMapRef.current = null;
        try {
          const updated = await updatePdfDocumentInPlace(documentId, {
            annotations: payload,
          });
          if (updated) {
            setRecord(updated);
            onLibraryChanged();
          }
          setSaveStatus('saved');
        } catch {
          setSaveStatus('saved');
        }
      }, 520);
    },
    [documentId, onLibraryChanged]
  );

  const handleDrawingStateChange = useCallback(
    (drawing: boolean) => {
      isDrawingRef.current = drawing;
      if (!drawing && pendingSaveMapRef.current) {
        scheduleAnnotationAutoSave(pendingSaveMapRef.current);
      }
    },
    [scheduleAnnotationAutoSave]
  );

  const handlePageAnnotationsChange = useCallback(
    (pageIndex: number, nextPageAnn: PdfPageAnnotations, commitHistory: boolean = true) => {
      setAnnotations((prev) => {
        if (commitHistory) {
          undoStackRef.current = [...undoStackRef.current.slice(-39), cloneAnnotationsMap(prev)];
          redoStackRef.current = [];
          setCanUndo(true);
          setCanRedo(false);
        }
        const nextMap: PdfAnnotationsMap = {
          ...prev,
          [String(pageIndex)]: nextPageAnn,
        };
        if (commitHistory) {
          scheduleAnnotationAutoSave(nextMap);
        }
        return nextMap;
      });
    },
    [scheduleAnnotationAutoSave]
  );

  const handleUndo = useCallback(() => {
    if (undoStackRef.current.length === 0) return;
    const previous = undoStackRef.current.pop()!;
    setAnnotations((curr) => {
      redoStackRef.current.push(cloneAnnotationsMap(curr));
      setCanUndo(undoStackRef.current.length > 0);
      setCanRedo(true);
      scheduleAnnotationAutoSave(previous);
      return previous;
    });
  }, [scheduleAnnotationAutoSave]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const next = redoStackRef.current.pop()!;
    setAnnotations((curr) => {
      undoStackRef.current.push(cloneAnnotationsMap(curr));
      setCanUndo(true);
      setCanRedo(redoStackRef.current.length > 0);
      scheduleAnnotationAutoSave(next);
      return next;
    });
  }, [scheduleAnnotationAutoSave]);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Shift+Z, Escape to close
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && !inInput) {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleUndo, handleRedo]);

  // Helper to commit structural PDF mutation in-place with version snapshot
  const commitStructuralUpdate = useCallback(
    async (
      nextBytes: ArrayBuffer,
      nextAnn: PdfAnnotationsMap,
      nextPageCount: number,
      snapshotLabel: string
    ) => {
      setBusyOp(true);
      setSaveStatus('saving');
      try {
        const updated = await updatePdfDocumentInPlace(documentId, {
          pdfBytes: nextBytes,
          annotations: nextAnn,
          pageCount: nextPageCount,
          snapshotLabel,
        });
        if (updated) {
          setRecord(updated);
          setAnnotations(cloneAnnotationsMap(updated.annotations));
          undoStackRef.current = [];
          redoStackRef.current = [];
          setCanUndo(false);
          setCanRedo(false);
          setSelectedPages([]);
          await loadPdfProxy(updated.pdfBytes);
          onLibraryChanged();
          flashStatus(snapshotLabel);
        }
      } finally {
        setBusyOp(false);
        setSaveStatus('saved');
      }
    },
    [documentId, loadPdfProxy, onLibraryChanged, flashStatus]
  );

  // Phase 2: Page operations
  const handleRotatePage = async (pageIndex: number, delta: 90 | -90) => {
    if (!record || busyOp) return;
    const res = await rotatePdfPage(record.pdfBytes, annotations, pageIndex, delta);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      record.pageCount,
      `Página ${pageIndex + 1} rodada ${delta > 0 ? '+90°' : '-90°'}`
    );
  };

  const handleDeletePage = async (pageIndex: number) => {
    if (!record || record.pageCount <= 1 || busyOp) return;
    const res = await deletePdfPage(record.pdfBytes, annotations, pageIndex);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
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
    const res = await reorderPdfPages(record.pdfBytes, annotations, order);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      res.pageCount,
      `Página ${fromIdx + 1} movida para ${toIdx + 1}`
    );
    setCurrentPage(toIdx);
  };

  const handleExtractSelectedPages = async () => {
    if (!record || selectedPages.length === 0 || busyOp) return;
    setBusyOp(true);
    try {
      const res = await extractPdfPages(record.pdfBytes, annotations, selectedPages);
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
      onLibraryChanged();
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
      annotations,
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
      { pdfBytes: record.pdfBytes, annotations },
      { pdfBytes: other.pdfBytes, annotations: other.annotations },
    ]);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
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
      { pdfBytes: record.pdfBytes, annotations },
      { pdfBytes: bytes },
    ]);
    await commitStructuralUpdate(
      res.pdfBytes,
      res.annotations,
      res.pageCount,
      `Fundido com ${file.name}`
    );
  };

  // Phase 4: Save version snapshot & restore version
  const handleSaveVersionSnapshot = async () => {
    if (!record || busyOp) return;
    setSaveStatus('saving');
    const updated = await updatePdfDocumentInPlace(documentId, {
      name: docName,
      annotations,
      snapshotLabel: 'Anotações guardadas',
    });
    if (updated) {
      setRecord(updated);
      onLibraryChanged();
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
        setAnnotations(cloneAnnotationsMap(updated.annotations));
        undoStackRef.current = [];
        redoStackRef.current = [];
        setCanUndo(false);
        setCanRedo(false);
        await loadPdfProxy(updated.pdfBytes);
        onLibraryChanged();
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
      const baked = await exportAnnotatedPdf(record.pdfBytes, annotations);
      triggerPdfDownload(baked, docName || record.name);
      flashStatus('PDF exportado com anotações.');
    } finally {
      setBusyOp(false);
    }
  };

  const handleRenameBlur = async () => {
    if (!record || !docName.trim() || docName.trim() === record.name) return;
    const updated = await updatePdfDocumentInPlace(documentId, { name: docName.trim() });
    if (updated) {
      setRecord(updated);
      onLibraryChanged();
    }
  };

  const activeColor = tool === 'highlighter' ? highlightColor : penColor;
  const activePalette = tool === 'highlighter' ? HIGHLIGHT_COLORS : PEN_COLORS;
  const mergeableSiblings = siblingPdfs.filter((s) => s.id !== documentId);

  const scrollToPage = (idx: number) => {
    setCurrentPage(idx);
    const el = document.getElementById(`pdf-page-${idx}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Estúdio PDF com caneta digital"
      className="fixed inset-0 z-50 bg-[var(--bg)] text-[var(--ink)] flex flex-col"
    >
      {/* Top Studio Header Bar */}
      <header className="shrink-0 h-14 px-4 border-b border-[var(--border)] bg-[var(--surface)] flex items-center justify-between gap-3">
        {/* Left: Back + Editable Title + Live Save Status */}
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={async () => {
              if (saveTimerRef.current) {
                window.clearTimeout(saveTimerRef.current);
                await updatePdfDocumentInPlace(documentId, {
                  name: docName,
                  annotations,
                });
                onLibraryChanged();
              }
              onClose();
            }}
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
            className="min-w-0 max-w-[240px] sm:max-w-[320px] text-sm font-medium bg-transparent text-[var(--ink)] px-1.5 py-0.5 rounded border border-transparent hover:border-[var(--border)] focus:border-[var(--accent)] focus:outline-none truncate"
          />

          <span className="hidden md:inline text-xs text-[var(--ink-3)] whitespace-nowrap shrink-0 tabular-nums">
            {saveStatus === 'saving'
              ? 'A guardar…'
              : statusMessage ?? (record ? `Guardado · v${record.versions.length}` : '')}
          </span>
        </div>

        {/* Right: Undo/Redo, Zoom, Panels, Save Version, Export */}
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
              onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))}
              aria-label="Reduzir zoom"
              className="p-1 rounded text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom(1)}
              className="px-1.5 py-0.5 font-mono-num text-xs text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.15).toFixed(2))))}
              aria-label="Aumentar zoom"
              className="p-1 rounded text-[var(--ink-2)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setFocusCanvas((v) => !v)}
            title={focusCanvas ? 'Sair do modo foco' : 'Modo foco (tela limpa)'}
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
            <span className="hidden md:inline">{focusCanvas ? 'Sair foco' : 'Tela limpa'}</span>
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

      {/* Phase 3: Digital Stylus & Annotation Toolbar */}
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

        {/* Contextual styling controls (shape kind, color, width/size, palm rejection) */}
        <div className="flex flex-wrap items-center gap-3">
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
                { label: 'Fino', value: 1.6 },
                { label: 'Médio', value: 2.8 },
                { label: 'Grosso', value: 4.5 },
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
              Auto-forma
            </button>
          )}

          {/* Palm rejection toggle synced with Configurações (auto / stylus-only / off) */}
          <button
            type="button"
            onClick={() => {
              const order: PalmRejectionMode[] = ['auto', 'stylus-only', 'off'];
              const nextMode = order[(order.indexOf(stylusPrefs.palmRejection) + 1) % order.length];
              onUpdateStylusPrefs({ palmRejection: nextMode });
            }}
            title="Alternar rejeição de palma: Automática (bloqueia toque ao usar caneta), Só caneta, ou Caneta + toque"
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

      {/* Main 3-Pane Workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* Phase 2: Left Page Organizer Sidebar */}
        {!focusCanvas && showThumbnails && record && pdfDoc && (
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
                  key={`${record.updatedAt}-${idx}`}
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

        {/* Center: Scrollable Multi-Page Document Canvas */}
        <div className="flex-1 min-w-0 overflow-auto p-6 sm:p-10 space-y-12 bg-[var(--surface-subtle)]/40">
          {loading ? (
            <div className="h-full flex items-center justify-center text-sm text-[var(--ink-3)]">
              A abrir documento PDF…
            </div>
          ) : error || !pdfDoc || !record ? (
            <div className="h-full flex flex-col items-center justify-center gap-3 text-sm text-[var(--ink-2)]">
              <p>{error ?? 'Não foi possível carregar o PDF.'}</p>
              <button
                type="button"
                onClick={onClose}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                Voltar ao Material
              </button>
            </div>
          ) : (
            Array.from({ length: record.pageCount }, (_, idx) => (
              <PdfPageCanvas
                key={`${record.id}-${idx}-${record.pageCount}`}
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
                annotations={annotations[String(idx)] ?? emptyPageAnnotations()}
                onChangeAnnotations={(nextPageAnn, commitHistory) =>
                  handlePageAnnotationsChange(idx, nextPageAnn, commitHistory)
                }
                onVisible={setCurrentPage}
                onDrawingStateChange={handleDrawingStateChange}
              />
            ))
          )}
        </div>

        {/* Phase 4: Right Version History Drawer */}
        {!focusCanvas && showVersions && record && (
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
