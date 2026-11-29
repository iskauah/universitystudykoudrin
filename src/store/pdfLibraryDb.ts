import {
  cloneAnnotationsMap,
  cloneSideSheetsMap,
  countAnnotations,
  PdfAnnotationsMap,
  PdfDocumentRecord,
  PdfDocumentSummary,
  PdfSideSheetsMap,
  PdfVersionSnapshot,
} from './pdfTypes';
import { createId } from './helpers';

const DB_NAME = 'caderno_pdf_workspace_v1';
const DB_VERSION = 1;
const STORE_NAME = 'documents';
const MAX_VERSIONS_PER_DOC = 10;

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('disciplineId', 'disciplineId', { unique: false });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      cachedDbPromise = null;
      reject(request.error ?? new Error('Erro ao abrir base de dados PDF.'));
    };
  });
  return cachedDbPromise;
}

function summarize(doc: PdfDocumentRecord): PdfDocumentSummary {
  return {
    id: doc.id,
    disciplineId: doc.disciplineId,
    name: doc.name,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    pageCount: doc.pageCount,
    sizeBytes: doc.sizeBytes,
    versionCount: doc.versions.length,
    annotationCount: countAnnotations(doc.annotations, doc.sideSheets),
  };
}

export async function listPdfSummariesByDiscipline(
  disciplineId: string
): Promise<PdfDocumentSummary[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('disciplineId');
    const req = index.getAll(disciplineId);
    req.onsuccess = () => {
      const docs = (req.result as PdfDocumentRecord[]) ?? [];
      docs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      resolve(docs.map(summarize));
    };
    req.onerror = () => reject(req.error);
  });
}

export async function getPdfDocument(id: string): Promise<PdfDocumentRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as PdfDocumentRecord | undefined) ?? null);
    req.onerror = () => reject(req.error);
  });
}

export async function createPdfDocument(input: {
  disciplineId: string;
  name: string;
  pdfBytes: ArrayBuffer;
  pageCount: number;
  annotations?: PdfAnnotationsMap;
  sideSheets?: PdfSideSheetsMap;
  initialLabel?: string;
}): Promise<PdfDocumentRecord> {
  const now = new Date().toISOString();
  const cleanBytes = input.pdfBytes.slice(0);
  const initialAnnotations = input.annotations ? cloneAnnotationsMap(input.annotations) : {};
  const initialSideSheets = input.sideSheets ? cloneSideSheetsMap(input.sideSheets) : {};
  const initialSnapshot: PdfVersionSnapshot = {
    id: createId('ver'),
    savedAt: now,
    label: input.initialLabel ?? 'Importação original',
    pageCount: input.pageCount,
    sizeBytes: cleanBytes.byteLength,
    pdfBytes: cleanBytes.slice(0),
    annotations: cloneAnnotationsMap(initialAnnotations),
    sideSheets: cloneSideSheetsMap(initialSideSheets),
  };

  const record: PdfDocumentRecord = {
    id: createId('pdf'),
    disciplineId: input.disciplineId,
    name: input.name.trim() || 'Documento.pdf',
    createdAt: now,
    updatedAt: now,
    pageCount: input.pageCount,
    sizeBytes: cleanBytes.byteLength,
    pdfBytes: cleanBytes,
    annotations: initialAnnotations,
    sideSheets: initialSideSheets,
    versions: [initialSnapshot],
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return record;
}

/**
 * Lightweight, zero-stutter auto-save for stylus strokes and side-sheet notes.
 * Updates annotations & sideSheets inside a single IDB readwrite transaction without
 * cloning multi-megabyte pdfBytes or version snapshots on the main thread.
 */
export async function savePdfAnnotationsQuietly(
  id: string,
  annotations: PdfAnnotationsMap,
  sideSheets?: PdfSideSheetsMap
): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const existing = getReq.result as PdfDocumentRecord | undefined;
      if (!existing) return;
      existing.annotations = annotations;
      if (sideSheets !== undefined) {
        existing.sideSheets = sideSheets;
      }
      existing.updatedAt = new Date().toISOString();
      store.put(existing);
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Saves modifications directly onto the original document in-place.
 * When `snapshotLabel` is provided, appends a new version to the document's history.
 */
export async function updatePdfDocumentInPlace(
  id: string,
  patch: {
    name?: string;
    pdfBytes?: ArrayBuffer;
    pageCount?: number;
    annotations?: PdfAnnotationsMap;
    sideSheets?: PdfSideSheetsMap;
    snapshotLabel?: string;
  }
): Promise<PdfDocumentRecord | null> {
  const existing = await getPdfDocument(id);
  if (!existing) return null;

  const now = new Date().toISOString();
  const nextBytes = patch.pdfBytes ? patch.pdfBytes.slice(0) : existing.pdfBytes.slice(0);
  const nextAnnotations = patch.annotations
    ? cloneAnnotationsMap(patch.annotations)
    : cloneAnnotationsMap(existing.annotations);
  const nextSideSheets =
    patch.sideSheets !== undefined
      ? cloneSideSheetsMap(patch.sideSheets)
      : cloneSideSheetsMap(existing.sideSheets);
  const nextPageCount = patch.pageCount ?? existing.pageCount;

  let nextVersions = [...existing.versions];
  if (patch.snapshotLabel) {
    const snap: PdfVersionSnapshot = {
      id: createId('ver'),
      savedAt: now,
      label: patch.snapshotLabel,
      pageCount: nextPageCount,
      sizeBytes: nextBytes.byteLength,
      pdfBytes: nextBytes.slice(0),
      annotations: cloneAnnotationsMap(nextAnnotations),
      sideSheets: cloneSideSheetsMap(nextSideSheets),
    };
    nextVersions = [snap, ...nextVersions].slice(0, MAX_VERSIONS_PER_DOC);
  }

  const updated: PdfDocumentRecord = {
    ...existing,
    name: patch.name !== undefined ? patch.name.trim() || existing.name : existing.name,
    updatedAt: now,
    pageCount: nextPageCount,
    sizeBytes: nextBytes.byteLength,
    pdfBytes: nextBytes,
    annotations: nextAnnotations,
    sideSheets: nextSideSheets,
    versions: nextVersions,
  };

  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(updated);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  return updated;
}

export async function restorePdfVersion(
  docId: string,
  versionId: string
): Promise<PdfDocumentRecord | null> {
  const existing = await getPdfDocument(docId);
  if (!existing) return null;
  const target = existing.versions.find((v) => v.id === versionId);
  if (!target) return null;

  return updatePdfDocumentInPlace(docId, {
    pdfBytes: target.pdfBytes.slice(0),
    pageCount: target.pageCount,
    annotations: cloneAnnotationsMap(target.annotations),
    sideSheets: cloneSideSheetsMap(target.sideSheets),
    snapshotLabel: `Restaurada: ${target.label}`,
  });
}

export async function deletePdfDocument(id: string): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteAllPdfsForDiscipline(disciplineId: string): Promise<void> {
  const summaries = await listPdfSummariesByDiscipline(disciplineId);
  for (const s of summaries) {
    await deletePdfDocument(s.id);
  }
}

export function formatBytesPt(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
