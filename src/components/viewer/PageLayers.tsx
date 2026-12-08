// Page canvas (pdf.js render), text layer (selection/search) and AcroForm field layer.
import { useEffect, useRef, useState } from 'react';
import { TextLayer } from 'pdfjs-dist';
import { Check } from 'lucide-react';
import { renderPage } from '../../lib/pdf/render';
import { getPage } from '../../lib/pdf/loader';
import { getTextContent } from '../../lib/pdf/text';
import { setPageCanvas } from '../../lib/pdf/canvasRegistry';
import { rectToTop } from '../../lib/pdf/coords';
import type { FormValue, ViewBox } from '../../store/types';
import { useDocs } from '../../store/documentStore';
import * as ops from '../../store/ops';

export function PageCanvas({ pageKey, sourceId, index, scale, rotation }: { pageKey: string; sourceId: string; index: number; scale: number; rotation: number }) {
  const holder = useRef<HTMLDivElement>(null);
  const hasCanvas = useRef(false);
  useEffect(() => {
    let handle: ReturnType<typeof renderPage> | null = null;
    // first paint immediately; on zoom, keep the CSS-scaled bitmap and re-render after 150ms idle
    const t = setTimeout(
      () => {
        handle = renderPage(sourceId, index, scale, rotation);
        handle.promise
          .then((c) => {
            if (!c || !holder.current) return;
            holder.current.replaceChildren(c);
            hasCanvas.current = true;
            setPageCanvas(pageKey, c);
          })
          .catch((e) => console.warn('render failed', e));
      },
      hasCanvas.current ? 150 : 0,
    );
    return () => {
      clearTimeout(t);
      handle?.cancel();
    };
  }, [pageKey, sourceId, index, scale, rotation]);
  useEffect(() => () => void setPageCanvas(pageKey, null), [pageKey]);
  return <div ref={holder} style={{ position: 'absolute', inset: 0 }} />;
}

export function TextLayerView({ sourceId, index, scale, rotation, interactive }: { sourceId: string; index: number; scale: number; rotation: number; interactive: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  useEffect(() => {
    const div = ref.current;
    if (!div) return;
    let layer: TextLayer | null = null;
    let cancelled = false;
    div.replaceChildren();
    (async () => {
      const [page, tc] = await Promise.all([getPage(sourceId, index), getTextContent(sourceId, index)]);
      if (cancelled) return;
      div.style.setProperty('--total-scale-factor', String(scaleRef.current));
      layer = new TextLayer({ textContentSource: tc, container: div, viewport: page.getViewport({ scale: scaleRef.current, rotation }) });
      await layer.render().catch(() => {});
      if (cancelled) return;
      const end = document.createElement('div');
      end.className = 'endOfContent';
      div.append(end);
    })().catch(() => {});
    return () => {
      cancelled = true;
      layer?.cancel();
    };
  }, [sourceId, index, rotation]);
  // zoom: the layer is laid out in CSS calc() of this variable, so updating it is enough
  useEffect(() => {
    ref.current?.style.setProperty('--total-scale-factor', String(scale));
  }, [scale]);
  return (
    <div
      ref={ref}
      className={`textLayer ${interactive ? '' : 'inactive'}`}
      onPointerDown={(e) => ref.current?.classList.toggle('selecting', e.button === 0)}
      onPointerUp={() => ref.current?.classList.remove('selecting')}
    />
  );
}

// ------------------------------------------------------------------ forms (M9)

interface FieldAnnot {
  id: string;
  fieldName: string;
  fieldType: 'Tx' | 'Btn' | 'Ch';
  rect: [number, number, number, number];
  fieldValue?: string | string[];
  multiLine?: boolean;
  checkBox?: boolean;
  radioButton?: boolean;
  pushButton?: boolean;
  exportValue?: string;
  buttonValue?: string;
  combo?: boolean;
  options?: { exportValue: string; displayValue: string }[];
  readOnly?: boolean;
  maxLen?: number;
  comb?: boolean;
  textAlignment?: number;
  defaultAppearanceData?: { fontSize?: number };
  password?: boolean;
}

const fieldCache = new Map<string, Promise<FieldAnnot[]>>();

function getFields(sourceId: string, index: number) {
  const key = `${sourceId}:${index}`;
  let p = fieldCache.get(key);
  if (!p) {
    p = getPage(sourceId, index)
      .then((page) => page.getAnnotations())
      .then((annots) =>
        (annots as unknown as (FieldAnnot & { subtype: string })[]).filter(
          (a) => a.subtype === 'Widget' && a.fieldName && ['Tx', 'Btn', 'Ch'].includes(a.fieldType) && !a.pushButton,
        ),
      )
      .catch(() => []);
    fieldCache.set(key, p);
  }
  return p;
}

export function FormLayer({ sourceId, index, vb, matrix, active, formValues, docId }: { sourceId: string; index: number; vb: ViewBox; matrix: string; active: boolean; formValues: Record<string, FormValue>; docId: string }) {
  const [fields, setFields] = useState<FieldAnnot[]>([]);
  useEffect(() => {
    let alive = true;
    getFields(sourceId, index).then((f) => alive && setFields(f));
    return () => {
      alive = false;
    };
  }, [sourceId, index]);
  if (!fields.length) return null;

  const set = (name: string, v: FormValue, record = true) => useDocs.getState().apply((s) => ops.setFormValue(s, name, v), { docId, record });
  // typing in a text field = one undo step (committed on blur)
  const typing = { onFocus: () => useDocs.getState().beginTx(docId), onBlur: () => useDocs.getState().commitTx() };
  const valueOf = (f: FieldAnnot): FormValue => {
    if (f.fieldName in formValues) return formValues[f.fieldName];
    if (f.checkBox) return !!f.fieldValue && f.fieldValue !== 'Off';
    if (Array.isArray(f.fieldValue)) return f.fieldValue[0] ?? '';
    return f.fieldValue ?? '';
  };

  return (
    <div className={`form-layer ${active ? 'active' : ''}`} style={{ width: vb[2] - vb[0], height: vb[3] - vb[1], transform: matrix }}>
      {fields.map((f) => {
        const [x1, y1, x2, y2] = f.rect;
        const t = rectToTop({ x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) }, vb);
        const fsz = f.defaultAppearanceData?.fontSize || Math.min(12, Math.max(6, t.height * 0.65));
        const style: React.CSSProperties = { left: t.left, top: t.top, width: t.width, height: t.height, fontSize: fsz, textAlign: f.textAlignment === 1 ? 'center' : f.textAlignment === 2 ? 'right' : 'left' };
        const v = valueOf(f);
        const common = { className: 'field', style, disabled: f.readOnly, title: f.fieldName, 'aria-label': f.fieldName, tabIndex: active ? 0 : -1 };
        if (f.fieldType === 'Tx') {
          return f.multiLine ? (
            <textarea key={f.id} {...common} {...typing} value={String(v)} maxLength={f.maxLen || undefined} onChange={(e) => set(f.fieldName, e.target.value, false)} />
          ) : (
            <input key={f.id} {...common} {...typing} type={f.password ? 'password' : 'text'} value={String(v)} maxLength={f.maxLen || undefined} onChange={(e) => set(f.fieldName, e.target.value, false)} />
          );
        }
        if (f.fieldType === 'Btn' && f.checkBox) {
          return (
            <button key={f.id} {...common} className="field check" role="checkbox" aria-checked={!!v} onClick={() => set(f.fieldName, !v)}>
              {v ? <Check size={Math.max(6, Math.min(t.width, t.height) * 0.85)} strokeWidth={3} /> : null}
            </button>
          );
        }
        if (f.fieldType === 'Btn' && f.radioButton) {
          const on = v === f.buttonValue;
          return (
            <button key={f.id} {...common} className="field check" role="radio" aria-checked={on} style={{ ...style, borderRadius: '50%' }} onClick={() => set(f.fieldName, f.buttonValue ?? '')}>
              {on ? <span style={{ width: '50%', height: '50%', borderRadius: '50%', background: '#000' }} /> : null}
            </button>
          );
        }
        if (f.fieldType === 'Ch') {
          return (
            <select key={f.id} {...common} value={String(v)} size={f.combo ? undefined : Math.max(2, Math.floor(t.height / (fsz * 1.3)))} onChange={(e) => set(f.fieldName, e.target.value)}>
              {f.combo && <option value="" />}
              {(f.options ?? []).map((o) => (
                <option key={o.exportValue} value={o.exportValue}>
                  {o.displayValue}
                </option>
              ))}
            </select>
          );
        }
        return null;
      })}
    </div>
  );
}

export function clearFieldCache(sourceId: string) {
  for (const k of [...fieldCache.keys()]) if (k.startsWith(sourceId + ':')) fieldCache.delete(k);
}
