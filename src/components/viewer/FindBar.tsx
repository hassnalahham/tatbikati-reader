import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Search, X } from 'lucide-react';
import { useUi } from '../../store/uiStore';
import { clearSearch, goToHit, runSearch } from '../../lib/actions';

export function FindBar() {
  const search = useUi((s) => s.search);
  const [q, setQ] = useState(search.query);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      if (q !== useUi.getState().search.query) void runSearch(q, useUi.getState().search.caseSensitive);
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  const n = search.hits.length;
  return (
    <div className="findbar" role="search" onKeyDown={(e) => e.stopPropagation()}>
      <Search size={16} color="var(--text-muted)" />
      <input
        ref={input}
        value={q}
        placeholder="Find in document"
        aria-label="Find in document"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (q !== search.query) void runSearch(q, search.caseSensitive);
            else goToHit(search.current + (e.shiftKey ? -1 : 1));
          } else if (e.key === 'Escape') {
            e.preventDefault();
            clearSearch();
          }
        }}
      />
      <span className="count tabular" aria-live="polite">
        {search.running ? <Loader2 size={14} className="spin" /> : q ? (n ? `${search.current + 1} / ${n}` : '0 / 0') : ''}
      </span>
      <button className="icon-btn" title="Previous (Shift+Enter)" aria-label="Previous match" disabled={!n} onClick={() => goToHit(search.current - 1)}>
        <ChevronUp size={16} />
      </button>
      <button className="icon-btn" title="Next (Enter)" aria-label="Next match" disabled={!n} onClick={() => goToHit(search.current + 1)}>
        <ChevronDown size={16} />
      </button>
      <button
        className={`icon-btn ${search.caseSensitive ? 'on' : ''}`}
        title="Match case"
        aria-label="Match case"
        aria-pressed={search.caseSensitive}
        onClick={() => void runSearch(q, !search.caseSensitive)}
        style={{ fontSize: 12, fontWeight: 600 }}
      >
        Aa
      </button>
      <button className="icon-btn" title="Close (Esc)" aria-label="Close find" onClick={clearSearch}>
        <X size={16} />
      </button>
    </div>
  );
}
