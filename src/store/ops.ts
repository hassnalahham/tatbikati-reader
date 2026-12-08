// Pure, immutable operations on a document Snapshot (used by actions + undo/redo).
import { withRect } from '../lib/geometry';
import { uid } from '../lib/util';
import type { Edit, FormValue, PageRef, Rect, Snapshot } from './types';

export function addEdits(s: Snapshot, edits: Edit[]): Snapshot {
  return { ...s, edits: [...s.edits, ...edits] };
}

export function updateEdit(s: Snapshot, id: string, patch: Partial<Edit> | ((e: Edit) => Edit)): Snapshot {
  let changed = false;
  const edits = s.edits.map((e) => {
    if (e.id !== id) return e;
    changed = true;
    return typeof patch === 'function' ? patch(e) : ({ ...e, ...patch } as Edit);
  });
  return changed ? { ...s, edits } : s;
}

export function updateEdits(s: Snapshot, ids: string[], fn: (e: Edit) => Edit): Snapshot {
  const set = new Set(ids);
  return { ...s, edits: s.edits.map((e) => (set.has(e.id) ? fn(e) : e)) };
}

export function moveEditsBy(s: Snapshot, ids: string[], dx: number, dy: number): Snapshot {
  return updateEdits(s, ids, (e) => (e.locked ? e : withRect(e, { ...e.rect, x: e.rect.x + dx, y: e.rect.y + dy })));
}

export function setEditRect(s: Snapshot, id: string, r: Rect): Snapshot {
  return updateEdit(s, id, (e) => withRect(e, r));
}

export function removeEdits(s: Snapshot, ids: string[]): Snapshot {
  const set = new Set(ids);
  const edits = s.edits.filter((e) => !set.has(e.id));
  return edits.length === s.edits.length ? s : { ...s, edits };
}

export function reorderEdit(s: Snapshot, id: string, dir: 1 | -1): Snapshot {
  const i = s.edits.findIndex((e) => e.id === id);
  if (i < 0) return s;
  const pageKey = s.edits[i].pageKey;
  let j = i + dir;
  while (j >= 0 && j < s.edits.length && s.edits[j].pageKey !== pageKey) j += dir;
  if (j < 0 || j >= s.edits.length) return s;
  const edits = [...s.edits];
  [edits[i], edits[j]] = [edits[j], edits[i]];
  return { ...s, edits };
}

export function setFormValue(s: Snapshot, name: string, v: FormValue): Snapshot {
  if (s.formValues[name] === v) return s;
  return { ...s, formValues: { ...s.formValues, [name]: v } };
}

export function rotatePages(s: Snapshot, keys: string[], delta: 90 | -90): Snapshot {
  const set = new Set(keys);
  return {
    ...s,
    pageOrder: s.pageOrder.map((p) =>
      set.has(p.key) ? { ...p, rotation: ((((p.rotation + delta) % 360) + 360) % 360) as PageRef['rotation'] } : p,
    ),
  };
}

export function deletePages(s: Snapshot, keys: string[]): Snapshot {
  const set = new Set(keys);
  const pageOrder = s.pageOrder.filter((p) => !set.has(p.key));
  if (!pageOrder.length) return s; // never delete the last page
  return { ...s, pageOrder, edits: s.edits.filter((e) => !set.has(e.pageKey)) };
}

export function insertPages(s: Snapshot, at: number, refs: PageRef[]): Snapshot {
  const pageOrder = [...s.pageOrder];
  pageOrder.splice(Math.max(0, Math.min(at, pageOrder.length)), 0, ...refs);
  return { ...s, pageOrder };
}

export function blankPage(w: number, h: number): PageRef {
  return { key: uid('pg'), sourceId: '', sourceIndex: -1, rotation: 0, blank: { w, h } };
}

/** Move pages (keeping their relative order) so they land before position `to` of the original list. */
export function movePages(s: Snapshot, keys: string[], to: number): Snapshot {
  const set = new Set(keys);
  const moving = s.pageOrder.filter((p) => set.has(p.key));
  if (!moving.length) return s;
  const before = s.pageOrder.slice(0, to).filter((p) => !set.has(p.key));
  const after = s.pageOrder.slice(to).filter((p) => !set.has(p.key));
  const pageOrder = [...before, ...moving, ...after];
  if (pageOrder.every((p, i) => p === s.pageOrder[i])) return s;
  return { ...s, pageOrder };
}

export function duplicatePage(s: Snapshot, key: string): Snapshot {
  const i = s.pageOrder.findIndex((p) => p.key === key);
  if (i < 0) return s;
  const copy: PageRef = { ...s.pageOrder[i], key: uid('pg') };
  const edits = s.edits.filter((e) => e.pageKey === key).map((e) => ({ ...e, id: uid('ed'), pageKey: copy.key }));
  return { ...insertPages(s, i + 1, [copy]), edits: [...s.edits, ...edits] };
}
