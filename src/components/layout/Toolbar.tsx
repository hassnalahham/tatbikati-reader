import {
  ArrowUpRight,
  CalendarDays,
  Check,
  ChevronDown,
  Circle,
  Eraser,
  FileStack,
  FolderOpen,
  Highlighter,
  Image as ImageIcon,
  Loader2,
  Minus,
  MousePointer2,
  Combine,
  PenTool,
  Plus,
  Printer,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Search,
  Signature,
  Slash,
  Square,
  SquarePen,
  Stamp,
  Trash2,
  Type,
  Undo2,
  FilePlus2,
  FileOutput,
  X,
} from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useActiveDoc, useDocs } from '../../store/documentStore';
import { useUi, ZOOM_PRESETS } from '../../store/uiStore';
import type { ShapeKind, StampKind, Tool } from '../../store/types';
import { Menu, MenuButton, type MenuItem } from '../common/Menu';
import * as actions from '../../lib/actions';
import { pickImageForPlacement } from '../viewer/placeImage';

const ICON = 18;
const SW = 1.75;

export function selectTool(t: Tool) {
  const ui = useUi.getState();
  if (t === 'sign') {
    ui.setTool('sign');
    if (!ui.pending) ui.openDialog({ type: 'signature' });
    return;
  }
  if (t === 'image') {
    ui.setTool('image');
    void pickImageForPlacement();
    return;
  }
  if (t === 'editText' && !ui.settings.editTextInfoSeen) ui.openDialog({ type: 'editTextInfo' });
  ui.setTool(t);
}

function ToolButton({ tool, icon, label, shortcut, disabled, disabledReason }: { tool: Tool; icon: ReactNode; label: string; shortcut: string; disabled?: boolean; disabledReason?: string }) {
  const active = useUi((s) => s.tool === tool);
  return (
    <button
      className={`tool-btn ${active ? 'active' : ''}`}
      title={disabled && disabledReason ? disabledReason : `${label} (${shortcut})`}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={() => selectTool(tool)}
    >
      {icon}
      <span className="label">{label}</span>
    </button>
  );
}

const SHAPE_ICONS: Record<ShapeKind, ReactNode> = {
  rect: <Square size={ICON} strokeWidth={SW} />,
  ellipse: <Circle size={ICON} strokeWidth={SW} />,
  line: <Slash size={ICON} strokeWidth={SW} />,
  arrow: <ArrowUpRight size={ICON} strokeWidth={SW} />,
};
const STAMP_ICONS: Record<StampKind, ReactNode> = {
  check: <Check size={ICON} strokeWidth={SW} />,
  cross: <X size={ICON} strokeWidth={SW} />,
  date: <CalendarDays size={ICON} strokeWidth={SW} />,
};

export function Toolbar() {
  const doc = useActiveDoc();
  const has = !!doc;
  const tool = useUi((s) => s.tool);
  const shape = useUi((s) => s.toolOpts.shape.shape);
  const stamp = useUi((s) => s.toolOpts.stamp.kind);
  const zoom = useUi((s) => s.zoom);
  const zoomMode = useUi((s) => s.zoomMode);
  const saving = useUi((s) => s.saving);
  const findOpen = useUi((s) => s.findOpen);
  const canUndo = !!doc?.past.length;
  const canRedo = !!doc?.future.length;
  const [saveMenu, setSaveMenu] = useState<{ x: number; y: number } | null>(null);
  const noText = doc?.hasText === false;

  const setShape = (s: ShapeKind) => {
    useUi.getState().setToolOpts('shape', { shape: s });
    selectTool('shape');
  };
  const setStamp = (k: StampKind) => {
    useUi.getState().setToolOpts('stamp', { kind: k });
    selectTool('stamp');
  };

  const zoomItems: MenuItem[] = [
    { label: 'Fit width', shortcut: 'Ctrl+2', checked: zoomMode === 'fit-width', onClick: () => useUi.getState().setZoomMode('fit-width') },
    { label: 'Fit page', shortcut: 'Ctrl+0', checked: zoomMode === 'fit-page', onClick: () => useUi.getState().setZoomMode('fit-page') },
    'sep',
    ...ZOOM_PRESETS.map((z) => ({
      label: `${Math.round(z * 100)}%`,
      shortcut: z === 1 ? 'Ctrl+1' : undefined,
      checked: zoomMode === 'custom' && Math.abs(zoom - z) < 1e-3,
      onClick: () => useUi.getState().setZoom(z),
    })),
  ];

  return (
    <div className="toolbar" role="toolbar" aria-label="Main toolbar">
      {/* File */}
      <button className="tool-btn" title="Open (Ctrl+O)" aria-label="Open" onClick={() => void actions.openDialogAndLoad()}>
        <FolderOpen size={ICON} strokeWidth={SW} />
        <span className="label">Open</span>
      </button>
      <div className="split">
        <button className="tool-btn" title="Save (Ctrl+S)" aria-label="Save" disabled={!has || saving} onClick={() => void actions.saveDocument()}>
          {saving ? <Loader2 size={ICON} className="spin" /> : <Save size={ICON} strokeWidth={SW} />}
          <span className="label">Save</span>
        </button>
        <button
          className="tool-btn"
          aria-label="More save options"
          aria-haspopup="menu"
          disabled={!has || saving}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            setSaveMenu({ x: r.left - 60, y: r.bottom + 4 });
          }}
        >
          <ChevronDown size={14} />
        </button>
      </div>
      {saveMenu && (
        <Menu
          x={saveMenu.x}
          y={saveMenu.y}
          onClose={() => setSaveMenu(null)}
          items={[
            { label: 'Save', shortcut: 'Ctrl+S', icon: <Save size={16} />, onClick: () => void actions.saveDocument() },
            { label: 'Save As…', shortcut: 'Ctrl+Shift+S', onClick: () => void actions.saveDocument(undefined, true) },
            { label: 'Export pages…', icon: <FileOutput size={16} />, onClick: () => useUi.getState().openDialog({ type: 'extract' }) },
            'sep',
            { label: 'Print…', shortcut: 'Ctrl+P', icon: <Printer size={16} />, onClick: () => void actions.printDocument() },
          ]}
        />
      )}
      <div className="divider" />

      {/* History */}
      <button className="tool-btn" title="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={() => useDocs.getState().undo()}>
        <Undo2 size={ICON} strokeWidth={SW} />
      </button>
      <button className="tool-btn" title="Redo (Ctrl+Y)" aria-label="Redo" disabled={!canRedo} onClick={() => useDocs.getState().redo()}>
        <Redo2 size={ICON} strokeWidth={SW} />
      </button>
      <div className="divider" />

      {/* Tools */}
      <fieldset disabled={!has} style={{ display: 'contents' }}>
        <ToolButton tool="select" icon={<MousePointer2 size={ICON} strokeWidth={SW} />} label="Select" shortcut="V" />
        <ToolButton tool="text" icon={<Type size={ICON} strokeWidth={SW} />} label="Add text" shortcut="T" />
        <ToolButton
          tool="editText"
          icon={<SquarePen size={ICON} strokeWidth={SW} />}
          label="Edit text"
          shortcut="E"
          disabled={noText}
          disabledReason="This document has no selectable text (scanned pages). OCR isn't available yet."
        />
        <ToolButton tool="sign" icon={<Signature size={ICON} strokeWidth={SW} />} label="Sign" shortcut="S" />
        <ToolButton tool="image" icon={<ImageIcon size={ICON} strokeWidth={SW} />} label="Image" shortcut="I" />
        <MenuButton
          label="Shapes"
          title="Shapes (R)"
          active={tool === 'shape'}
          icon={SHAPE_ICONS[shape]}
          items={[
            { label: 'Rectangle', icon: SHAPE_ICONS.rect, checked: tool === 'shape' && shape === 'rect', onClick: () => setShape('rect') },
            { label: 'Ellipse', icon: SHAPE_ICONS.ellipse, checked: tool === 'shape' && shape === 'ellipse', onClick: () => setShape('ellipse') },
            { label: 'Line', icon: SHAPE_ICONS.line, checked: tool === 'shape' && shape === 'line', onClick: () => setShape('line') },
            { label: 'Arrow', icon: SHAPE_ICONS.arrow, checked: tool === 'shape' && shape === 'arrow', onClick: () => setShape('arrow') },
          ]}
          disabled={!has}
        />
        <ToolButton tool="draw" icon={<PenTool size={ICON} strokeWidth={SW} />} label="Draw" shortcut="D" />
        <ToolButton tool="highlight" icon={<Highlighter size={ICON} strokeWidth={SW} />} label="Highlight" shortcut="H" />
        <ToolButton tool="whiteout" icon={<Eraser size={ICON} strokeWidth={SW} />} label="Whiteout" shortcut="W" />
        <MenuButton
          label="Stamps"
          active={tool === 'stamp'}
          icon={tool === 'stamp' ? STAMP_ICONS[stamp] : <Stamp size={ICON} strokeWidth={SW} />}
          items={[
            { label: 'Check ✓', icon: STAMP_ICONS.check, onClick: () => setStamp('check') },
            { label: 'Cross ✗', icon: STAMP_ICONS.cross, onClick: () => setStamp('cross') },
            { label: 'Date', icon: STAMP_ICONS.date, onClick: () => setStamp('date') },
          ]}
          disabled={!has}
        />
      </fieldset>
      <div className="divider" />

      <MenuButton
        label="Pages"
        icon={<FileStack size={ICON} strokeWidth={SW} />}
        disabled={!has}
        items={() => [
          { label: 'Rotate right', icon: <RotateCw size={16} />, onClick: () => actions.rotatePages(90) },
          { label: 'Rotate left', icon: <RotateCcw size={16} />, onClick: () => actions.rotatePages(-90) },
          { label: 'Insert blank page after', icon: <FilePlus2 size={16} />, onClick: () => actions.insertBlankPage('after') },
          { label: 'Delete page', icon: <Trash2 size={16} />, danger: true, onClick: () => actions.deletePages() },
          'sep',
          { label: 'Merge PDFs…', icon: <Combine size={16} />, onClick: () => useUi.getState().openDialog({ type: 'merge' }) },
          { label: 'Extract pages…', icon: <FileOutput size={16} />, onClick: () => useUi.getState().openDialog({ type: 'extract' }) },
        ]}
      />
      <div className="spacer" />

      {/* View */}
      <button className={`tool-btn ${findOpen ? 'active' : ''}`} title="Find (Ctrl+F)" aria-label="Find" disabled={!has} onClick={() => useUi.getState().set({ findOpen: !findOpen })}>
        <Search size={ICON} strokeWidth={SW} />
      </button>
      <div className="divider" />
      <button className="tool-btn" title="Zoom out (Ctrl+−)" aria-label="Zoom out" disabled={!has} onClick={() => zoomStep(-1)}>
        <Minus size={ICON} strokeWidth={SW} />
      </button>
      <ZoomField disabled={!has} items={zoomItems} />
      <button className="tool-btn" title="Zoom in (Ctrl+=)" aria-label="Zoom in" disabled={!has} onClick={() => zoomStep(1)}>
        <Plus size={ICON} strokeWidth={SW} />
      </button>
    </div>
  );
}

export function zoomStep(dir: 1 | -1) {
  const z = useUi.getState().zoom;
  const steps = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
  const next = dir > 0 ? steps.find((s) => s > z + 1e-3) ?? 4 : [...steps].reverse().find((s) => s < z - 1e-3) ?? 0.25;
  useUi.getState().setZoom(next);
}

function ZoomField({ disabled, items }: { disabled: boolean; items: MenuItem[] }) {
  const zoom = useUi((s) => s.zoom);
  const [text, setText] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  return (
    <div style={{ display: 'flex', alignItems: 'center' }}>
      <input
        className="zoom-input tabular"
        aria-label="Zoom level"
        disabled={disabled}
        value={text ?? `${Math.round(zoom * 100)}%`}
        onFocus={(e) => {
          setText(String(Math.round(zoom * 100)));
          requestAnimationFrame(() => e.target.select());
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => setText(null)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            const v = parseFloat(text ?? '');
            if (!Number.isNaN(v)) useUi.getState().setZoom(v / 100);
            (e.target as HTMLInputElement).blur();
          } else if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
        }}
      />
      <button
        className="tool-btn"
        style={{ padding: '0 4px' }}
        aria-label="Zoom presets"
        aria-haspopup="menu"
        disabled={disabled}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setMenu({ x: r.right - 190, y: r.bottom + 4 });
        }}
      >
        <ChevronDown size={14} />
      </button>
      {menu && <Menu x={menu.x} y={menu.y} items={items} onClose={() => setMenu(null)} />}
    </div>
  );
}
