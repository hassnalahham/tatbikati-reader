// App-level commands shared by toolbar, menus, shortcuts and dialogs.
import { getActiveDoc, isDirty, useDocs } from '../store/documentStore';
import { useUi } from '../store/uiStore';
import * as ops from '../store/ops';
import type { DocumentState, Edit, PageRef, SourceInfo } from '../store/types';
import { PasswordRequiredError, destroySource, getPage, loadPdfProxy, openSource } from './pdf/loader';
import { clearThumbnails } from './pdf/render';
import { clearTextCache, detectHasText, getTextIndex } from './pdf/text';
import { findInPage } from './pdf/textModel';
import { exportDocument, subsetInput, type ExportOptions } from './pdf/export';
import { isTauri, joinPath, openPdfDialog, pickFolder, readPath, saveDialog, writePdf, type OpenedFile } from './files';
import { kvGet, kvSet, type RecentFile, type ViewMemory } from './settings';
import { baseName, stripPdfExt, uid } from './util';
import { normalizeRotation } from './pdf/coords';

const ui = () => useUi.getState();
const docs = () => useDocs.getState();

// ---------------------------------------------------------------- open

function askPassword(fileName: string, incorrect: boolean): Promise<string | null> {
  return new Promise((resolve) => ui().openDialog({ type: 'password', fileName, incorrect, resolve }));
}

async function openSourceInteractive(f: OpenedFile): Promise<SourceInfo | null> {
  let password: string | undefined;
  for (;;) {
    try {
      const { info } = await openSource(f.bytes, f.name, password);
      return info;
    } catch (e) {
      if (e instanceof PasswordRequiredError) {
        ui().set({ loading: false });
        const pw = await askPassword(f.name, password !== undefined);
        if (pw === null) return null;
        password = pw;
        ui().set({ loading: true });
        continue;
      }
      ui().openDialog({
        type: 'error',
        title: "This file couldn't be opened",
        message: `${f.name} is damaged or isn't a PDF that Tatbikati Reader can read.`,
        details: String((e as Error)?.message ?? e),
      });
      return null;
    }
  }
}

function newDocument(info: SourceInfo, path: string | null, name: string): DocumentState {
  return {
    id: uid('doc'),
    filePath: path,
    fileName: name,
    sources: { [info.id]: info },
    mainSourceId: info.id,
    pageOrder: info.pages.map((_, i) => ({ key: uid('pg'), sourceId: info.id, sourceIndex: i, rotation: 0 as const })),
    edits: [],
    formValues: {},
    past: [],
    future: [],
    backupDone: false,
    encrypted: info.encrypted,
    hasText: null,
    forceDirty: false,
  };
}

export async function openFiles(files: OpenedFile[]) {
  for (const f of files) await openFile(f);
}

export async function openFile(f: OpenedFile) {
  if (f.path) {
    const existing = docs().docs.find((d) => d.filePath && d.filePath.toLowerCase() === f.path!.toLowerCase());
    if (existing) {
      docs().setActive(existing.id);
      return;
    }
  }
  if (docs().docs.length >= 10) {
    ui().toast('Too many open documents — close a tab first.', 'error');
    return;
  }
  ui().set({ loading: true });
  try {
    const info = await openSourceInteractive(f);
    if (!info) return;
    const doc = newDocument(info, f.path, f.name);
    const s = ui().settings;
    let mem: ViewMemory | undefined;
    if (f.path && s.rememberView) mem = (await kvGet<Record<string, ViewMemory>>('views', {}))[f.path.toLowerCase()];
    docs().addDocument(doc);
    ui().set({ selection: [], editingId: null, thumbSelection: [], currentPage: 0, search: { ...ui().search, hits: [], current: -1 } });
    if (mem) ui().setZoom(mem.zoom, 'custom');
    else if (s.defaultZoom === '100') ui().setZoom(1, 'custom');
    else ui().setZoomMode(s.defaultZoom);
    ui().scrollToPage(mem ? Math.min(mem.page, doc.pageOrder.length - 1) : 0);
    if (f.path) addRecent(f.path, f.name);
    detectHasText(info.id, info.pages.length)
      .then((hasText) => docs().patchDocument(doc.id, { hasText }))
      .catch(() => docs().patchDocument(doc.id, { hasText: false }));
  } finally {
    ui().set({ loading: false });
  }
}

export async function openDialogAndLoad() {
  try {
    const files = await openPdfDialog(true);
    await openFiles(files);
  } catch (e) {
    ui().toast(`Couldn't open file: ${(e as Error).message ?? e}`, 'error');
  }
}

export async function openPaths(paths: string[]) {
  for (const p of paths) {
    try {
      await openFile({ path: p, name: baseName(p), bytes: await readPath(p) });
    } catch (e) {
      ui().toast(`Couldn't open ${baseName(p)}: ${(e as Error).message ?? e}`, 'error');
    }
  }
}

export function addRecent(path: string, name: string) {
  const list: RecentFile[] = [{ path, name, openedAt: Date.now() }, ...ui().recent.filter((r) => r.path.toLowerCase() !== path.toLowerCase())].slice(0, 10);
  ui().set({ recent: list });
  void kvSet('recent', list);
}

export function removeRecent(path: string) {
  const list = ui().recent.filter((r) => r.path !== path);
  ui().set({ recent: list });
  void kvSet('recent', list);
}

async function rememberView(d: DocumentState) {
  if (!d.filePath || !ui().settings.rememberView || d.id !== docs().activeId) return;
  const views = await kvGet<Record<string, ViewMemory>>('views', {});
  views[d.filePath.toLowerCase()] = { page: ui().currentPage, zoom: ui().zoom };
  const keys = Object.keys(views);
  if (keys.length > 200) delete views[keys[0]];
  await kvSet('views', views);
}

// ---------------------------------------------------------------- close

function askUnsaved(docId: string): Promise<'save' | 'discard' | 'cancel'> {
  return new Promise((resolve) => ui().openDialog({ type: 'unsaved', docId, resolve }));
}

export async function closeDocument(id: string): Promise<boolean> {
  const d = docs().docs.find((x) => x.id === id);
  if (!d) return true;
  if (isDirty(d)) {
    docs().setActive(id);
    const r = await askUnsaved(id);
    if (r === 'cancel') return false;
    if (r === 'save' && !(await saveDocument(id))) return false;
  }
  await rememberView(d);
  const latest = docs().docs.find((x) => x.id === id) ?? d;
  docs().removeDocument(id);
  for (const sid of Object.keys(latest.sources)) {
    clearThumbnails(sid);
    clearTextCache(sid);
    void destroySource(sid);
  }
  ui().set({ selection: [], editingId: null, thumbSelection: [], search: { ...ui().search, hits: [], current: -1 } });
  return true;
}

/** Returns true when all documents were closed (window may close). */
export async function closeAll(): Promise<boolean> {
  for (const d of [...docs().docs]) {
    if (!(await closeDocument(d.id))) return false;
  }
  return true;
}

// ---------------------------------------------------------------- save

async function rasterizePage(sourceId: string, index: number) {
  const page = await getPage(sourceId, index);
  const vp = page.getViewport({ scale: 2, rotation: 0 });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(vp.width);
  canvas.height = Math.ceil(vp.height);
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp, background: '#ffffff' } as Parameters<typeof page.render>[0]).promise;
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.92));
  if (!blob) throw new Error('Could not rasterize page');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: 'image/jpeg' as const };
}

export function exportOptions(): ExportOptions {
  return { flattenForms: ui().settings.flattenForms, rasterize: rasterizePage };
}

function confirmEncrypted(): Promise<boolean> {
  return new Promise((resolve) => ui().openDialog({ type: 'encrypted', resolve }));
}

export async function saveDocument(id?: string, saveAs = false): Promise<boolean> {
  const d = docs().docs.find((x) => x.id === (id ?? docs().activeId));
  if (!d || ui().saving) return false;
  // finish any in-progress inline text editing first
  (document.activeElement as HTMLElement | null)?.blur?.();
  await new Promise((r) => setTimeout(r, 0));
  const doc = docs().docs.find((x) => x.id === d.id)!;

  if (doc.encrypted && !saveAs) {
    if (!(await confirmEncrypted())) return false;
    saveAs = true;
  }
  let path = doc.filePath;
  if (saveAs || !path) {
    const suggested = doc.encrypted ? `${stripPdfExt(doc.fileName)} (unprotected).pdf` : doc.fileName;
    path = await saveDialog(path && !doc.encrypted ? path : suggested);
    if (!path) return false;
  }
  ui().set({ saving: true });
  try {
    const { bytes, warnings, rasterized } = await exportDocument(doc, exportOptions());
    const backup = isTauri && ui().settings.keepBackup && path === doc.filePath && !doc.backupDone;
    await writePdf(path, bytes, backup);
    const isDownload = path.startsWith('download:');
    const name = isDownload ? doc.fileName : baseName(path);
    await reloadAfterSave(doc.id, bytes, isDownload ? doc.filePath : path, name, backup || doc.backupDone);
    ui().toast(`Saved ${name}`);
    if (rasterized) ui().toast('Protected pages were saved as images in the unprotected copy.');
    for (const w of warnings) ui().toast(w);
    if (!isDownload) addRecent(path, name);
    return true;
  } catch (e) {
    const msg = String((e as Error)?.message ?? e);
    const locked = /denied|used by another|being used|lock/i.test(msg);
    ui().openDialog({
      type: 'error',
      title: "Couldn't save",
      message: locked ? 'The file is open in another program. Close it there, or save a copy with Save As.' : 'Something went wrong while saving.',
      details: msg,
      saveAs: () => void saveDocument(doc.id, true),
    });
    return false;
  } finally {
    ui().set({ saving: false });
  }
}

/** Saved bytes become the new source: edits are now baked in, history resets (PLAN.md §6.7). */
async function reloadAfterSave(docId: string, bytes: Uint8Array, path: string | null, name: string, backupDone: boolean) {
  const old = docs().docs.find((x) => x.id === docId);
  if (!old) return;
  const { info } = await openSource(bytes, name);
  const pageOrder: PageRef[] = info.pages.map((_, i) => ({ key: uid('pg'), sourceId: info.id, sourceIndex: i, rotation: 0 }));
  docs().patchDocument(docId, {
    filePath: path,
    fileName: name,
    sources: { [info.id]: info },
    mainSourceId: info.id,
    pageOrder,
    edits: [],
    formValues: {},
    past: [],
    future: [],
    backupDone,
    encrypted: false,
    forceDirty: false,
  });
  ui().set({ selection: [], editingId: null, thumbSelection: [], search: { ...ui().search, hits: [], current: -1 } });
  for (const sid of Object.keys(old.sources)) {
    clearThumbnails(sid);
    clearTextCache(sid);
    void destroySource(sid);
  }
}

// ---------------------------------------------------------------- edits / clipboard

export function deleteSelection() {
  const sel = ui().selection;
  if (!sel.length) return;
  docs().apply((s) => ops.removeEdits(s, sel));
  ui().select([]);
}

export function copySelection() {
  const d = getActiveDoc();
  if (!d) return;
  const set = new Set(ui().selection);
  ui().set({ clipboard: d.edits.filter((e) => set.has(e.id)) });
}

export function cutSelection() {
  copySelection();
  deleteSelection();
}

function cloneEdit(e: Edit, pageKey: string, dx: number, dy: number): Edit {
  const c = structuredClone(e) as Edit;
  c.id = uid('ed');
  c.pageKey = pageKey;
  c.createdAt = Date.now();
  const r = { ...c.rect, x: c.rect.x + dx, y: c.rect.y + dy };
  if (c.kind === 'ink') c.paths = c.paths.map((p) => ({ points: p.points.map(([x, y, pr]) => [x + dx, y + dy, pr]) }));
  if (c.kind === 'highlight') c.quads = c.quads.map((q) => ({ ...q, x: q.x + dx, y: q.y + dy }));
  c.rect = r;
  return c;
}

export function pasteClipboard(): boolean {
  const d = getActiveDoc();
  const clip = ui().clipboard;
  if (!d || !clip.length) return false;
  const target = d.pageOrder[ui().currentPage]?.key;
  if (!target) return false;
  const clones = clip.map((e) => cloneEdit(e, target, e.pageKey === target ? 10 : 0, e.pageKey === target ? -10 : 0));
  docs().apply((s) => ops.addEdits(s, clones));
  ui().select(clones.map((c) => c.id));
  ui().set({ clipboard: clones });
  return true;
}

export function duplicateSelection() {
  const d = getActiveDoc();
  if (!d) return;
  const set = new Set(ui().selection);
  const clones = d.edits.filter((e) => set.has(e.id)).map((e) => cloneEdit(e, e.pageKey, 10, -10));
  if (!clones.length) return;
  docs().apply((s) => ops.addEdits(s, clones));
  ui().select(clones.map((c) => c.id));
}

export function selectAllOnPage() {
  const d = getActiveDoc();
  if (!d) return;
  const key = d.pageOrder[ui().currentPage]?.key;
  ui().select(d.edits.filter((e) => e.pageKey === key).map((e) => e.id));
}

// ---------------------------------------------------------------- pages

/** Thumbnail multi-selection if any, else the current page. */
export function targetPageKeys(): string[] {
  const d = getActiveDoc();
  if (!d) return [];
  const sel = ui().thumbSelection.filter((k) => d.pageOrder.some((p) => p.key === k));
  if (sel.length) return sel;
  const cur = d.pageOrder[ui().currentPage];
  return cur ? [cur.key] : [];
}

export function rotatePages(delta: 90 | -90, keys = targetPageKeys()) {
  if (keys.length) docs().apply((s) => ops.rotatePages(s, keys, delta));
}

export function deletePages(keys = targetPageKeys()) {
  const d = getActiveDoc();
  if (!d || !keys.length) return;
  if (keys.length >= d.pageOrder.length) {
    ui().toast("A document needs at least one page — can't delete them all.", 'error');
    return;
  }
  docs().apply((s) => ops.deletePages(s, keys));
  ui().set({ thumbSelection: [] });
  ui().setCurrentPage(Math.min(ui().currentPage, d.pageOrder.length - keys.length - 1));
}

export function pageDisplaySize(d: DocumentState, ref: PageRef): { w: number; h: number } {
  if (ref.blank) {
    const rot = normalizeRotation(ref.rotation);
    return rot % 180 ? { w: ref.blank.h, h: ref.blank.w } : { ...ref.blank };
  }
  const p = d.sources[ref.sourceId].pages[ref.sourceIndex];
  const w = p.view[2] - p.view[0];
  const h = p.view[3] - p.view[1];
  return normalizeRotation(p.rotate + ref.rotation) % 180 ? { w: h, h: w } : { w, h };
}

export function insertBlankPage(where: 'before' | 'after', key?: string) {
  const d = getActiveDoc();
  if (!d) return;
  const k = key ?? d.pageOrder[ui().currentPage]?.key;
  const i = d.pageOrder.findIndex((p) => p.key === k);
  const ref = d.pageOrder[Math.max(0, i)];
  const size = ref ? pageDisplaySize(d, ref) : { w: 595.28, h: 841.89 };
  const at = where === 'before' ? Math.max(0, i) : i + 1;
  docs().apply((s) => ops.insertPages(s, at, [ops.blankPage(size.w, size.h)]));
  ui().scrollToPage(at);
}

export function duplicatePage(key: string) {
  docs().apply((s) => ops.duplicatePage(s, key));
}

export function movePages(keys: string[], to: number) {
  docs().apply((s) => ops.movePages(s, keys, to));
}

// ---------------------------------------------------------------- merge / extract

export async function loadForMerge(files: OpenedFile[]): Promise<{ file: OpenedFile; info: SourceInfo }[]> {
  const out: { file: OpenedFile; info: SourceInfo }[] = [];
  for (const f of files) {
    try {
      const info = await openSourceInteractive(f);
      if (info) out.push({ file: f, info });
    } catch (e) {
      ui().toast(`Couldn't add ${f.name}: ${(e as Error).message}`, 'error');
    }
  }
  return out;
}

export function mergeSources(items: { file: OpenedFile; info: SourceInfo }[], mode: 'current' | 'new') {
  if (!items.length) return;
  const refsFor = (info: SourceInfo): PageRef[] =>
    info.pages.map((_, i) => ({ key: uid('pg'), sourceId: info.id, sourceIndex: i, rotation: 0 as const }));
  const d = getActiveDoc();
  if (mode === 'current' && d) {
    const sources = { ...d.sources };
    for (const it of items) sources[it.info.id] = it.info;
    docs().patchDocument(d.id, { sources });
    const refs = items.flatMap((it) => refsFor(it.info));
    docs().apply((s) => ops.insertPages(s, s.pageOrder.length, refs), { docId: d.id });
    ui().toast(`Added ${refs.length} page${refs.length === 1 ? '' : 's'}`);
    return;
  }
  const [first, ...rest] = items;
  const doc = newDocument(first.info, null, 'Merged.pdf');
  for (const it of rest) {
    doc.sources[it.info.id] = it.info;
    doc.pageOrder = [...doc.pageOrder, ...refsFor(it.info)];
  }
  doc.encrypted = items.some((i) => i.info.encrypted);
  doc.forceDirty = true;
  docs().addDocument(doc);
  ui().set({ currentPage: 0, selection: [] });
  ui().setZoomMode('fit-width');
  ui().scrollToPage(0);
}

export async function extractPages(keys: string[], perPage: boolean, deleteAfter: boolean): Promise<boolean> {
  const d = getActiveDoc();
  if (!d || !keys.length) return false;
  const stem = stripPdfExt(d.fileName);
  const ordered = d.pageOrder.filter((p) => keys.includes(p.key));
  try {
    if (perPage) {
      const folder = await pickFolder();
      if (!folder) return false;
      ui().set({ saving: true });
      for (const ref of ordered) {
        const n = d.pageOrder.indexOf(ref) + 1;
        const { bytes } = await exportDocument(subsetInput(d, [ref.key]), exportOptions());
        await writePdf(joinPath(folder, `${stem}-p${n}.pdf`), bytes);
      }
    } else {
      const path = await saveDialog(`${stem}-extract.pdf`);
      if (!path) return false;
      ui().set({ saving: true });
      const { bytes } = await exportDocument(subsetInput(d, ordered.map((r) => r.key)), exportOptions());
      await writePdf(path, bytes);
    }
    ui().toast(`Extracted ${ordered.length} page${ordered.length === 1 ? '' : 's'}`);
    if (deleteAfter) deletePages(ordered.map((r) => r.key));
    return true;
  } catch (e) {
    ui().toast(`Couldn't extract pages: ${(e as Error).message ?? e}`, 'error');
    return false;
  } finally {
    ui().set({ saving: false });
  }
}

// ---------------------------------------------------------------- search

let searchToken = 0;

export async function runSearch(query: string, caseSensitive: boolean) {
  const token = ++searchToken;
  const d = getActiveDoc();
  ui().set({ search: { query, caseSensitive, hits: [], current: -1, running: !!query && !!d } });
  if (!d || !query.trim()) return;
  const hits: { pageKey: string; pageIndex: number; rects: { x: number; y: number; w: number; h: number }[]; snippet: string }[] = [];
  let lastPush = performance.now();
  for (let i = 0; i < d.pageOrder.length; i++) {
    const ref = d.pageOrder[i];
    if (ref.blank) continue;
    let idx;
    try {
      idx = await getTextIndex(ref.sourceId, ref.sourceIndex);
    } catch {
      continue;
    }
    if (token !== searchToken) return;
    for (const m of findInPage(idx, query, caseSensitive)) hits.push({ pageKey: ref.key, pageIndex: i, rects: m.rects, snippet: m.snippet });
    if (performance.now() - lastPush > 150) {
      lastPush = performance.now();
      const cur = ui().search.current;
      ui().set({ search: { query, caseSensitive, hits: [...hits], current: cur < 0 && hits.length ? 0 : cur, running: true } });
      if (cur < 0 && hits.length) goToHit(0);
    }
  }
  if (token !== searchToken) return;
  const cur = ui().search.current;
  ui().set({ search: { query, caseSensitive, hits, current: hits.length ? Math.max(0, cur) : -1, running: false } });
  if (cur < 0 && hits.length) goToHit(0);
}

export function goToHit(i: number) {
  const { hits } = ui().search;
  if (!hits.length) return;
  const n = ((i % hits.length) + hits.length) % hits.length;
  const h = hits[n];
  ui().set({ search: { ...ui().search, current: n } });
  const r = h.rects[0];
  ui().scrollToPage(h.pageIndex, [r.x, r.y + r.h]);
}

export function clearSearch() {
  searchToken++;
  ui().set({ findOpen: false, search: { query: '', caseSensitive: ui().search.caseSensitive, hits: [], current: -1, running: false } });
}

// ---------------------------------------------------------------- print

export async function printDocument() {
  const d = getActiveDoc();
  if (!d) return;
  ui().set({ loading: true });
  try {
    const { bytes } = await exportDocument(d, exportOptions());
    const proxy = await loadPdfProxy(bytes);
    const imgs: string[] = [];
    for (let i = 1; i <= proxy.numPages; i++) {
      const page = await proxy.getPage(i);
      const vp = page.getViewport({ scale: 150 / 72 });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport: vp, intent: 'print', background: '#ffffff' } as Parameters<typeof page.render>[0]).promise;
      imgs.push(canvas.toDataURL('image/jpeg', 0.9));
      canvas.width = canvas.height = 0;
    }
    await proxy.loadingTask.destroy();
    const iframe = document.createElement('iframe');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
    document.body.appendChild(iframe);
    const idoc = iframe.contentDocument!;
    idoc.open();
    idoc.write(
      `<!doctype html><html><head><title>${d.fileName}</title><style>@page{margin:0}html,body{margin:0}img{display:block;width:100%;height:auto;page-break-after:always;break-after:page}img:last-child{page-break-after:auto;break-after:auto}</style></head><body>${imgs
        .map((src) => `<img src="${src}">`)
        .join('')}</body></html>`,
    );
    idoc.close();
    await new Promise((r) => setTimeout(r, 300));
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => iframe.remove(), 60_000);
  } catch (e) {
    ui().toast(`Couldn't print: ${(e as Error).message ?? e}`, 'error');
  } finally {
    ui().set({ loading: false });
  }
}

// ---------------------------------------------------------------- tabs

export function cycleTab(dir: 1 | -1) {
  const { docs: list, activeId } = docs();
  if (list.length < 2) return;
  const i = list.findIndex((d) => d.id === activeId);
  docs().setActive(list[(i + dir + list.length) % list.length].id);
  ui().set({ selection: [], editingId: null, thumbSelection: [], search: { ...ui().search, hits: [], current: -1 } });
}

export function switchTab(id: string) {
  if (id === docs().activeId) return;
  docs().setActive(id);
  ui().set({ selection: [], editingId: null, thumbSelection: [], currentPage: 0, search: { ...ui().search, hits: [], current: -1 } });
  ui().scrollToPage(0);
}
