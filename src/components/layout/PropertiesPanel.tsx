import { AlignCenter, AlignLeft, AlignRight, ArrowDown, ArrowUp, Bold, Italic, Lock, Pipette, Trash2, Unlock } from 'lucide-react';
import { useActiveDoc, useDocs } from '../../store/documentStore';
import { useUi, type ToolOptions } from '../../store/uiStore';
import type { Edit, FontFamily } from '../../store/types';
import * as ops from '../../store/ops';
import { ColorSwatches, HIGHLIGHT_COLORS, Row, Segmented, Slider } from '../common/Controls';
import { FAMILY_LABEL } from '../../lib/pdf/fonts';
import { deleteSelection } from '../../lib/actions';
import { getPageCanvas } from '../../lib/pdf/canvasRegistry';
import { formatDate, uid } from '../../lib/util';
import { DATE_LINE_HEIGHT } from '../../lib/pdf/export';

const TITLES: Record<string, string> = {
  text: 'Text',
  textReplace: 'Edited text',
  image: 'Image',
  signature: 'Signature',
  ink: 'Drawing',
  highlight: 'Highlight',
  shape: 'Shape',
  whiteout: 'Whiteout',
  check: 'Check mark',
  cross: 'Cross',
  date: 'Date',
};

/** Live edit (no history) while dragging a slider; commitTx on release records one undo step. */
function useEditUpdater(ids: string[]) {
  const docs = useDocs.getState;
  return {
    set: (patch: Partial<Edit> | ((e: Edit) => Partial<Edit>), record = true) =>
      docs().apply((s) => ops.updateEdits(s, ids, (e) => ({ ...e, ...(typeof patch === 'function' ? patch(e) : patch) }) as Edit), { record }),
    begin: () => !docs().txBase && docs().beginTx(),
    commit: () => docs().commitTx(),
  };
}

export function PropertiesPanel() {
  const doc = useActiveDoc();
  const selection = useUi((s) => s.selection);
  const tool = useUi((s) => s.tool);
  const opts = useUi((s) => s.toolOpts);
  if (!doc) return null;
  const selected = doc.edits.filter((e) => selection.includes(e.id));

  if (selected.length) return <SelectionProps edits={selected} />;
  const toolPanels: Partial<Record<string, keyof ToolOptions>> = { text: 'text', draw: 'ink', shape: 'shape', highlight: 'highlight', whiteout: 'whiteout', stamp: 'stamp' };
  const k = toolPanels[tool];
  if (!k) return null;
  return (
    <aside className="props" aria-label="Tool options">
      <h3>{k === 'ink' ? 'Draw' : k[0].toUpperCase() + k.slice(1)} defaults</h3>
      <div className="body">
        <ToolDefaults k={k} opts={opts} />
      </div>
    </aside>
  );
}

function ToolDefaults({ k, opts }: { k: keyof ToolOptions; opts: ToolOptions }) {
  const ui = useUi.getState();
  switch (k) {
    case 'text': {
      const o = opts.text;
      return <TextControls value={o} onChange={(p) => ui.setToolOpts('text', p)} />;
    }
    case 'ink':
      return (
        <>
          <Row label="Color"><ColorSwatches label="Ink colour" value={opts.ink.color} onChange={(c) => c && ui.setToolOpts('ink', { color: c })} /></Row>
          <Row label="Thickness"><Slider label="Thickness" min={1} max={12} step={0.5} value={opts.ink.width} onChange={(v) => ui.setToolOpts('ink', { width: v })} format={(v) => `${v} pt`} /></Row>
          <Row label="Opacity"><Slider label="Opacity" min={10} max={100} value={Math.round(opts.ink.opacity * 100)} onChange={(v) => ui.setToolOpts('ink', { opacity: v / 100 })} format={(v) => `${v}%`} /></Row>
        </>
      );
    case 'shape':
      return (
        <>
          <Row label="Stroke"><ColorSwatches label="Stroke colour" value={opts.shape.stroke} onChange={(c) => c && ui.setToolOpts('shape', { stroke: c })} /></Row>
          <Row label="Fill"><ColorSwatches label="Fill colour" allowNone value={opts.shape.fill} onChange={(c) => ui.setToolOpts('shape', { fill: c })} /></Row>
          <Row label="Stroke width"><Slider label="Stroke width" min={0.5} max={12} step={0.5} value={opts.shape.strokeWidth} onChange={(v) => ui.setToolOpts('shape', { strokeWidth: v })} format={(v) => `${v} pt`} /></Row>
          <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: 12 }}>Hold Shift while dragging for squares, circles and 45° lines.</p>
        </>
      );
    case 'highlight':
      return (
        <>
          <Row label="Color"><ColorSwatches label="Highlight colour" colors={HIGHLIGHT_COLORS} allowCustom={false} value={opts.highlight.color} onChange={(c) => c && ui.setToolOpts('highlight', { color: c })} /></Row>
          <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: 12 }}>Select text to highlight it. On scanned areas, drag a rectangle.</p>
        </>
      );
    case 'whiteout':
      return (
        <Row label="Fill"><ColorSwatches label="Whiteout colour" colors={['#FFFFFF', '#F7F7F8', '#000000']} value={opts.whiteout.color} onChange={(c) => c && ui.setToolOpts('whiteout', { color: c })} /></Row>
      );
    case 'stamp':
      return (
        <>
          <Row label="Stamp">
            <Segmented label="Stamp" value={opts.stamp.kind} onChange={(v) => ui.setToolOpts('stamp', { kind: v })} options={[{ value: 'check', label: '✓ Check' }, { value: 'cross', label: '✗ Cross' }, { value: 'date', label: 'Date' }]} />
          </Row>
          <Row label="Color"><ColorSwatches label="Stamp colour" value={opts.stamp.color} onChange={(c) => c && ui.setToolOpts('stamp', { color: c })} /></Row>
          {opts.stamp.kind === 'date' && <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: 12 }}>Today: {formatDate(new Date(), ui.settings.dateFormat)} (format in Settings)</p>}
        </>
      );
  }
}

interface TextLike {
  fontFamily: FontFamily;
  fontSize: number;
  color: string;
  bold?: boolean;
  italic?: boolean;
  align?: 'left' | 'center' | 'right';
  lineHeight?: number;
}

function TextControls({ value, onChange, onBegin, onCommit, showAlign = true }: { value: TextLike; onChange: (p: Partial<TextLike>, record?: boolean) => void; onBegin?: () => void; onCommit?: () => void; showAlign?: boolean }) {
  return (
    <>
      <Row label="Font">
        <select className="field-input" value={value.fontFamily} onChange={(e) => onChange({ fontFamily: e.target.value as FontFamily })}>
          {(['sans', 'serif', 'mono'] as FontFamily[]).map((f) => (
            <option key={f} value={f}>{FAMILY_LABEL[f]}</option>
          ))}
        </select>
      </Row>
      <Row label="Size">
        <input
          className="field-input tabular"
          type="number"
          min={6}
          max={144}
          step={1}
          value={Math.round(value.fontSize * 10) / 10}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (v >= 6 && v <= 144) onChange({ fontSize: v });
          }}
          onKeyDown={(e) => e.stopPropagation()}
        />
      </Row>
      <Row label="Color"><ColorSwatches label="Text colour" value={value.color} onChange={(c) => c && onChange({ color: c })} /></Row>
      <div className="flex gap-2 items-center">
        <button className={`icon-btn ${value.bold ? 'on' : ''}`} aria-pressed={!!value.bold} title="Bold" aria-label="Bold" onClick={() => onChange({ bold: !value.bold })}><Bold size={16} /></button>
        <button className={`icon-btn ${value.italic ? 'on' : ''}`} aria-pressed={!!value.italic} title="Italic" aria-label="Italic" onClick={() => onChange({ italic: !value.italic })}><Italic size={16} /></button>
        {showAlign && value.align && (
          <>
            <span style={{ width: 8 }} />
            {(['left', 'center', 'right'] as const).map((a) => {
              const Icon = a === 'left' ? AlignLeft : a === 'center' ? AlignCenter : AlignRight;
              return (
                <button key={a} className={`icon-btn ${value.align === a ? 'on' : ''}`} aria-pressed={value.align === a} title={`Align ${a}`} aria-label={`Align ${a}`} onClick={() => onChange({ align: a })}>
                  <Icon size={16} />
                </button>
              );
            })}
          </>
        )}
      </div>
      {value.lineHeight !== undefined && (
        <Row label="Line height">
          <Slider label="Line height" min={0.9} max={2.5} step={0.05} value={value.lineHeight} onChange={(v) => { onBegin?.(); onChange({ lineHeight: v }, false); }} onCommit={onCommit} format={(v) => v.toFixed(2)} />
        </Row>
      )}
    </>
  );
}

function SelectionProps({ edits }: { edits: Edit[] }) {
  const ids = edits.map((e) => e.id);
  const u = useEditUpdater(ids);
  const ui = useUi.getState();
  const first = edits[0];
  const single = edits.length === 1;
  const kinds = new Set(edits.map((e) => e.kind));
  const kind = kinds.size === 1 ? first.kind : null;
  const opacity = Math.round((first.opacity ?? (first.kind === 'highlight' ? 0.35 : 1)) * 100);

  const opacityRow = (
    <Row label="Opacity">
      <Slider label="Opacity" min={10} max={100} value={opacity} onChange={(v) => { u.begin(); u.set({ opacity: v / 100 }, false); }} onCommit={u.commit} format={(v) => `${v}%`} />
    </Row>
  );

  let body: React.ReactNode = null;
  if (kind === 'text' || kind === 'textReplace') {
    const t = first as Extract<Edit, { kind: 'text' | 'textReplace' }>;
    body = (
      <>
        <TextControls
          value={t}
          showAlign={kind === 'text'}
          onBegin={u.begin}
          onCommit={u.commit}
          onChange={(p, record = true) => {
            // also remember as default for new text boxes
            if (kind === 'text') ui.setToolOpts('text', p as Partial<ToolOptions['text']>);
            u.set(p as Partial<Edit>, record);
          }}
        />
        {kind === 'textReplace' && (
          <Row label="Cover colour">
            <div className="flex gap-2 items-center">
              <ColorSwatches label="Cover colour" colors={['#FFFFFF']} value={(t as Extract<Edit, { kind: 'textReplace' }>).coverColor} onChange={(c) => c && u.set({ coverColor: c } as Partial<Edit>)} />
            </div>
          </Row>
        )}
        {opacityRow}
      </>
    );
  } else if (kind === 'image' || kind === 'signature') {
    body = (
      <>
        {opacityRow}
        <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: 12 }}>Aspect ratio is locked while resizing. Hold Shift to resize freely.</p>
        {kind === 'signature' && single && (
          <>
            <p style={{ color: 'var(--text-muted)', margin: 0, fontSize: 12 }}>Electronic signature (visual).</p>
            <button className="btn sm" onClick={() => addDateNextTo(first)}>Add date next to it</button>
          </>
        )}
        {single && (
          <button className="btn sm" onClick={() => void replaceImage(first)}>
            Replace…
          </button>
        )}
      </>
    );
  } else if (kind === 'ink') {
    const i = first as Extract<Edit, { kind: 'ink' }>;
    body = (
      <>
        <Row label="Color"><ColorSwatches label="Ink colour" value={i.color} onChange={(c) => c && u.set({ color: c } as Partial<Edit>)} /></Row>
        <Row label="Thickness"><Slider label="Thickness" min={1} max={12} step={0.5} value={i.width} onChange={(v) => { u.begin(); u.set({ width: v } as Partial<Edit>, false); }} onCommit={u.commit} format={(v) => `${v} pt`} /></Row>
        {opacityRow}
      </>
    );
  } else if (kind === 'shape') {
    const s = first as Extract<Edit, { kind: 'shape' }>;
    const isLine = s.shape === 'line' || s.shape === 'arrow';
    body = (
      <>
        <Row label="Stroke"><ColorSwatches label="Stroke colour" value={s.stroke} onChange={(c) => c && u.set({ stroke: c } as Partial<Edit>)} /></Row>
        {!isLine && <Row label="Fill"><ColorSwatches label="Fill colour" allowNone value={s.fill} onChange={(c) => u.set({ fill: c } as Partial<Edit>)} /></Row>}
        <Row label="Stroke width"><Slider label="Stroke width" min={0.5} max={12} step={0.5} value={s.strokeWidth} onChange={(v) => { u.begin(); u.set({ strokeWidth: v } as Partial<Edit>, false); }} onCommit={u.commit} format={(v) => `${v} pt`} /></Row>
        {opacityRow}
      </>
    );
  } else if (kind === 'highlight') {
    const h = first as Extract<Edit, { kind: 'highlight' }>;
    body = <Row label="Color"><ColorSwatches label="Highlight colour" colors={HIGHLIGHT_COLORS} allowCustom={false} value={h.color} onChange={(c) => c && u.set({ color: c } as Partial<Edit>)} /></Row>;
  } else if (kind === 'whiteout') {
    const w = first as Extract<Edit, { kind: 'whiteout' }>;
    body = (
      <Row label="Fill">
        <div className="flex gap-2 items-center">
          <ColorSwatches label="Whiteout colour" colors={['#FFFFFF']} value={w.color} onChange={(c) => c && u.set({ color: c } as Partial<Edit>)} />
          <button className="icon-btn" title="Pick page background (eyedropper)" aria-label="Pick page background" onClick={() => pickBackground(first)}>
            <Pipette size={16} />
          </button>
        </div>
      </Row>
    );
  } else if (kind === 'check' || kind === 'cross' || kind === 'date') {
    const c = first as Extract<Edit, { kind: 'check' | 'cross' | 'date' }>;
    body = (
      <>
        <Row label="Color"><ColorSwatches label="Colour" value={c.color} onChange={(v) => v && u.set({ color: v } as Partial<Edit>)} /></Row>
        {opacityRow}
      </>
    );
  } else {
    body = (
      <>
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>{edits.length} objects selected</p>
        {opacityRow}
      </>
    );
  }

  if (edits.length > 1) {
    body = (
      <>
        {body}
        <Row label="Align">
          <div className="flex gap-1 flex-wrap">
            {(['left', 'center', 'right', 'top', 'middle', 'bottom'] as const).map((a) => (
              <button key={a} className="btn sm" onClick={() => alignEdits(edits, a)}>{a[0].toUpperCase() + a.slice(1)}</button>
            ))}
          </div>
        </Row>
      </>
    );
  }

  const locked = edits.every((e) => e.locked);
  return (
    <aside className="props" aria-label="Properties">
      <h3>{edits.length > 1 ? `${edits.length} objects` : TITLES[first.kind]}</h3>
      <div className="body">{body}</div>
      <div className="footer">
        {single && (
          <>
            <button className="btn ghost sm" title="Bring forward" onClick={() => useDocs.getState().apply((s) => ops.reorderEdit(s, first.id, 1))}><ArrowUp size={14} /> Forward</button>
            <button className="btn ghost sm" title="Send backward" onClick={() => useDocs.getState().apply((s) => ops.reorderEdit(s, first.id, -1))}><ArrowDown size={14} /> Backward</button>
          </>
        )}
        <button className="btn ghost sm" title={locked ? 'Unlock' : 'Lock'} onClick={() => u.set({ locked: !locked })}>{locked ? <Unlock size={14} /> : <Lock size={14} />}</button>
        <button className="btn ghost sm danger-text" onClick={deleteSelection}><Trash2 size={14} /> Delete</button>
      </div>
    </aside>
  );
}

function alignEdits(edits: Edit[], a: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') {
  const x0 = Math.min(...edits.map((e) => e.rect.x));
  const x1 = Math.max(...edits.map((e) => e.rect.x + e.rect.w));
  const y0 = Math.min(...edits.map((e) => e.rect.y));
  const y1 = Math.max(...edits.map((e) => e.rect.y + e.rect.h));
  useDocs.getState().apply((s) => {
    let out = s;
    for (const e of edits) {
      const r = e.rect;
      let dx = 0, dy = 0;
      if (a === 'left') dx = x0 - r.x;
      if (a === 'right') dx = x1 - (r.x + r.w);
      if (a === 'center') dx = (x0 + x1) / 2 - (r.x + r.w / 2);
      if (a === 'top') dy = y1 - (r.y + r.h);
      if (a === 'bottom') dy = y0 - r.y;
      if (a === 'middle') dy = (y0 + y1) / 2 - (r.y + r.h / 2);
      out = ops.moveEditsBy(out, [e.id], dx, dy);
    }
    return out;
  });
}

function addDateNextTo(sig: Edit) {
  const value = formatDate(new Date(), useUi.getState().settings.dateFormat);
  const fs = 11;
  const ctx = document.createElement('canvas').getContext('2d')!;
  ctx.font = `${fs}px 'Folio Sans'`;
  const cw = ctx.measureText(value).width + 1;
  const ch = fs * DATE_LINE_HEIGHT;
  const rot = sig.rotation ?? 0;
  const [w, h] = rot % 180 ? [ch, cw] : [cw, ch];
  // place to the right of the signature (in page space; good enough for rotated pages too)
  const rect = { x: sig.rect.x + sig.rect.w + 8, y: sig.rect.y, w, h };
  const edit: Edit = { id: uid('ed'), kind: 'date', pageKey: sig.pageKey, rect, rotation: sig.rotation, createdAt: Date.now(), value, color: '#111111' };
  useDocs.getState().apply((s) => ops.addEdits(s, [edit]));
}

async function replaceImage(e: Edit) {
  const { openImageDialog } = await import('../../lib/files');
  const { normalizeImage } = await import('../../lib/signatures');
  const f = await openImageDialog();
  if (!f) return;
  const img = await normalizeImage(f);
  useDocs.getState().apply((s) =>
    ops.updateEdit(s, e.id, (x) => {
      const r = x.rect;
      const cw = (x.rotation ?? 0) % 180 ? r.h : r.w;
      const ch = cw / img.aspect;
      const [w, h] = (x.rotation ?? 0) % 180 ? [ch, cw] : [cw, ch];
      return { ...x, dataUrl: img.dataUrl, ...(x.kind === 'image' ? { mime: img.mime } : {}), rect: { x: r.x, y: r.y + r.h - h, w, h } } as Edit;
    }),
  );
}

function pickBackground(e: Edit) {
  const canvas = getPageCanvas(e.pageKey);
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const d = ctx?.getImageData(2, 2, 1, 1).data;
  if (!d) return;
  // sample just outside the whiteout box would need page geometry; page corner is a good proxy
  const hex = '#' + [d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
  useDocs.getState().apply((s) => ops.updateEdit(s, e.id, { color: hex } as Partial<Edit>));
}
