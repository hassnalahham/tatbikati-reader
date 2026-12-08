// File access — PLAN.md §6.9. In Tauri we use dialog plugin + custom Rust commands
// (read_pdf / write_pdf, atomic write + .bak). In a plain browser (vite dev) we fall back to
// <input type=file> and downloads so the UI can be developed and tested without Rust.
import { baseName } from './util';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
/** Android/iOS app build: no updater, no default-app settings, files are content:// URIs. */
export const isMobile = isTauri && /Android|iPhone|iPad/i.test(navigator.userAgent);
/** Android Storage Access Framework URI (from the system file picker). */
export const isContentUri = (p: string) => /^content:\/\//i.test(p);

export interface OpenedFile {
  path: string | null;
  name: string;
  bytes: Uint8Array;
}

async function tauriCore() {
  return import('@tauri-apps/api/core');
}

export async function readPath(path: string): Promise<Uint8Array> {
  if (isContentUri(path)) {
    const { readFile } = await import('@tauri-apps/plugin-fs');
    return readFile(path);
  }
  const { invoke } = await tauriCore();
  const buf = await invoke<ArrayBuffer>('read_pdf', { path });
  return new Uint8Array(buf);
}

function pickBrowserFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.multiple = multiple;
    input.style.display = 'none';
    document.body.appendChild(input);
    let done = false;
    const finish = (files: File[]) => {
      if (done) return;
      done = true;
      input.remove();
      resolve(files);
    };
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));
    input.click();
  });
}

export async function fileToOpened(f: File): Promise<OpenedFile> {
  return { path: null, name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
}

export async function openPdfDialog(multiple = true): Promise<OpenedFile[]> {
  if (isTauri) {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const res = await open({ multiple, directory: false, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (!res) return [];
    const paths = Array.isArray(res) ? res : [res];
    return Promise.all(paths.map(async (p) => ({ path: p, name: baseName(p), bytes: await readPath(p) })));
  }
  const files = await pickBrowserFiles('application/pdf,.pdf', multiple);
  return Promise.all(files.map(fileToOpened));
}

export async function openImageDialog(): Promise<File | null> {
  const files = await pickBrowserFiles('image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp', false);
  return files[0] ?? null;
}

export async function saveDialog(defaultName: string): Promise<string | null> {
  if (!isTauri) return `download:${defaultName}`;
  const { save } = await import('@tauri-apps/plugin-dialog');
  const p = await save({ defaultPath: defaultName, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (!p) return null;
  if (isContentUri(p)) return p; // Android: the picker already created the document
  return /\.pdf$/i.test(p) ? p : `${p}.pdf`;
}

export async function pickFolder(): Promise<string | null> {
  if (!isTauri) return 'download:';
  if (isMobile) throw new Error('Choosing a folder isn’t supported on Android — extract the pages into one PDF instead.');
  const { open } = await import('@tauri-apps/plugin-dialog');
  const res = await open({ directory: true, multiple: false });
  return typeof res === 'string' ? res : null;
}

export function joinPath(dir: string, name: string) {
  if (dir.startsWith('download:')) return `download:${name}`;
  return dir.replace(/[\\/]+$/, '') + (dir.includes('\\') ? '\\' : '/') + name;
}

/** Writes atomically (tmp + rename) and optionally keeps `<file>.bak`. */
export async function writePdf(path: string, bytes: Uint8Array, backup = false): Promise<void> {
  if (path.startsWith('download:')) {
    const name = path.slice('download:'.length) || 'document.pdf';
    const blob = new Blob([bytes as BlobPart], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  if (isContentUri(path)) {
    // Android: no tmp+rename or .bak for picker URIs — the provider writes in place
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    await writeFile(path, bytes);
    return;
  }
  const { invoke } = await tauriCore();
  await invoke('write_pdf', bytes, { headers: { 'x-path': encodeURIComponent(path), 'x-backup': backup ? '1' : '0' } });
}

export async function getLaunchFiles(): Promise<string[]> {
  if (!isTauri || isMobile) return [];
  const { invoke } = await tauriCore();
  return invoke<string[]>('get_launch_files');
}

/** Is Tatbikati Reader the user's default app for .pdf? (null outside the desktop app) */
export async function isDefaultPdfApp(): Promise<boolean | null> {
  if (!isTauri || isMobile) return null;
  const { invoke } = await tauriCore();
  return invoke<boolean>('is_default_pdf_app').catch(() => null);
}

/** Opens Windows Settings › Default apps on Tatbikati Reader's page — Windows requires the user to confirm there. */
export async function openDefaultAppsSettings(): Promise<void> {
  const { invoke } = await tauriCore();
  await invoke('open_default_apps_settings');
}
