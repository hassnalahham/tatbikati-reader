// Pure text helpers (no pdf.js import → unit-testable): run grouping & search over text items.
import type { FontFamily, Rect } from '../../store/types';

export interface RawTextItem {
  str: string;
  transform: number[];
  width: number;
  height: number;
  fontName: string;
  hasEOL?: boolean;
}

export interface TextLine {
  str: string;
  x: number;
  x1: number;
  baseline: number;
  fontSize: number;
  fontName: string;
  rect: Rect;
}

function fontSizeOf(t: number[], height: number): number {
  return Math.hypot(t[2], t[3]) || height || 10;
}

const isHorizontal = (t: number[]) => Math.abs(t[1]) < 1e-3 && Math.abs(t[2]) < 1e-3 && t[0] > 0;

/** Merge adjacent items on the same baseline into editable lines (PLAN.md §6.4 step 1). */
export function groupLines(items: RawTextItem[]): TextLine[] {
  const usable = items.filter((it) => it.str && it.str.trim() !== '' && isHorizontal(it.transform));
  usable.sort((a, b) => {
    const dy = b.transform[5] - a.transform[5];
    if (Math.abs(dy) > 1) return dy;
    return a.transform[4] - b.transform[4];
  });
  const lines: TextLine[] = [];
  for (const it of usable) {
    const fs = fontSizeOf(it.transform, it.height);
    const x = it.transform[4];
    const y = it.transform[5];
    const last = lines[lines.length - 1];
    if (
      last &&
      Math.abs(last.baseline - y) < fs * 0.3 &&
      Math.abs(last.fontSize - fs) < Math.max(1, fs * 0.25) &&
      x >= last.x1 - fs * 0.5 &&
      x - last.x1 < fs * 1.2
    ) {
      const gap = x - last.x1;
      const needsSpace = gap > fs * 0.15 && !last.str.endsWith(' ') && !it.str.startsWith(' ');
      last.str += (needsSpace ? ' ' : '') + it.str;
      last.x1 = Math.max(last.x1, x + it.width);
    } else {
      lines.push({ str: it.str, x, x1: x + it.width, baseline: y, fontSize: fs, fontName: it.fontName, rect: { x: 0, y: 0, w: 0, h: 0 } });
    }
  }
  for (const l of lines) {
    l.str = l.str.replace(/\s+$/, '');
    l.rect = { x: l.x, y: l.baseline - l.fontSize * 0.28, w: Math.max(1, l.x1 - l.x), h: l.fontSize * 1.25 };
  }
  return lines.filter((l) => l.str.length > 0);
}

export function guessFamily(cssFamily: string | undefined, fontName: string | undefined): FontFamily {
  const s = `${cssFamily ?? ''} ${fontName ?? ''}`.toLowerCase();
  if (/mono|courier|consol/.test(s)) return 'mono';
  if (/sans|arial|helvet|verdana|calibri|segoe/.test(s)) return 'sans';
  if (/serif|times|georgia|garamond|roman|cambria|minion/.test(s)) return 'serif';
  return 'sans';
}

/** Rectangle (PDF space) covering characters [s, e) of an item. */
export function itemRangeRect(it: RawTextItem, s: number, e: number): Rect {
  const t = it.transform;
  const fs = fontSizeOf(t, it.height);
  const len = Math.max(1, it.str.length);
  if (isHorizontal(t)) {
    const x0 = t[4] + (it.width * s) / len;
    const x1 = t[4] + (it.width * e) / len;
    return { x: x0, y: t[5] - fs * 0.22, w: Math.max(0.5, x1 - x0), h: fs * 1.15 };
  }
  // rotated text: fall back to the item's bounding box
  const ux = t[0] / (Math.hypot(t[0], t[1]) || 1);
  const uy = t[1] / (Math.hypot(t[0], t[1]) || 1);
  const p0 = [t[4] + ux * ((it.width * s) / len), t[5] + uy * ((it.width * s) / len)];
  const p1 = [t[4] + ux * ((it.width * e) / len), t[5] + uy * ((it.width * e) / len)];
  const x = Math.min(p0[0], p1[0]) - fs * 0.6;
  const y = Math.min(p0[1], p1[1]) - fs * 0.6;
  return { x, y, w: Math.abs(p1[0] - p0[0]) + fs * 1.2, h: Math.abs(p1[1] - p0[1]) + fs * 1.2 };
}

export interface PageTextIndex {
  text: string;
  /** start offset in `text` of each item */
  starts: number[];
  items: RawTextItem[];
}

export function buildTextIndex(items: RawTextItem[]): PageTextIndex {
  let text = '';
  const starts: number[] = [];
  for (const it of items) {
    starts.push(text.length);
    text += it.str;
    if (it.hasEOL) text += ' ';
  }
  return { text, starts, items };
}

export interface PageMatch {
  start: number;
  end: number;
  rects: Rect[];
  snippet: string;
}

export function findInPage(index: PageTextIndex, query: string, caseSensitive: boolean): PageMatch[] {
  if (!query) return [];
  const hay = caseSensitive ? index.text : index.text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const out: PageMatch[] = [];
  let from = 0;
  while (true) {
    const at = hay.indexOf(needle, from);
    if (at < 0) break;
    const end = at + needle.length;
    const rects: Rect[] = [];
    for (let i = 0; i < index.items.length; i++) {
      const s0 = index.starts[i];
      const e0 = s0 + index.items[i].str.length;
      if (e0 <= at || s0 >= end) continue;
      rects.push(itemRangeRect(index.items[i], Math.max(0, at - s0), Math.min(e0, end) - s0));
    }
    const a = Math.max(0, at - 30);
    const snippet = (a > 0 ? '…' : '') + index.text.slice(a, end + 40).replace(/\s+/g, ' ') + (end + 40 < index.text.length ? '…' : '');
    if (rects.length) out.push({ start: at, end, rects, snippet });
    from = end;
  }
  return out;
}
