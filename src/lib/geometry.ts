// Geometry shared by on-screen overlays and the PDF exporter (single source of truth for shapes).
import { getStroke } from 'perfect-freehand';
import type { Edit, InkPoint, Rect } from '../store/types';

export function inkOptions(width: number, points: InkPoint[]) {
  const hasPressure = points.some((p) => Math.abs(p[2] - 0.5) > 1e-3);
  return {
    size: width,
    thinning: hasPressure ? 0.6 : 0.5,
    smoothing: 0.5,
    streamline: 0.4,
    simulatePressure: !hasPressure,
    last: true,
  };
}

/** Outline polygon of a freehand stroke, in the same space as the input points. */
export function inkOutline(points: InkPoint[], width: number): [number, number][] {
  if (!points.length) return [];
  if (points.length === 1) {
    // a dot
    const [x, y] = points[0];
    const r = width / 2;
    return Array.from({ length: 12 }, (_, i) => [x + r * Math.cos((i / 12) * Math.PI * 2), y + r * Math.sin((i / 12) * Math.PI * 2)] as [number, number]);
  }
  return getStroke(points, inkOptions(width, points)) as [number, number][];
}

export function polygonToPath(poly: [number, number][], map: (x: number, y: number) => [number, number]): string {
  if (!poly.length) return '';
  let d = '';
  poly.forEach(([x, y], i) => {
    const [a, b] = map(x, y);
    d += `${i ? 'L' : 'M'}${a.toFixed(2)} ${b.toFixed(2)} `;
  });
  return d + 'Z';
}

export function boundsOfPoints(points: [number, number][], pad = 0): Rect {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of points) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  if (!isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}

/** Unit-box (top-down 0..1) stroke paths for stamps. */
export const CHECK_PATH: [number, number][][] = [[[0.12, 0.55], [0.4, 0.84], [0.9, 0.16]]];
export const CROSS_PATH: [number, number][][] = [
  [[0.16, 0.16], [0.84, 0.84]],
  [[0.84, 0.16], [0.16, 0.84]],
];

export function arrowHead(x1: number, y1: number, x2: number, y2: number, strokeWidth: number): [number, number][] {
  const len = Math.max(8, strokeWidth * 4);
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const spread = (28 * Math.PI) / 180;
  return [
    [x2, y2],
    [x2 - len * Math.cos(ang - spread), y2 - len * Math.sin(ang - spread)],
    [x2 - len * Math.cos(ang + spread), y2 - len * Math.sin(ang + spread)],
  ];
}

/**
 * Move/resize an edit to a new rect, transforming any absolute geometry it carries
 * (ink points, highlight quads) so it follows the box.
 */
export function withRect<E extends Edit>(e: E, r: Rect): E {
  const old = e.rect;
  if (e.kind === 'ink') {
    const sx = old.w ? r.w / old.w : 1;
    const sy = old.h ? r.h / old.h : 1;
    const paths = e.paths.map((p) => ({
      points: p.points.map(([x, y, pr]) => [r.x + (x - old.x) * sx, r.y + (y - old.y) * sy, pr] as InkPoint),
    }));
    return { ...e, rect: r, paths };
  }
  if (e.kind === 'highlight') {
    const sx = old.w ? r.w / old.w : 1;
    const sy = old.h ? r.h / old.h : 1;
    const quads = e.quads.map((q) => ({ x: r.x + (q.x - old.x) * sx, y: r.y + (q.y - old.y) * sy, w: q.w * sx, h: q.h * sy }));
    return { ...e, rect: r, quads };
  }
  return { ...e, rect: r };
}

/** Size of the (unrotated) content inside an edit's rect. */
export function contentSize(e: { rect: Rect; rotation?: number }): { cw: number; ch: number } {
  return (e.rotation ?? 0) % 180 ? { cw: e.rect.h, ch: e.rect.w } : { cw: e.rect.w, ch: e.rect.h };
}

/** Rect (PDF space) for content of size cw×ch with the given rotation, anchored at a top-left PDF point. */
export function rectForContent(x: number, top: number, cw: number, ch: number, rotation = 0): Rect {
  const [w, h] = rotation % 180 ? [ch, cw] : [cw, ch];
  return { x, y: top - h, w, h };
}

/**
 * Frame for drawing rotated content in PDF space: maps content-local coords (origin bottom-left of
 * the unrotated content box, y up) to page coords, plus the pdf-lib rotation angle (deg, CCW).
 */
export function contentFrame(e: { rect: Rect; rotation?: number }) {
  const rot = e.rotation ?? 0;
  const { cw, ch } = contentSize(e);
  const cx = e.rect.x + e.rect.w / 2;
  const cy = e.rect.y + e.rect.h / 2;
  const a = (-rot * Math.PI) / 180; // visual clockwise → CCW-negative in y-up space
  const cos = Math.cos(a), sin = Math.sin(a);
  const toWorld = (lx: number, ly: number): [number, number] => {
    const dx = lx - cw / 2, dy = ly - ch / 2;
    return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos];
  };
  return { cw, ch, toWorld, angle: -rot };
}
