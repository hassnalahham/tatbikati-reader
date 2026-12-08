import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { DocumentState, Edit, InkPoint, PageRef, Rect, ShapeEdit, TextEdit, TextReplaceEdit, ViewBox } from '../../store/types';
import {
  makeViewport,
  normRect,
  normalizeRotation,
  pageTopCssMatrix,
  pdfToViewport,
  pointToTop,
  rectToTop,
  rectsIntersect,
  screenRectToPdf,
  topToRect,
  viewportToPdf,
  type Viewport,
} from '../../lib/pdf/coords';
import { useDocs } from '../../store/documentStore';
import { useUi } from '../../store/uiStore';
import * as ops from '../../store/ops';
import { EditView, HighlightLayer } from '../overlays/EditViews';
import { FormLayer, PageCanvas, TextLayerView } from './PageLayers';
import { boundsOfPoints, inkOutline, polygonToPath, rectForContent, withRect } from '../../lib/geometry';
import { getEditableLines, type EditableLine } from '../../lib/pdf/text';
import { getPageCanvas } from '../../lib/pdf/canvasRegistry';
import { sampleColors } from '../../lib/pdf/render';
import { formatDate, uid } from '../../lib/util';
import { cssFamily } from '../../lib/pdf/fonts';
import { DATE_LINE_HEIGHT } from '../../lib/pdf/export';
import { Menu, type MenuItem } from '../common/Menu';
import * as actions from '../../lib/actions';

const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;
type Handle = (typeof HANDLES)[number];

let lastInk: { id: string; pageKey: string; time: number } | null = null;

export function pageGeometry(doc: DocumentState, ref: PageRef): { vb: ViewBox; rotation: 0 | 90 | 180 | 270 } {
  if (ref.blank) return { vb: [0, 0, ref.blank.w, ref.blank.h], rotation: normalizeRotation(ref.rotation) };
  const p = doc.sources[ref.sourceId].pages[ref.sourceIndex];
  return { vb: p.view, rotation: normalizeRotation(p.rotate + ref.rotation) };
}

type Draft = { kind: 'rect'; rect: Rect; tool: string } | { kind: 'ink'; points: InkPoint[] } | null;

interface Props {
  doc: DocumentState;
  pageRef: PageRef;
  index: number;
  scale: number;
  active: boolean;
}

export const PageView = memo(function PageView({ doc, pageRef, index, scale, active }: Props) {
  const { vb, rotation } = pageGeometry(doc, pageRef);
  const vp = useMemo(() => makeViewport(vb, scale, rotation), [vb, scale, rotation]);
  const matrix = pageTopCssMatrix(vp);
  const pw = vb[2] - vb[0];
  const ph = vb[3] - vb[1];
  const el = useRef<HTMLDivElement>(null);

  const tool = useUi((s) => s.tool);
  const selection = useUi((s) => s.selection);
  const editingId = useUi((s) => s.editingId);
  const pending = useUi((s) => s.pending);
  const hits = useUi((s) => s.search.hits);
  const currentHit = useUi((s) => s.search.current);
  const textOpts = useUi((s) => s.toolOpts.text);

  const [draft, setDraft] = useState<Draft>(null);
  const [ghost, setGhost] = useState<[number, number] | null>(null);
  const [guides, setGuides] = useState<{ u?: number; v?: number }>({});
  const [lines, setLines] = useState<EditableLine[]>([]);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);

  const pageEdits = useMemo(() => doc.edits.filter((e) => e.pageKey === pageRef.key), [doc.edits, pageRef.key]);
  const pageHits = useMemo(() => hits.map((h, i) => ({ h, i })).filter(({ h }) => h.pageKey === pageRef.key), [hits, pageRef.key]);

  // Edit-text tool: load editable text lines for this page
  useEffect(() => {
    if (tool !== 'editText' || !active || pageRef.blank) {
      setLines([]);
      return;
    }
    let alive = true;
    getEditableLines(pageRef.sourceId, pageRef.sourceIndex).then((l) => alive && setLines(l)).catch(() => {});
    return () => {
      alive = false;
    };
  }, [tool, active, pageRef.blank, pageRef.sourceId, pageRef.sourceIndex]);

  if (!active) {
    return <div className="page skeleton" data-page-index={index} style={{ width: vp.width, height: vp.height }} />;
  }

  // ---------------------------------------------------------------- helpers
  const toPdf = (ev: { clientX: number; clientY: number }, v: Viewport = vp): [number, number] => {
    const r = el.current!.getBoundingClientRect();
    return viewportToPdf(v, ev.clientX - r.left, ev.clientY - r.top);
  };
  /** content rotation that makes new objects look upright on this (rotated) page */
  const uprightRotation = ((360 - rotation) % 360) as 0 | 90 | 180 | 270;
  const docs = () => useDocs.getState();
  const ui = () => useUi.getState();

  const drag = (e: React.PointerEvent, onMove: (p: [number, number], ev: PointerEvent) => void, onUp: (p: [number, number], ev: PointerEvent) => void) => {
    const pid = e.pointerId;
    const v = vp;
    const move = (ev: PointerEvent) => ev.pointerId === pid && onMove(toPdf(ev, v), ev);
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pid) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      onUp(toPdf(ev, v), ev);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const create = (edit: Edit, select = true) => {
    docs().apply((s) => ops.addEdits(s, [edit]));
    if (select) ui().select([edit.id]);
  };

  // ---------------------------------------------------------------- move (with snapping)
  const startMove = (e: React.PointerEvent, ids: string[], p0: [number, number]) => {
    const d0 = docs().docs.find((d) => d.id === doc.id)!;
    const primary = d0.edits.find((x) => x.id === ids[0]);
    if (!primary || primary.locked) return;
    const r0 = primary.rect;
    const others = d0.edits.filter((x) => x.pageKey === pageRef.key && !ids.includes(x.id));
    const tol = 4 / scale;
    const sx = e.clientX, sy = e.clientY;
    let started = false;
    drag(
      e,
      (p, ev) => {
        if (!started) {
          if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
          started = true;
          docs().beginTx(doc.id);
        }
        const target = { ...r0, x: r0.x + p[0] - p0[0], y: r0.y + p[1] - p0[1] };
        const g: { u?: number; v?: number } = {};
        if (ids.length === 1 && !ev.altKey) {
          // snap edges/centre to page edges/centre and other objects (PDF x/y)
          const xs = [vb[0], vb[2], (vb[0] + vb[2]) / 2, ...others.flatMap((o) => [o.rect.x, o.rect.x + o.rect.w, o.rect.x + o.rect.w / 2])];
          const ys = [vb[1], vb[3], (vb[1] + vb[3]) / 2, ...others.flatMap((o) => [o.rect.y, o.rect.y + o.rect.h, o.rect.y + o.rect.h / 2])];
          const snap = (pos: number, size: number, cands: number[]) => {
            let best: { d: number; delta: number; line: number } | null = null;
            for (const off of [0, size / 2, size]) for (const c of cands) {
              const d = Math.abs(pos + off - c);
              if (d < tol && (!best || d < best.d)) best = { d, delta: c - (pos + off), line: c };
            }
            return best;
          };
          const bx = snap(target.x, target.w, xs);
          const by = snap(target.y, target.h, ys);
          if (bx) {
            target.x += bx.delta;
            g.u = bx.line - vb[0];
          }
          if (by) {
            target.y += by.delta;
            g.v = vb[3] - by.line;
          }
        }
        setGuides(g);
        const cur = docs().docs.find((d) => d.id === doc.id)?.edits.find((x) => x.id === ids[0]);
        if (!cur) return;
        const dx = target.x - cur.rect.x, dy = target.y - cur.rect.y;
        if (dx || dy) docs().apply((s) => ops.moveEditsBy(s, ids, dx, dy), { record: false, docId: doc.id });
      },
      () => {
        setGuides({});
        if (started) docs().commitTx();
      },
    );
  };

  // ---------------------------------------------------------------- resize
  const startResize = (e: React.PointerEvent, id: string, handle: Handle) => {
    const ed = doc.edits.find((x) => x.id === id);
    if (!ed || ed.locked) return;
    const t0 = rectToTop(ed.rect, vb);
    const [u0, v0] = pointToTop(...toPdf(e), vb);
    docs().beginTx(doc.id);
    drag(
      e,
      (p, ev) => {
        const [u, v] = pointToTop(p[0], p[1], vb);
        const du = u - u0, dv = v - v0;
        let { left, top, width, height } = t0;
        if (handle.includes('w')) { left += du; width -= du; }
        if (handle.includes('e')) width += du;
        if (handle.includes('n')) { top += dv; height -= dv; }
        if (handle.includes('s')) height += dv;
        const defaultLock = ed.kind === 'image' || ed.kind === 'signature' || ed.kind === 'check' || ed.kind === 'cross' || ed.kind === 'date';
        const lock = defaultLock !== ev.shiftKey && handle.length === 2;
        if (lock && t0.height > 0) {
          const aspect = t0.width / t0.height;
          if (Math.abs(du) > Math.abs(dv)) {
            const nh = width / aspect;
            if (handle.includes('n')) top += height - nh;
            height = nh;
          } else {
            const nw = height * aspect;
            if (handle.includes('w')) left += width - nw;
            width = nw;
          }
        }
        const min = 4;
        if (width < min) { if (handle.includes('w')) left = t0.left + t0.width - min; width = min; }
        if (height < min) { if (handle.includes('n')) top = t0.top + t0.height - min; height = min; }
        const nr = topToRect({ left, top, width, height }, vb);
        docs().apply(
          (s) =>
            ops.updateEdit(s, id, (x) => {
              const n = withRect(x, nr);
              return n.kind === 'text' && /[ew]/.test(handle) ? ({ ...n, autoWidth: false } as Edit) : n;
            }),
          { record: false, docId: doc.id },
        );
      },
      () => docs().commitTx(),
    );
  };

  // ---------------------------------------------------------------- creation tools
  const startTextBox = (e: React.PointerEvent, p0: [number, number]) => {
    const opts = textOpts;
    const lh = opts.fontSize * opts.lineHeight;
    const sx = e.clientX, sy = e.clientY;
    drag(
      e,
      (p, ev) => {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4) setDraft({ kind: 'rect', tool: 'text', rect: normRect(p0[0], p0[1], p[0], p[1]) });
      },
      (p, ev) => {
        setDraft(null);
        const dragged = Math.hypot(ev.clientX - sx, ev.clientY - sy) > 4;
        const [, v] = pointToTop(p0[0], p0[1], vb);
        let rect: Rect;
        if (dragged) {
          const r = normRect(p0[0], p0[1], p[0], p[1]);
          // content width follows the dragged extent along the reading direction
          const cw = uprightRotation % 180 ? r.h : r.w;
          rect = rectForContent(r.x, r.y + r.h, Math.max(20, cw), lh, uprightRotation);
        } else {
          const [x, top] = [p0[0], vb[3] - (v - lh / 2)];
          rect = rectForContent(x, top, 4, lh, uprightRotation);
        }
        const edit: TextEdit = {
          id: uid('ed'),
          kind: 'text',
          pageKey: pageRef.key,
          rect,
          rotation: uprightRotation || undefined,
          createdAt: Date.now(),
          text: '',
          fontFamily: opts.fontFamily,
          fontSize: opts.fontSize,
          color: opts.color,
          bold: opts.bold,
          italic: opts.italic,
          align: opts.align,
          lineHeight: opts.lineHeight,
          autoWidth: !dragged,
        };
        docs().beginTx(doc.id);
        docs().apply((s) => ops.addEdits(s, [edit]), { record: false, docId: doc.id });
        ui().select([edit.id]);
        ui().setEditing(edit.id);
      },
    );
  };

  const startRectTool = (e: React.PointerEvent, p0: [number, number], kind: 'shape' | 'whiteout') => {
    const so = ui().toolOpts.shape;
    const constrain = (p: [number, number], shift: boolean): [number, number] => {
      if (!shift || kind !== 'shape') return p;
      const dx = p[0] - p0[0], dy = p[1] - p0[1];
      if (so.shape === 'line' || so.shape === 'arrow') {
        const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
        const len = Math.hypot(dx, dy);
        return [p0[0] + len * Math.cos(ang), p0[1] + len * Math.sin(ang)];
      }
      const m = Math.max(Math.abs(dx), Math.abs(dy));
      return [p0[0] + Math.sign(dx || 1) * m, p0[1] + Math.sign(dy || 1) * m];
    };
    drag(
      e,
      (p, ev) => {
        const q = constrain(p, ev.shiftKey);
        setDraft({ kind: 'rect', tool: kind === 'shape' ? so.shape : 'whiteout', rect: normRect(p0[0], p0[1], q[0], q[1]) });
      },
      (p, ev) => {
        setDraft(null);
        const q = constrain(p, ev.shiftKey);
        let r = normRect(p0[0], p0[1], q[0], q[1]);
        const isLine = kind === 'shape' && (so.shape === 'line' || so.shape === 'arrow');
        if (isLine ? Math.hypot(r.w, r.h) < 3 : r.w < 3 || r.h < 3) return;
        if (kind === 'whiteout') {
          create({ id: uid('ed'), kind: 'whiteout', pageKey: pageRef.key, rect: r, createdAt: Date.now(), color: ui().toolOpts.whiteout.color });
          return;
        }
        let ends: ShapeEdit['ends'];
        if (isLine) {
          if (r.w < 1) r = { ...r, x: r.x - 0.5, w: 1 };
          if (r.h < 1) r = { ...r, y: r.y - 0.5, h: 1 };
          const t = rectToTop(r, vb);
          const [a, b] = pointToTop(p0[0], p0[1], vb);
          const [c, d] = pointToTop(q[0], q[1], vb);
          const fx = (u: number) => (t.width ? (u - t.left) / t.width : 0.5);
          const fy = (v: number) => (t.height ? (v - t.top) / t.height : 0.5);
          ends = [fx(a), fy(b), fx(c), fy(d)];
        }
        create({
          id: uid('ed'),
          kind: 'shape',
          pageKey: pageRef.key,
          rect: r,
          createdAt: Date.now(),
          shape: so.shape,
          stroke: so.stroke,
          fill: isLine ? null : so.fill,
          strokeWidth: so.strokeWidth,
          opacity: so.opacity,
          ends,
        });
      },
    );
  };

  const startInk = (e: React.PointerEvent, p0: [number, number]) => {
    const pr = (ev: { pointerType: string; pressure: number }) => (ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5);
    const pts: InkPoint[] = [[p0[0], p0[1], pr(e)]];
    setDraft({ kind: 'ink', points: pts });
    drag(
      e,
      (_p, ev) => {
        const evs = (ev.getCoalescedEvents?.() ?? []).length ? ev.getCoalescedEvents() : [ev];
        for (const c of evs) {
          const q = toPdf(c);
          pts.push([q[0], q[1], pr(c)]);
        }
        setDraft({ kind: 'ink', points: [...pts] });
      },
      () => {
        setDraft(null);
        const o = ui().toolOpts.ink;
        const now = Date.now();
        const cur = docs().docs.find((d) => d.id === doc.id);
        const prev = lastInk && lastInk.pageKey === pageRef.key && now - lastInk.time < 1500 ? cur?.edits.find((x) => x.id === lastInk!.id && x.kind === 'ink') : undefined;
        if (prev && prev.kind === 'ink' && prev.color === o.color && prev.width === o.width) {
          const paths = [...prev.paths, { points: pts }];
          const all = paths.flatMap((pp) => pp.points.map(([x, y]) => [x, y] as [number, number]));
          const rect = boundsOfPoints(all, o.width / 2 + 1);
          docs().apply((s) => ops.updateEdit(s, prev.id, { paths, rect } as Partial<Edit>));
          lastInk = { id: prev.id, pageKey: pageRef.key, time: now };
          return;
        }
        const rect = boundsOfPoints(pts.map(([x, y]) => [x, y]), o.width / 2 + 1);
        const id = uid('ed');
        create({ id, kind: 'ink', pageKey: pageRef.key, rect, createdAt: now, paths: [{ points: pts }], color: o.color, width: o.width, opacity: o.opacity }, false);
        lastInk = { id, pageKey: pageRef.key, time: now };
      },
    );
  };

  const startHighlight = (e: React.PointerEvent, p0: [number, number]) => {
    const sx = e.clientX, sy = e.clientY;
    const color = ui().toolOpts.highlight.color;
    drag(
      e,
      (p, ev) => {
        const sel = window.getSelection();
        if ((!sel || sel.isCollapsed) && Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) setDraft({ kind: 'rect', tool: 'highlight', rect: normRect(p0[0], p0[1], p[0], p[1]) });
        else setDraft(null);
      },
      (p, ev) => {
        setDraft(null);
        const sel = window.getSelection();
        let quads: Rect[] = [];
        if (sel && !sel.isCollapsed && sel.rangeCount && el.current) {
          const pr = el.current.getBoundingClientRect();
          const rects = Array.from(sel.getRangeAt(0).getClientRects()).filter(
            (r) => r.width > 0.5 && r.height > 0.5 && r.right > pr.left && r.left < pr.right && r.bottom > pr.top && r.top < pr.bottom,
          );
          quads = rects.map((r) => screenRectToPdf(vp, r.left - pr.left, r.top - pr.top, r.right - pr.left, r.bottom - pr.top));
          // drop rects contained in others (nested spans report duplicates)
          quads = quads.filter((q, i) => !quads.some((o, j) => j !== i && o.x <= q.x + 0.5 && o.y <= q.y + 0.5 && o.x + o.w >= q.x + q.w - 0.5 && o.y + o.h >= q.y + q.h - 0.5 && (j < i || o.w * o.h > q.w * q.h)));
          sel.removeAllRanges();
        } else if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 5) {
          quads = [normRect(p0[0], p0[1], p[0], p[1])];
        }
        if (!quads.length) return;
        const all = quads.flatMap((q) => [[q.x, q.y], [q.x + q.w, q.y + q.h]] as [number, number][]);
        create({ id: uid('ed'), kind: 'highlight', pageKey: pageRef.key, rect: boundsOfPoints(all), createdAt: Date.now(), quads, color }, false);
      },
    );
  };

  const placeStamp = (p: [number, number]) => {
    const { kind, color } = ui().toolOpts.stamp;
    if (kind === 'date') {
      const value = formatDate(new Date(), ui().settings.dateFormat);
      const fs = 12;
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${fs}px 'Folio Sans'`;
      const cw = ctx.measureText(value).width + 1;
      const ch = fs * DATE_LINE_HEIGHT;
      const rect = rectForContent(p[0], p[1] + (uprightRotation % 180 ? cw : ch) / 2, cw, ch, uprightRotation);
      create({ id: uid('ed'), kind: 'date', pageKey: pageRef.key, rect, rotation: uprightRotation || undefined, createdAt: Date.now(), value, color });
    } else {
      create({ id: uid('ed'), kind, pageKey: pageRef.key, rect: { x: p[0] - 7, y: p[1] - 7, w: 14, h: 14 }, rotation: uprightRotation || undefined, createdAt: Date.now(), color });
    }
  };

  const placePending = (p: [number, number]) => {
    const pend = ui().pending;
    if (!pend) return;
    const upright = uprightRotation % 180 !== 0;
    const pageCW = upright ? ph : pw; // page width as the user sees it
    const pageCH = upright ? pw : ph;
    let cw = pend.kind === 'signature' ? 160 : Math.min(pageCW * 0.5, 400);
    let ch = cw / pend.aspect;
    if (ch > pageCH * 0.5) {
      ch = pageCH * 0.5;
      cw = ch * pend.aspect;
    }
    const [w, h] = upright ? [ch, cw] : [cw, ch];
    const rect = { x: p[0] - w / 2, y: p[1] - h / 2, w, h };
    const now = Date.now();
    const edit: Edit =
      pend.kind === 'signature'
        ? { id: uid('ed'), kind: 'signature', pageKey: pageRef.key, rect, rotation: uprightRotation || undefined, createdAt: now, dataUrl: pend.dataUrl, signatureId: pend.signatureId }
        : { id: uid('ed'), kind: 'image', pageKey: pageRef.key, rect, rotation: uprightRotation || undefined, createdAt: now, dataUrl: pend.dataUrl, mime: pend.mime };
    const added: Edit[] = [edit];
    if (pend.kind === 'signature' && pend.addDate) {
      const value = formatDate(new Date(), ui().settings.dateFormat);
      const fs = 11;
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.font = `${fs}px 'Folio Sans'`;
      const dcw = ctx.measureText(value).width + 1;
      const dch = fs * DATE_LINE_HEIGHT;
      // place right of the signature in reading direction, baseline-aligned with its bottom
      const [ox, oy] = viewportToPdf(vp, ...(pdfToViewport(vp, rect.x + rect.w / 2, rect.y + rect.h / 2).map((c, i) => c + (i === 0 ? (cw * scale) / 2 + 8 * scale + (dcw * scale) / 2 : (ch * scale) / 2 - (dch * scale) / 2)) as [number, number]));
      const [dw, dh] = upright ? [dch, dcw] : [dcw, dch];
      added.push({ id: uid('ed'), kind: 'date', pageKey: pageRef.key, rect: { x: ox - dw / 2, y: oy - dh / 2, w: dw, h: dh }, rotation: uprightRotation || undefined, createdAt: now, value, color: '#111111' });
    }
    docs().apply((s) => ops.addEdits(s, added));
    ui().select([edit.id]);
    if (!ui().settings.stayInTool) {
      ui().set({ pending: null });
      ui().setTool('select');
      ui().select([edit.id]);
    }
  };

  const editLine = (line: EditableLine) => {
    const canvas = getPageCanvas(pageRef.key);
    let colors = { text: '#000000', bg: '#ffffff' };
    if (canvas) {
      const pts = [pdfToViewport(vp, line.rect.x, line.rect.y), pdfToViewport(vp, line.rect.x + line.rect.w, line.rect.y + line.rect.h)];
      const k = canvas.width / vp.width;
      const x = Math.min(pts[0][0], pts[1][0]) * k, y = Math.min(pts[0][1], pts[1][1]) * k;
      const w = Math.abs(pts[1][0] - pts[0][0]) * k, h = Math.abs(pts[1][1] - pts[0][1]) * k;
      colors = sampleColors(canvas, x, y, w, h);
    }
    const edit: TextReplaceEdit = {
      id: uid('ed'),
      kind: 'textReplace',
      pageKey: pageRef.key,
      rect: line.rect,
      createdAt: Date.now(),
      original: line.str,
      newText: line.str,
      fontFamily: line.family,
      fontSize: line.fontSize,
      bold: line.bold,
      italic: line.italic,
      color: colors.text,
      coverColor: colors.bg,
      baselineOffset: line.baseline - line.rect.y,
    };
    docs().beginTx(doc.id);
    docs().apply((s) => ops.addEdits(s, [edit]), { record: false, docId: doc.id });
    ui().select([edit.id]);
    ui().setEditing(edit.id);
  };

  // ---------------------------------------------------------------- pointer routing
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || ui().spaceHeld) return;
    const target = e.target as HTMLElement;
    if (ui().editingId && !target.closest('[contenteditable]')) (document.activeElement as HTMLElement | null)?.blur?.();
    ui().setCurrentPage(index);
    const p = toPdf(e);
    const t = ui().tool;
    const objEl = target.closest<HTMLElement>('[data-edit-id]');
    const handleEl = target.closest<HTMLElement>('[data-handle]');

    if (handleEl) {
      e.preventDefault();
      startResize(e, handleEl.dataset.editId!, handleEl.dataset.handle as Handle);
      return;
    }
    if (t === 'select') {
      if (objEl) {
        const id = objEl.dataset.editId!;
        let sel = ui().selection;
        if (e.shiftKey || e.ctrlKey) sel = sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id];
        else if (!sel.includes(id)) sel = [id];
        ui().select(sel);
        e.preventDefault();
        window.getSelection()?.removeAllRanges();
        if (sel.includes(id)) startMove(e, [id, ...sel.filter((x) => x !== id)], p);
      } else if (!target.closest('.field')) {
        ui().select([]);
      }
      return;
    }
    if (target.closest('.text-run')) return;
    switch (t) {
      case 'text': {
        const ed = objEl && doc.edits.find((x) => x.id === objEl.dataset.editId);
        e.preventDefault();
        if (ed && ed.kind === 'text') {
          ui().select([ed.id]);
          docs().beginTx(doc.id);
          ui().setEditing(ed.id);
          return;
        }
        startTextBox(e, p);
        return;
      }
      case 'shape':
        e.preventDefault();
        startRectTool(e, p, 'shape');
        return;
      case 'whiteout':
        e.preventDefault();
        startRectTool(e, p, 'whiteout');
        return;
      case 'draw':
        e.preventDefault();
        (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
        startInk(e, p);
        return;
      case 'highlight':
        startHighlight(e, p);
        return;
      case 'stamp':
        e.preventDefault();
        placeStamp(p);
        return;
      case 'sign':
      case 'image':
        e.preventDefault();
        if (ui().pending) placePending(p);
        else if (t === 'sign') ui().openDialog({ type: 'signature' });
        else void import('./placeImage').then((m) => m.pickImageForPlacement());
        return;
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const objEl = (e.target as HTMLElement).closest<HTMLElement>('[data-edit-id]');
    if (!objEl || ui().tool !== 'select') return;
    const ed = doc.edits.find((x) => x.id === objEl.dataset.editId);
    if (ed && (ed.kind === 'text' || ed.kind === 'textReplace') && !ed.locked) {
      ui().select([ed.id]);
      docs().beginTx(doc.id);
      ui().setEditing(ed.id);
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (pending && (tool === 'sign' || tool === 'image')) setGhost(toPdf(e));
  };

  const onContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const objEl = (e.target as HTMLElement).closest<HTMLElement>('[data-edit-id]');
    const p = toPdf(e);
    ui().setCurrentPage(index);
    if (objEl) {
      const id = objEl.dataset.editId!;
      if (!ui().selection.includes(id)) ui().select([id]);
      const ed = doc.edits.find((x) => x.id === id);
      setMenu({
        x: e.clientX,
        y: e.clientY,
        items: [
          { label: 'Cut', shortcut: 'Ctrl+X', onClick: actions.cutSelection },
          { label: 'Copy', shortcut: 'Ctrl+C', onClick: actions.copySelection },
          { label: 'Paste', shortcut: 'Ctrl+V', onClick: actions.pasteClipboard, disabled: !ui().clipboard.length },
          { label: 'Duplicate', shortcut: 'Ctrl+D', onClick: actions.duplicateSelection },
          'sep',
          { label: 'Bring forward', onClick: () => docs().apply((s) => ops.reorderEdit(s, id, 1)) },
          { label: 'Send backward', onClick: () => docs().apply((s) => ops.reorderEdit(s, id, -1)) },
          { label: ed?.locked ? 'Unlock' : 'Lock', onClick: () => docs().apply((s) => ops.updateEdit(s, id, { locked: !ed?.locked })) },
          'sep',
          { label: 'Delete', shortcut: 'Del', danger: true, onClick: actions.deleteSelection },
        ],
      });
      return;
    }
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: 'Paste', shortcut: 'Ctrl+V', onClick: actions.pasteClipboard, disabled: !ui().clipboard.length },
        {
          label: 'Add text here',
          onClick: () => {
            ui().setTool('text');
            const o = ui().toolOpts.text;
            const lh = o.fontSize * o.lineHeight;
            const edit: TextEdit = {
              id: uid('ed'), kind: 'text', pageKey: pageRef.key, rect: rectForContent(p[0], p[1] + lh / 2, 4, lh, uprightRotation),
              rotation: uprightRotation || undefined, createdAt: Date.now(), text: '', fontFamily: o.fontFamily, fontSize: o.fontSize,
              color: o.color, bold: o.bold, italic: o.italic, align: o.align, lineHeight: o.lineHeight, autoWidth: true,
            };
            docs().beginTx(doc.id);
            docs().apply((s) => ops.addEdits(s, [edit]), { record: false, docId: doc.id });
            ui().select([edit.id]);
            ui().setEditing(edit.id);
          },
        },
        { label: 'Add signature…', onClick: () => { ui().setTool('sign'); ui().openDialog({ type: 'signature' }); } },
        'sep',
        { label: 'Rotate page right', onClick: () => actions.rotatePages(90, [pageRef.key]) },
        { label: 'Rotate page left', onClick: () => actions.rotatePages(-90, [pageRef.key]) },
        { label: 'Delete page', danger: true, onClick: () => actions.deletePages([pageRef.key]) },
      ],
    });
  };

  // ---------------------------------------------------------------- render
  const capture = tool !== 'select' && tool !== 'highlight';
  const textInteractive = tool === 'select' || tool === 'highlight';
  const cursor =
    tool === 'text' ? 'text' : tool === 'shape' || tool === 'whiteout' || tool === 'draw' ? 'crosshair' : tool === 'stamp' ? 'copy' : (tool === 'sign' || tool === 'image') && pending ? 'none' : undefined;
  const hpx = 8 / scale; // handle size in points → 8 screen px
  const bw = 1 / scale;
  const selected = pageEdits.filter((x) => selection.includes(x.id) && x.id !== editingId);
  const replaced = pageEdits.filter((x) => x.kind === 'textReplace');

  return (
    <div
      ref={el}
      className="page"
      data-page-index={index}
      // touch: let a finger scroll the page in Select mode, but draw/place with every other tool
      style={{ width: vp.width, height: vp.height, cursor, touchAction: tool === 'select' ? undefined : 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerLeave={() => setGhost(null)}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
    >
      {!pageRef.blank && <PageCanvas pageKey={pageRef.key} sourceId={pageRef.sourceId} index={pageRef.sourceIndex} scale={scale} rotation={rotation} />}
      <div className="layer" style={{ width: pw, height: ph, transform: matrix, mixBlendMode: 'multiply', pointerEvents: 'none', zIndex: 1 }}>
        <HighlightLayer edits={pageEdits} vb={vb} />
        {pageHits.map(({ h, i }) =>
          h.rects.map((r, k) => {
            const t = rectToTop(r, vb);
            return <div key={`${i}-${k}`} className={`search-hit ${i === currentHit ? 'current' : ''}`} style={{ position: 'absolute', left: t.left, top: t.top, width: t.width, height: t.height }} />;
          }),
        )}
      </div>
      {!pageRef.blank && <TextLayerView sourceId={pageRef.sourceId} index={pageRef.sourceIndex} scale={scale} rotation={rotation} interactive={textInteractive} />}
      {!pageRef.blank && (
        <FormLayer sourceId={pageRef.sourceId} index={pageRef.sourceIndex} vb={vb} matrix={matrix} active={tool === 'select'} formValues={doc.formValues} docId={doc.id} />
      )}
      <div className={`overlay ${capture ? 'capture' : ''} ${tool !== 'select' && tool !== 'text' ? 'passive' : ''}`} style={{ width: pw, height: ph, transform: matrix }}>
        {pageEdits.map((ed) => (
          <EditView key={ed.id} edit={ed} vb={vb} selectable={tool === 'select'} editing={ed.id === editingId} />
        ))}

        {tool === 'editText' &&
          lines
            .filter((l) => !replaced.some((r) => rectsIntersect(r.rect, l.rect)))
            .map((l, i) => {
              const t = rectToTop(l.rect, vb);
              return (
                <div
                  key={i}
                  className="text-run"
                  title="Click to edit this line"
                  style={{ left: t.left, top: t.top, width: t.width, height: t.height }}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    if (ui().editingId) (document.activeElement as HTMLElement | null)?.blur?.();
                    editLine(l);
                  }}
                />
              );
            })}

        {selected.map((ed) => {
          const t = rectToTop(ed.rect, vb);
          const showHandles = tool === 'select' && !ed.locked && ed.kind !== 'highlight' && selection.length === 1;
          const pos: Record<Handle, [number, number]> = {
            nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5],
          };
          const handles = ed.kind === 'text' || ed.kind === 'textReplace' ? (['e', 'w'] as Handle[]) : HANDLES;
          return (
            <div key={'sel' + ed.id}>
              <div className="sel-box" style={{ left: t.left - bw, top: t.top - bw, width: t.width + 2 * bw, height: t.height + 2 * bw, borderWidth: bw, borderStyle: ed.locked ? 'dashed' : 'solid' }} />
              {showHandles &&
                ed.kind !== 'textReplace' &&
                handles.map((h) => (
                  <div
                    key={h}
                    className="handle"
                    data-handle={h}
                    data-edit-id={ed.id}
                    style={{
                      left: t.left + pos[h][0] * t.width - hpx / 2,
                      top: t.top + pos[h][1] * t.height - hpx / 2,
                      width: hpx,
                      height: hpx,
                      borderWidth: bw,
                      cursor: handleCursor(h, rotation),
                    }}
                  />
                ))}
            </div>
          );
        })}

        {guides.u !== undefined && <div style={{ position: 'absolute', left: guides.u, top: 0, width: bw, height: ph, background: 'var(--snap-guide)' }} />}
        {guides.v !== undefined && <div style={{ position: 'absolute', top: guides.v, left: 0, height: bw, width: pw, background: 'var(--snap-guide)' }} />}

        {draft?.kind === 'rect' && <DraftRect draft={draft} vb={vb} bw={bw} />}
        {draft?.kind === 'ink' && (
          <svg width={pw} height={ph} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }}>
            <path d={polygonToPath(inkOutline(draft.points, useUi.getState().toolOpts.ink.width), (x, y) => pointToTop(x, y, vb))} fill={useUi.getState().toolOpts.ink.color} opacity={useUi.getState().toolOpts.ink.opacity} />
          </svg>
        )}
        {ghost && pending && <Ghost at={ghost} vb={vb} pendingAspect={pending.aspect} src={pending.dataUrl} isSig={pending.kind === 'signature'} rot={uprightRotation} pw={pw} ph={ph} />}
      </div>
      {menu && <Menu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
});

function handleCursor(h: Handle, rotation: number): string {
  const order: Handle[] = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
  const i = (order.indexOf(h) + rotation / 45) % 8;
  const c = ['ns', 'nesw', 'ew', 'nwse', 'ns', 'nesw', 'ew', 'nwse'][i];
  return `${c}-resize`;
}

function DraftRect({ draft, vb, bw }: { draft: { rect: Rect; tool: string }; vb: ViewBox; bw: number }) {
  const t = rectToTop(draft.rect, vb);
  const o = useUi.getState().toolOpts;
  const style: React.CSSProperties = { left: t.left, top: t.top, width: t.width, height: t.height, borderWidth: bw };
  if (draft.tool === 'whiteout') return <div className="draft" style={{ ...style, background: o.whiteout.color }} />;
  if (draft.tool === 'highlight') return <div className="draft" style={{ ...style, background: o.highlight.color, opacity: 0.35 }} />;
  if (draft.tool === 'text') return <div className="draft" style={style} />;
  if (draft.tool === 'ellipse') return <div className="draft" style={{ ...style, borderRadius: '50%', borderStyle: 'solid', borderColor: o.shape.stroke, borderWidth: o.shape.strokeWidth, background: o.shape.fill ?? undefined }} />;
  if (draft.tool === 'rect') return <div className="draft" style={{ ...style, borderStyle: 'solid', borderColor: o.shape.stroke, borderWidth: o.shape.strokeWidth, background: o.shape.fill ?? undefined }} />;
  return <div className="draft" style={style} />;
}

function Ghost({ at, vb, pendingAspect, src, isSig, rot, pw, ph }: { at: [number, number]; vb: ViewBox; pendingAspect: number; src: string; isSig: boolean; rot: number; pw: number; ph: number }) {
  const upright = rot % 180 !== 0;
  const pageCW = upright ? ph : pw, pageCH = upright ? pw : ph;
  let cw = isSig ? 160 : Math.min(pageCW * 0.5, 400);
  let ch = cw / pendingAspect;
  if (ch > pageCH * 0.5) {
    ch = pageCH * 0.5;
    cw = ch * pendingAspect;
  }
  const [u, v] = pointToTop(at[0], at[1], vb);
  return (
    <img
      className="ghost"
      src={src}
      alt=""
      style={{ left: u - cw / 2, top: v - ch / 2, width: cw, height: ch, transform: rot ? `rotate(${rot}deg)` : undefined, fontFamily: cssFamily('sans') }}
    />
  );
}
