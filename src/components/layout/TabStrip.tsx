import { FileText, Plus, X } from 'lucide-react';
import { isDirty, useDocs } from '../../store/documentStore';
import { closeDocument, openDialogAndLoad, switchTab } from '../../lib/actions';
import { truncateMiddle } from '../../lib/util';

export function TabStrip() {
  const docs = useDocs((s) => s.docs);
  const activeId = useDocs((s) => s.activeId);
  return (
    <div className="tabstrip" role="tablist" aria-label="Open documents">
      <div className="brand">
        <img src="/icon.svg" width={18} height={18} alt="" />
        <span>Tatbikati Reader</span>
      </div>
      {docs.map((d) => {
        const dirty = isDirty(d);
        return (
          <div
            key={d.id}
            role="tab"
            tabIndex={0}
            aria-selected={d.id === activeId}
            className={`tab ${d.id === activeId ? 'active' : ''}`}
            title={d.filePath ?? d.fileName}
            onClick={() => switchTab(d.id)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && switchTab(d.id)}
            onAuxClick={(e) => e.button === 1 && void closeDocument(d.id)}
            onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          >
            <FileText size={14} style={{ flex: 'none' }} />
            <span className="name">{truncateMiddle(d.fileName, 24)}</span>
            <button
              className={`close ${dirty ? '' : 'clean'}`}
              aria-label={`Close ${d.fileName}${dirty ? ' (unsaved changes)' : ''}`}
              title="Close (Ctrl+W)"
              onClick={(e) => {
                e.stopPropagation();
                void closeDocument(d.id);
              }}
            >
              {dirty && <span className="dot" />}
              <X size={14} className="x" />
            </button>
          </div>
        );
      })}
      <button className="icon-btn" style={{ alignSelf: 'center', marginLeft: 4 }} title="Open PDF (Ctrl+O)" aria-label="Open PDF" onClick={() => void openDialogAndLoad()}>
        <Plus size={16} />
      </button>
    </div>
  );
}
