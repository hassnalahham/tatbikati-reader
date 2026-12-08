// Screen ⇄ PDF coordinate conversion — PLAN.md §6.2.
// `makeViewport` reproduces pdf.js PageViewport math exactly (so it also works for blank pages
// that have no pdf.js page object). Everything rotation/CropBox related goes through here.

import type { Rect, ViewBox } from '../../store/types';

export type Matrix = [number, number, number, number, number, number];

export interface Viewport {
  viewBox: ViewBox;
  scale: number;
  rotation: number;
  width: number;
  height: number;
  transform: Matrix;
}

/** 100% zoom = physical size on a 96-dpi screen (1pt = 96/72 css px) */
export const CSS_UNITS = 96 / 72;

export function normalizeRotation(r: number): 0 | 90 | 180 | 270 {
  const n = ((Math.round(r / 90) * 90) % 360 + 360) % 360;
  return n as 0 | 90 | 180 | 270;
}

export function makeViewport(viewBox: ViewBox, scale: number, rotation: number): Viewport {
  const rot = normalizeRotation(rotation);
  const centerX = (viewBox[2] + viewBox[0]) / 2;
  const centerY = (viewBox[3] + viewBox[1]) / 2;
  let rotateA: number, rotateB: number, rotateC: number, rotateD: number;
  switch (rot) {
    case 180:
      rotateA = -1; rotateB = 0; rotateC = 0; rotateD = 1;
      break;
    case 90:
      rotateA = 0; rotateB = 1; rotateC = 1; rotateD = 0;
      break;
    case 270:
      rotateA = 0; rotateB = -1; rotateC = -1; rotateD = 0;
      break;
    default:
      rotateA = 1; rotateB = 0; rotateC = 0; rotateD = -1;
  }
  let offsetCanvasX: number, offsetCanvasY: number, width: number, height: number;
  if (rotateA === 0) {
    offsetCanvasX = Math.abs(centerY - viewBox[1]) * scale;
    offsetCanvasY = Math.abs(centerX - viewBox[0]) * scale;
    width = (viewBox[3] - viewBox[1]) * scale;
    height = (viewBox[2] - viewBox[0]) * scale;
  } else {
    offsetCanvasX = Math.abs(centerX - viewBox[0]) * scale;
    offsetCanvasY = Math.abs(centerY - viewBox[1]) * scale;
    width = (viewBox[2] - viewBox[0]) * scale;
    height = (viewBox[3] - viewBox[1]) * scale;
  }
  const transform: Matrix = [
    rotateA * scale,
    rotateB * scale,
    rotateC * scale,
    rotateD * scale,
    offsetCanvasX - rotateA * scale * centerX - rotateC * scale * centerY,
    offsetCanvasY - rotateB * scale * centerX - rotateD * scale * centerY,
  ];
  return { viewBox, scale, rotation: rot, width, height, transform };
}

export function applyTransform(m: Matrix, x: number, y: number): [number, number] {
  return [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
}

export function invertTransform(m: Matrix): Matrix {
  const d = m[0] * m[3] - m[1] * m[2];
  return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[4] * m[3]) / d, (m[4] * m[1] - m[5] * m[0]) / d];
}

/** PDF user-space point → viewport (screen px, relative to page box top-left) */
export function pdfToViewport(vp: Viewport, x: number, y: number): [number, number] {
  return applyTransform(vp.transform, x, y);
}

/** viewport px → PDF user-space point */
export function viewportToPdf(vp: Viewport, x: number, y: number): [number, number] {
  return applyTransform(invertTransform(vp.transform), x, y);
}

/**
 * CSS matrix for a layer whose inner coordinates are "page-top" space: unrotated page,
 * origin at the view box top-left, y pointing down, units = PDF points.
 * u = x - vb0, v = vb3 - y  →  screen = M·(x, y).
 */
export function pageTopCssMatrix(vp: Viewport): string {
  const [a, b, c, d, e, f] = vp.transform;
  const [vb0, , , vb3] = vp.viewBox;
  const tx = a * vb0 + c * vb3 + e;
  const ty = b * vb0 + d * vb3 + f;
  return `matrix(${a}, ${b}, ${-c}, ${-d}, ${tx}, ${ty})`;
}

export interface TopRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function rectToTop(r: Rect, vb: ViewBox): TopRect {
  return { left: r.x - vb[0], top: vb[3] - (r.y + r.h), width: r.w, height: r.h };
}

export function topToRect(t: TopRect, vb: ViewBox): Rect {
  return { x: t.left + vb[0], y: vb[3] - (t.top + t.height), w: t.width, h: t.height };
}

export function pointToTop(x: number, y: number, vb: ViewBox): [number, number] {
  return [x - vb[0], vb[3] - y];
}

export function topToPoint(u: number, v: number, vb: ViewBox): [number, number] {
  return [u + vb[0], vb[3] - v];
}

/** Screen px (relative to page box) → page-top coordinates */
export function screenToTop(vp: Viewport, sx: number, sy: number): [number, number] {
  const [x, y] = viewportToPdf(vp, sx, sy);
  return pointToTop(x, y, vp.viewBox);
}

/** Bounding rect (PDF space) of a screen-space rect on the page */
export function screenRectToPdf(vp: Viewport, l: number, t: number, r: number, b: number): Rect {
  const pts = [viewportToPdf(vp, l, t), viewportToPdf(vp, r, t), viewportToPdf(vp, l, b), viewportToPdf(vp, r, b)];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export function normRect(x1: number, y1: number, x2: number, y2: number): Rect {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
