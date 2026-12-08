// On-screen rendering of each edit type. Coordinates are "page-top" points (see coords.ts);
// the parent overlay applies a CSS matrix for zoom + rotation, so 1 unit here = 1 PDF point.
import { useEffect, useLayoutEffect, useRef } from 'react';
import type { Edit, TextEdit, TextReplaceEdit, ViewBox } from '../../store/types';
import { rectToTop } from '../../lib/pdf/coords';
import { baselineFromTop, cssFamily } from '../../lib/pdf/fonts';
import { CHECK_PATH, CROSS_PATH, arrowHead, contentSize, inkOutline, polygonToPath, rectForContent } from '../../lib/geometry';

/** Style for content of size cw×ch centred in its rect and rotated (keeps it upright on rotated pages). */
function innerStyle(e: Edit, rw: number, rh: number): React.CSSProperties {
  const { cw, ch } = contentSize(e);
  return { position: 'absolute', left: (rw - cw) / 2, top: (rh - ch) / 2, width: cw, height: ch, transform: e.rotation ? `rotate(${e.rotation}deg)` : undefined };
}
import { DATE_LINE_HEIGHT, HIGHLIGHT_OPACITY } from '../../lib/pdf/export';
import { useDocs } from '../../store/documentStore';
import { useUi } from '../../store/uiStore';
import * as ops from '../../store/ops';

interface ViewProps {
  edit: Edit;
  vb: ViewBox;
  selectable: boolean;
  editing: boolean;
}

export function EditView({ edit, vb, selectable, editing }: ViewProps) {
  const t = rectToTop(edit.rect, vb);
  const style: React.CSSProperties = { left: t.left, top: t.top, width: t.width, height: t.height, opacity: edit.opacity ?? 1 };
  const cls = `obj ${selectable && !edit.locked ? 'selectable' : ''}`;
  const common = { 'data-edit-id': edit.id, className: cls } as const;

  switch (edit.kind) {
    case 'text':
      return <TextBoxView edit={edit} vb={vb} editing={editing} selectable={selectable} />;
    case 'textReplace':
      return <TextReplaceView edit={edit} vb={vb} editing={editing} selectable={selectable} />;
    case 'image':
    case 'signature':
      return (
        <div {...common} style={style}>
          <img src={edit.dataUrl} alt={edit.kind} draggable={false} style={{ ...innerStyle(edit, t.width, t.height), display: 'block' }} />
        </div>
      );
    case 'ink': {
      const map = (x: number, y: number): [number, number] => [x - vb[0], vb[3] - y];
      return (
        <div {...common} style={style}>
          <svg width={t.width} height={t.height} viewBox={`${t.left} ${t.top} ${t.width} ${t.height}`} style={{ overflow: 'visible', display: 'block' }}>
            {edit.paths.map((p, i) => (
              <path key={i} d={polygonToPath(inkOutline(p.points, edit.width), map)} fill={edit.color} />
            ))}
          </svg>
        </div>
      );
    }
    case 'highlight':
      // visible colour is painted by HighlightLayer (multiply blend); here only hit targets
      return (
        <>
          {edit.quads.map((q, i) => {
            const qt = rectToTop(q, vb);
            return <div key={i} data-edit-id={edit.id} className={cls} style={{ left: qt.left, top: qt.top, width: qt.width, height: qt.height }} />;
          })}
        </>
      );
    case 'shape': {
      const sw = edit.strokeWidth;
      const w = t.width, h = t.height;
      let shape: React.ReactNode;
      if (edit.shape === 'rect') {
        shape = <rect x={sw / 2} y={sw / 2} width={Math.max(0, w - sw)} height={Math.max(0, h - sw)} stroke={edit.stroke} strokeWidth={sw} fill={edit.fill ?? 'none'} />;
      } else if (edit.shape === 'ellipse') {
        shape = <ellipse cx={w / 2} cy={h / 2} rx={Math.max(0.1, w / 2 - sw / 2)} ry={Math.max(0.1, h / 2 - sw / 2)} stroke={edit.stroke} strokeWidth={sw} fill={edit.fill ?? 'none'} />;
      } else {
        const [fx1, fy1, fx2, fy2] = edit.ends ?? [0, 0, 1, 1];
        const x1 = fx1 * w, y1 = fy1 * h, x2 = fx2 * w, y2 = fy2 * h;
        shape = (
          <>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke={edit.stroke} strokeWidth={sw} strokeLinecap="round" />
            {edit.shape === 'arrow' && <polygon points={arrowHead(x1, y1, x2, y2, sw).map((p) => p.join(',')).join(' ')} fill={edit.stroke} />}
          </>
        );
      }
      return (
        <div {...common} style={style}>
          <svg width={w} height={h} style={{ overflow: 'visible', display: 'block' }}>
            {shape}
          </svg>
        </div>
      );
    }
    case 'whiteout':
      return <div {...common} style={{ ...style, background: edit.color }} />;
    case 'check':
    case 'cross': {
      const paths = edit.kind === 'check' ? CHECK_PATH : CROSS_PATH;
      const sw = Math.max(0.5, Math.min(t.width, t.height) * 0.12);
      const { cw, ch } = contentSize(edit);
      return (
        <div {...common} style={style}>
          <svg width={cw} height={ch} style={{ ...innerStyle(edit, t.width, t.height), overflow: 'visible', display: 'block' }}>
            {paths.map((pts, i) => (
              <polyline key={i} points={pts.map(([fx, fy]) => `${fx * cw},${fy * ch}`).join(' ')} stroke={edit.color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
            ))}
          </svg>
        </div>
      );
    }
    case 'date': {
      const fs = contentSize(edit).ch / DATE_LINE_HEIGHT;
      return (
        <div {...common} style={style}>
          <div style={{ ...innerStyle(edit, t.width, t.height), fontFamily: cssFamily('sans'), fontSize: fs, lineHeight: DATE_LINE_HEIGHT, color: edit.color, whiteSpace: 'pre', fontKerning: 'none' }}>
            {edit.value}
          </div>
        </div>
      );
    }
  }
}

/** Highlights get their own multiply-blended layer so they tint the page like a real marker. */
export function HighlightLayer({ edits, vb }: { edits: Edit[]; vb: ViewBox }) {
  return (
    <>
      {edits.map((e) =>
        e.kind === 'highlight'
          ? e.quads.map((q, i) => {
              const t = rectToTop(q, vb);
              return <div key={e.id + i} style={{ position: 'absolute', left: t.left, top: t.top, width: t.width, height: t.height, background: e.color, opacity: e.opacity ?? HIGHLIGHT_OPACITY }} />;
            })
          : null,
      )}
    </>
  );
}

// ------------------------------------------------------------------ text editing

function placeCaretAtEnd(el: HTMLElement) {
  el.focus();
  const sel = window.getSelection();
  if (!sel) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

function readText(el: HTMLElement) {
  return el.innerText.replace(/\n$/, '');
}

/** Finish inline editing: returns to the Select tool unless "stay in tool" is on. */
function finishEditing(id: string, text: string, isTextBox: boolean) {
  const docs = useDocs.getState();
  const ui = useUi.getState();
  const tx = docs.txBase;
  const baseHad = !!tx && tx.snap.edits.some((e) => e.id === id);
  if (isTextBox) {
    if (!text.trim()) {
      if (tx && !baseHad) docs.cancelTx();
      else {
        docs.apply((s) => ops.removeEdits(s, [id]), { record: false });
        docs.commitTx();
      }
      ui.select([]);
    } else {
      docs.apply((s) => ops.updateEdit(s, id, { text } as Partial<Edit>), { record: false });
      docs.commitTx();
      ui.select([id]);
    }
    if (ui.tool === 'text' && !ui.settings.stayInTool) ui.setTool('select');
  } else {
    const d = docs.docs.find((x) => x.id === docs.activeId);
    const e = d?.edits.find((x) => x.id === id) as TextReplaceEdit | undefined;
    if (tx && !baseHad && e && text === e.original) docs.cancelTx(); // nothing changed
    else {
      docs.apply((s) => ops.updateEdit(s, id, { newText: text } as Partial<Edit>), { record: false });
      docs.commitTx();
    }
  }
  ui.setEditing(null);
}

function useEditable(editing: boolean, initial: string, onDone: (text: string, cancelled: boolean) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (!editing || !ref.current) return;
    done.current = false;
    ref.current.textContent = initial;
    placeCaretAtEnd(ref.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  const finish = (cancelled: boolean) => {
    if (done.current || !ref.current) return;
    done.current = true;
    onDone(readText(ref.current), cancelled);
  };
  return { ref, finish };
}

function TextBoxView({ edit, vb, editing, selectable }: { edit: TextEdit; vb: ViewBox; editing: boolean; selectable: boolean }) {
  const t = rectToTop(edit.rect, vb);
  const { ref, finish } = useEditable(editing, edit.text, (text) => finishEditing(edit.id, text, true));
  const measureRef = useRef<HTMLDivElement>(null);
  const rot = edit.rotation ?? 0;
  const { cw, ch } = contentSize(edit);

  // Keep the stored rect in sync with the laid-out text (font/size changes, typing). Top-left stays put.
  useLayoutEffect(() => {
    const el = editing ? ref.current : measureRef.current;
    if (!el) return;
    const measure = () => {
      const w = edit.autoWidth ? el.offsetWidth : cw;
      const h = el.offsetHeight;
      if (Math.abs(w - cw) > 0.25 || Math.abs(h - ch) > 0.25) {
        const r = edit.rect;
        const next = rectForContent(r.x, r.y + r.h, w, h, rot);
        useDocs.getState().apply((s) => ops.updateEdit(s, edit.id, { rect: next }), { record: false });
      }
    };
    measure();
    // re-measure when layout changes (typing, web font finishing loading, style edits)
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });

  const inner: React.CSSProperties = {
    position: 'absolute',
    left: (t.width - cw) / 2,
    top: (t.height - ch) / 2,
    transform: rot ? `rotate(${rot}deg)` : undefined,
    width: edit.autoWidth ? 'max-content' : cw,
    minWidth: editing ? 4 : undefined,
    minHeight: edit.fontSize * edit.lineHeight,
    fontFamily: cssFamily(edit.fontFamily),
    fontSize: edit.fontSize,
    lineHeight: edit.lineHeight,
    color: edit.color,
    fontWeight: edit.bold ? 700 : 400,
    fontStyle: edit.italic ? 'italic' : 'normal',
    textAlign: edit.align,
    fontKerning: 'none',
  };
  const textCls = `textbox ${edit.autoWidth ? '' : 'wrap'}`;
  return (
    <div
      data-edit-id={edit.id}
      className={`obj ${selectable && !editing ? 'selectable' : ''}`}
      style={{ left: t.left, top: t.top, width: t.width, height: t.height, opacity: edit.opacity ?? 1 }}
    >
      {editing ? (
        <div
          key="edit"
          ref={ref}
          className={textCls}
          style={inner}
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          spellCheck
          role="textbox"
          aria-multiline="true"
          aria-label="Text box"
          onBlur={() => finish(false)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Escape') {
              e.preventDefault();
              (e.currentTarget as HTMLElement).blur();
            }
          }}
          onPointerDown={(e) => e.stopPropagation()}
        />
      ) : (
        <div key="view" ref={measureRef} className={textCls} style={inner}>
          {edit.text}
        </div>
      )}
    </div>
  );
}

function TextReplaceView({ edit, vb, editing, selectable }: { edit: TextReplaceEdit; vb: ViewBox; editing: boolean; selectable: boolean }) {
  const pad = 1;
  const t = rectToTop(edit.rect, vb);
  const baselineV = vb[3] - (edit.rect.y + edit.baselineOffset);
  const textTop = baselineV - (t.top - pad) - baselineFromTop(edit.fontSize, 1.2);
  const cancelled = useRef(false);
  const { ref, finish } = useEditable(editing, edit.newText, (text) => {
    if (cancelled.current) {
      cancelled.current = false;
      useDocs.getState().cancelTx();
      useUi.getState().setEditing(null);
      return;
    }
    finishEditing(edit.id, text, false);
  });
  const textStyle: React.CSSProperties = {
    position: 'absolute',
    left: pad,
    top: textTop,
    whiteSpace: 'pre',
    fontFamily: cssFamily(edit.fontFamily),
    fontSize: edit.fontSize,
    lineHeight: 1.2,
    color: edit.color,
    fontWeight: edit.bold ? 700 : 400,
    fontStyle: edit.italic ? 'italic' : 'normal',
    fontKerning: 'none',
    outline: 'none',
    minWidth: 4,
  };
  return (
    <div
      data-edit-id={edit.id}
      className={`obj ${selectable && !editing ? 'selectable' : ''}`}
      style={{ left: t.left - pad, top: t.top - pad, width: t.width + pad * 2, height: t.height + pad * 2, background: edit.coverColor, opacity: edit.opacity ?? 1 }}
    >
      {editing ? (
        <div
          key="edit"
          ref={ref}
          contentEditable="plaintext-only"
          suppressContentEditableWarning
          role="textbox"
          aria-label="Edit text"
          className="textbox"
          style={{ ...textStyle, cursor: 'text', userSelect: 'text', caretColor: 'var(--accent)' }}
          onBlur={() => finish(false)}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget as HTMLElement).blur();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelled.current = true;
              (e.currentTarget as HTMLElement).blur();
            }
          }}
        />
      ) : (
        <div key="view" style={textStyle}>
          {edit.newText}
        </div>
      )}
    </div>
  );
}
