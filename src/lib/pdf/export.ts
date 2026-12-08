// Burn the edit model into a new PDF with pdf-lib — PLAN.md §6.7.
import {
  BlendMode,
  LineCapStyle,
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFImage,
  PDFOptionList,
  PDFPage,
  PDFRadioGroup,
  PDFTextField,
  degrees,
  rgb,
} from 'pdf-lib';
import type { Edit, FormValue, Id, PageRef, SourceInfo, TextEdit } from '../../store/types';
import { CHECK_PATH, CROSS_PATH, arrowHead, contentFrame, inkOutline, polygonToPath } from '../geometry';
import { dataUrlToBytes, hexToRgb01 } from '../util';
import { baselineFromTop, embedFont, wrapText } from './fonts';
import { normalizeRotation } from './coords';

export const HIGHLIGHT_OPACITY = 0.35;
export const DATE_LINE_HEIGHT = 1.2;

export interface ExportInput {
  sources: Record<Id, SourceInfo>;
  mainSourceId: Id;
  pageOrder: PageRef[];
  edits: Edit[];
  formValues: Record<string, FormValue>;
}

export interface ExportOptions {
  flattenForms?: boolean;
  /** Renders an (encrypted) source page to an image, unrotated, for the fallback path. */
  rasterize?: (sourceId: Id, index: number) => Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' }>;
}

export interface ExportResult {
  bytes: Uint8Array;
  warnings: string[];
  rasterized: boolean;
}

const color = (hex: string) => {
  const [r, g, b] = hexToRgb01(hex);
  return rgb(r, g, b);
};

async function loadSource(info: SourceInfo): Promise<PDFDocument | 'encrypted'> {
  try {
    return await PDFDocument.load(info.bytes, { updateMetadata: false });
  } catch (e) {
    const err = e as Error;
    if (err?.name === 'EncryptedPDFError' || /encrypt/i.test(err?.message ?? '')) return 'encrypted';
    throw e;
  }
}

export function isIdentityOrder(input: ExportInput): boolean {
  const main = input.sources[input.mainSourceId];
  return (
    !!main &&
    input.pageOrder.length === main.pages.length &&
    input.pageOrder.every((r, i) => !r.blank && r.sourceId === input.mainSourceId && r.sourceIndex === i)
  );
}

export async function exportDocument(input: ExportInput, opts: ExportOptions = {}): Promise<ExportResult> {
  const warnings: string[] = [];
  let rasterized = false;
  const loaded = new Map<Id, PDFDocument | 'encrypted'>();
  const getSrc = async (id: Id) => {
    if (!loaded.has(id)) loaded.set(id, await loadSource(input.sources[id]));
    return loaded.get(id)!;
  };

  const usedSources = new Set(input.pageOrder.filter((r) => !r.blank).map((r) => r.sourceId));
  let inPlace = isIdentityOrder(input);
  let out: PDFDocument;
  if (inPlace) {
    const main = await getSrc(input.mainSourceId);
    if (main === 'encrypted') inPlace = false;
    else out = main;
  }
  const pages = new Map<string, PDFPage>();

  if (inPlace) {
    const docPages = out!.getPages();
    input.pageOrder.forEach((ref, i) => {
      const p = docPages[i];
      if (ref.rotation) p.setRotation(degrees(normalizeRotation(p.getRotation().angle + ref.rotation)));
      pages.set(ref.key, p);
    });
  } else {
    out = await PDFDocument.create();
    // Batch-copy the first occurrence of each source page; duplicates get their own copy.
    const firstCopies = new Map<string, PDFPage>();
    for (const sid of usedSources) {
      const src = await getSrc(sid);
      if (src === 'encrypted') continue;
      const idx = [...new Set(input.pageOrder.filter((r) => !r.blank && r.sourceId === sid).map((r) => r.sourceIndex))];
      const copied = await out.copyPages(src, idx);
      idx.forEach((pi, k) => firstCopies.set(`${sid}:${pi}`, copied[k]));
    }
    const used = new Set<string>();
    for (const ref of input.pageOrder) {
      let page: PDFPage;
      if (ref.blank) {
        page = out.addPage([ref.blank.w, ref.blank.h]);
        if (ref.rotation) page.setRotation(degrees(ref.rotation));
      } else {
        const info = input.sources[ref.sourceId];
        const pinfo = info.pages[ref.sourceIndex];
        const src = await getSrc(ref.sourceId);
        if (src === 'encrypted') {
          if (!opts.rasterize) throw new Error('This file is encrypted and cannot be re-saved.');
          rasterized = true;
          const [x0, y0, x1, y1] = pinfo.view;
          const img = await opts.rasterize(ref.sourceId, ref.sourceIndex);
          const embedded = img.mime === 'image/jpeg' ? await out.embedJpg(img.bytes) : await out.embedPng(img.bytes);
          page = out.addPage([x1 - x0, y1 - y0]);
          page.setMediaBox(x0, y0, x1 - x0, y1 - y0);
          page.drawImage(embedded, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
        } else {
          const key = `${ref.sourceId}:${ref.sourceIndex}`;
          if (!used.has(key)) {
            page = firstCopies.get(key)!;
            used.add(key);
          } else {
            [page] = await out.copyPages(src, [ref.sourceIndex]);
          }
          out.addPage(page);
        }
        const rot = normalizeRotation(pinfo.rotate + ref.rotation);
        page.setRotation(degrees(rot));
      }
      pages.set(ref.key, page);
    }
  }
  const doc = out!;

  // ---------- Forms ----------
  const formEntries = Object.entries(input.formValues);
  if (formEntries.length || opts.flattenForms) {
    if (!inPlace) {
      if (formEntries.length) warnings.push('Form field values could not be kept because pages were reordered, merged or extracted.');
    } else {
      try {
        const form = doc.getForm();
        for (const [name, v] of formEntries) {
          try {
            const f = form.getField(name);
            if (f instanceof PDFTextField) f.setText(String(v ?? ''));
            else if (f instanceof PDFCheckBox) (v ? f.check() : f.uncheck());
            else if (f instanceof PDFRadioGroup) {
              if (v) f.select(String(v));
              else f.clear();
            } else if (f instanceof PDFDropdown || f instanceof PDFOptionList) {
              if (v) f.select(String(v));
              else f.clear();
            }
          } catch {
            warnings.push(`Couldn't fill field "${name}".`);
          }
        }
        try {
          form.updateFieldAppearances(await embedFont(doc, 'sans'));
        } catch {
          /* keep existing appearances */
        }
        if (opts.flattenForms) form.flatten();
      } catch {
        warnings.push('Form fields could not be updated.');
      }
    }
  }

  // ---------- Edits ----------
  const images = new Map<string, Promise<PDFImage>>();
  const embedImage = (dataUrl: string, mime: string) => {
    let p = images.get(dataUrl);
    if (!p) {
      const bytes = dataUrlToBytes(dataUrl);
      p = mime === 'image/jpeg' ? doc.embedJpg(bytes) : doc.embedPng(bytes);
      images.set(dataUrl, p);
    }
    return p;
  };

  // highlights sit under everything else (like a marker on paper) — matches on-screen layering
  const ordered = [...input.edits.filter((e) => e.kind === 'highlight'), ...input.edits.filter((e) => e.kind !== 'highlight')];
  for (const e of ordered) {
    const page = pages.get(e.pageKey);
    if (!page) continue;
    await drawEdit(doc, page, e, embedImage);
  }

  const bytes = await doc.save({ useObjectStreams: true });
  return { bytes, warnings, rasterized };
}

async function drawTextBlock(doc: PDFDocument, page: PDFPage, e: TextEdit) {
  const font = await embedFont(doc, e.fontFamily, e.bold, e.italic);
  const fs = e.fontSize;
  const measure = (s: string) => font.widthOfTextAtSize(s, fs);
  const f = contentFrame(e);
  const lines = e.autoWidth ? e.text.split('\n') : wrapText(e.text, f.cw, measure);
  const b0 = baselineFromTop(fs, e.lineHeight);
  lines.forEach((line, i) => {
    if (!line.trim()) return;
    const w = measure(line);
    const lx = e.align === 'center' ? (f.cw - w) / 2 : e.align === 'right' ? f.cw - w : 0;
    const [x, y] = f.toWorld(lx, f.ch - b0 - i * fs * e.lineHeight);
    page.drawText(line, { x, y, size: fs, font, color: color(e.color), opacity: e.opacity ?? 1, rotate: degrees(f.angle) });
  });
}

async function drawEdit(
  doc: PDFDocument,
  page: PDFPage,
  e: Edit,
  embedImage: (dataUrl: string, mime: string) => Promise<PDFImage>,
) {
  const op = e.opacity ?? 1;
  const r = e.rect;
  switch (e.kind) {
    case 'text':
      return drawTextBlock(doc, page, e);
    case 'image':
    case 'signature': {
      const mime = e.kind === 'image' ? e.mime : 'image/png';
      const img = await embedImage(e.dataUrl, mime);
      const f = contentFrame(e);
      const [x, y] = f.toWorld(0, 0);
      page.drawImage(img, { x, y, width: f.cw, height: f.ch, opacity: op, rotate: degrees(f.angle) });
      return;
    }
    case 'ink': {
      for (const p of e.paths) {
        const poly = inkOutline(p.points, e.width);
        const d = polygonToPath(poly, (x, y) => [x, -y]);
        if (d) page.drawSvgPath(d, { x: 0, y: 0, color: color(e.color), opacity: op });
      }
      return;
    }
    case 'highlight': {
      for (const q of e.quads) {
        page.drawRectangle({ x: q.x, y: q.y, width: q.w, height: q.h, color: color(e.color), opacity: e.opacity ?? HIGHLIGHT_OPACITY, blendMode: BlendMode.Multiply });
      }
      return;
    }
    case 'shape': {
      const sw = e.strokeWidth;
      const fill = e.fill ? color(e.fill) : undefined;
      if (e.shape === 'rect') {
        page.drawRectangle({
          x: r.x + sw / 2,
          y: r.y + sw / 2,
          width: Math.max(0, r.w - sw),
          height: Math.max(0, r.h - sw),
          borderColor: color(e.stroke),
          borderWidth: sw,
          color: fill,
          opacity: op,
          borderOpacity: op,
        });
      } else if (e.shape === 'ellipse') {
        page.drawEllipse({
          x: r.x + r.w / 2,
          y: r.y + r.h / 2,
          xScale: Math.max(0.1, r.w / 2 - sw / 2),
          yScale: Math.max(0.1, r.h / 2 - sw / 2),
          borderColor: color(e.stroke),
          borderWidth: sw,
          color: fill,
          opacity: op,
          borderOpacity: op,
        });
      } else {
        const [fx1, fy1, fx2, fy2] = e.ends ?? [0, 0, 1, 1];
        const x1 = r.x + fx1 * r.w, y1 = r.y + r.h - fy1 * r.h;
        const x2 = r.x + fx2 * r.w, y2 = r.y + r.h - fy2 * r.h;
        page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: sw, color: color(e.stroke), opacity: op, lineCap: LineCapStyle.Round });
        if (e.shape === 'arrow') {
          const head = arrowHead(x1, y1, x2, y2, sw);
          page.drawSvgPath(polygonToPath(head, (x, y) => [x, -y]), { x: 0, y: 0, color: color(e.stroke), opacity: op });
        }
      }
      return;
    }
    case 'whiteout':
      page.drawRectangle({ x: r.x, y: r.y, width: r.w, height: r.h, color: color(e.color), opacity: op });
      return;
    case 'textReplace': {
      page.drawRectangle({ x: r.x - 1, y: r.y - 1, width: r.w + 2, height: r.h + 2, color: color(e.coverColor), opacity: op });
      const font = await embedFont(doc, e.fontFamily, e.bold, e.italic);
      e.newText.split('\n').forEach((line, i) => {
        if (!line.trim()) return;
        page.drawText(line, { x: r.x, y: r.y + e.baselineOffset - i * e.fontSize * 1.2, size: e.fontSize, font, color: color(e.color), opacity: op });
      });
      return;
    }
    case 'check':
    case 'cross': {
      const paths = e.kind === 'check' ? CHECK_PATH : CROSS_PATH;
      const sw = Math.max(0.5, Math.min(r.w, r.h) * 0.12);
      const f = contentFrame(e);
      for (const pts of paths) {
        const d = pts.map(([fx, fy], i) => {
          const [x, y] = f.toWorld(fx * f.cw, (1 - fy) * f.ch);
          return `${i ? 'L' : 'M'}${x.toFixed(2)} ${(-y).toFixed(2)}`;
        }).join(' ');
        page.drawSvgPath(d, { x: 0, y: 0, borderColor: color(e.color), borderWidth: sw, borderLineCap: LineCapStyle.Round, borderOpacity: op });
      }
      return;
    }
    case 'date': {
      const f = contentFrame(e);
      const fs = f.ch / DATE_LINE_HEIGHT;
      const font = await embedFont(doc, 'sans');
      const [x, y] = f.toWorld(0, f.ch - baselineFromTop(fs, DATE_LINE_HEIGHT));
      page.drawText(e.value ?? '', { x, y, size: fs, font, color: color(e.color), opacity: op, rotate: degrees(f.angle) });
      return;
    }
  }
}

/** Build a PDF containing only some pages (for Extract). */
export function subsetInput(input: ExportInput, pageKeys: string[]): ExportInput {
  const keep = new Set(pageKeys);
  return {
    ...input,
    pageOrder: input.pageOrder.filter((r) => keep.has(r.key)),
    edits: input.edits.filter((e) => keep.has(e.pageKey)),
    formValues: {},
  };
}
