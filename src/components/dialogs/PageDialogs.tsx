import { useEffect, useMemo, useRef, useState } from 'react';
import { FileText, GripVertical, Plus, X } from 'lucide-react';
import { Dialog } from '../common/Dialog';
import { Segmented } from '../common/Controls';
import { useUi } from '../../store/uiStore';
import { useActiveDoc } from '../../store/documentStore';
import type { DocumentState, PageRef, SourceInfo } from '../../store/types';
import { openPdfDialog, type OpenedFile } from '../../lib/files';
import { extractPages, loadForMerge, mergeSources, pageDisplaySize } from '../../lib/actions';
import { destroySource } from '../../lib/pdf/loader';
import { renderThumbnail } from '../../lib/pdf/render';
import { formatRanges, parseRanges } from '../../lib/util';
import { normalizeRotation } from '../../lib/pdf/coords';

type Item = { file: OpenedFile; info: SourceInfo };

export function MergeDialog() {
  const ui = useUi.getState();
  const doc = useActiveDoc();
  const [items, setItems] = useState<Item[]>([]);
  const [mode, setMode] = useState<'current' | 'new'>(doc ? 'current' : 'new');
  const [busy, setBusy] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const committed = useRef(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // release pdf.js proxies of files that were added but not merged
  useEffect(
    () => () => {
      if (!committed.current) for (const it of itemsRef.current) void destroySource(it.info.id);
    },
    [],
  );

  const add = async () => {
    const files = await openPdfDialog(true);
    if (!files.length) return;
    setBusy(true);
    const loaded = await loadForMerge(files);
    setItems((x) => [...x, ...loaded]);
    setBusy(false);
  };

  const moveItem = (from: number, to: number) =>
    setItems((x) => {
      const a = [...x];
      const [it] = a.splice(from, 1);
      a.splice(to, 0, it);
      return a;
    });

  const merge = () => {
    committed.current = true;
    mergeSources(items, mode);
    ui.closeDialog();
  };

  const total = items.reduce((n, it) => n + it.info.pages.length, 0);
  return (
    <Dialog
      title="Merge PDFs"
      size="md"
      onClose={ui.closeDialog}
      onEnter={() => items.length && merge()}
      footer={
        <>
          <button className="btn" onClick={ui.closeDialog}>Cancel</button>
          <button className="btn primary" disabled={!items.length || busy} onClick={merge}>Merge</button>
        </>
      }
    >
      {doc && (
        <div style={{ marginBottom: 12 }}>
          <Segmented
            label="Merge target"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'current', label: `Append to “${doc.fileName}”` },
              { value: 'new', label: 'Create new document' },
            ]}
          />
        </div>
      )}
      <div style={{ border: '1px solid var(--border)', borderRadius: 6, minHeight: 120, maxHeight: 320, overflow: 'auto' }}>
        {!items.length && <p style={{ padding: 16, textAlign: 'center' }}>{busy ? 'Loading…' : 'Add the PDF files you want to combine.'}</p>}
        {items.map((it, i) => (
          <div
            key={it.info.id}
            className="flex items-center gap-2"
            style={{ padding: '6px 8px', borderBottom: '1px solid var(--border)', background: dragIdx === i ? 'var(--accent-soft)' : undefined }}
            onPointerEnter={() => dragIdx !== null && dragIdx !== i && (moveItem(dragIdx, i), setDragIdx(i))}
          >
            <span
              style={{ cursor: 'grab', display: 'grid', color: 'var(--text-subtle)' }}
              aria-label="Drag to reorder"
              onPointerDown={(e) => {
                e.preventDefault();
                setDragIdx(i);
                const up = () => {
                  setDragIdx(null);
                  window.removeEventListener('pointerup', up);
                };
                window.addEventListener('pointerup', up);
              }}
            >
              <GripVertical size={16} />
            </span>
            <FileText size={16} />
            <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={it.file.path ?? it.file.name}>
              {it.file.name}
            </span>
            <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>{it.info.pages.length} pages</span>
            <button
              className="icon-btn"
              aria-label={`Remove ${it.file.name}`}
              onClick={() => {
                void destroySource(it.info.id);
                setItems((x) => x.filter((_, k) => k !== i));
              }}
            >
              <X size={14} />
            </button>
          </div>
        ))}
      </div>
      <div className="flex items-center" style={{ marginTop: 10 }}>
        <button className="btn sm" onClick={() => void add()} disabled={busy}>
          <Plus size={14} /> Add files…
        </button>
        <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: 12 }}>{total ? `${total} pages total` : ''}</span>
      </div>
    </Dialog>
  );
}

export function ExtractDialog({ preselect }: { preselect?: string[] }) {
  const ui = useUi.getState();
  const doc = useActiveDoc();
  const current = useUi((s) => s.currentPage);
  const initial = useMemo(() => {
    if (!doc) return [] as number[];
    const sel = (preselect?.length ? preselect : ui.thumbSelection).map((k) => doc.pageOrder.findIndex((p) => p.key === k)).filter((i) => i >= 0);
    return sel.length ? sel : [current];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [selected, setSelected] = useState<number[]>(initial);
  const [range, setRange] = useState(formatRanges(initial));
  const [perPage, setPerPage] = useState<'one' | 'each'>('one');
  const [del, setDel] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!doc) return null;
  const n = doc.pageOrder.length;

  const toggle = (i: number) => {
    const next = selected.includes(i) ? selected.filter((x) => x !== i) : [...selected, i].sort((a, b) => a - b);
    setSelected(next);
    setRange(formatRanges(next));
  };

  const run = async () => {
    setBusy(true);
    const ok = await extractPages(selected.map((i) => doc.pageOrder[i].key), perPage === 'each', del && selected.length < n);
    setBusy(false);
    if (ok) ui.closeDialog();
  };

  return (
    <Dialog
      title="Extract pages"
      size="lg"
      onClose={ui.closeDialog}
      footer={
        <>
          <button className="btn" onClick={ui.closeDialog}>Cancel</button>
          <button className="btn primary" disabled={!selected.length || busy} onClick={() => void run()}>
            {busy ? 'Extracting…' : 'Extract…'}
          </button>
        </>
      }
    >
      <div className="flex items-center gap-3" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        <label className="flex items-center gap-2">
          Pages
          <input
            className="field-input"
            style={{ width: 200 }}
            value={range}
            placeholder="e.g. 1-3, 7, 9-12"
            aria-label="Page ranges"
            onChange={(e) => {
              setRange(e.target.value);
              setSelected(parseRanges(e.target.value, n));
            }}
          />
        </label>
        <button className="btn sm" onClick={() => { const all = Array.from({ length: n }, (_, i) => i); setSelected(all); setRange(formatRanges(all)); }}>All</button>
        <button className="btn sm" onClick={() => { setSelected([]); setRange(''); }}>None</button>
        <span style={{ marginLeft: 'auto', color: 'var(--text-muted)', fontSize: 12 }}>{selected.length} of {n} selected</span>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(110px, 1fr))', gap: 12, maxHeight: 360, overflow: 'auto', padding: 4 }}>
        {doc.pageOrder.map((ref, i) => (
          <label key={ref.key} className="flex flex-col items-center gap-1" style={{ cursor: 'pointer' }}>
            <ExtractThumb doc={doc} pageRef={ref} on={selected.includes(i)} />
            <span className="flex items-center gap-1" style={{ fontSize: 12 }}>
              <input type="checkbox" checked={selected.includes(i)} onChange={() => toggle(i)} /> {i + 1}
            </span>
          </label>
        ))}
      </div>
      <div className="flex items-center gap-4" style={{ marginTop: 14, flexWrap: 'wrap' }}>
        <Segmented label="Output" value={perPage} onChange={setPerPage} options={[{ value: 'one', label: 'Save as one PDF' }, { value: 'each', label: 'One PDF per page' }]} />
        <label className="flex items-center gap-2" style={{ fontSize: 13 }}>
          <input type="checkbox" checked={del} onChange={(e) => setDel(e.target.checked)} disabled={selected.length >= n} /> Delete extracted pages from this document
        </label>
      </div>
    </Dialog>
  );
}

function ExtractThumb({ doc, pageRef, on }: { doc: DocumentState; pageRef: PageRef; on: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const size = pageDisplaySize(doc, pageRef);
  const w = 100;
  const h = (w * size.h) / size.w;
  useEffect(() => {
    if (pageRef.blank) return;
    const rot = normalizeRotation(doc.sources[pageRef.sourceId].pages[pageRef.sourceIndex].rotate + pageRef.rotation);
    renderThumbnail(pageRef.sourceId, pageRef.sourceIndex, rot, 100).then(setUrl).catch(() => {});
  }, [doc.sources, pageRef]);
  return (
    <div style={{ width: w, height: h, background: '#fff', boxShadow: 'var(--page-shadow)', outline: on ? '2px solid var(--accent)' : undefined, outlineOffset: 2 }}>
      {url && <img src={url} alt="" style={{ width: '100%', height: '100%' }} />}
    </div>
  );
}
