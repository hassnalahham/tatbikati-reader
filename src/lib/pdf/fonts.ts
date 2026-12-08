// Font embedding (fontkit) and shared text layout — PLAN.md §6.5.
// On-screen overlays and the exporter use the SAME files, metrics and wrapping rules,
// so text lands in the same place in the saved PDF.
import type { PDFDocument, PDFFont } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { FontFamily } from '../../store/types';

const FILES: Record<FontFamily, { regular: string; bold: string; italic: string; boldItalic: string }> = {
  sans: { regular: 'NotoSans-Regular.ttf', bold: 'NotoSans-Bold.ttf', italic: 'NotoSans-Italic.ttf', boldItalic: 'NotoSans-BoldItalic.ttf' },
  serif: { regular: 'NotoSerif-Regular.ttf', bold: 'NotoSerif-Bold.ttf', italic: 'NotoSerif-Italic.ttf', boldItalic: 'NotoSerif-BoldItalic.ttf' },
  mono: { regular: 'NotoSansMono-Regular.ttf', bold: 'NotoSansMono-Bold.ttf', italic: 'NotoSansMono-Regular.ttf', boldItalic: 'NotoSansMono-Bold.ttf' },
};

/** All bundled faces share these (OS/2 typo, USE_TYPO_METRICS set) — em units. */
export const FONT_ASCENT = 1.069;
export const FONT_DESCENT = 0.293;

export const FAMILY_LABEL: Record<FontFamily, string> = { sans: 'Sans (Noto Sans)', serif: 'Serif (Noto Serif)', mono: 'Mono (Noto Sans Mono)' };

export function cssFamily(f: FontFamily): string {
  return f === 'serif' ? "'Folio Serif', serif" : f === 'mono' ? "'Folio Mono', monospace" : "'Folio Sans', sans-serif";
}

/** Distance from the top of a line box (height = lineHeight·size) to the baseline, as CSS computes it. */
export function baselineFromTop(fontSize: number, lineHeight: number): number {
  return ((lineHeight - (FONT_ASCENT + FONT_DESCENT)) / 2 + FONT_ASCENT) * fontSize;
}

type FontLoader = (file: string) => Promise<Uint8Array>;

let loader: FontLoader = async (file) => {
  const res = await fetch(`${import.meta.env.BASE_URL}fonts/${file}`);
  if (!res.ok) throw new Error(`Font ${file} missing`);
  return new Uint8Array(await res.arrayBuffer());
};
const byteCache = new Map<string, Promise<Uint8Array>>();

/** Tests inject a file-system loader. */
export function setFontLoader(fn: FontLoader) {
  loader = fn;
  byteCache.clear();
}

export function loadFontBytes(file: string): Promise<Uint8Array> {
  let p = byteCache.get(file);
  if (!p) {
    p = loader(file);
    byteCache.set(file, p);
    p.catch(() => byteCache.delete(file));
  }
  return p;
}

export function fontFile(family: FontFamily, bold?: boolean, italic?: boolean): string {
  const f = FILES[family] ?? FILES.sans;
  return bold && italic ? f.boldItalic : bold ? f.bold : italic ? f.italic : f.regular;
}

const embedded = new WeakMap<PDFDocument, Map<string, Promise<PDFFont>>>();

export function embedFont(doc: PDFDocument, family: FontFamily, bold?: boolean, italic?: boolean): Promise<PDFFont> {
  let m = embedded.get(doc);
  if (!m) {
    doc.registerFontkit(fontkit);
    m = new Map();
    embedded.set(doc, m);
  }
  const file = fontFile(family, bold, italic);
  let p = m.get(file);
  if (!p) {
    p = loadFontBytes(file).then((bytes) => doc.embedFont(bytes, { subset: false }) /* pdf-lib subsetting drops Noto glyphs */);
    m.set(file, p);
  }
  return p;
}

export type Measure = (s: string) => number;

/**
 * Greedy word wrap mirroring CSS `white-space: pre-wrap; overflow-wrap: break-word`.
 * Explicit newlines always break. Trailing spaces "hang" (don't force a wrap).
 */
export function wrapText(text: string, maxWidth: number, measure: Measure): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    if (para === '') {
      out.push('');
      continue;
    }
    const tokens = para.match(/\S+\s*|\s+/g) ?? [para];
    let line = '';
    for (const tok of tokens) {
      if (line !== '' && measure((line + tok).trimEnd()) > maxWidth + 0.01) {
        out.push(line.trimEnd());
        line = '';
      }
      if (line === '' && measure(tok.trimEnd()) > maxWidth + 0.01) {
        // break an over-long word by characters
        let chunk = '';
        for (const ch of tok) {
          if (chunk && measure((chunk + ch).trimEnd()) > maxWidth + 0.01) {
            out.push(chunk);
            chunk = ch;
          } else chunk += ch;
        }
        line = chunk;
      } else line += tok;
    }
    out.push(line.trimEnd());
  }
  return out;
}
