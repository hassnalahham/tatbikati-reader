import { create } from 'zustand';
import { HISTORY_LIMIT } from '../lib/history';
import type { DocumentState, Snapshot } from './types';

interface DocStore {
  docs: DocumentState[];
  activeId: string | null;
  txBase: { docId: string; snap: Snapshot } | null;

  addDocument(d: DocumentState): void;
  patchDocument(id: string, patch: Partial<DocumentState>): void;
  removeDocument(id: string): void;
  setActive(id: string | null): void;
  /** Apply a snapshot transform to a document. `record` (default true) pushes an undo entry. */
  apply(fn: (s: Snapshot, d: DocumentState) => Snapshot, opts?: { record?: boolean; docId?: string }): void;
  beginTx(docId?: string): void;
  commitTx(): void;
  cancelTx(): void;
  undo(): void;
  redo(): void;
}

const snap = (d: DocumentState): Snapshot => ({ pageOrder: d.pageOrder, edits: d.edits, formValues: d.formValues });
const same = (a: Snapshot, b: Snapshot) => a.pageOrder === b.pageOrder && a.edits === b.edits && a.formValues === b.formValues;

function pushPast(past: Snapshot[], s: Snapshot): Snapshot[] {
  const next = [...past, s];
  if (next.length > HISTORY_LIMIT) next.splice(0, next.length - HISTORY_LIMIT);
  return next;
}

export const useDocs = create<DocStore>((set, get) => ({
  docs: [],
  activeId: null,
  txBase: null,

  addDocument: (d) => set((st) => ({ docs: [...st.docs, d], activeId: d.id })),

  patchDocument: (id, patch) => set((st) => ({ docs: st.docs.map((d) => (d.id === id ? { ...d, ...patch } : d)) })),

  removeDocument: (id) =>
    set((st) => {
      const idx = st.docs.findIndex((d) => d.id === id);
      const docs = st.docs.filter((d) => d.id !== id);
      let activeId = st.activeId;
      if (activeId === id) activeId = docs[Math.min(idx, docs.length - 1)]?.id ?? null;
      return { docs, activeId };
    }),

  setActive: (id) => set({ activeId: id }),

  apply: (fn, opts = {}) => {
    const id = opts.docId ?? get().activeId;
    if (!id) return;
    const record = opts.record ?? true;
    set((st) => ({
      docs: st.docs.map((d) => {
        if (d.id !== id) return d;
        const before = snap(d);
        const after = fn(before, d);
        if (same(before, after)) return d;
        return {
          ...d,
          ...after,
          past: record ? pushPast(d.past, before) : d.past,
          future: record ? [] : d.future,
        };
      }),
    }));
  },

  beginTx: (docId) => {
    const id = docId ?? get().activeId;
    const d = get().docs.find((x) => x.id === id);
    if (d) set({ txBase: { docId: d.id, snap: snap(d) } });
  },

  commitTx: () => {
    const tx = get().txBase;
    if (!tx) return;
    set((st) => ({
      txBase: null,
      docs: st.docs.map((d) => {
        if (d.id !== tx.docId || same(snap(d), tx.snap)) return d;
        return { ...d, past: pushPast(d.past, tx.snap), future: [] };
      }),
    }));
  },

  cancelTx: () => {
    const tx = get().txBase;
    if (!tx) return;
    set((st) => ({ txBase: null, docs: st.docs.map((d) => (d.id === tx.docId ? { ...d, ...tx.snap } : d)) }));
  },

  undo: () => {
    const id = get().activeId;
    set((st) => ({
      docs: st.docs.map((d) => {
        if (d.id !== id || !d.past.length) return d;
        const prev = d.past[d.past.length - 1];
        return { ...d, ...prev, past: d.past.slice(0, -1), future: [snap(d), ...d.future] };
      }),
    }));
  },

  redo: () => {
    const id = get().activeId;
    set((st) => ({
      docs: st.docs.map((d) => {
        if (d.id !== id || !d.future.length) return d;
        const [next, ...rest] = d.future;
        return { ...d, ...next, past: pushPast(d.past, snap(d)), future: rest };
      }),
    }));
  },
}));

export const useActiveDoc = () => useDocs((s) => s.docs.find((d) => d.id === s.activeId) ?? null);
export const getActiveDoc = () => {
  const s = useDocs.getState();
  return s.docs.find((d) => d.id === s.activeId) ?? null;
};
export const isDirty = (d: DocumentState) => d.past.length > 0 || d.forceDirty;
