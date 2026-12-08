import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, FileText, X } from 'lucide-react';
import { isDefaultPdfApp, openDefaultAppsSettings, isTauri } from '../../lib/files';
import { useUi } from '../../store/uiStore';

/** Tracks whether Tatbikati Reader is the default .pdf app; re-checks when the window regains focus
 *  (i.e. when the user comes back from Windows Settings). */
export function useIsDefaultPdfApp(): boolean | null {
  const [state, setState] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isTauri) return;
    let alive = true;
    const check = () => void isDefaultPdfApp().then((v) => alive && setState(v));
    check();
    window.addEventListener('focus', check);
    return () => {
      alive = false;
      window.removeEventListener('focus', check);
    };
  }, []);
  return state;
}

async function openSettings() {
  try {
    await openDefaultAppsSettings();
    useUi.getState().toast('In Settings, choose Tatbikati Reader for .pdf files.');
  } catch (e) {
    useUi.getState().toast(`Couldn't open Windows Settings: ${(e as Error)?.message ?? e}`, 'error');
  }
}

/** Section for the Settings dialog. */
export function DefaultAppSetting() {
  const isDefault = useIsDefaultPdfApp();
  if (!isTauri) {
    return <p style={{ fontSize: 12 }}>Available in the installed desktop app.</p>;
  }
  return (
    <div className="flex items-center gap-3" style={{ margin: '8px 0', flexWrap: 'wrap' }}>
      {isDefault ? (
        <span className="flex items-center gap-2" style={{ color: 'var(--success)' }}>
          <CheckCircle2 size={16} /> Tatbikati Reader opens your PDF files
        </span>
      ) : (
        <>
          <span>Tatbikati Reader isn't your default PDF app.</span>
          <button className="btn sm" onClick={() => void openSettings()}>
            Make default… <ExternalLink size={14} />
          </button>
        </>
      )}
      <p style={{ fontSize: 12, margin: 0, width: '100%' }}>
        Tatbikati Reader is always available under right-click › Open with. Windows asks you to confirm the default app in Settings.
      </p>
    </div>
  );
}

/** Dismissible hint on the start screen. */
export function DefaultAppHint() {
  const isDefault = useIsDefaultPdfApp();
  const dismissed = useUi((s) => s.settings.defaultAppHintDismissed);
  if (!isTauri || isDefault !== false || dismissed) return null;
  return (
    <div className="flex items-center gap-2" style={{ marginTop: 20, padding: '8px 8px 8px 12px', border: '1px solid var(--border)', borderRadius: 'var(--radius-md)', background: 'var(--bg)', fontSize: 13 }}>
      <FileText size={16} color="var(--text-muted)" />
      <span>Open PDFs with Tatbikati Reader by default?</span>
      <button className="btn sm" onClick={() => void openSettings()}>
        Make default…
      </button>
      <button className="icon-btn" aria-label="Don't show again" title="Don't show again" onClick={() => useUi.getState().updateSettings({ defaultAppHintDismissed: true })}>
        <X size={14} />
      </button>
    </div>
  );
}
