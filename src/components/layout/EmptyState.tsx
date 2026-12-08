import { FileText, X } from 'lucide-react';
import { useUi } from '../../store/uiStore';
import { openDialogAndLoad, openPaths, removeRecent } from '../../lib/actions';
import { dirName, relativeDay, truncateMiddle } from '../../lib/util';
import { DefaultAppHint } from '../common/DefaultApp';

export function EmptyState() {
  const recent = useUi((s) => s.recent);
  return (
    <div className="empty" style={{ background: 'var(--viewer-bg)' }}>
      <div className="hero-icon" aria-hidden="true">
        <FileText size={44} strokeWidth={1.5} />
      </div>
      <h1>Open a PDF to get started</h1>
      <p>Drag &amp; drop a file here, or</p>
      <div className="flex gap-2">
        <button className="btn primary" onClick={() => void openDialogAndLoad()}>Open PDF…</button>
        <button className="btn" onClick={() => useUi.getState().openDialog({ type: 'merge' })}>Merge PDFs…</button>
      </div>
      <DefaultAppHint />
      {recent.length > 0 && (
        <div className="recent">
          <h4>Recent files</h4>
          {recent.map((r) => (
            <div key={r.path} className="flex items-center" style={{ gap: 2 }}>
              <button className="list-item" title={r.path} onClick={() => void openPaths([r.path])}>
                <FileText size={16} color="var(--text-muted)" />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {r.name} <span style={{ color: 'var(--text-subtle)', fontSize: 12, marginLeft: 8 }}>{truncateMiddle(dirName(r.path), 40)}</span>
                </span>
                <span style={{ color: 'var(--text-subtle)', fontSize: 12 }}>{relativeDay(r.openedAt)}</span>
              </button>
              <button className="icon-btn" aria-label={`Remove ${r.name} from recent files`} title="Remove from list" onClick={() => removeRecent(r.path)}>
                <X size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Toasts() {
  const toasts = useUi((s) => s.toasts);
  return (
    <div className="toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast ${t.kind === 'error' ? 'error' : ''}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          {t.message}
          {t.details && (
            <button onClick={() => useUi.getState().openDialog({ type: 'error', title: 'Details', message: t.message, details: t.details })}>Details</button>
          )}
          <button aria-label="Dismiss" onClick={() => useUi.getState().dismissToast(t.id)} style={{ textDecoration: 'none' }}>
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
