// Page rendering helpers — PLAN.md §6.3.
import type { RenderTask } from 'pdfjs-dist';
import { getPage, pdfjs } from './loader';

const MAX_CANVAS_PIXELS = 16_777_216; // ~4096², keeps WebView2 memory in check

export interface RenderHandle {
  promise: Promise<HTMLCanvasElement | null>;
  cancel(): void;
}

/**
 * Render a page into a *new* canvas (so the caller can swap it in when done → no flicker).
 * `scale` is css px per PDF point; rendering happens at scale × devicePixelRatio.
 */
export function renderPage(
  sourceId: string,
  index: number,
  scale: number,
  rotation: number,
  dpr = window.devicePixelRatio || 1,
): RenderHandle {
  let task: RenderTask | null = null;
  let cancelled = false;
  const promise = (async () => {
    const page = await getPage(sourceId, index);
    if (cancelled) return null;
    const vp = page.getViewport({ scale, rotation });
    let outScale = dpr;
    const px = vp.width * vp.height * dpr * dpr;
    if (px > MAX_CANVAS_PIXELS) outScale = Math.sqrt(MAX_CANVAS_PIXELS / (vp.width * vp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(vp.width * outScale));
    canvas.height = Math.max(1, Math.floor(vp.height * outScale));
    canvas.className = 'page-canvas';
    const ctx = canvas.getContext('2d', { alpha: false })!;
    task = page.render({
      canvas,
      canvasContext: ctx,
      viewport: vp,
      transform: outScale !== 1 ? [outScale, 0, 0, outScale, 0, 0] : undefined,
      annotationMode: pdfjs.AnnotationMode.ENABLE_FORMS,
      background: '#ffffff',
    } as Parameters<typeof page.render>[0]);
    try {
      await task.promise;
    } catch (e) {
      if ((e as { name?: string })?.name === 'RenderingCancelledException') return null;
      throw e;
    }
    return cancelled ? null : canvas;
  })();
  return {
    promise,
    cancel() {
      cancelled = true;
      task?.cancel();
    },
  };
}

// ---------- Thumbnails (low-res, cached as object URLs, limited concurrency) ----------

const thumbCache = new Map<string, string>();
const thumbPending = new Map<string, Promise<string>>();
const THUMB_CACHE_MAX = 400;
let active = 0;
const queue: (() => void)[] = [];

function schedule<T>(fn: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      active++;
      fn()
        .then(resolve, reject)
        .finally(() => {
          active--;
          queue.shift()?.();
        });
    };
    if (active < 2) run();
    else queue.push(run);
  });
}

export function renderThumbnail(sourceId: string, index: number, rotation: number, width: number): Promise<string> {
  const key = `${sourceId}:${index}:${rotation}:${Math.round(width)}`;
  const hit = thumbCache.get(key);
  if (hit) return Promise.resolve(hit);
  const pending = thumbPending.get(key);
  if (pending) return pending;
  const p = schedule(async () => {
    const page = await getPage(sourceId, index);
    const base = page.getViewport({ scale: 1, rotation });
    const scale = (width * Math.min(2, window.devicePixelRatio || 1)) / base.width;
    const vp = page.getViewport({ scale, rotation });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width);
    canvas.height = Math.ceil(vp.height);
    await page.render({
      canvas,
      canvasContext: canvas.getContext('2d')!,
      viewport: vp,
      background: '#ffffff',
    } as Parameters<typeof page.render>[0]).promise;
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    const url = blob ? URL.createObjectURL(blob) : '';
    thumbCache.set(key, url);
    if (thumbCache.size > THUMB_CACHE_MAX) {
      const [oldKey, oldUrl] = thumbCache.entries().next().value as [string, string];
      thumbCache.delete(oldKey);
      URL.revokeObjectURL(oldUrl);
    }
    return url;
  }).finally(() => thumbPending.delete(key));
  thumbPending.set(key, p);
  return p;
}

export function clearThumbnails(sourceId: string) {
  for (const [k, url] of thumbCache) {
    if (k.startsWith(sourceId + ':')) {
      URL.revokeObjectURL(url);
      thumbCache.delete(k);
    }
  }
}

/** Sample text & background colours inside a canvas region (device px). PLAN.md §6.4 step 3. */
export function sampleColors(
  canvas: HTMLCanvasElement,
  x: number,
  y: number,
  w: number,
  h: number,
): { text: string; bg: string } {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const fallback = { text: '#000000', bg: '#ffffff' };
  if (!ctx) return fallback;
  const pad = 2;
  const sx = Math.max(0, Math.floor(x - pad));
  const sy = Math.max(0, Math.floor(y - pad));
  const sw = Math.min(canvas.width - sx, Math.ceil(w + pad * 2));
  const sh = Math.min(canvas.height - sy, Math.ceil(h + pad * 2));
  if (sw <= 2 || sh <= 2) return fallback;
  let data: Uint8ClampedArray;
  try {
    data = ctx.getImageData(sx, sy, sw, sh).data;
  } catch {
    return fallback;
  }
  const key = (i: number) => ((data[i] >> 3) << 10) | ((data[i + 1] >> 3) << 5) | (data[i + 2] >> 3);
  // background = most common colour on the border
  const counts = new Map<number, { n: number; r: number; g: number; b: number }>();
  const addBorder = (px: number, py: number) => {
    const i = (py * sw + px) * 4;
    const k = key(i);
    const c = counts.get(k);
    if (c) c.n++;
    else counts.set(k, { n: 1, r: data[i], g: data[i + 1], b: data[i + 2] });
  };
  for (let px = 0; px < sw; px++) {
    addBorder(px, 0);
    addBorder(px, sh - 1);
  }
  for (let py = 0; py < sh; py++) {
    addBorder(0, py);
    addBorder(sw - 1, py);
  }
  let bg = { n: 0, r: 255, g: 255, b: 255 };
  for (const c of counts.values()) if (c.n > bg.n) bg = c;
  // text = average of the pixels farthest from the background
  const dists: { d: number; i: number }[] = [];
  for (let i = 0; i < data.length; i += 4) {
    const d = Math.abs(data[i] - bg.r) + Math.abs(data[i + 1] - bg.g) + Math.abs(data[i + 2] - bg.b);
    if (d > 60) dists.push({ d, i });
  }
  if (!dists.length) return { text: '#000000', bg: toHex(bg.r, bg.g, bg.b) };
  dists.sort((a, b) => b.d - a.d);
  const top = dists.slice(0, Math.max(1, Math.floor(dists.length * 0.25)));
  let r = 0, g = 0, b = 0;
  for (const { i } of top) {
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
  }
  return { text: toHex(r / top.length, g / top.length, b / top.length), bg: toHex(bg.r, bg.g, bg.b) };
}

function toHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}
