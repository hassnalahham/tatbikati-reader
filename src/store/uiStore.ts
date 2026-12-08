import { create } from 'zustand';
import type { Update } from '@tauri-apps/plugin-updater';
import type { Align, Edit, FontFamily, PendingPlacement, Rect, ShapeKind, StampKind, Tool } from './types';
import { DEFAULT_SETTINGS, kvSet, type RecentFile, type Settings } from '../lib/settings';
import { uid } from '../lib/util';

export type ZoomMode = 'fit-width' | 'fit-page' | 'custom';

export interface SearchHit {
  pageKey: string;
  pageIndex: number;
  rects: Rect[];
  snippet: string;
}

export interface Toast {
  id: string;
  message: string;
  kind: 'info' | 'error';
  details?: string;
}

export type DialogState =
  | { type: 'signature' }
  | { type: 'merge' }
  | { type: 'extract'; preselect?: string[] }
  | { type: 'settings'; tab?: 'general' | 'saving' | 'signatures' | 'about' }
  | { type: 'shortcuts' }
  | { type: 'unsaved'; docId: string; resolve: (r: 'save' | 'discard' | 'cancel') => void }
  | { type: 'password'; fileName: string; incorrect: boolean; resolve: (pw: string | null) => void }
  | { type: 'encrypted'; resolve: (ok: boolean) => void }
  | { type: 'editTextInfo' }
  | { type: 'update'; update: Update }
  | { type: 'error'; title: string; message: string; details?: string; saveAs?: () => void };

export interface ToolOptions {
  text: { fontFamily: FontFamily; fontSize: number; color: string; bold: boolean; italic: boolean; align: Align; lineHeight: number };
  ink: { color: string; width: number; opacity: number };
  shape: { shape: ShapeKind; stroke: string; fill: string | null; strokeWidth: number; opacity: number };
  highlight: { color: string };
  whiteout: { color: string };
  stamp: { kind: StampKind; color: string };
}

interface UiStore {
  tool: Tool;
  toolOpts: ToolOptions;
  zoom: number;
  zoomMode: ZoomMode;
  currentPage: number;
  scrollRequest: { index: number; nonce: number; point?: [number, number] } | null;
  selection: string[];
  editingId: string | null;
  sidebarOpen: boolean;
  sidebarTab: 'thumbs' | 'outline' | 'search';
  sidebarWidth: number;
  thumbSelection: string[];
  findOpen: boolean;
  search: { query: string; caseSensitive: boolean; hits: SearchHit[]; current: number; running: boolean };
  pending: PendingPlacement | null;
  dialog: DialogState | null;
  toasts: Toast[];
  loading: boolean;
  saving: boolean;
  settings: Settings;
  recent: RecentFile[];
  clipboard: Edit[];
  spaceHeld: boolean;
  dragOver: boolean;

  setTool(t: Tool): void;
  setToolOpts<K extends keyof ToolOptions>(k: K, patch: Partial<ToolOptions[K]>): void;
  setZoom(z: number, mode?: ZoomMode): void;
  setZoomMode(m: ZoomMode): void;
  setCurrentPage(i: number): void;
  scrollToPage(i: number, point?: [number, number]): void;
  select(ids: string[]): void;
  setEditing(id: string | null): void;
  toggleSidebar(): void;
  set(p: Partial<UiStore>): void;
  openDialog(d: DialogState): void;
  closeDialog(): void;
  toast(message: string, kind?: Toast['kind'], details?: string): void;
  dismissToast(id: string): void;
  updateSettings(p: Partial<Settings>): void;
}

export const ZOOM_MIN = 0.25;
export const ZOOM_MAX = 4;
export const ZOOM_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];

export const useUi = create<UiStore>((set, get) => ({
  tool: 'select',
  toolOpts: {
    text: { fontFamily: 'sans', fontSize: 12, color: '#000000', bold: false, italic: false, align: 'left', lineHeight: 1.2 },
    ink: { color: '#2563EB', width: 2, opacity: 1 },
    shape: { shape: 'rect', stroke: '#DC2626', fill: null, strokeWidth: 2, opacity: 1 },
    highlight: { color: '#FDE047' },
    whiteout: { color: '#FFFFFF' },
    stamp: { kind: 'check', color: '#000000' },
  },
  zoom: 1,
  zoomMode: 'fit-width',
  currentPage: 0,
  scrollRequest: null,
  selection: [],
  editingId: null,
  sidebarOpen: true,
  sidebarTab: 'thumbs',
  sidebarWidth: 200,
  thumbSelection: [],
  findOpen: false,
  search: { query: '', caseSensitive: false, hits: [], current: -1, running: false },
  pending: null,
  dialog: null,
  toasts: [],
  loading: false,
  saving: false,
  settings: DEFAULT_SETTINGS,
  recent: [],
  clipboard: [],
  spaceHeld: false,
  dragOver: false,

  setTool: (t) => set({ tool: t, selection: t === 'select' ? get().selection : [], editingId: null, pending: t === get().tool ? get().pending : null }),
  setToolOpts: (k, patch) => set((s) => ({ toolOpts: { ...s.toolOpts, [k]: { ...s.toolOpts[k], ...patch } } })),
  setZoom: (z, mode = 'custom') => set({ zoom: Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z)), zoomMode: mode }),
  setZoomMode: (m) => set({ zoomMode: m }),
  setCurrentPage: (i) => {
    if (get().currentPage !== i) set({ currentPage: i });
  },
  scrollToPage: (i, point) => set({ scrollRequest: { index: i, nonce: Math.random(), point } }),
  select: (ids) => set({ selection: ids }),
  setEditing: (id) => set({ editingId: id }),
  toggleSidebar: () => set((s) => ({ sidebarOpen: !s.sidebarOpen })),
  set: (p) => set(p),
  openDialog: (d) => set({ dialog: d }),
  closeDialog: () => set({ dialog: null }),
  toast: (message, kind = 'info', details) => {
    const id = uid('t');
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, kind, details }] }));
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 6000 : 3000);
  },
  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
  updateSettings: (p) => {
    const settings = { ...get().settings, ...p };
    set({ settings });
    void kvSet('settings', settings);
  },
}));
