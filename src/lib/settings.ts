// Persistent key/value storage: tauri-plugin-store (settings.json in app data) or localStorage.
import { isTauri } from './files';

type StoreLike = { get<T>(k: string): Promise<T | undefined>; set(k: string, v: unknown): Promise<void>; save(): Promise<void> };

let storePromise: Promise<StoreLike | null> | null = null;
function getStore(): Promise<StoreLike | null> {
  if (!storePromise) {
    storePromise = isTauri
      ? import('@tauri-apps/plugin-store')
          .then(({ load }) => load('settings.json', { autoSave: 200, defaults: {} }) as unknown as Promise<StoreLike>)
          .catch(() => null)
      : Promise.resolve(null);
  }
  return storePromise;
}

export async function kvGet<T>(key: string, fallback: T): Promise<T> {
  const store = await getStore();
  try {
    if (store) {
      const v = await store.get<T>(key);
      return v === undefined || v === null ? fallback : v;
    }
    const raw = localStorage.getItem(`folio:${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  const store = await getStore();
  try {
    if (store) {
      await store.set(key, value);
      return;
    }
    localStorage.setItem(`folio:${key}`, JSON.stringify(value));
  } catch {
    /* storage unavailable — settings just won't persist */
  }
}

export interface Settings {
  theme: 'system' | 'light' | 'dark';
  defaultZoom: 'fit-width' | 'fit-page' | '100';
  rememberView: boolean;
  stayInTool: boolean;
  keepBackup: boolean;
  flattenForms: boolean;
  dateFormat: string;
  signatureColor: string;
  editTextInfoSeen: boolean;
  defaultAppHintDismissed: boolean;
  /** "Skip this version" choice in the update dialog */
  skippedUpdateVersion: string;
  /** epoch ms — "Remind me later" snooze */
  updateRemindAfter: number;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark', // DESIGN.md §3.1: dark is the default (brand) theme
  defaultZoom: 'fit-width',
  rememberView: true,
  stayInTool: false,
  keepBackup: true,
  flattenForms: false,
  dateFormat: 'YYYY-MM-DD',
  signatureColor: '#111111',
  editTextInfoSeen: false,
  defaultAppHintDismissed: false,
  skippedUpdateVersion: '',
  updateRemindAfter: 0,
};

export interface RecentFile {
  path: string;
  name: string;
  openedAt: number;
}

export interface ViewMemory {
  page: number;
  zoom: number;
}
