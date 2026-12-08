// Undo/redo — PLAN.md §6.8. Snapshot-based: each entry is the previous immutable
// Snapshot ({pageOrder, edits, formValues}). Structural sharing keeps entries cheap.

export const HISTORY_LIMIT = 200;

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export function record<T>(h: HistoryState<T>, next: T, limit = HISTORY_LIMIT): HistoryState<T> {
  if (next === h.present) return h;
  const past = [...h.past, h.present];
  if (past.length > limit) past.splice(0, past.length - limit);
  return { past, present: next, future: [] };
}

/** Commit a coalesced change (e.g. a drag): `base` is the state before the gesture began. */
export function commitFrom<T>(h: HistoryState<T>, base: T, limit = HISTORY_LIMIT): HistoryState<T> {
  if (base === h.present) return h;
  const past = [...h.past, base];
  if (past.length > limit) past.splice(0, past.length - limit);
  return { past, present: h.present, future: [] };
}

export function undo<T>(h: HistoryState<T>): HistoryState<T> {
  if (!h.past.length) return h;
  const prev = h.past[h.past.length - 1];
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo<T>(h: HistoryState<T>): HistoryState<T> {
  if (!h.future.length) return h;
  const [next, ...rest] = h.future;
  return { past: [...h.past, h.present], present: next, future: rest };
}
