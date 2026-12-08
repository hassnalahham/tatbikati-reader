// Signature image processing + saved-signature persistence — PLAN.md §6.6.
import { kvGet, kvSet } from './settings';
import { uid } from './util';

export interface SavedSignature {
  id: string;
  dataUrl: string;
  aspect: number;
  createdAt: number;
}

export const MAX_SAVED_SIGNATURES = 5;

export async function loadSignatures(): Promise<SavedSignature[]> {
  return kvGet<SavedSignature[]>('signatures', []);
}

export async function saveSignature(dataUrl: string, aspect: number): Promise<SavedSignature[]> {
  const list = await loadSignatures();
  const sig: SavedSignature = { id: uid('sig'), dataUrl, aspect, createdAt: Date.now() };
  const next = [sig, ...list].slice(0, MAX_SAVED_SIGNATURES);
  await kvSet('signatures', next);
  return next;
}

export async function deleteSignature(id: string): Promise<SavedSignature[]> {
  const next = (await loadSignatures()).filter((s) => s.id !== id);
  await kvSet('signatures', next);
  return next;
}

/** Bounding box of non-transparent pixels. */
export function alphaBounds(data: Uint8ClampedArray, w: number, h: number, threshold = 8) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > threshold) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** Trim a canvas to its painted pixels (+padding) → transparent PNG data URL & aspect. */
export function trimCanvas(src: HTMLCanvasElement, pad = 4): { dataUrl: string; aspect: number } | null {
  const ctx = src.getContext('2d', { willReadFrequently: true })!;
  const { data } = ctx.getImageData(0, 0, src.width, src.height);
  const b = alphaBounds(data, src.width, src.height);
  if (!b) return null;
  const out = document.createElement('canvas');
  out.width = b.w + pad * 2;
  out.height = b.h + pad * 2;
  out.getContext('2d')!.drawImage(src, b.x, b.y, b.w, b.h, pad, pad, b.w, b.h);
  return { dataUrl: out.toDataURL('image/png'), aspect: out.width / out.height };
}

/** Near-white → transparent (sensitivity 0..100). Also darkens the remaining ink slightly. */
export function removeBackground(img: HTMLImageElement | ImageBitmap, sensitivity: number): HTMLCanvasElement {
  const maxSide = 1600;
  const s = Math.min(1, maxSide / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, c.width, c.height);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  const cutoff = 255 - sensitivity * 1.6; // brighter than this → transparent
  const soft = 40;
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (lum >= cutoff) d[i + 3] = 0;
    else if (lum > cutoff - soft) d[i + 3] = Math.round(d[i + 3] * ((cutoff - lum) / soft));
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

export function imageFromSrc(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load image'));
    img.src = src;
  });
}

export function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

/** Normalise any image (webp, huge photos…) to PNG or JPEG suitable for pdf-lib. */
export async function normalizeImage(file: Blob): Promise<{ dataUrl: string; mime: 'image/png' | 'image/jpeg'; aspect: number }> {
  const src = await readFileAsDataUrl(file);
  const img = await imageFromSrc(src);
  const aspect = img.width / img.height || 1;
  if ((file.type === 'image/png' || file.type === 'image/jpeg') && Math.max(img.width, img.height) <= 3000) {
    return { dataUrl: src, mime: file.type as 'image/png' | 'image/jpeg', aspect };
  }
  const s = Math.min(1, 3000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return { dataUrl: c.toDataURL('image/png'), mime: 'image/png', aspect };
}

export const SCRIPT_FONTS = ['Great Vibes', 'Allura', 'Sacramento', 'Dancing Script'];

/** Render a typed name in a script font → trimmed transparent PNG. */
export async function renderTypedSignature(name: string, font: string, color: string) {
  await document.fonts.load(`96px "${font}"`);
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = `96px "${font}"`;
  const w = Math.ceil(ctx.measureText(name).width) + 80;
  c.width = Math.max(10, w);
  c.height = 200;
  ctx.font = `96px "${font}"`;
  ctx.fillStyle = color;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(name, 40, 130);
  return trimCanvas(c, 6);
}
