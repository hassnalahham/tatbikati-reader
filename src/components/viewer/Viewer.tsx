import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DocumentState } from '../../store/types';
import { useUi, ZOOM_MAX, ZOOM_MIN } from '../../store/uiStore';
import { CSS_UNITS, makeViewport, pdfToViewport } from '../../lib/pdf/coords';
import { pageDisplaySize } from '../../lib/actions';
import { PageView, pageGeometry } from './PageView';
import { FindBar } from './FindBar';

const PAD = 24;
const GAP = 24;
const PROPS_W = 260;

export function Viewer({ doc }: { doc: DocumentState }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });
  const [range, setRange] = useState<[number, number]>([0, 3]);
  const zoom = useUi((s) => s.zoom);
  const zoomMode = useUi((s) => s.zoomMode);
  const currentPage = useUi((s) => s.currentPage);
  const scrollRequest = useUi((s) => s.scrollRequest);
  const spaceHeld = useUi((s) => s.spaceHeld);
  const findOpen = useUi((s) => s.findOpen);
  const [grabbing, setGrabbing] = useState(false);

  const sizes = useMemo(() => doc.pageOrder.map((r) => pageDisplaySize(doc, r)), [doc]);

  // fit modes → effective zoom
  useLayoutEffect(() => {
    if (zoomMode === 'custom' || !sizes.length) return;
    // Reserve the properties panel's width whether or not it is showing, so selecting an object
    // doesn't re-zoom the page under the pointer.
    const panelShown = !!document.querySelector('.props');
    const availW = size.w + (panelShown ? PROPS_W : 0) - PROPS_W - PAD * 2 - 4;
    const availH = size.h - PAD * 2;
    let z: number;
    if (zoomMode === 'fit-width') {
      const maxW = Math.max(...sizes.map((s) => s.w));
      z = Math.min(1.5, availW / (maxW * CSS_UNITS));
    } else {
      const s = sizes[Math.min(currentPage, sizes.length - 1)];
      z = Math.min(availW / (s.w * CSS_UNITS), availH / (s.h * CSS_UNITS));
    }
    z = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z));
    if (Math.abs(z - useUi.getState().zoom) > 1e-3) useUi.setState({ zoom: z });
  }, [zoomMode, size, sizes, currentPage]);

  const scale = zoom * CSS_UNITS;
  const tops = useMemo(() => {
    const t: number[] = [];
    let y = PAD;
    for (const s of sizes) {
      t.push(y);
      y += s.h * scale + GAP;
    }
    return t;
  }, [sizes, scale]);

  const pageAt = useCallback(
    (y: number) => {
      let lo = 0, hi = tops.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (tops[mid] <= y) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    },
    [tops],
  );

  const updateFromScroll = useCallback(() => {
    const el = box.current;
    if (!el || !tops.length) return;
    const top = el.scrollTop, h = el.clientHeight;
    const first = pageAt(Math.max(0, top - h));
    const last = pageAt(top + h * 2);
    setRange((r) => (r[0] === Math.max(0, first - 1) && r[1] === last + 1 ? r : [Math.max(0, first - 1), last + 1]));
    const cur = pageAt(top + h * 0.35);
    useUi.getState().setCurrentPage(cur);
  }, [pageAt, tops.length]);

  // size observer
  useEffect(() => {
    const el = box.current!;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = box.current!;
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(updateFromScroll);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    updateFromScroll();
    return () => {
      el.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, [updateFromScroll]);

  // ---- zoom anchoring: keep the point under the pointer (or viewport centre) fixed
  const anchor = useRef<{ ax: number; ay: number } | null>(null);
  const prev = useRef<{ scale: number; tops: number[]; docId: string } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const p = prev.current;
    prev.current = { scale, tops, docId: doc.id };
    if (!el || !p || p.docId !== doc.id || p.scale === scale) return;
    const ax = anchor.current?.ax ?? el.clientWidth / 2;
    const ay = anchor.current?.ay ?? el.clientHeight / 2;
    anchor.current = null;
    const docY = el.scrollTop + ay;
    // which page was under the anchor, and where within it
    let i = 0;
    for (let k = 0; k < p.tops.length; k++) if (p.tops[k] <= docY) i = k;
    const ratio = scale / p.scale;
    const within = (docY - p.tops[i]) * ratio;
    el.scrollTop = tops[i] + within - ay;
    const docX = el.scrollLeft + ax;
    el.scrollLeft = (docX - PAD) * ratio + PAD - ax;
    updateFromScroll();
  }, [scale, tops, doc.id, updateFromScroll]);

  // ctrl+wheel zoom
  useEffect(() => {
    const el = box.current!;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      anchor.current = { ax: e.clientX - r.left, ay: e.clientY - r.top };
      const z = useUi.getState().zoom * Math.exp(-e.deltaY * 0.0015);
      useUi.getState().setZoom(z);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // scroll requests (page nav, search hits, outline)
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !scrollRequest) return;
    const i = Math.max(0, Math.min(scrollRequest.index, tops.length - 1));
    if (scrollRequest.point) {
      const ref = doc.pageOrder[i];
      const { vb, rotation } = pageGeometry(doc, ref);
      const vp = makeViewport(vb, scale, rotation);
      const [sx, sy] = pdfToViewport(vp, scrollRequest.point[0], scrollRequest.point[1]);
      el.scrollTop = tops[i] + sy - el.clientHeight / 3;
      const pageLeft = Math.max(PAD, (el.scrollWidth - vp.width) / 2);
      if (el.scrollWidth > el.clientWidth) el.scrollLeft = pageLeft + sx - el.clientWidth / 2;
    } else {
      el.scrollTop = tops[i] - 8;
    }
    useUi.getState().setCurrentPage(i);
    updateFromScroll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollRequest]);

  // space-to-pan
  const pan = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const onPointerDownCapture = (e: React.PointerEvent) => {
    if (!spaceHeld && e.button !== 1) return;
    e.preventDefault();
    e.stopPropagation();
    const el = box.current!;
    pan.current = { x: e.clientX, y: e.clientY, sl: el.scrollLeft, st: el.scrollTop };
    setGrabbing(true);
    const move = (ev: PointerEvent) => {
      if (!pan.current) return;
      el.scrollLeft = pan.current.sl - (ev.clientX - pan.current.x);
      el.scrollTop = pan.current.st - (ev.clientY - pan.current.y);
    };
    const up = () => {
      pan.current = null;
      setGrabbing(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="viewer-wrap">
      {findOpen && <FindBar />}
      <div
        ref={box}
        className={`viewer ${spaceHeld || grabbing ? 'panning' : ''} ${grabbing ? 'grabbing' : ''}`}
        tabIndex={-1}
        aria-label="Document pages"
        onPointerDownCapture={onPointerDownCapture}
      >
        <div className="pages">
          {doc.pageOrder.map((ref, i) => (
            <PageView key={ref.key} doc={doc} pageRef={ref} index={i} scale={scale} active={i >= range[0] && i <= range[1]} />
          ))}
        </div>
      </div>
    </div>
  );
}
