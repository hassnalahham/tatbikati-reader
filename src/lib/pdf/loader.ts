// pdf.js setup + registry of open PDFDocumentProxy objects (kept out of the store: not serializable).
import * as pdfjs from 'pdfjs-dist';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { SourceInfo, SourcePageInfo, ViewBox } from '../../store/types';
import { uid } from '../util';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ASSET_BASE = `${import.meta.env.BASE_URL}pdfjs/`;

const proxies = new Map<string, PDFDocumentProxy>();
const pageCache = new Map<string, Promise<PDFPageProxy>>();

export class PasswordRequiredError extends Error {
  constructor(public incorrect: boolean) {
    super(incorrect ? 'Incorrect password' : 'Password required');
  }
}

export async function loadPdfProxy(bytes: Uint8Array, password?: string): Promise<PDFDocumentProxy> {
  const task = pdfjs.getDocument({
    data: bytes.slice(), // pdf.js transfers (detaches) the buffer, keep our copy intact
    password,
    cMapUrl: `${ASSET_BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${ASSET_BASE}standard_fonts/`,
    wasmUrl: `${ASSET_BASE}wasm/`,
    iccUrl: `${ASSET_BASE}iccs/`,
    isEvalSupported: false,
  } as Parameters<typeof pdfjs.getDocument>[0]);
  try {
    return await task.promise;
  } catch (e: unknown) {
    const err = e as { name?: string; code?: number };
    if (err?.name === 'PasswordException') {
      throw new PasswordRequiredError(err.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    }
    throw e;
  }
}

/** Cheap heuristic: the trailer of an encrypted file references /Encrypt. */
export function looksEncrypted(bytes: Uint8Array): boolean {
  const needle = [0x2f, 0x45, 0x6e, 0x63, 0x72, 0x79, 0x70, 0x74]; // "/Encrypt"
  outer: for (let i = bytes.length - needle.length; i >= 0; i--) {
    for (let j = 0; j < needle.length; j++) if (bytes[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

export async function openSource(
  bytes: Uint8Array,
  name: string,
  password?: string,
): Promise<{ info: SourceInfo; proxy: PDFDocumentProxy }> {
  const proxy = await loadPdfProxy(bytes, password);
  const id = uid('src');
  const pages: SourcePageInfo[] = [];
  const all = await Promise.all(Array.from({ length: proxy.numPages }, (_, i) => proxy.getPage(i + 1)));
  for (const p of all) pages.push({ view: [...p.view] as ViewBox, rotate: p.rotate });
  proxies.set(id, proxy);
  all.forEach((p, i) => pageCache.set(`${id}:${i}`, Promise.resolve(p)));
  return { info: { id, name, bytes, pages, encrypted: !!password || looksEncrypted(bytes) }, proxy };
}

export function getProxy(sourceId: string): PDFDocumentProxy | undefined {
  return proxies.get(sourceId);
}

export function getPage(sourceId: string, index: number): Promise<PDFPageProxy> {
  const key = `${sourceId}:${index}`;
  let p = pageCache.get(key);
  if (!p) {
    const proxy = proxies.get(sourceId);
    if (!proxy) return Promise.reject(new Error('Source not loaded'));
    p = proxy.getPage(index + 1);
    pageCache.set(key, p);
  }
  return p;
}

export async function destroySource(sourceId: string) {
  const proxy = proxies.get(sourceId);
  proxies.delete(sourceId);
  for (const k of [...pageCache.keys()]) if (k.startsWith(sourceId + ':')) pageCache.delete(k);
  await proxy?.loadingTask.destroy();
}

export { pdfjs };
