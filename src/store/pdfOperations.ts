import { degrees, PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import {
  cloneAnnotationsMap,
  countPageAnnotations,
  emptyPageAnnotations,
  PdfAnnotationsMap,
  PdfPageAnnotations,
  PdfPageTemplate,
  PdfSideSheetsMap,
} from './pdfTypes';
import { StylusStrokeMode } from './types';

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return { r: 0.1, g: 0.1, b: 0.1 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function inspectPdfPageCount(pdfBytes: ArrayBuffer): Promise<number> {
  const doc = await PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
  return doc.getPageCount();
}

function drawTemplateOnPage(
  page: PDFPage,
  template: PdfPageTemplate,
  font: PDFFont,
  headerTitle?: string
) {
  const w = page.getWidth();
  const h = page.getHeight();
  const margin = 42;

  if (headerTitle && headerTitle.trim()) {
    const safeTitle = headerTitle.trim().replace(/[^\x20-\xFF]/g, ' ').slice(0, 72);
    page.drawText(safeTitle, {
      x: margin,
      y: h - 44,
      size: 13,
      font,
      color: rgb(0.22, 0.23, 0.25),
    });
    page.drawLine({
      start: { x: margin, y: h - 54 },
      end: { x: w - margin, y: h - 54 },
      thickness: 0.6,
      color: rgb(0.84, 0.85, 0.87),
    });
  }

  const topY = headerTitle && headerTitle.trim() ? h - 76 : h - 50;

  if (template === 'lined') {
    for (let y = topY; y >= 50; y -= 24) {
      page.drawLine({
        start: { x: margin, y },
        end: { x: w - margin, y },
        thickness: 0.45,
        color: rgb(0.87, 0.88, 0.9),
      });
    }
  } else if (template === 'dotted') {
    for (let y = topY; y >= 50; y -= 20) {
      for (let x = margin + 2; x <= w - margin - 2; x += 20) {
        page.drawCircle({
          x,
          y,
          size: 0.7,
          color: rgb(0.77, 0.79, 0.82),
        });
      }
    }
  } else if (template === 'grid') {
    const step = 20;
    for (let y = topY; y >= 50; y -= step) {
      page.drawLine({
        start: { x: margin, y },
        end: { x: w - margin, y },
        thickness: 0.4,
        color: rgb(0.88, 0.89, 0.91),
      });
    }
    const bottomY = topY - Math.floor((topY - 50) / step) * step;
    for (let x = margin; x <= w - margin; x += step) {
      page.drawLine({
        start: { x, y: bottomY },
        end: { x, y: topY },
        thickness: 0.4,
        color: rgb(0.88, 0.89, 0.91),
      });
    }
  } else if (template === 'exercise') {
    // Portrait working-space shell: Statement zone + Dotted resolution grid + Final answer box
    const innerW = w - margin * 2;
    const stemH = 105;
    const answerH = 92;
    const gap = 16;

    const stemBottom = topY - stemH;
    const answerBottom = 48;
    const workTop = stemBottom - gap;
    const workBottom = answerBottom + answerH + gap;
    const workH = Math.max(200, workTop - workBottom);

    // 1. Enunciado / Tópico
    page.drawText('ENUNCIADO / OBJETIVO', {
      x: margin + 10,
      y: topY - 16,
      size: 7.5,
      font,
      color: rgb(0.5, 0.52, 0.56),
    });
    page.drawRectangle({
      x: margin,
      y: stemBottom,
      width: innerW,
      height: stemH,
      borderColor: rgb(0.78, 0.8, 0.84),
      borderWidth: 0.75,
    });

    // 2. Espaço de resolução (dotted working space)
    page.drawText('ESPACO DE RESOLUCAO', {
      x: margin + 10,
      y: workTop - 15,
      size: 7.5,
      font,
      color: rgb(0.5, 0.52, 0.56),
    });
    page.drawRectangle({
      x: margin,
      y: workBottom,
      width: innerW,
      height: workH,
      borderColor: rgb(0.78, 0.8, 0.84),
      borderWidth: 0.75,
    });
    for (let y = workTop - 28; y >= workBottom + 12; y -= 20) {
      for (let x = margin + 14; x <= w - margin - 14; x += 20) {
        page.drawCircle({
          x,
          y,
          size: 0.65,
          color: rgb(0.8, 0.82, 0.85),
        });
      }
    }

    // 3. Resposta / Verificação
    page.drawText('RESPOSTA / VERIFICACAO', {
      x: margin + 10,
      y: answerBottom + answerH - 16,
      size: 7.5,
      font,
      color: rgb(0.5, 0.52, 0.56),
    });
    page.drawRectangle({
      x: margin,
      y: answerBottom,
      width: innerW,
      height: answerH,
      borderColor: rgb(0.68, 0.7, 0.75),
      borderWidth: 0.9,
    });
  }
}

/**
 * Generates a clean portrait A4 study notebook PDF ready for stylus writing.
 */
export async function createBlankNotebookPdf(
  title: string,
  pageCount: number = 2,
  style: PdfPageTemplate = 'dotted'
): Promise<{ pdfBytes: ArrayBuffer; pageCount: number }> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const a4Width = 595.28;
  const a4Height = 841.89;
  const count = Math.max(1, Math.min(20, pageCount));

  for (let i = 0; i < count; i++) {
    const page = doc.addPage([a4Width, a4Height]);
    drawTemplateOnPage(page, style, font, i === 0 ? title : undefined);
  }

  const saved = await doc.save();
  return { pdfBytes: toArrayBuffer(saved), pageCount: count };
}

export async function appendBlankPageToPdf(
  pdfBytes: ArrayBuffer,
  template: PdfPageTemplate = 'dotted'
): Promise<{ pdfBytes: ArrayBuffer; pageCount: number }> {
  const doc = await PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const lastPage = doc.getPageCount() > 0 ? doc.getPage(doc.getPageCount() - 1) : null;
  const size: [number, number] = lastPage
    ? [lastPage.getWidth(), lastPage.getHeight()]
    : [595.28, 841.89];
  const newPage = doc.addPage(size);
  drawTemplateOnPage(newPage, template, font);

  const saved = await doc.save();
  return { pdfBytes: toArrayBuffer(saved), pageCount: doc.getPageCount() };
}

/**
 * Reorders pages according to `newOrder` (array of old 0-based indices)
 * and remaps page annotations so ink/text/notes move with their page.
 */
export async function reorderPdfPages(
  pdfBytes: ArrayBuffer,
  annotations: PdfAnnotationsMap,
  newOrder: number[]
): Promise<{ pdfBytes: ArrayBuffer; annotations: PdfAnnotationsMap; pageCount: number }> {
  const src = await PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
  const dst = await PDFDocument.create();
  const copied = await dst.copyPages(src, newOrder);
  copied.forEach((p) => dst.addPage(p));

  const nextAnnotations: PdfAnnotationsMap = {};
  newOrder.forEach((oldIndex, newIndex) => {
    const oldData = annotations[String(oldIndex)];
    if (oldData) {
      nextAnnotations[String(newIndex)] = JSON.parse(JSON.stringify(oldData)) as PdfPageAnnotations;
    }
  });

  const saved = await dst.save();
  return {
    pdfBytes: toArrayBuffer(saved),
    annotations: nextAnnotations,
    pageCount: dst.getPageCount(),
  };
}

/**
 * Rotates a single page by +90° or -90° and transforms normalized annotations on that page
 * so drawings/notes stay aligned with the rotated content.
 */
export async function rotatePdfPage(
  pdfBytes: ArrayBuffer,
  annotations: PdfAnnotationsMap,
  pageIndex: number,
  deltaDegrees: 90 | -90
): Promise<{ pdfBytes: ArrayBuffer; annotations: PdfAnnotationsMap }> {
  const doc = await PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
  const page = doc.getPage(pageIndex);
  const currentAngle = page.getRotation().angle;
  const nextAngle = (((currentAngle + deltaDegrees) % 360) + 360) % 360;
  page.setRotation(degrees(nextAngle));

  const nextAnnotations = cloneAnnotationsMap(annotations);
  const pageAnn = nextAnnotations[String(pageIndex)];
  if (pageAnn) {
    const transformPt = (x: number, y: number) =>
      deltaDegrees === 90 ? { x: 1 - y, y: x } : { x: y, y: 1 - x };

    pageAnn.strokes = pageAnn.strokes.map((s) => ({
      ...s,
      points: s.points.map((pt) => {
        const t = transformPt(pt.x, pt.y);
        return { ...pt, x: t.x, y: t.y };
      }),
    }));
    pageAnn.texts = pageAnn.texts.map((tb) => {
      const t = transformPt(tb.x, tb.y);
      return { ...tb, x: t.x, y: t.y };
    });
    pageAnn.shapes = pageAnn.shapes.map((sh) => {
      const t1 = transformPt(sh.x1, sh.y1);
      const t2 = transformPt(sh.x2, sh.y2);
      return { ...sh, x1: t1.x, y1: t1.y, x2: t2.x, y2: t2.y };
    });
    pageAnn.notes = pageAnn.notes.map((n) => {
      const t = transformPt(n.x, n.y);
      return { ...n, x: t.x, y: t.y };
    });
  }

  const saved = await doc.save();
  return {
    pdfBytes: toArrayBuffer(saved),
    annotations: nextAnnotations,
  };
}

export async function deletePdfPage(
  pdfBytes: ArrayBuffer,
  annotations: PdfAnnotationsMap,
  pageIndex: number
): Promise<{ pdfBytes: ArrayBuffer; annotations: PdfAnnotationsMap; pageCount: number }> {
  const doc = await PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
  const total = doc.getPageCount();
  if (total <= 1 || pageIndex < 0 || pageIndex >= total) {
    return { pdfBytes: pdfBytes.slice(0), annotations, pageCount: total };
  }
  doc.removePage(pageIndex);

  const nextAnnotations: PdfAnnotationsMap = {};
  let dstIdx = 0;
  for (let i = 0; i < total; i++) {
    if (i === pageIndex) continue;
    const oldData = annotations[String(i)];
    if (oldData) {
      nextAnnotations[String(dstIdx)] = JSON.parse(JSON.stringify(oldData)) as PdfPageAnnotations;
    }
    dstIdx += 1;
  }

  const saved = await doc.save();
  return {
    pdfBytes: toArrayBuffer(saved),
    annotations: nextAnnotations,
    pageCount: doc.getPageCount(),
  };
}

export async function extractPdfPages(
  pdfBytes: ArrayBuffer,
  annotations: PdfAnnotationsMap,
  selectedIndices: number[]
): Promise<{ pdfBytes: ArrayBuffer; annotations: PdfAnnotationsMap; pageCount: number }> {
  const sorted = [...new Set(selectedIndices)].sort((a, b) => a - b);
  return reorderPdfPages(pdfBytes, annotations, sorted);
}

export async function mergePdfDocuments(
  sources: Array<{ pdfBytes: ArrayBuffer; annotations?: PdfAnnotationsMap }>
): Promise<{ pdfBytes: ArrayBuffer; annotations: PdfAnnotationsMap; pageCount: number }> {
  const merged = await PDFDocument.create();
  const mergedAnnotations: PdfAnnotationsMap = {};
  let pageOffset = 0;

  for (const srcItem of sources) {
    const srcDoc = await PDFDocument.load(srcItem.pdfBytes.slice(0), { ignoreEncryption: true });
    const count = srcDoc.getPageCount();
    const indices = Array.from({ length: count }, (_, i) => i);
    const copied = await merged.copyPages(srcDoc, indices);
    copied.forEach((p) => merged.addPage(p));

    if (srcItem.annotations) {
      for (let i = 0; i < count; i++) {
        const ann = srcItem.annotations[String(i)];
        if (ann) {
          mergedAnnotations[String(pageOffset + i)] = JSON.parse(
            JSON.stringify(ann)
          ) as PdfPageAnnotations;
        }
      }
    }
    pageOffset += count;
  }

  const saved = await merged.save();
  return {
    pdfBytes: toArrayBuffer(saved),
    annotations: mergedAnnotations,
    pageCount: merged.getPageCount(),
  };
}

function bakeAnnotationsOntoPage(
  page: PDFPage,
  ann: PdfPageAnnotations,
  font: PDFFont,
  strokeMode: StylusStrokeMode
) {
  const { width, height } = page.getSize();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;

  // Map normalized screen coordinates (top-left origin 0..1) into PDF user space (bottom-left origin)
  const mapPoint = (nx: number, ny: number): { x: number; y: number } => {
    switch (rotation) {
      case 90:
        return { x: ny * width, y: nx * height };
      case 180:
        return { x: (1 - nx) * width, y: ny * height };
      case 270:
        return { x: (1 - ny) * width, y: (1 - nx) * height };
      default:
        return { x: nx * width, y: (1 - ny) * height };
    }
  };

  const visualWidth = rotation === 90 || rotation === 270 ? height : width;
  const scaleFactor = visualWidth / 800;

  // 1. Highlighter strokes first, then Pen strokes on top (matching live canvas layering)
  const orderedStrokes = [
    ...ann.strokes.filter((s) => s.tool === 'highlighter'),
    ...ann.strokes.filter((s) => s.tool === 'pen'),
  ];

  for (const stroke of orderedStrokes) {
    if (stroke.points.length === 0) continue;
    const c = hexToRgb(stroke.color);
    const color = rgb(c.r, c.g, c.b);
    const opacity = stroke.tool === 'highlighter' ? 0.32 : 0.96;

    if (stroke.points.length === 1) {
      const p = mapPoint(stroke.points[0].x, stroke.points[0].y);
      page.drawCircle({
        x: p.x,
        y: p.y,
        size: Math.max(0.8, stroke.width * scaleFactor * 0.5),
        color,
        opacity,
      });
      continue;
    }

    for (let i = 1; i < stroke.points.length; i++) {
      const a = stroke.points[i - 1];
      const b = stroke.points[i];
      const p1 = mapPoint(a.x, a.y);
      const p2 = mapPoint(b.x, b.y);
      const avgPressure = (a.pressure + b.pressure) / 2;
      const pressureMult =
        stroke.tool === 'highlighter' || strokeMode === 'uniform'
          ? 1
          : 0.55 + Math.min(1, Math.max(0.1, avgPressure)) * 0.9;
      page.drawLine({
        start: p1,
        end: p2,
        thickness: Math.max(0.8, stroke.width * scaleFactor * pressureMult),
        color,
        opacity,
      });
    }
  }

  // 2. Geometric Shapes
  for (const sh of ann.shapes) {
    const c = hexToRgb(sh.color);
    const color = rgb(c.r, c.g, c.b);
    const p1 = mapPoint(sh.x1, sh.y1);
    const p2 = mapPoint(sh.x2, sh.y2);
    const thickness = Math.max(1, sh.strokeWidth * scaleFactor);

    if (sh.kind === 'rect') {
      page.drawRectangle({
        x: Math.min(p1.x, p2.x),
        y: Math.min(p1.y, p2.y),
        width: Math.abs(p2.x - p1.x),
        height: Math.abs(p2.y - p1.y),
        borderColor: color,
        borderWidth: thickness,
      });
    } else if (sh.kind === 'ellipse') {
      page.drawEllipse({
        x: (p1.x + p2.x) / 2,
        y: (p1.y + p2.y) / 2,
        xScale: Math.abs(p2.x - p1.x) / 2,
        yScale: Math.abs(p2.y - p1.y) / 2,
        borderColor: color,
        borderWidth: thickness,
      });
    } else {
      page.drawLine({ start: p1, end: p2, thickness, color });
      if (sh.kind === 'arrow') {
        const angle = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const headLen = Math.max(7, thickness * 4.5);
        const left = {
          x: p2.x - headLen * Math.cos(angle - Math.PI / 6),
          y: p2.y - headLen * Math.sin(angle - Math.PI / 6),
        };
        const right = {
          x: p2.x - headLen * Math.cos(angle + Math.PI / 6),
          y: p2.y - headLen * Math.sin(angle + Math.PI / 6),
        };
        page.drawLine({ start: p2, end: left, thickness, color });
        page.drawLine({ start: p2, end: right, thickness, color });
      }
    }
  }

  // 3. Free Text Boxes
  for (const tb of ann.texts) {
    if (!tb.text.trim()) continue;
    const c = hexToRgb(tb.color);
    const color = rgb(c.r, c.g, c.b);
    const fontSize = Math.max(8, tb.fontSize * scaleFactor);
    const lines = tb.text.split('\n');
    const origin = mapPoint(tb.x, tb.y);
    lines.forEach((line, lineIdx) => {
      const safeLine = line.replace(/[^\x20-\xFF]/g, ' ');
      page.drawText(safeLine, {
        x: origin.x,
        y: origin.y - fontSize * (lineIdx + 1),
        size: fontSize,
        font,
        color,
      });
    });
  }

  // 4. Contextual Sticky Notes (compact callout box on exported PDF)
  for (const note of ann.notes) {
    const origin = mapPoint(note.x, note.y);
    const c = hexToRgb(note.color);
    const accent = rgb(c.r, c.g, c.b);
    const snippet = note.text.trim().replace(/[^\x20-\xFF]/g, ' ').slice(0, 64);
    const boxW = Math.min(180, Math.max(90, snippet.length * 4.6 + 18));
    const boxH = 22;
    const bx = Math.min(width - boxW - 8, Math.max(8, origin.x));
    const by = Math.min(height - boxH - 8, Math.max(8, origin.y - boxH));
    page.drawRectangle({
      x: bx,
      y: by,
      width: boxW,
      height: boxH,
      color: rgb(0.99, 0.97, 0.88),
      borderColor: accent,
      borderWidth: 0.9,
    });
    if (snippet) {
      page.drawText(snippet, {
        x: bx + 6,
        y: by + 7,
        size: 8.5,
        font,
        color: rgb(0.15, 0.16, 0.18),
      });
    }
  }
}

/**
 * Bakes all digital ink strokes, highlighter passes, shapes, text boxes, sticky notes,
 * and any written side sheets onto the real PDF binary for clean universal export.
 */
export async function exportAnnotatedPdf(
  pdfBytes: ArrayBuffer,
  annotations: PdfAnnotationsMap,
  sideSheets?: PdfSideSheetsMap,
  strokeMode: StylusStrokeMode = 'uniform'
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(pdfBytes.slice(0), { ignoreEncryption: true });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const originalPages = [...doc.getPages()];
  let insertedOffset = 0;

  originalPages.forEach((page, idx) => {
    const ann = annotations[String(idx)] ?? emptyPageAnnotations();
    bakeAnnotationsOntoPage(page, ann, font, strokeMode);

    // Insert any non-empty side sheets immediately after their paired PDF page
    const sheets = sideSheets?.[String(idx)] ?? [];
    const writtenSheets = sheets.filter((s) => countPageAnnotations(s.annotations) > 0);
    if (writtenSheets.length > 0) {
      const { width, height } = page.getSize();
      const rotation = ((page.getRotation().angle % 360) + 360) % 360;
      const visualW = rotation === 90 || rotation === 270 ? height : width;
      const visualH = rotation === 90 || rotation === 270 ? width : height;
      const sideW = Math.max(420, Math.round(visualW * 0.86));

      writtenSheets.forEach((sheet, sIdx) => {
        const insertAt = idx + 1 + insertedOffset;
        const sidePage = doc.insertPage(insertAt, [sideW, visualH]);
        insertedOffset++;
        const label =
          writtenSheets.length > 1
            ? `Folha ao lado · Pag. ${idx + 1} (${sIdx + 1}/${writtenSheets.length})`
            : `Folha ao lado · Pag. ${idx + 1}`;
        drawTemplateOnPage(sidePage, sheet.template, font, label);
        bakeAnnotationsOntoPage(sidePage, sheet.annotations, font, strokeMode);
      });
    }
  });

  return doc.save();
}

export function triggerPdfDownload(bytes: Uint8Array | ArrayBuffer, filename: string): void {
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const rawBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const copy = new Uint8Array(rawBytes.byteLength);
  copy.set(rawBytes);
  const blob = new Blob([copy.buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
