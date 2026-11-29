import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Download,
  FileText,
  Layers,
  PenTool,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CadernoStore } from '../store/useCadernoStore';
import {
  addDaysIso,
  computeAssessmentScore,
  computeDisciplineAverage,
  computeRequiredGrade,
  formatGradePt,
  formatShortDatePt,
  getTodayIso,
} from '../store/helpers';
import { AssessmentType } from '../store/types';
import { PdfDocumentSummary, PdfPageTemplate } from '../store/pdfTypes';
import {
  createPdfDocument,
  deleteAllPdfsForDiscipline,
  deletePdfDocument,
  formatBytesPt,
  getPdfDocument,
  listPdfSummariesByDiscipline,
} from '../store/pdfLibraryDb';
import {
  createBlankNotebookPdf,
  exportAnnotatedPdf,
  inspectPdfPageCount,
  mergePdfDocuments,
  triggerPdfDownload,
} from '../store/pdfOperations';
import { Modal } from '../components/Modal';
import { PdfStudioModal } from '../components/PdfStudioModal';

interface MaterialViewProps {
  store: CadernoStore;
  openNewDiscipline: boolean;
  onCloseNewDiscipline: () => void;
  onOpenNewDiscipline: () => void;
}

export function MaterialView({
  store,
  openNewDiscipline,
  onCloseNewDiscipline,
  onOpenNewDiscipline,
}: MaterialViewProps) {
  const activeSemester = store.activeSemester;
  const semesterDisciplines = useMemo(
    () =>
      store.academic.disciplines.filter(
        (d) => !activeSemester || d.semesterId === activeSemester.id
      ),
    [store.academic.disciplines, activeSemester]
  );

  const selectedDiscipline = useMemo(() => {
    if (store.selectedDisciplineId) {
      const found = semesterDisciplines.find((d) => d.id === store.selectedDisciplineId);
      if (found) return found;
    }
    return semesterDisciplines[0] ?? null;
  }, [semesterDisciplines, store.selectedDisciplineId]);

  const [newTopic, setNewTopic] = useState('');
  const [semesterModalOpen, setSemesterModalOpen] = useState(false);
  const [assessmentModalOpen, setAssessmentModalOpen] = useState(false);

  // Integrated PDF library state (IndexedDB per discipline)
  const [pdfDocs, setPdfDocs] = useState<PdfDocumentSummary[]>([]);
  const [openPdfId, setOpenPdfId] = useState<string | null>(null);
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [selectedMergeIds, setSelectedMergeIds] = useState<string[]>([]);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [pdfFeedback, setPdfFeedback] = useState<string | null>(null);
  const [showNotebookMenu, setShowNotebookMenu] = useState(false);
  const notebookMenuRef = useRef<HTMLDivElement | null>(null);
  const pdfFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!showNotebookMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notebookMenuRef.current && !notebookMenuRef.current.contains(e.target as Node)) {
        setShowNotebookMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowNotebookMenu(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showNotebookMenu]);

  const selectedDisciplineId = selectedDiscipline?.id ?? null;

  const reloadDisciplinePdfs = useCallback(async () => {
    if (!selectedDisciplineId) {
      setPdfDocs([]);
      return;
    }
    try {
      const list = await listPdfSummariesByDiscipline(selectedDisciplineId);
      setPdfDocs(list);
    } catch {
      setPdfDocs([]);
    }
  }, [selectedDisciplineId]);

  useEffect(() => {
    setSelectedMergeIds([]);
    reloadDisciplinePdfs();
  }, [reloadDisciplinePdfs]);

  const showPdfNote = (msg: string) => {
    setPdfFeedback(msg);
    window.setTimeout(() => setPdfFeedback(null), 2600);
  };

  const handleImportPdfFiles = async (fileList: FileList | File[]) => {
    if (!selectedDisciplineId) return;
    const files = Array.from(fileList).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );
    if (files.length === 0) {
      showPdfNote('Selecione ficheiros em formato PDF.');
      return;
    }
    setPdfBusy(true);
    try {
      let lastCreatedId: string | null = null;
      for (const file of files) {
        const bytes = await file.arrayBuffer();
        const pageCount = await inspectPdfPageCount(bytes);
        const created = await createPdfDocument({
          disciplineId: selectedDisciplineId,
          name: file.name,
          pdfBytes: bytes,
          pageCount,
          initialLabel: 'Importação original',
        });
        lastCreatedId = created.id;
      }
      await reloadDisciplinePdfs();
      if (files.length === 1 && lastCreatedId) {
        showPdfNote(`${files[0].name} importado.`);
      } else {
        showPdfNote(`${files.length} PDFs importados.`);
      }
    } catch {
      showPdfNote('Não foi possível ler um dos ficheiros PDF.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleCreateStylusNotebook = async (template: PdfPageTemplate = 'dotted') => {
    if (!selectedDiscipline || pdfBusy) return;
    setShowNotebookMenu(false);
    setPdfBusy(true);
    try {
      const templateLabels: Record<PdfPageTemplate, string> = {
        dotted: 'Pontilhado',
        grid: 'Quadriculado',
        lined: 'Pautado',
        exercise: 'Exercício',
        blank: 'Branco',
      };
      const prefix = template === 'exercise' ? 'Folha de exercício' : 'Caderno';
      const title = `${prefix} · ${selectedDiscipline.code}`;
      const { pdfBytes, pageCount } = await createBlankNotebookPdf(
        `${selectedDiscipline.name} (${selectedDiscipline.code})`,
        2,
        template
      );
      const created = await createPdfDocument({
        disciplineId: selectedDiscipline.id,
        name: `${title}.pdf`,
        pdfBytes,
        pageCount,
        initialLabel: `Caderno ${templateLabels[template].toLowerCase()} criado`,
      });
      await reloadDisciplinePdfs();
      setOpenPdfId(created.id);
    } finally {
      setPdfBusy(false);
    }
  };

  const handleMergeSelectedPdfs = async () => {
    if (!selectedDiscipline || selectedMergeIds.length < 2 || pdfBusy) return;
    setPdfBusy(true);
    try {
      const records = [];
      for (const id of selectedMergeIds) {
        const doc = await getPdfDocument(id);
        if (doc) records.push(doc);
      }
      if (records.length < 2) return;
      const merged = await mergePdfDocuments(
        records.map((r) => ({ pdfBytes: r.pdfBytes, annotations: r.annotations }))
      );
      const mergedName = `${selectedDiscipline.code} · Consolidado (${records.length} PDFs).pdf`;
      const created = await createPdfDocument({
        disciplineId: selectedDiscipline.id,
        name: mergedName,
        pdfBytes: merged.pdfBytes,
        pageCount: merged.pageCount,
        annotations: merged.annotations,
        initialLabel: `Fusão de ${records.length} documentos`,
      });
      setSelectedMergeIds([]);
      await reloadDisciplinePdfs();
      setOpenPdfId(created.id);
    } finally {
      setPdfBusy(false);
    }
  };

  const handleExportPdfSummary = async (docId: string) => {
    setPdfBusy(true);
    try {
      const doc = await getPdfDocument(docId);
      if (!doc) return;
      const baked = await exportAnnotatedPdf(doc.pdfBytes, doc.annotations);
      triggerPdfDownload(baked, doc.name);
      showPdfNote('PDF exportado.');
    } finally {
      setPdfBusy(false);
    }
  };

  const handleDeletePdf = async (docId: string) => {
    await deletePdfDocument(docId);
    setSelectedMergeIds((prev) => prev.filter((id) => id !== docId));
    await reloadDisciplinePdfs();
  };

  // Semester form state
  const [semName, setSemName] = useState('');
  const [semStart, setSemStart] = useState(getTodayIso());
  const [semEnd, setSemEnd] = useState(addDaysIso(getTodayIso(), 130));

  // Discipline form state
  const [discName, setDiscName] = useState('');
  const [discCode, setDiscCode] = useState('');
  const [discEcts, setDiscEcts] = useState(6);
  const [discTopicsRaw, setDiscTopicsRaw] = useState('');

  // Assessment form state
  const [assTitle, setAssTitle] = useState('');
  const [assType, setAssType] = useState<AssessmentType>('Frequência');
  const [assDate, setAssDate] = useState(addDaysIso(getTodayIso(), 14));
  const [assWeight, setAssWeight] = useState(40);

  const disciplineAssessments = useMemo(() => {
    if (!selectedDiscipline) return [];
    return store.academic.assessments
      .filter((a) => a.disciplineId === selectedDiscipline.id)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [store.academic.assessments, selectedDiscipline]);

  const activeErrorsByTopic = useMemo(() => {
    const map = new Map<string, { count: number; firstKey: string }>();
    if (!selectedDiscipline) return map;
    for (const item of store.reviewItems) {
      if (item.disciplineId !== selectedDiscipline.id || item.reviewStatus === 'Consolidado') {
        continue;
      }
      const key = item.topic.trim().toLowerCase();
      const existing = map.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(key, { count: 1, firstKey: item.key });
      }
    }
    return map;
  }, [store.reviewItems, selectedDiscipline]);

  const completedTopicsSet = useMemo(
    () => new Set(selectedDiscipline?.completedTopics ?? []),
    [selectedDiscipline]
  );

  const selectedTopicsDone = selectedDiscipline
    ? selectedDiscipline.topics.filter((t) => completedTopicsSet.has(t)).length
    : 0;
  const selectedTopicsTotal = selectedDiscipline?.topics.length ?? 0;
  const selectedTopicsPct =
    selectedTopicsTotal > 0 ? Math.round((selectedTopicsDone / selectedTopicsTotal) * 100) : 0;

  const targetAverage = store.academic.dream.targetAverage;
  const requiredForTarget = useMemo(
    () =>
      selectedDiscipline
        ? computeRequiredGrade(selectedDiscipline.id, store.academic.assessments, targetAverage)
        : null,
    [selectedDiscipline, store.academic.assessments, targetAverage]
  );
  const requiredForPass = useMemo(
    () =>
      selectedDiscipline
        ? computeRequiredGrade(selectedDiscipline.id, store.academic.assessments, 10)
        : null,
    [selectedDiscipline, store.academic.assessments]
  );

  const handleAddSemester = (e: React.FormEvent) => {
    e.preventDefault();
    if (!semName.trim()) return;
    store.addSemester(semName, semStart, semEnd);
    setSemName('');
    setSemesterModalOpen(false);
  };

  const handleAddDiscipline = (e: React.FormEvent) => {
    e.preventDefault();
    if (!discName.trim() || !activeSemester) return;
    const topics = discTopicsRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    store.addDiscipline({
      semesterId: activeSemester.id,
      name: discName,
      code: discCode || discName.slice(0, 3),
      ects: discEcts,
      topics,
    });
    setDiscName('');
    setDiscCode('');
    setDiscEcts(6);
    setDiscTopicsRaw('');
    onCloseNewDiscipline();
  };

  const handleAddAssessment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!assTitle.trim() || !selectedDiscipline) return;
    store.addAssessment({
      disciplineId: selectedDiscipline.id,
      title: assTitle,
      type: assType,
      date: assDate,
      weight: assWeight,
      maxScale: 20,
    });
    setAssTitle('');
    setAssWeight(40);
    setAssessmentModalOpen(false);
  };

  const handleAddTopic = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDiscipline || !newTopic.trim()) return;
    store.addTopicToDiscipline(selectedDiscipline.id, newTopic);
    setNewTopic('');
  };

  return (
    <div className="max-w-5xl mx-auto space-y-8">
      {/* Header + Semester selector */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold text-[var(--ink)] tracking-tight">Material</h1>

        <div className="flex items-center gap-2">
          <select
            aria-label="Selecionar semestre"
            value={activeSemester?.id ?? ''}
            onChange={(e) => store.setActiveSemester(e.target.value)}
            className="text-sm px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
          >
            {store.academic.semesters.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setSemesterModalOpen(true)}
            className="px-3 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] hover:border-[var(--border-strong)] whitespace-nowrap"
          >
            Novo semestre
          </button>
        </div>
      </div>

      {semesterDisciplines.length === 0 ? (
        <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-10 text-center space-y-3">
          <p className="text-sm text-[var(--ink-2)]">
            Este semestre ainda não tem disciplinas registadas.
          </p>
          <button
            type="button"
            onClick={onOpenNewDiscipline}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
          >
            <Plus className="w-4 h-4" />
            Adicionar primeira disciplina
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Discipline list (4 cols) */}
          <div className="lg:col-span-4 rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]">
            {semesterDisciplines.map((disc) => {
              const avg = computeDisciplineAverage(disc.id, store.academic.assessments);
              const doneTopics = disc.topics.filter((t) =>
                (disc.completedTopics ?? []).includes(t)
              ).length;
              const isSelected = selectedDiscipline?.id === disc.id;

              return (
                <button
                  key={disc.id}
                  type="button"
                  onClick={() => store.setSelectedDisciplineId(disc.id)}
                  className={`w-full text-left px-4 py-3.5 transition-colors flex items-center justify-between gap-3 ${
                    isSelected
                      ? 'bg-[var(--surface-subtle)]'
                      : 'hover:bg-[var(--surface-subtle)]/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--ink)] truncate">
                      {disc.name}
                    </div>
                    <div className="text-xs text-[var(--ink-3)] mt-0.5 tabular-nums">
                      {disc.code} · {disc.ects} ECTS
                      {disc.topics.length > 0 && ` · ${doneTopics}/${disc.topics.length} tópicos`}
                    </div>
                  </div>
                  <div className="font-mono-num text-sm font-medium text-[var(--ink)] shrink-0">
                    {avg !== null ? formatGradePt(avg) : '—'}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Selected discipline detail (8 cols) */}
          {selectedDiscipline && (
            <div className="lg:col-span-8 space-y-8">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-[var(--border)]">
                <div>
                  <div className="text-xs tabular-nums text-[var(--ink-3)]">
                    {selectedDiscipline.code} · {selectedDiscipline.ects} ECTS
                  </div>
                  <h2 className="text-xl font-semibold text-[var(--ink)] mt-0.5">
                    {selectedDiscipline.name}
                  </h2>
                  {requiredForTarget &&
                    requiredForTarget.status !== 'no_graded' &&
                    requiredForTarget.status !== 'no_remaining' && (
                      <div className="text-xs tabular-nums mt-1.5 text-[var(--ink-2)]">
                        {requiredForTarget.status === 'achieved' && (
                          <span className="text-[var(--ok)]">
                            Meta {formatGradePt(targetAverage)} garantida
                          </span>
                        )}
                        {requiredForTarget.status === 'possible' && (
                          <>
                            Precisa de{' '}
                            <span className="font-medium text-[var(--ink)]">
                              {formatGradePt(requiredForTarget.requiredGrade)}
                            </span>{' '}
                            nos {requiredForTarget.remainingWeight}% restantes para{' '}
                            {formatGradePt(targetAverage)}
                            {requiredForPass?.status === 'possible' &&
                              requiredForPass.requiredGrade !== null &&
                              requiredForPass.requiredGrade > 0 && (
                                <span className="text-[var(--ink-3)]">
                                  {' '}
                                  · {formatGradePt(requiredForPass.requiredGrade)} p/ aprovar
                                </span>
                              )}
                          </>
                        )}
                        {requiredForTarget.status === 'unreachable' && (
                          <>
                            <span className="text-[var(--warn)]">
                              Máximo possível: {formatGradePt(requiredForTarget.maxAchievable)} / 20
                            </span>
                            {requiredForPass?.status === 'possible' &&
                              requiredForPass.requiredGrade !== null && (
                                <span className="text-[var(--ink-3)]">
                                  {' '}
                                  · {formatGradePt(requiredForPass.requiredGrade)} p/ aprovar
                                </span>
                              )}
                          </>
                        )}
                      </div>
                    )}
                </div>
                <div className="flex items-center gap-4">
                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink-3)]">
                    <span>Meta semanal</span>
                    <input
                      type="number"
                      min={0.5}
                      max={20}
                      step={0.5}
                      value={selectedDiscipline.weeklyTargetHours ?? 2}
                      onChange={(e) =>
                        store.updateDisciplineWeeklyTarget(
                          selectedDiscipline.id,
                          Number(e.target.value)
                        )
                      }
                      aria-label="Meta semanal em horas"
                      className="w-14 text-right tabular-nums text-xs font-medium px-2 py-1 rounded-md border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)]"
                    />
                    <span>h</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      const id = selectedDiscipline.id;
                      store.deleteDiscipline(id);
                      deleteAllPdfsForDiscipline(id).catch(() => undefined);
                    }}
                    className="text-xs text-[var(--ink-3)] hover:text-[var(--err)] inline-flex items-center gap-1 py-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Remover
                  </button>
                </div>
              </div>

              {/* Phase 1: Centralized PDF & Digital Stylus Documents */}
              <section aria-label="Documentos PDF" className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">Documentos PDF</h3>
                    {pdfDocs.length > 0 && (
                      <span className="text-xs tabular-nums text-[var(--ink-3)]">
                        {pdfDocs.length}
                      </span>
                    )}
                    {pdfFeedback && (
                      <span className="text-xs text-[var(--accent)]">· {pdfFeedback}</span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {selectedMergeIds.length >= 2 && (
                      <button
                        type="button"
                        disabled={pdfBusy}
                        onClick={handleMergeSelectedPdfs}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-medium hover:bg-[var(--accent-hover)] whitespace-nowrap"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        Fundir ({selectedMergeIds.length})
                      </button>
                    )}

                    <div className="relative" ref={notebookMenuRef}>
                      <button
                        type="button"
                        disabled={pdfBusy}
                        onClick={() => setShowNotebookMenu((v) => !v)}
                        aria-expanded={showNotebookMenu}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ink-2)] hover:text-[var(--ink)] transition-colors whitespace-nowrap"
                      >
                        <PenTool className="w-3.5 h-3.5" />
                        Novo caderno
                        <ChevronDown className="w-3 h-3" />
                      </button>

                      {showNotebookMenu && (
                        <div className="absolute right-0 mt-1.5 w-44 rounded-lg border border-[var(--border)] bg-[var(--surface)] shadow-md py-1 z-20 text-xs">
                          {(
                            [
                              { id: 'dotted', label: 'Pontilhado' },
                              { id: 'grid', label: 'Quadriculado' },
                              { id: 'lined', label: 'Pautado' },
                              { id: 'exercise', label: 'Folha de exercício' },
                              { id: 'blank', label: 'Branco' },
                            ] as const
                          ).map((tpl) => (
                            <button
                              key={tpl.id}
                              type="button"
                              onClick={() => handleCreateStylusNotebook(tpl.id)}
                              className="w-full text-left px-3 py-1.5 text-[var(--ink)] hover:bg-[var(--surface-subtle)] transition-colors"
                            >
                              {tpl.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <input
                      ref={pdfFileInputRef}
                      type="file"
                      accept="application/pdf"
                      multiple
                      onChange={(e) => {
                        if (e.target.files) handleImportPdfFiles(e.target.files);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={pdfBusy}
                      onClick={() => pdfFileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      Importar PDF
                    </button>
                  </div>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingPdf(true);
                  }}
                  onDragLeave={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                      setIsDraggingPdf(false);
                    }
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingPdf(false);
                    if (e.dataTransfer.files?.length) {
                      handleImportPdfFiles(e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-xl border transition-colors ${
                    isDraggingPdf
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                      : 'border-[var(--border)] bg-[var(--surface)]'
                  }`}
                >
                  {pdfDocs.length === 0 ? (
                    <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm text-[var(--ink-2)]">
                      <span>
                        Arraste PDFs para aqui ou crie um caderno para anotar com caneta digital.
                      </span>
                      <button
                        type="button"
                        onClick={() => pdfFileInputRef.current?.click()}
                        className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 self-start sm:self-auto"
                      >
                        Escolher PDF
                      </button>
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border)]">
                      {pdfDocs.map((doc) => {
                        const checkedForMerge = selectedMergeIds.includes(doc.id);
                        return (
                          <div
                            key={doc.id}
                            className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/40 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {pdfDocs.length >= 2 && (
                                <input
                                  type="checkbox"
                                  checked={checkedForMerge}
                                  onChange={() =>
                                    setSelectedMergeIds((prev) =>
                                      prev.includes(doc.id)
                                        ? prev.filter((id) => id !== doc.id)
                                        : [...prev, doc.id]
                                    )
                                  }
                                  aria-label={`Selecionar ${doc.name} para fusão`}
                                  className="rounded border-[var(--border-strong)] accent-[var(--accent)] shrink-0"
                                />
                              )}
                              <FileText className="w-4 h-4 text-[var(--ink-3)] shrink-0" />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => setOpenPdfId(doc.id)}
                                  className="text-left text-sm font-medium text-[var(--ink)] hover:text-[var(--accent)] truncate block max-w-full transition-colors"
                                >
                                  {doc.name}
                                </button>
                                <div className="text-xs text-[var(--ink-3)] tabular-nums">
                                  {doc.pageCount} {doc.pageCount === 1 ? 'pág' : 'págs'} ·{' '}
                                  {formatBytesPt(doc.sizeBytes)} · v{doc.versionCount}
                                  {doc.annotationCount > 0
                                    ? ` · ${doc.annotationCount} ${
                                        doc.annotationCount === 1 ? 'anotação' : 'anotações'
                                      }`
                                    : ''}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setOpenPdfId(doc.id)}
                                className="text-xs font-medium text-[var(--accent)] hover:underline whitespace-nowrap"
                              >
                                Abrir
                              </button>
                              <button
                                type="button"
                                onClick={() => handleExportPdfSummary(doc.id)}
                                title="Exportar PDF com anotações"
                                className="p-1.5 rounded-md text-[var(--ink-3)] hover:text-[var(--ink)] transition-colors"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePdf(doc.id)}
                                aria-label={`Eliminar ${doc.name}`}
                                className="p-1.5 rounded-md text-[var(--ink-3)] hover:text-[var(--err)] transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </section>

              {/* Assessments table */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold text-[var(--ink)]">Avaliações</h3>
                  <button
                    type="button"
                    onClick={() => setAssessmentModalOpen(true)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Nova avaliação
                  </button>
                </div>

                {disciplineAssessments.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-6 text-sm text-[var(--ink-2)]">
                    Sem avaliações definidas. Crie uma avaliação para que o prazo surja no Plano e fique pronta para Correção.
                  </div>
                ) : (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--border)] text-xs text-[var(--ink-3)]">
                          <th className="py-2.5 px-4 font-medium">Avaliação</th>
                          <th className="py-2.5 px-3 font-medium">Data</th>
                          <th className="py-2.5 px-3 font-medium text-right">Peso</th>
                          <th className="py-2.5 px-3 font-medium text-right">Nota</th>
                          <th className="py-2.5 px-4 font-medium text-right">Ação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)] text-sm">
                        {disciplineAssessments.map((ass) => {
                          const { grade, errorCount } = computeAssessmentScore(ass);
                          return (
                            <tr
                              key={ass.id}
                              className="hover:bg-[var(--surface-subtle)]/40 transition-colors"
                            >
                              <td className="py-3 px-4">
                                <div className="font-medium text-[var(--ink)]">{ass.title}</div>
                                <div className="text-xs text-[var(--ink-3)]">
                                  {ass.type} · {ass.status}
                                  {errorCount > 0 ? ` · ${errorCount} erros` : ''}
                                </div>
                              </td>
                              <td className="py-3 px-3 font-mono-num text-xs text-[var(--ink-2)] whitespace-nowrap">
                                {formatShortDatePt(ass.date)}
                              </td>
                              <td className="py-3 px-3 font-mono-num text-xs text-[var(--ink-2)] text-right whitespace-nowrap">
                                {ass.weight}%
                              </td>
                              <td className="py-3 px-3 font-mono-num text-sm font-medium text-[var(--ink)] text-right whitespace-nowrap">
                                {grade !== null ? `${formatGradePt(grade)} / 20` : '—'}
                              </td>
                              <td className="py-3 px-4 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => store.navigateToCorrection(ass.id)}
                                  className="text-xs font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1"
                                >
                                  Corrigir
                                  <ArrowRight className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Verticalized syllabus checklist */}
              <section className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-baseline justify-between gap-3">
                    <h3 className="text-sm font-semibold text-[var(--ink)]">
                      Programa
                    </h3>
                    {selectedTopicsTotal > 0 && (
                      <span className="text-xs tabular-nums text-[var(--ink-3)]">
                        <span className="text-[var(--ink)] font-medium">
                          {selectedTopicsDone}/{selectedTopicsTotal}
                        </span>
                        {' · '}
                        <span className={selectedTopicsPct === 100 ? 'text-[var(--ok)] font-medium' : ''}>
                          {selectedTopicsPct}%
                        </span>
                      </span>
                    )}
                  </div>
                  {selectedTopicsTotal > 0 && (
                    <div
                      className="h-1 w-full rounded-full bg-[var(--surface-subtle)] overflow-hidden"
                      role="progressbar"
                      aria-label="Cobertura do programa"
                      aria-valuenow={selectedTopicsPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-200 ${
                          selectedTopicsPct === 100 ? 'bg-[var(--ok)]' : 'bg-[var(--accent)]'
                        }`}
                        style={{ width: `${selectedTopicsPct}%` }}
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 space-y-4">
                  {selectedDiscipline.topics.length === 0 ? (
                    <p className="text-sm text-[var(--ink-2)]">
                      Sem tópicos registados.
                    </p>
                  ) : (
                    <ul className="divide-y divide-[var(--border)]">
                      {selectedDiscipline.topics.map((topic) => {
                        const isDone = completedTopicsSet.has(topic);
                        const errInfo = activeErrorsByTopic.get(topic.trim().toLowerCase());
                        return (
                          <li
                            key={topic}
                            className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-3 text-sm"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <button
                                type="button"
                                onClick={() =>
                                  store.toggleTopicCompleted(selectedDiscipline.id, topic)
                                }
                                aria-label={
                                  isDone
                                    ? `Desmarcar tópico ${topic}`
                                    : `Marcar tópico ${topic} como estudado`
                                }
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                  isDone
                                    ? 'bg-[var(--ok)] border-[var(--ok)] text-white'
                                    : 'border-[var(--border-strong)] hover:border-[var(--accent)] bg-[var(--bg)]'
                                }`}
                              >
                                {isDone && <Check className="w-3 h-3" />}
                              </button>
                              <span
                                className={`truncate ${
                                  isDone ? 'line-through text-[var(--ink-3)]' : 'text-[var(--ink)]'
                                }`}
                              >
                                {topic}
                              </span>
                            </div>

                            <div className="flex items-center gap-3 shrink-0">
                              {errInfo && (
                                <button
                                  type="button"
                                  onClick={() => store.navigateToReview(errInfo.firstKey)}
                                  className="text-xs tabular-nums text-[var(--warn)] hover:underline whitespace-nowrap"
                                >
                                  {errInfo.count} {errInfo.count === 1 ? 'erro' : 'erros'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  store.removeTopicFromDiscipline(selectedDiscipline.id, topic)
                                }
                                aria-label={`Remover tópico ${topic}`}
                                className="p-1 text-[var(--ink-3)] hover:text-[var(--err)] transition-colors"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}

                  <form
                    onSubmit={handleAddTopic}
                    className="pt-3 border-t border-[var(--border)] flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={newTopic}
                      onChange={(e) => setNewTopic(e.target.value)}
                      placeholder="Adicionar tópico..."
                      className="flex-1 text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)] placeholder:text-[var(--ink-3)]"
                    />
                    <button
                      type="submit"
                      disabled={!newTopic.trim()}
                      className="px-3.5 py-2 rounded-lg border border-[var(--border)] text-xs font-medium text-[var(--ink)] hover:border-[var(--border-strong)] disabled:opacity-45 whitespace-nowrap"
                    >
                      Adicionar
                    </button>
                  </form>
                </div>
              </section>
            </div>
          )}
        </div>
      )}

      {/* New Semester Modal */}
      <Modal
        open={semesterModalOpen}
        onClose={() => setSemesterModalOpen(false)}
        title="Novo semestre"
        subtitle="O novo semestre passa a ser o contexto ativo."
      >
        <form onSubmit={handleAddSemester} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Nome do semestre
            </span>
            <input
              type="text"
              required
              value={semName}
              onChange={(e) => setSemName(e.target.value)}
              placeholder="Ex: 2.º Semestre 2026/27"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Início</span>
              <input
                type="date"
                value={semStart}
                onChange={(e) => setSemStart(e.target.value)}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Fim</span>
              <input
                type="date"
                value={semEnd}
                onChange={(e) => setSemEnd(e.target.value)}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setSemesterModalOpen(false)}
              className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
            >
              Criar semestre
            </button>
          </div>
        </form>
      </Modal>

      {/* New Discipline Modal */}
      <Modal
        open={openNewDiscipline}
        onClose={onCloseNewDiscipline}
        title="Nova disciplina"
        subtitle={activeSemester ? `Será criada em ${activeSemester.name}.` : undefined}
      >
        <form onSubmit={handleAddDiscipline} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Nome da disciplina
            </span>
            <input
              type="text"
              required
              value={discName}
              onChange={(e) => setDiscName(e.target.value)}
              placeholder="Ex: Sistemas Operativos"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Sigla</span>
              <input
                type="text"
                maxLength={8}
                value={discCode}
                onChange={(e) => setDiscCode(e.target.value)}
                placeholder="Ex: SO"
                className="w-full font-mono-num uppercase text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">ECTS</span>
              <input
                type="number"
                min={1}
                max={30}
                value={discEcts}
                onChange={(e) => setDiscEcts(Number(e.target.value))}
                className="w-full font-mono-num text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
          </div>
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">
              Tópicos iniciais (opcional, separados por vírgula)
            </span>
            <input
              type="text"
              value={discTopicsRaw}
              onChange={(e) => setDiscTopicsRaw(e.target.value)}
              placeholder="Processos, Concorrência, Memória"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCloseNewDiscipline}
              className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
            >
              Guardar disciplina
            </button>
          </div>
        </form>
      </Modal>

      {/* New Assessment Modal */}
      <Modal
        open={assessmentModalOpen}
        onClose={() => setAssessmentModalOpen(false)}
        title="Nova avaliação"
        subtitle={
          selectedDiscipline
            ? `${selectedDiscipline.name} — o prazo entra automaticamente no Plano.`
            : undefined
        }
      >
        <form onSubmit={handleAddAssessment} className="space-y-4">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Título</span>
            <input
              type="text"
              required
              value={assTitle}
              onChange={(e) => setAssTitle(e.target.value)}
              placeholder="Ex: Exame Normal"
              className="w-full text-sm px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
            />
          </label>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Tipo</span>
              <select
                value={assType}
                onChange={(e) => setAssType(e.target.value as AssessmentType)}
                className="w-full text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              >
                <option value="Frequência">Frequência</option>
                <option value="Exame">Exame</option>
                <option value="Mini-teste">Mini-teste</option>
                <option value="Trabalho">Trabalho</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Data</span>
              <input
                type="date"
                required
                value={assDate}
                onChange={(e) => setAssDate(e.target.value)}
                className="w-full font-mono-num text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-medium text-[var(--ink-2)] mb-1">Peso (%)</span>
              <input
                type="number"
                min={5}
                max={100}
                value={assWeight}
                onChange={(e) => setAssWeight(Number(e.target.value))}
                className="w-full font-mono-num text-sm px-2.5 py-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--ink)]"
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setAssessmentModalOpen(false)}
              className="px-4 py-2 text-sm text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-sm font-medium hover:bg-[var(--accent-hover)]"
            >
              Criar avaliação
            </button>
          </div>
        </form>
      </Modal>
      {/* Integrated Full-Screen PDF & Digital Stylus Studio */}
      {openPdfId && selectedDiscipline && (
        <PdfStudioModal
          documentId={openPdfId}
          disciplineId={selectedDiscipline.id}
          disciplineCode={selectedDiscipline.code}
          siblingPdfs={pdfDocs}
          stylusPrefs={store.uiPrefs.stylus}
          onUpdateStylusPrefs={store.updateStylusPrefs}
          onClose={() => setOpenPdfId(null)}
          onLibraryChanged={reloadDisciplinePdfs}
        />
      )}
    </div>
  );
}
