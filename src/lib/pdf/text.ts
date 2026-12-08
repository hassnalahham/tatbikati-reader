// pdf.js text extraction with caching + font info lookup for the Edit-text tool.
import type { TextContent } from 'pdfjs-dist/types/src/display/api';
import { getPage } from './loader';
import { buildTextIndex, groupLines, guessFamily, type PageTextIndex, type RawTextItem, type TextLine } from './textModel';
import type { FontFamily } from '../../store/types';

const contentCache = new Map<string, Promise<TextContent>>();
const indexCache = new Map<string, Promise<PageTextIndex>>();

export function getTextContent(sourceId: string, index: number): Promise<TextContent> {
  const key = `${sourceId}:${index}`;
  let p = contentCache.get(key);
  if (!p) {
    p = getPage(sourceId, index).then((page) => page.getTextContent());
    contentCache.set(key, p);
    p.catch(() => contentCache.delete(key));
  }
  return p;
}

function rawItems(tc: TextContent): RawTextItem[] {
  return (tc.items as unknown[]).filter((i): i is RawTextItem => typeof (i as RawTextItem).str === 'string');
}

export function getTextIndex(sourceId: string, index: number): Promise<PageTextIndex> {
  const key = `${sourceId}:${index}`;
  let p = indexCache.get(key);
  if (!p) {
    p = getTextContent(sourceId, index).then((tc) => buildTextIndex(rawItems(tc)));
    indexCache.set(key, p);
  }
  return p;
}

export interface EditableLine extends TextLine {
  family: FontFamily;
  bold: boolean;
  italic: boolean;
}

export async function getEditableLines(sourceId: string, index: number): Promise<EditableLine[]> {
  const [tc, page] = await Promise.all([getTextContent(sourceId, index), getPage(sourceId, index)]);
  const lines = groupLines(rawItems(tc));
  return lines.map((l) => {
    const style = tc.styles[l.fontName] as { fontFamily?: string } | undefined;
    let realName = '';
    let bold = false;
    let italic = false;
    try {
      const objs = page.commonObjs as unknown as { has(k: string): boolean; get(k: string): { name?: string; bold?: boolean; black?: boolean; italic?: boolean } };
      if (objs.has(l.fontName)) {
        const f = objs.get(l.fontName);
        realName = f?.name ?? '';
        bold = !!(f?.bold || f?.black) || /bold|black|heavy|semibold/i.test(realName);
        italic = !!f?.italic || /italic|oblique/i.test(realName);
      }
    } catch {
      /* font not loaded yet — fall back to style info */
    }
    return { ...l, family: guessFamily(style?.fontFamily, realName), bold, italic };
  });
}

/** Does the document have selectable text? Checks the first few pages. */
export async function detectHasText(sourceId: string, pageCount: number): Promise<boolean> {
  for (let i = 0; i < Math.min(3, pageCount); i++) {
    const tc = await getTextContent(sourceId, i);
    if (rawItems(tc).some((it) => it.str.trim().length > 0)) return true;
  }
  return false;
}

export function clearTextCache(sourceId: string) {
  for (const m of [contentCache, indexCache]) for (const k of [...m.keys()]) if (k.startsWith(sourceId + ':')) m.delete(k);
}
