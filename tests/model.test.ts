import { describe, expect, it } from 'vitest';
import { commitFrom, record, redo, undo } from '../src/lib/history';
import * as ops from '../src/store/ops';
import type { Edit, PageRef, Snapshot } from '../src/store/types';
import { groupLines, findInPage, buildTextIndex, type RawTextItem } from '../src/lib/pdf/textModel';
import { wrapText } from '../src/lib/pdf/fonts';
import { formatRanges, parseRanges, truncateMiddle } from '../src/lib/util';
import { alphaBounds } from '../src/lib/signatures';
import { contentFrame, withRect } from '../src/lib/geometry';

describe('history', () => {
  it('records, undoes and redoes', () => {
    let h = { past: [] as number[], present: 1, future: [] as number[] };
    h = record(h, 2);
    h = record(h, 3);
    h = undo(h);
    expect(h.present).toBe(2);
    h = redo(h);
    expect(h.present).toBe(3);
    h = undo(undo(h));
    expect(h.present).toBe(1);
    expect(undo(h)).toBe(h);
  });
  it('drops redo stack on new change and caps length', () => {
    let h = { past: [] as number[], present: 0, future: [] as number[] };
    for (let i = 1; i <= 250; i++) h = record(h, i);
    expect(h.past.length).toBe(200);
    h = undo(h);
    h = record(h, 999);
    expect(h.future).toEqual([]);
  });
  it('commitFrom coalesces a gesture into one entry', () => {
    const h = { past: [] as number[], present: 5, future: [] as number[] };
    const c = commitFrom(h, 1);
    expect(c.past).toEqual([1]);
    expect(c.present).toBe(5);
  });
});

const page = (k: string): PageRef => ({ key: k, sourceId: 's', sourceIndex: 0, rotation: 0 });
const box = (id: string, pageKey: string): Edit => ({ id, kind: 'whiteout', pageKey, rect: { x: 0, y: 0, w: 10, h: 10 }, createdAt: 0, color: '#fff' });

describe('snapshot ops', () => {
  const base: Snapshot = { pageOrder: [page('a'), page('b'), page('c'), page('d')], edits: [box('1', 'b'), box('2', 'c')], formValues: {} };
  it('moves pages and keeps edits attached by key', () => {
    const s = ops.movePages(base, ['b'], 4);
    expect(s.pageOrder.map((p) => p.key)).toEqual(['a', 'c', 'd', 'b']);
    expect(s.edits.find((e) => e.id === '1')!.pageKey).toBe('b');
    expect(ops.movePages(base, ['c', 'd'], 0).pageOrder.map((p) => p.key)).toEqual(['c', 'd', 'a', 'b']);
  });
  it('deletes pages with their edits but never the last page', () => {
    const s = ops.deletePages(base, ['b']);
    expect(s.pageOrder).toHaveLength(3);
    expect(s.edits.map((e) => e.id)).toEqual(['2']);
    expect(ops.deletePages(base, ['a', 'b', 'c', 'd'])).toBe(base);
  });
  it('rotates pages', () => {
    const s = ops.rotatePages(base, ['a'], -90);
    expect(s.pageOrder[0].rotation).toBe(270);
  });
  it('duplicates a page with its edits', () => {
    const s = ops.duplicatePage(base, 'b');
    expect(s.pageOrder).toHaveLength(5);
    expect(s.edits.filter((e) => e.pageKey === s.pageOrder[2].key)).toHaveLength(1);
  });
  it('moves edits and returns same object when nothing changes', () => {
    const s = ops.moveEditsBy(base, ['1'], 5, -5);
    expect(s.edits[0].rect).toEqual({ x: 5, y: -5, w: 10, h: 10 });
    expect(ops.removeEdits(base, ['nope'])).toBe(base);
  });
  it('withRect scales ink points with the box', () => {
    const ink: Edit = { id: 'i', kind: 'ink', pageKey: 'a', rect: { x: 0, y: 0, w: 10, h: 10 }, createdAt: 0, color: '#000', width: 1, paths: [{ points: [[10, 10, 0.5]] }] };
    const moved = withRect(ink, { x: 100, y: 100, w: 20, h: 20 });
    expect(moved.kind === 'ink' && moved.paths[0].points[0]).toEqual([120, 120, 0.5]);
  });
});

describe('content frame (rotated objects)', () => {
  it('unrotated: local origin is rect bottom-left', () => {
    const f = contentFrame({ rect: { x: 10, y: 20, w: 100, h: 50 } });
    expect(f.toWorld(0, 0)).toEqual([10, 20]);
    expect(f.angle).toBe(-0);
  });
  it('90°: content box is swapped and its bottom-left maps to the rect top-left', () => {
    const f = contentFrame({ rect: { x: 0, y: 0, w: 50, h: 100 }, rotation: 90 });
    expect(f.cw).toBe(100);
    expect(f.ch).toBe(50);
    const [x, y] = f.toWorld(0, 0);
    expect(x).toBeCloseTo(0, 6);
    expect(y).toBeCloseTo(100, 6);
  });
});

const item = (str: string, x: number, y: number, w: number, fs = 10): RawTextItem => ({ str, transform: [fs, 0, 0, fs, x, y], width: w, height: fs, fontName: 'f1' });

describe('text model', () => {
  it('groups items on the same baseline into lines', () => {
    const lines = groupLines([item('Hello', 10, 700, 25), item('world', 38, 700, 25), item('Next line', 10, 685, 45)]);
    expect(lines.map((l) => l.str)).toEqual(['Hello world', 'Next line']);
    expect(lines[0].x).toBe(10);
    expect(lines[0].x1).toBe(63);
    expect(lines[0].fontSize).toBe(10);
  });
  it('does not merge distant columns', () => {
    const lines = groupLines([item('Left', 10, 700, 20), item('Right', 300, 700, 25)]);
    expect(lines).toHaveLength(2);
  });
  it('finds matches across items and returns rects', () => {
    const idx = buildTextIndex([item('Invoice num', 10, 700, 55), item('ber 42', 65, 700, 30)]);
    const m = findInPage(idx, 'number', false);
    expect(m).toHaveLength(1);
    expect(m[0].rects).toHaveLength(2);
    expect(findInPage(idx, 'INVOICE', true)).toHaveLength(0);
    expect(findInPage(idx, 'INVOICE', false)).toHaveLength(1);
  });
});

describe('wrapText', () => {
  const measure = (s: string) => s.length * 10; // monospace 10pt per char
  it('wraps on spaces and keeps explicit newlines', () => {
    expect(wrapText('aaa bbb ccc', 75, measure)).toEqual(['aaa bbb', 'ccc']);
    expect(wrapText('a\n\nb', 100, measure)).toEqual(['a', '', 'b']);
  });
  it('breaks over-long words', () => {
    expect(wrapText('abcdefghij', 40, measure)).toEqual(['abcd', 'efgh', 'ij']);
  });
});

describe('utils', () => {
  it('parses and formats page ranges', () => {
    expect(parseRanges('1-3, 7, 9-10, 99', 10)).toEqual([0, 1, 2, 6, 8, 9]);
    expect(formatRanges([0, 1, 2, 6, 8, 9])).toBe('1-3, 7, 9-10');
  });
  it('truncates in the middle', () => {
    const t = truncateMiddle('a-very-long-contract-name.pdf', 24);
    expect(t.length).toBe(24);
    expect(t).toContain('…');
  });
  it('finds alpha bounds for signature trimming', () => {
    const w = 4, h = 3;
    const d = new Uint8ClampedArray(w * h * 4);
    d[(1 * w + 2) * 4 + 3] = 255;
    expect(alphaBounds(d, w, h)).toEqual({ x: 2, y: 1, w: 1, h: 1 });
    expect(alphaBounds(new Uint8ClampedArray(16), 2, 2)).toBeNull();
  });
});
