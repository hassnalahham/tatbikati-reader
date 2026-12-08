import { describe, expect, it } from 'vitest';
import { makeViewport, normalizeRotation, pdfToViewport, rectToTop, screenToTop, topToRect, viewportToPdf } from '../src/lib/pdf/coords';
import type { ViewBox } from '../src/store/types';

const A4: ViewBox = [0, 0, 595, 842];
const CROPPED: ViewBox = [50, 100, 450, 700]; // non-zero CropBox origin

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 6));

describe('makeViewport', () => {
  it('rotation 0: top-left of page is screen origin, y flipped', () => {
    const vp = makeViewport(A4, 2, 0);
    expect(vp.width).toBe(1190);
    expect(vp.height).toBe(1684);
    close(pdfToViewport(vp, 0, 842), [0, 0]);
    close(pdfToViewport(vp, 595, 0), [1190, 1684]);
  });

  it('rotation 90: page bottom-left goes to screen top-left, dims swap', () => {
    const vp = makeViewport(A4, 1, 90);
    expect(vp.width).toBe(842);
    expect(vp.height).toBe(595);
    close(pdfToViewport(vp, 0, 0), [0, 0]);
    close(pdfToViewport(vp, 0, 842), [842, 0]);
    close(pdfToViewport(vp, 595, 0), [0, 595]);
  });

  it('rotation 180: page bottom-right is screen top-left', () => {
    const vp = makeViewport(A4, 1, 180);
    close(pdfToViewport(vp, 595, 0), [0, 0]);
    close(pdfToViewport(vp, 0, 842), [595, 842]);
  });

  it('rotation 270: page top-right is screen top-left', () => {
    const vp = makeViewport(A4, 1, 270);
    expect(vp.width).toBe(842);
    close(pdfToViewport(vp, 595, 842), [0, 0]);
    close(pdfToViewport(vp, 0, 0), [842, 595]);
  });

  for (const rot of [0, 90, 180, 270]) {
    it(`round-trips points at rotation ${rot} with a cropped view box`, () => {
      const vp = makeViewport(CROPPED, 1.5, rot);
      for (const p of [[50, 100], [450, 700], [123.4, 567.8]] as [number, number][]) {
        const s = pdfToViewport(vp, p[0], p[1]);
        close(viewportToPdf(vp, s[0], s[1]), p);
      }
      // the view box exactly fills the viewport
      const corners = [[50, 100], [450, 100], [50, 700], [450, 700]].map(([x, y]) => pdfToViewport(vp, x, y));
      expect(Math.min(...corners.map((c) => c[0]))).toBeCloseTo(0, 6);
      expect(Math.min(...corners.map((c) => c[1]))).toBeCloseTo(0, 6);
      expect(Math.max(...corners.map((c) => c[0]))).toBeCloseTo(vp.width, 6);
      expect(Math.max(...corners.map((c) => c[1]))).toBeCloseTo(vp.height, 6);
    });
  }
});

describe('page-top space', () => {
  it('rectToTop / topToRect are inverse and respect the CropBox origin', () => {
    const r = { x: 60, y: 600, w: 100, h: 40 };
    const t = rectToTop(r, CROPPED);
    expect(t).toEqual({ left: 10, top: 60, width: 100, height: 40 });
    expect(topToRect(t, CROPPED)).toEqual(r);
  });

  it('screenToTop maps the screen top-left of an unrotated page to (0,0)', () => {
    const vp = makeViewport(CROPPED, 2, 0);
    close(screenToTop(vp, 0, 0), [0, 0]);
    close(screenToTop(vp, 20, 40), [10, 20]);
  });
});

it('normalizeRotation', () => {
  expect(normalizeRotation(-90)).toBe(270);
  expect(normalizeRotation(450)).toBe(90);
  expect(normalizeRotation(360)).toBe(0);
});
