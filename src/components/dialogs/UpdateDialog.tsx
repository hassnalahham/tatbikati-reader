import { Download, RefreshCw } from 'lucide-react';
import type { Update } from '@tauri-apps/plugin-updater';
import { Dialog } from '../common/Dialog';
import { useUi } from '../../store/uiStore';
import { REMIND_LATER_MS, startUpdate, useUpdatePhase } from '../../lib/updater';

export function UpdateDialog({ update }: { update: Update }) {
  const ui = useUi.getState();
  const phase = useUpdatePhase((s) => s.phase);
  const busy = phase.kind === 'downloading';

  const remindLater = () => {
    ui.updateSettings({ updateRemindAfter: Date.now() + REMIND_LATER_MS });
    ui.closeDialog();
  };
  const skip = () => {
    ui.updateSettings({ skippedUpdateVersion: update.version });
    ui.closeDialog();
  };

  const notes = (update.body ?? '').trim();
  const pct = phase.kind === 'downloading' && phase.progress !== null ? Math.round(phase.progress * 100) : null;

  return (
    <Dialog
      title={busy ? 'Updating Tatbikati Reader…' : 'Update available'}
      size="md"
      onClose={() => !busy && remindLater()}
      footer={
        busy ? (
          <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>The app will restart when the update is installed.</span>
        ) : (
          <>
            <button className="btn ghost" style={{ marginRight: 'auto' }} onClick={skip}>
              Skip this version
            </button>
            <button className="btn" onClick={remindLater}>
              Remind me later
            </button>
            <button className="btn primary" autoFocus onClick={() => void startUpdate(update)}>
              {phase.kind === 'error' ? <RefreshCw size={16} /> : <Download size={16} />}
              {phase.kind === 'error' ? 'Try again' : 'Update now'}
            </button>
          </>
        )
      }
    >
      <p style={{ color: 'var(--text)' }}>
        <strong>Tatbikati Reader {update.version}</strong> is available — you have {update.currentVersion}.
      </p>
      {notes && !busy && (
        <div style={{ maxHeight: 220, overflow: 'auto', whiteSpace: 'pre-wrap', fontSize: 13, padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 8, background: 'var(--bg)', color: 'var(--text-muted)', userSelect: 'text' }}>
          {notes}
        </div>
      )}
      {busy && (
        <div style={{ marginTop: 8 }}>
          <div style={{ height: 6, borderRadius: 999, background: 'var(--bg-muted)', overflow: 'hidden', position: 'relative' }} role="progressbar" aria-valuenow={pct ?? undefined} aria-valuemin={0} aria-valuemax={100}>
            {pct === null ? (
              <div className="progress" style={{ position: 'absolute', inset: 0, height: 6 }} />
            ) : (
              <div style={{ width: `${pct}%`, height: '100%', background: 'var(--brand-gradient)', transition: 'width 150ms' }} />
            )}
          </div>
          <p style={{ marginTop: 8, fontSize: 13 }}>{pct === null ? 'Starting download…' : pct < 100 ? `Downloading… ${pct}%` : 'Installing…'}</p>
        </div>
      )}
      {phase.kind === 'error' && (
        <p style={{ color: 'var(--danger)', marginTop: 10 }}>The update couldn't be installed: {phase.message}</p>
      )}
    </Dialog>
  );
}
