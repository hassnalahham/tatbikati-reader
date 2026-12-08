import { memo, useEffect, useRef, useState } from 'react';
import { ChevronRight, LayoutGrid, List, Search } from 'lucide-react';
import { useActiveDoc } from '../../store/documentStore';
import { useUi } from '../../store/uiStore';
import type { DocumentState, PageRef } from '../../store/types';
import { renderThumbnail } from '../../lib/pdf/render';
import { getProxy } from '../../lib/pdf/loader';
import * as actions from '../../lib/actions';
import { Menu, type MenuItem } from '../common/Menu';
import { normalizeRotation } from '../../lib/pdf/coords';

export function Sidebar() {
  const doc = useActiveDoc();
  const open = useUi((s) => s.sidebarOpen);
  const tab = useUi((s) => s.sidebarTab);
  const width = useUi((s) => s.sidebarWidth);
  if (!open || !doc) return null;

  const startResize = (e: React.PointerEvent) => {
    const x0 = e.clientX, w0 = width;
    const move = (ev: PointerEvent) => useUi.getState().set({ sidebarWidth: Math.max(160, Math.min(320, w0 + ev.clientX - x0)) });
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const tabBtn = (t: typeof tab, icon: React.ReactNode, label: string) => (
    <button className={`tool-btn ${tab === t ? 'active' : ''}`} role="tab" aria-selected={tab === t} aria-label={label} title={label} onClick={() => useUi.getState().set({ sidebarTab: t })}>
      {icon}
    </button>
  );

  return (
    <aside className="sidebar" style={{ width }} aria-label="Sidebar">
      <div className="tabs" role="tablist">
        {tabBtn('thumbs', <LayoutGrid size={16} />, 'Thumbnails')}
        {tabBtn('outline', <List size={16} />, 'Outline')}
        {tabBtn('search', <Search size={16} />, 'Search results')}
      </div>
      <div className="body">
        {tab === 'thumbs' && <Thumbnails doc={doc} width={width - 24} />}
        {tab === 'outline' && <Outline doc={doc} />}
        {tab === 'search' && <SearchResults />}
      </div>
      <div className="resizer" onPointerDown={startResize} role="separator" aria-orientation="vertical" aria-label="Resize sidebar" />
    </aside>
  );
}

// ------------------------------------------------------------------ thumbnails

function Thumbnails({ doc, width }: { doc: DocumentState; width: number }) {
  const current = useUi((s) => s.currentPage);
  const selection = useUi((s) => s.thumbSelection);
  const [drop, setDrop] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuItem[] } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const anchor = useRef<number>(0);
  const editedPages = new Set(doc.edits.map((e) => e.pageKey));

  // keep current thumbnail in view
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>(`[data-thumb="${current}"]`);
    const body = listRef.current?.parentElement;
    if (!el || !body) return;
    const r = el.getBoundingClientRect(), br = body.getBoundingClientRect();
    if (r.top < br.top) body.scrollTop += r.top - br.top - 8;
    else if (r.bottom > br.bottom) body.scrollTop += r.bottom - br.bottom + 8;
  }, [current]);

  const onClick = (e: React.MouseEvent, i: number, key: string) => {
    const ui = useUi.getState();
    if (e.ctrlKey) {
      const base = selection.length ? selection : [doc.pageOrder[current]?.key].filter(Boolean) as string[];
      ui.set({ thumbSelection: base.includes(key) ? base.filter((k) => k !== key) : [...base, key] });
      anchor.current = i;
      return;
    }
    if (e.shiftKey) {
      const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)];
      ui.set({ thumbSelection: doc.pageOrder.slice(a, b + 1).map((p) => p.key) });
      return;
    }
    anchor.current = i;
    ui.set({ thumbSelection: [] });
    ui.scrollToPage(i);
  };

  const onContext = (e: React.MouseEvent, key: string) => {
    e.preventDefault();
    const ui = useUi.getState();
    if (!selection.includes(key)) ui.set({ thumbSelection: [] });
    const keys = selection.includes(key) ? selection : [key];
    setMenu({
      x: e.clientX,
      y: e.clientY,
      items: [
        { label: 'Rotate right', onClick: () => actions.rotatePages(90, keys) },
        { label: 'Rotate left', onClick: () => actions.rotatePages(-90, keys) },
        'sep',
        { label: 'Insert blank page before', onClick: () => actions.insertBlankPage('before', key) },
        { label: 'Insert blank page after', onClick: () => actions.insertBlankPage('after', key) },
        { label: 'Duplicate', onClick: () => actions.duplicatePage(key) },
        { label: 'Extract…', onClick: () => ui.openDialog({ type: 'extract', preselect: keys }) },
        'sep',
        { label: keys.length > 1 ? `Delete ${keys.length} pages` : 'Delete page', danger: true, onClick: () => actions.deletePages(keys) },
      ],
    });
  };

  // Pointer-based drag reorder (HTML5 DnD is swallowed by the Tauri window's file-drop handler)
  const suppressClick = useRef(false);
  const onPointerDown = (e: React.PointerEvent, key: string) => {
    if (e.button !== 0) return;
    const keys = selection.includes(key) ? selection : [key];
    const x0 = e.clientX, y0 = e.clientY;
    let dragging = false;
    let target: number | null = null;
    const move = (ev: PointerEvent) => {
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      dragging = true;
      const items = Array.from(listRef.current?.querySelectorAll<HTMLElement>('[data-thumb]') ?? []);
      target = items.length;
      for (let i = 0; i < items.length; i++) {
        const r = items[i].getBoundingClientRect();
        if (ev.clientY < r.top + r.height / 2) {
          target = i;
          break;
        }
      }
      setDrop(target);
      // autoscroll the list near its edges
      const body = listRef.current?.parentElement;
      if (body) {
        const br = body.getBoundingClientRect();
        if (ev.clientY < br.top + 30) body.scrollTop -= 12;
        else if (ev.clientY > br.bottom - 30) body.scrollTop += 12;
      }
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (dragging && target !== null) {
        actions.movePages(keys, target);
        suppressClick.current = true;
        setTimeout(() => (suppressClick.current = false), 0);
      }
      setDrop(null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div ref={listRef} className="thumbs">
      {doc.pageOrder.map((ref, i) => (
        <div
          key={ref.key}
          data-thumb={i}
          className={`thumb ${i === current ? 'current' : ''} ${selection.includes(ref.key) ? 'selected' : ''}`}
          onPointerDown={(e) => onPointerDown(e, ref.key)}
          onClick={(e) => !suppressClick.current && onClick(e, i, ref.key)}
          onContextMenu={(e) => onContext(e, ref.key)}
          role="button"
          tabIndex={0}
          aria-label={`Page ${i + 1}`}
          onKeyDown={(e) => e.key === 'Enter' && useUi.getState().scrollToPage(i)}
        >
          {drop === i && <div className="insert-line" style={{ top: -3 }} />}
          {drop === i + 1 && i === doc.pageOrder.length - 1 && <div className="insert-line" style={{ bottom: -3 }} />}
          <Thumb doc={doc} pageRef={ref} width={width} />
          {editedPages.has(ref.key) && <span className="edit-dot" title="This page has edits" />}
          <span className="num tabular">{i + 1}</span>
        </div>
      ))}
      {menu && <Menu x={menu.x} y={menu.y} items={menu.items} onClose={() => setMenu(null)} />}
    </div>
  );
}

const Thumb = memo(function Thumb({ doc, pageRef, width }: { doc: DocumentState; pageRef: PageRef; width: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const size = actions.pageDisplaySize(doc, pageRef);
  const w = Math.max(60, width - 4);
  const h = (w * size.h) / size.w;
  const rotation = pageRef.blank ? 0 : normalizeRotation(doc.sources[pageRef.sourceId].pages[pageRef.sourceIndex].rotate + pageRef.rotation);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([en]) => en.isIntersecting && setVisible(true), { rootMargin: '400px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!visible || pageRef.blank) return;
    let alive = true;
    renderThumbnail(pageRef.sourceId, pageRef.sourceIndex, rotation, Math.round(w / 20) * 20)
      .then((u) => alive && setUrl(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [visible, pageRef.sourceId, pageRef.sourceIndex, pageRef.blank, rotation, w]);

  return (
    <div ref={ref} className="img" style={{ width: w, height: h }}>
      {url && <img src={url} alt="" draggable={false} style={{ width: '100%', height: '100%', display: 'block' }} />}
    </div>
  );
});

// ------------------------------------------------------------------ outline

interface OutlineNode {
  title: string;
  dest: unknown;
  items: OutlineNode[];
}

function Outline({ doc }: { doc: DocumentState }) {
  const [items, setItems] = useState<OutlineNode[] | null>(null);
  useEffect(() => {
    const proxy = getProxy(doc.mainSourceId);
    if (!proxy) return setItems([]);
    proxy.getOutline().then((o) => setItems((o as OutlineNode[]) ?? [])).catch(() => setItems([]));
  }, [doc.mainSourceId]);

  const go = async (dest: unknown) => {
    const proxy = getProxy(doc.mainSourceId);
    if (!proxy || !dest) return;
    try {
      const explicit = typeof dest === 'string' ? await proxy.getDestination(dest) : (dest as unknown[]);
      if (!explicit) return;
      const srcIndex = typeof explicit[0] === 'number' ? (explicit[0] as number) : await proxy.getPageIndex(explicit[0] as Parameters<typeof proxy.getPageIndex>[0]);
      const i = doc.pageOrder.findIndex((p) => p.sourceId === doc.mainSourceId && p.sourceIndex === srcIndex);
      if (i >= 0) useUi.getState().scrollToPage(i);
    } catch {
      /* broken destination */
    }
  };

  if (items === null) return <p style={{ padding: 12, color: 'var(--text-muted)' }}>Loading…</p>;
  if (!items.length) return <p style={{ padding: 12, color: 'var(--text-muted)' }}>This document has no outline.</p>;
  return (
    <div style={{ padding: 6 }} role="tree">
      {items.map((n, i) => (
        <OutlineItem key={i} node={n} depth={0} go={go} />
      ))}
    </div>
  );
}

function OutlineItem({ node, depth, go }: { node: OutlineNode; depth: number; go: (d: unknown) => void }) {
  const [open, setOpen] = useState(depth < 1);
  return (
    <div role="treeitem" aria-expanded={node.items.length ? open : undefined}>
      <div style={{ display: 'flex', alignItems: 'center', paddingLeft: depth * 12 }}>
        {node.items.length ? (
          <button className="icon-btn" style={{ width: 20, height: 20 }} aria-label={open ? 'Collapse' : 'Expand'} onClick={() => setOpen(!open)}>
            <ChevronRight size={14} style={{ transform: open ? 'rotate(90deg)' : undefined }} />
          </button>
        ) : (
          <span style={{ width: 20 }} />
        )}
        <button className="list-item" style={{ padding: '4px 6px' }} onClick={() => go(node.dest)}>
          {node.title}
        </button>
      </div>
      {open && node.items.map((c, i) => <OutlineItem key={i} node={c} depth={depth + 1} go={go} />)}
    </div>
  );
}

// ------------------------------------------------------------------ search results

function SearchResults() {
  const search = useUi((s) => s.search);
  if (!search.query) return <p style={{ padding: 12, color: 'var(--text-muted)' }}>Press Ctrl+F to search this document.</p>;
  return (
    <div style={{ padding: 6 }}>
      <p style={{ padding: '4px 6px', margin: 0, color: 'var(--text-muted)', fontSize: 12 }}>
        {search.running ? 'Searching…' : `${search.hits.length} result${search.hits.length === 1 ? '' : 's'} for “${search.query}”`}
      </p>
      {search.hits.slice(0, 500).map((h, i) => (
        <button key={i} className="list-item" style={{ background: i === search.current ? 'var(--accent-soft)' : undefined }} onClick={() => actions.goToHit(i)}>
          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>Page {h.pageIndex + 1}</div>
          <div style={{ fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.snippet}</div>
        </button>
      ))}
    </div>
  );
}
