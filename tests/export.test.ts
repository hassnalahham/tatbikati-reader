// Round-trip: build a PDF, apply edits through the exporter, re-parse the output with pdf-lib.
import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDict, PDFDocument, PDFName, PDFRawStream, degrees } from 'pdf-lib';
import { exportDocument, subsetInput, type ExportInput } from '../src/lib/pdf/export';
import { setFontLoader } from '../src/lib/pdf/fonts';
import type { Edit, PageRef, SourceInfo } from '../src/store/types';

// 1×1 red PNG
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==';

beforeAll(() => {
  setFontLoader(async (f) => new Uint8Array(readFileSync(join(__dirname, '..', 'public', 'fonts', f))));
});

async function makeSource(id: string, pages: number, rotate = 0): Promise<SourceInfo> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pages; i++) {
    const p = doc.addPage([595, 842]);
    if (rotate) p.setRotation(degrees(rotate));
  }
  const form = doc.getForm();
  const tf = form.createTextField('name');
  tf.addToPage(doc.getPage(0), { x: 50, y: 700, width: 200, height: 20 });
  const bytes = await doc.save();
  return { id, name: `${id}.pdf`, bytes, pages: Array.from({ length: pages }, () => ({ view: [0, 0, 595, 842], rotate })), encrypted: false };
}

const refs = (src: SourceInfo): PageRef[] => src.pages.map((_, i) => ({ key: `${src.id}-${i}`, sourceId: src.id, sourceIndex: i, rotation: 0 }));

function allEdits(pageKey: string): Edit[] {
  const base = { pageKey, createdAt: 0 };
  return [
    { ...base, id: 't', kind: 'text', rect: { x: 72, y: 700, w: 200, h: 30 }, text: 'Héllo wörld ñ\nsecond line', fontFamily: 'sans', fontSize: 12, color: '#112233', align: 'left', lineHeight: 1.2, autoWidth: true, bold: true },
    { ...base, id: 'i', kind: 'image', rect: { x: 100, y: 100, w: 50, h: 50 }, dataUrl: PNG, mime: 'image/png' },
    { ...base, id: 's', kind: 'signature', rect: { x: 300, y: 100, w: 160, h: 50 }, dataUrl: PNG, rotation: 90 },
    { ...base, id: 'k', kind: 'ink', rect: { x: 0, y: 0, w: 100, h: 100 }, color: '#2563EB', width: 2, paths: [{ points: [[10, 10, 0.5], [50, 60, 0.5], [90, 20, 0.5]] }] },
    { ...base, id: 'h', kind: 'highlight', rect: { x: 72, y: 600, w: 100, h: 12 }, color: '#FDE047', quads: [{ x: 72, y: 600, w: 100, h: 12 }] },
    { ...base, id: 'r', kind: 'shape', shape: 'rect', rect: { x: 200, y: 200, w: 80, h: 40 }, stroke: '#DC2626', fill: null, strokeWidth: 2 },
    { ...base, id: 'e', kind: 'shape', shape: 'ellipse', rect: { x: 300, y: 200, w: 80, h: 40 }, stroke: '#DC2626', fill: '#ffffff', strokeWidth: 2 },
    { ...base, id: 'a', kind: 'shape', shape: 'arrow', rect: { x: 400, y: 200, w: 80, h: 40 }, stroke: '#000000', fill: null, strokeWidth: 2, ends: [0, 1, 1, 0] },
    { ...base, id: 'w', kind: 'whiteout', rect: { x: 10, y: 10, w: 30, h: 10 }, color: '#ffffff' },
    { ...base, id: 'x', kind: 'textReplace', rect: { x: 72, y: 500, w: 120, h: 15 }, original: 'Old', newText: 'New text', fontFamily: 'serif', fontSize: 12, color: '#000000', coverColor: '#ffffff', baselineOffset: 3.4 },
    { ...base, id: 'c', kind: 'check', rect: { x: 50, y: 50, w: 14, h: 14 }, color: '#000000' },
    { ...base, id: 'd', kind: 'date', rect: { x: 70, y: 50, w: 60, h: 14.4 }, value: '2026-12-08', color: '#000000' },
  ] as Edit[];
}

describe('exportDocument', () => {
  it('burns every edit type into an in-place save and keeps form fields', async () => {
    const src = await makeSource('a', 2);
    const pageOrder = refs(src);
    const input: ExportInput = { sources: { a: src }, mainSourceId: 'a', pageOrder, edits: allEdits(pageOrder[0].key), formValues: { name: 'Zoë Example' } };
    const { bytes, warnings } = await exportDocument(input);
    expect(warnings).toEqual([]);
    const out = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(2);
    expect(out.getForm().getTextField('name').getText()).toBe('Zoë Example');
    const objs = out.context.enumerateIndirectObjects().map(([, o]) => o);
    const dictOf = (o: unknown) => (o instanceof PDFDict ? o : o instanceof PDFRawStream ? o.dict : null);
    expect(objs.some((o) => dictOf(o)?.has(PDFName.of('FontFile2')))).toBe(true); // embedded TrueType subset
    expect(objs.some((o) => dictOf(o)?.get(PDFName.of('Subtype')) === PDFName.of('Image'))).toBe(true);
  });

  it('reorders, rotates, inserts blanks, merges and duplicates pages', async () => {
    const a = await makeSource('a', 3);
    const b = await makeSource('b', 2, 90);
    const ra = refs(a), rb = refs(b);
    const pageOrder: PageRef[] = [
      { ...ra[2], rotation: 90 },
      ra[0],
      { key: 'blank', sourceId: '', sourceIndex: -1, rotation: 0, blank: { w: 300, h: 400 } },
      rb[1],
      { ...ra[0], key: 'dup' },
    ];
    const input: ExportInput = { sources: { a, b }, mainSourceId: 'a', pageOrder, edits: allEdits('blank'), formValues: { name: 'x' } };
    const { bytes, warnings } = await exportDocument(input);
    expect(warnings.length).toBe(1); // form values can't survive a reorder
    const out = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(5);
    expect(out.getPage(0).getRotation().angle).toBe(90);
    expect(out.getPage(2).getSize()).toEqual({ width: 300, height: 400 });
    expect(out.getPage(3).getRotation().angle).toBe(90); // source /Rotate preserved
    // duplicated page must be a distinct page object
    expect(out.getPage(1).ref.toString()).not.toBe(out.getPage(4).ref.toString());
    expect(out.getPage(2).node.get(PDFName.of('Contents'))).toBeTruthy();
  });

  it('extracts a subset of pages', async () => {
    const a = await makeSource('a', 4);
    const order = refs(a);
    const input: ExportInput = { sources: { a }, mainSourceId: 'a', pageOrder: order, edits: [], formValues: {} };
    const { bytes } = await exportDocument(subsetInput(input, [order[1].key, order[3].key]));
    const out = await PDFDocument.load(bytes);
    expect(out.getPageCount()).toBe(2);
  });
});
