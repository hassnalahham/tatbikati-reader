// Global keyboard shortcuts — DESIGN.md §7.
import { useEffect } from 'react';
import { getActiveDoc, useDocs } from '../store/documentStore';
import { useUi } from '../store/uiStore';
import * as actions from '../lib/actions';
import * as ops from '../store/ops';
import { selectTool, zoomStep } from '../components/layout/Toolbar';
import { pageGeometry } from '../components/viewer/PageView';
import { makeViewport, viewportToPdf } from '../lib/pdf/coords';
import type { Tool } from '../store/types';

const TOOL_KEYS: Record<string, Tool> = { v: 'select', t: 'text', e: 'editText', s: 'sign', i: 'image', r: 'shape', d: 'draw', h: 'highlight', w: 'whiteout' };

function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT';
}

export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const ui = useUi.getState();
      const docs = useDocs.getState();
      const doc = getActiveDoc();
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const typing = isTyping(e.target);
      if (ui.dialog) return;

      if (ctrl) {
        const run = (fn: () => void) => {
          e.preventDefault();
          fn();
        };
        if (k === 'o') return run(() => void actions.openDialogAndLoad());
        if (k === 's' && doc) return run(() => void actions.saveDocument(undefined, e.shiftKey));
        if (k === 'p' && doc) return run(() => void actions.printDocument());
        if (k === 'w' && doc) return run(() => void actions.closeDocument(doc.id));
        if (k === 'tab') return run(() => actions.cycleTab(e.shiftKey ? -1 : 1));
        if (k === 'f' && doc) return run(() => ui.set({ findOpen: true, sidebarTab: ui.sidebarTab }));
        if (k === 'b') return run(() => ui.toggleSidebar());
        if (k === 'g' && doc) return run(() => window.dispatchEvent(new Event('folio:goto-page')));
        if (k === ',') return run(() => ui.openDialog({ type: 'settings' }));
        if (k === '/') return run(() => ui.openDialog({ type: 'shortcuts' }));
        if (!doc) return;
        if (k === '=' || k === '+') return run(() => zoomStep(1));
        if (k === '-' || k === '_') return run(() => zoomStep(-1));
        if (k === '0') return run(() => ui.setZoomMode('fit-page'));
        if (k === '1') return run(() => ui.setZoom(1));
        if (k === '2') return run(() => ui.setZoomMode('fit-width'));
        if (typing) return; // let inputs handle undo/copy/paste natively
        if (k === 'z' && !e.shiftKey) return run(() => docs.undo());
        if (k === 'y' || (k === 'z' && e.shiftKey)) return run(() => docs.redo());
        if (k === 'c' && ui.selection.length) return run(actions.copySelection);
        if (k === 'x' && ui.selection.length) return run(actions.cutSelection);
        if (k === 'd' && ui.selection.length) return run(actions.duplicateSelection);
        if (k === 'a' && !window.getSelection()?.toString()) return run(() => {
          ui.setTool('select');
          actions.selectAllOnPage();
        });
        // Ctrl+V handled by the paste event (so images from the clipboard work too)
        return;
      }

      if (typing) return;

      if (e.key === ' ' && !e.repeat && doc) {
        e.preventDefault();
        ui.set({ spaceHeld: true });
        return;
      }
      if (e.key === 'Escape') {
        if (ui.pending) ui.set({ pending: null });
        if (ui.findOpen) actions.clearSearch();
        if (ui.selection.length) ui.select([]);
        else if (ui.tool !== 'select') ui.setTool('select');
        ui.set({ thumbSelection: [] });
        return;
      }
      if (!doc) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && ui.selection.length) {
        e.preventDefault();
        actions.deleteSelection();
        return;
      }
      if (e.key.startsWith('Arrow') && ui.selection.length) {
        e.preventDefault();
        // nudge in *screen* direction, converted to PDF space for this page's rotation
        const first = doc.edits.find((x) => x.id === ui.selection[0]);
        const ref = doc.pageOrder.find((p) => p.key === first?.pageKey);
        if (!ref) return;
        const { vb, rotation } = pageGeometry(doc, ref);
        const vp = makeViewport(vb, 1, rotation);
        const step = e.shiftKey ? 10 : 1;
        const [sx, sy] = e.key === 'ArrowLeft' ? [-step, 0] : e.key === 'ArrowRight' ? [step, 0] : e.key === 'ArrowUp' ? [0, -step] : [0, step];
        const a = viewportToPdf(vp, 0, 0);
        const b = viewportToPdf(vp, sx, sy);
        docs.apply((s) => ops.moveEditsBy(s, ui.selection, b[0] - a[0], b[1] - a[1]));
        return;
      }
      const n = doc.pageOrder.length;
      const go = (i: number) => {
        e.preventDefault();
        ui.scrollToPage(Math.max(0, Math.min(n - 1, i)));
      };
      if (e.key === 'PageDown' || (e.key === 'ArrowRight' && !ui.selection.length)) return go(ui.currentPage + 1);
      if (e.key === 'PageUp' || (e.key === 'ArrowLeft' && !ui.selection.length)) return go(ui.currentPage - 1);
      if (e.key === 'Home') return go(0);
      if (e.key === 'End') return go(n - 1);
      if (!e.altKey && !e.shiftKey && TOOL_KEYS[k]) {
        const t = TOOL_KEYS[k];
        if (t === 'editText' && doc.hasText === false) return;
        e.preventDefault();
        selectTool(t);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === ' ') useUi.getState().set({ spaceHeld: false });
    };
    const onBlur = () => useUi.getState().set({ spaceHeld: false });

    // Paste: our own objects first, else an image from the system clipboard
    const onPaste = (e: ClipboardEvent) => {
      if (isTyping(e.target) || useUi.getState().dialog || !getActiveDoc()) return;
      const file = Array.from(e.clipboardData?.items ?? []).find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile();
      if (file) {
        e.preventDefault();
        void import('../components/viewer/placeImage').then((m) => m.setPendingImage(file));
        return;
      }
      if (actions.pasteClipboard()) e.preventDefault();
    };

    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('paste', onPaste);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('paste', onPaste);
    };
  }, []);
}
