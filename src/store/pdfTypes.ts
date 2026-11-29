export type PdfTool =
  | 'select'
  | 'pen'
  | 'highlighter'
  | 'text'
  | 'shape'
  | 'note'
  | 'eraser';

export type PdfShapeKind = 'rect' | 'ellipse' | 'line' | 'arrow';

export type PdfPageTemplate = 'dotted' | 'grid' | 'lined' | 'exercise' | 'blank';

export interface InkPoint {
  x: number; // normalized 0..1 relative to page width
  y: number; // normalized 0..1 relative to page height
  pressure: number; // 0..1 stylus pressure (defaults to 0.5 for mouse)
}

export interface PdfStroke {
  id: string;
  tool: 'pen' | 'highlighter';
  color: string;
  width: number; // normalized baseline stroke width factor (px at 800px page width)
  points: InkPoint[];
}

export interface PdfTextBox {
  id: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  text: string;
  color: string;
  fontSize: number; // px at 800px page width
}

export interface PdfShapeItem {
  id: string;
  kind: PdfShapeKind;
  x1: number; // normalized 0..1
  y1: number; // normalized 0..1
  x2: number; // normalized 0..1
  y2: number; // normalized 0..1
  color: string;
  strokeWidth: number; // px at 800px page width
}

export interface PdfStickyNote {
  id: string;
  x: number; // normalized 0..1
  y: number; // normalized 0..1
  text: string;
  color: string;
  createdAt: string;
}

export interface PdfPageAnnotations {
  strokes: PdfStroke[];
  texts: PdfTextBox[];
  shapes: PdfShapeItem[];
  notes: PdfStickyNote[];
}

/** Keyed by 0-based page index string ("0", "1", ...) */
export type PdfAnnotationsMap = Record<string, PdfPageAnnotations>;

export interface PdfVersionSnapshot {
  id: string;
  savedAt: string;
  label: string;
  pageCount: number;
  sizeBytes: number;
  pdfBytes: ArrayBuffer;
  annotations: PdfAnnotationsMap;
}

export interface PdfDocumentRecord {
  id: string;
  disciplineId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  pageCount: number;
  sizeBytes: number;
  pdfBytes: ArrayBuffer;
  annotations: PdfAnnotationsMap;
  versions: PdfVersionSnapshot[];
}

export interface PdfDocumentSummary {
  id: string;
  disciplineId: string;
  name: string;
  createdAt: string;
  updatedAt: string;
  pageCount: number;
  sizeBytes: number;
  versionCount: number;
  annotationCount: number;
}

export function emptyPageAnnotations(): PdfPageAnnotations {
  return { strokes: [], texts: [], shapes: [], notes: [] };
}

export function countAnnotations(map: PdfAnnotationsMap): number {
  let total = 0;
  for (const page of Object.values(map)) {
    total +=
      page.strokes.length +
      page.texts.length +
      page.shapes.length +
      page.notes.length;
  }
  return total;
}

export function cloneAnnotationsMap(map: PdfAnnotationsMap): PdfAnnotationsMap {
  return JSON.parse(JSON.stringify(map)) as PdfAnnotationsMap;
}
