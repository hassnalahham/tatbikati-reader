import { useEffect, useRef, useState } from 'react';
import { Info, Moon, Sun, Monitor } from 'lucide-react';
import { isDirty, useActiveDoc } from '../../store/documentStore';
import { useUi } from '../../store/uiStore';
import { pageDisplaySize } from '../../lib/actions';

function describeSize(w: number, h: number): string {
  const mm = (pt: number) => Math.round((pt / 72) * 25.4);
  const [a, b] = [mm(Math.min(w, h)), mm(Math.max(w, h))];
  const names: [string, number, number][] = [['A4', 210, 297], ['Letter', 216, 279], ['Legal', 216, 356], ['A3', 297, 420], ['A5', 148, 210]];
  const n = names.find(([, x, y]) => Math.abs(x - a) <= 2 && Math.abs(y - b) <= 2);
  return `${n ? n[0] + ' · ' : ''}${mm(w)} × ${mm(h)} mm`;
}

export function StatusBar() {
  const doc = useActiveDoc();
  const current = useUi((s) => s.currentPage);
  const zoom = useUi((s) => s.zoom);
  const theme = useUi((s) => s.settings.theme);
  const [val, setVal] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const focus = () => input.current?.focus();
    window.addEventListener('folio:goto-page', focus);
    return () => window.removeEventListener('folio:goto-page', focus);
  }, []);

  const nextTheme = theme === 'dark' ? 'light' : theme === 'light' ? 'system' : 'dark';
  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Monitor;

  const n = doc?.pageOrder.length ?? 0;
  const ref = doc?.pageOrder[Math.min(current, n - 1)];
  const size = doc && ref ? pageDisplaySize(doc, ref) : null;
  const unsaved = doc ? doc.past.length : 0;

  return (
    <div className="statusbar" role="status">
      {doc ? (
        <>
          <span>
            Page{' '}
            <input
              ref={input}
              className="tabular"
              aria-label="Current page"
              value={val ?? String(current + 1)}
              onFocus={(e) => {
                setVal(String(current + 1));
                requestAnimationFrame(() => e.target.select());
              }}
              onChange={(e) => setVal(e.target.value.replace(/\D/g, ''))}
              onBlur={() => setVal(null)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  const p = parseInt(val ?? '', 10);
                  if (p >= 1 && p <= n) useUi.getState().scrollToPage(p - 1);
                  (e.target as HTMLInputElement).blur();
                } else if (e.key === 'Escape') (e.target as HTMLInputElement).blur();
              }}
            />{' '}
            / {n}
          </span>
          {size && (
            <>
              <span className="sep">·</span>
              <span>{describeSize(size.w, size.h)}</span>
            </>
          )}
          <span className="sep">·</span>
          <span>{isDirty(doc) ? `Edits: ${unsaved || 'some'} unsaved` : 'All changes saved'}</span>
          {doc.hasText === false && (
            <span className="chip" title="This document looks scanned (image-only). OCR isn't available yet, so text can't be selected, searched or edited.">
              <Info size={12} /> No selectable text
            </span>
          )}
          {doc.encrypted && <span className="chip warn">Password-protected</span>}
        </>
      ) : (
        <span>No document open</span>
      )}
      <span style={{ flex: 1 }} />
      {doc && <span className="tabular">{Math.round(zoom * 100)}%</span>}
      <button
        className="icon-btn"
        style={{ width: 22, height: 22 }}
        title={`Theme: ${theme} (click for ${nextTheme})`}
        aria-label={`Theme: ${theme}. Switch to ${nextTheme}`}
        onClick={() => useUi.getState().updateSettings({ theme: nextTheme })}
      >
        <ThemeIcon size={14} />
      </button>
    </div>
  );
}
