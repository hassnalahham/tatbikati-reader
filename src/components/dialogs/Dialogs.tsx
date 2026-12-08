import { useEffect, useState } from 'react';
import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { Dialog } from '../common/Dialog';
import { ColorSwatches, SIGNATURE_COLORS, Segmented } from '../common/Controls';
import { useUi, type DialogState } from '../../store/uiStore';
import { useDocs } from '../../store/documentStore';
import { SignatureDialog } from './SignatureDialog';
import { ExtractDialog, MergeDialog } from './PageDialogs';
import { deleteSignature, loadSignatures, type SavedSignature } from '../../lib/signatures';
import { formatDate } from '../../lib/util';
import { DefaultAppSetting } from '../common/DefaultApp';
import { UpdateDialog } from './UpdateDialog';
import { checkManually } from '../../lib/updater';
import { isMobile, isTauri } from '../../lib/files';

export function DialogHost() {
  const d = useUi((s) => s.dialog);
  if (!d) return null;
  switch (d.type) {
    case 'signature':
      return <SignatureDialog />;
    case 'merge':
      return <MergeDialog />;
    case 'extract':
      return <ExtractDialog preselect={d.preselect} />;
    case 'unsaved':
      return <UnsavedDialog d={d} />;
    case 'password':
      return <PasswordDialog d={d} />;
    case 'encrypted':
      return <EncryptedDialog d={d} />;
    case 'settings':
      return <SettingsDialog initialTab={d.tab} />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'editTextInfo':
      return <EditTextInfoDialog />;
    case 'error':
      return <ErrorDialog d={d} />;
    case 'update':
      return <UpdateDialog update={d.update} />;
  }
}

function UnsavedDialog({ d }: { d: Extract<DialogState, { type: 'unsaved' }> }) {
  const doc = useDocs((s) => s.docs.find((x) => x.id === d.docId));
  const done = (r: 'save' | 'discard' | 'cancel') => {
    useUi.getState().closeDialog();
    d.resolve(r);
  };
  return (
    <Dialog
      title={`Save changes to “${doc?.fileName ?? 'document'}”?`}
      onClose={() => done('cancel')}
      onEnter={() => done('save')}
      footer={
        <>
          <button className="btn" style={{ marginRight: 'auto' }} onClick={() => done('discard')}>Don't save</button>
          <button className="btn" onClick={() => done('cancel')}>Cancel</button>
          <button className="btn primary" autoFocus onClick={() => done('save')}>Save</button>
        </>
      }
    >
      <p>Your changes will be lost if you don't save.</p>
    </Dialog>
  );
}

function PasswordDialog({ d }: { d: Extract<DialogState, { type: 'password' }> }) {
  const [pw, setPw] = useState('');
  const [show, setShow] = useState(false);
  const [shake, setShake] = useState(d.incorrect);
  useEffect(() => {
    if (!shake) return;
    const t = setTimeout(() => setShake(false), 320);
    return () => clearTimeout(t);
  }, [shake]);
  const done = (v: string | null) => {
    useUi.getState().closeDialog();
    d.resolve(v);
  };
  return (
    <Dialog
      title="This document is password-protected"
      onClose={() => done(null)}
      onEnter={() => pw && done(pw)}
      footer={
        <>
          <button className="btn" onClick={() => done(null)}>Cancel</button>
          <button className="btn primary" disabled={!pw} onClick={() => done(pw)}>Open</button>
        </>
      }
    >
      <p>Enter the password to open “{d.fileName}”.</p>
      <div className={`flex items-center gap-1 ${shake ? 'shake' : ''}`}>
        <input
          className="field-input"
          style={{ flex: 1, height: 34, borderColor: d.incorrect ? 'var(--danger)' : undefined }}
          type={show ? 'text' : 'password'}
          value={pw}
          autoFocus
          aria-label="Password"
          aria-invalid={d.incorrect}
          onChange={(e) => setPw(e.target.value)}
        />
        <button className="icon-btn" aria-label={show ? 'Hide password' : 'Show password'} title={show ? 'Hide' : 'Show'} onClick={() => setShow(!show)}>
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
      {d.incorrect && <p style={{ color: 'var(--danger)', marginTop: 8 }}>Incorrect password</p>}
    </Dialog>
  );
}

function EncryptedDialog({ d }: { d: Extract<DialogState, { type: 'encrypted' }> }) {
  const done = (ok: boolean) => {
    useUi.getState().closeDialog();
    d.resolve(ok);
  };
  return (
    <Dialog
      title="Save an unprotected copy?"
      onClose={() => done(false)}
      onEnter={() => done(true)}
      footer={
        <>
          <button className="btn" onClick={() => done(false)}>Cancel</button>
          <button className="btn primary" onClick={() => done(true)}>Save As…</button>
        </>
      }
    >
      <p>This PDF is password-protected. Tatbikati Reader will save an unprotected copy.</p>
    </Dialog>
  );
}

function EditTextInfoDialog() {
  const close = () => {
    useUi.getState().updateSettings({ editTextInfoSeen: true });
    useUi.getState().closeDialog();
  };
  return (
    <Dialog title="How Edit text works" onClose={close} onEnter={close} footer={<button className="btn primary" onClick={close}>Got it</button>}>
      <p>
        Edited text is placed over the original. The original stays in the file underneath — use real redaction tools for sensitive data.
      </p>
      <p>Click a line to edit it. Enter saves the line, Shift+Enter adds a new line, Esc cancels.</p>
    </Dialog>
  );
}

function ErrorDialog({ d }: { d: Extract<DialogState, { type: 'error' }> }) {
  const [open, setOpen] = useState(false);
  const close = () => useUi.getState().closeDialog();
  return (
    <Dialog
      title={d.title}
      onClose={close}
      footer={
        <>
          {d.saveAs && (
            <button className="btn" onClick={() => { close(); d.saveAs!(); }}>Save As…</button>
          )}
          <button className="btn primary" onClick={close}>OK</button>
        </>
      }
    >
      <p>{d.message}</p>
      {d.details && (
        <>
          <button className="btn ghost sm" style={{ padding: 0 }} onClick={() => setOpen(!open)} aria-expanded={open}>
            {open ? 'Hide details' : 'Show details'}
          </button>
          {open && <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, background: 'var(--bg-subtle)', padding: 8, borderRadius: 4, maxHeight: 200, overflow: 'auto', userSelect: 'text' }}>{d.details}</pre>}
        </>
      )}
    </Dialog>
  );
}

const SHORTCUTS: [string, string][] = [
  ['Open', 'Ctrl+O'],
  ['Save / Save As', 'Ctrl+S / Ctrl+Shift+S'],
  ['Print', 'Ctrl+P'],
  ['Close tab', 'Ctrl+W'],
  ['Next / previous tab', 'Ctrl+Tab / Ctrl+Shift+Tab'],
  ['Undo / Redo', 'Ctrl+Z / Ctrl+Y'],
  ['Cut / Copy / Paste / Duplicate', 'Ctrl+X / C / V / D'],
  ['Delete selected', 'Delete'],
  ['Select all objects on page', 'Ctrl+A'],
  ['Find', 'Ctrl+F'],
  ['Zoom in / out', 'Ctrl+= / Ctrl+−'],
  ['Fit page / Actual size / Fit width', 'Ctrl+0 / 1 / 2'],
  ['Next / previous page', 'PageDown / PageUp'],
  ['First / last page', 'Home / End'],
  ['Go to page', 'Ctrl+G'],
  ['Toggle sidebar', 'Ctrl+B'],
  ['Nudge object', 'Arrows (Shift = 10pt)'],
  ['Tools', 'V T E S I R D H W'],
  ['Pan', 'Hold Space'],
  ['Settings', 'Ctrl+,'],
  ['This sheet', 'Ctrl+/'],
];

function ShortcutsDialog() {
  const close = () => useUi.getState().closeDialog();
  return (
    <Dialog title="Keyboard shortcuts" size="md" onClose={close} footer={<button className="btn primary" onClick={close}>Close</button>}>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <tbody>
          {SHORTCUTS.map(([a, k]) => (
            <tr key={a} style={{ borderBottom: '1px solid var(--border)' }}>
              <td style={{ padding: '6px 0' }}>{a}</td>
              <td style={{ textAlign: 'right' }}>
                <span className="kbd">{k}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Dialog>
  );
}

function SettingsDialog({ initialTab }: { initialTab?: 'general' | 'saving' | 'signatures' | 'about' }) {
  const s = useUi((x) => x.settings);
  const update = useUi.getState().updateSettings;
  const [tab, setTab] = useState(initialTab ?? 'general');
  const [sigs, setSigs] = useState<SavedSignature[]>([]);
  useEffect(() => {
    loadSignatures().then(setSigs);
  }, []);
  const close = () => useUi.getState().closeDialog();
  const check = (label: string, value: boolean, onChange: (v: boolean) => void) => (
    <label className="flex items-center gap-2" style={{ margin: '8px 0' }}>
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
  return (
    <Dialog title="Settings" size="md" onClose={close} footer={<button className="btn primary" onClick={close}>Done</button>}>
      <div style={{ marginBottom: 16 }}>
        <Segmented
          label="Settings section"
          value={tab}
          onChange={setTab}
          options={[
            { value: 'general', label: 'General' },
            { value: 'saving', label: 'Saving' },
            { value: 'signatures', label: 'Signatures' },
            { value: 'about', label: 'About' },
          ]}
        />
      </div>
      {tab === 'general' && (
        <div>
          <div className="flex items-center gap-3" style={{ margin: '8px 0' }}>
            <span style={{ width: 110 }}>Theme</span>
            <Segmented label="Theme" value={s.theme} onChange={(v) => update({ theme: v })} options={[{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }, { value: 'system', label: 'System' }]} />
          </div>
          <div className="flex items-center gap-3" style={{ margin: '8px 0' }}>
            <span style={{ width: 110 }}>Default zoom</span>
            <Segmented label="Default zoom" value={s.defaultZoom} onChange={(v) => update({ defaultZoom: v })} options={[{ value: 'fit-width', label: 'Fit width' }, { value: 'fit-page', label: 'Fit page' }, { value: '100', label: '100%' }]} />
          </div>
          {!isMobile && (
            <div style={{ margin: '4px 0 12px', paddingBottom: 12, borderBottom: '1px solid var(--border)' }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>Default PDF app</div>
              <DefaultAppSetting />
            </div>
          )}
          {check('Remember last page & zoom per file', s.rememberView, (v) => update({ rememberView: v }))}
          {check('Stay in tool after placing an object', s.stayInTool, (v) => update({ stayInTool: v }))}
        </div>
      )}
      {tab === 'saving' && (
        <div>
          {check('Keep a backup (.bak) on first save', s.keepBackup, (v) => update({ keepBackup: v }))}
          {check('Flatten form fields on save', s.flattenForms, (v) => update({ flattenForms: v }))}
          <div className="flex items-center gap-3" style={{ margin: '8px 0' }}>
            <span style={{ width: 130 }}>Date stamp format</span>
            <select className="field-input" value={s.dateFormat} onChange={(e) => update({ dateFormat: e.target.value })}>
              {['YYYY-MM-DD', 'DD/MM/YYYY', 'MM/DD/YYYY', 'DD.MM.YYYY'].map((f) => (
                <option key={f} value={f}>{f} ({formatDate(new Date(), f)})</option>
              ))}
            </select>
          </div>
        </div>
      )}
      {tab === 'signatures' && (
        <div>
          <div className="flex items-center gap-3" style={{ margin: '8px 0 14px' }}>
            <span>Default signature colour</span>
            <ColorSwatches label="Default signature colour" colors={SIGNATURE_COLORS} allowCustom={false} value={s.signatureColor} onChange={(c) => c && update({ signatureColor: c })} />
          </div>
          {sigs.length ? (
            <div className="flex gap-2 flex-wrap">
              {sigs.map((g) => (
                <div key={g.id} className="card" style={{ width: 140, height: 64, display: 'grid', placeItems: 'center' }}>
                  <img src={g.dataUrl} alt="Saved signature" style={{ maxWidth: 124, maxHeight: 52 }} />
                  <button className="icon-btn trash" aria-label="Delete saved signature" onClick={async () => setSigs(await deleteSignature(g.id))}>
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p>No saved signatures yet.</p>
          )}
        </div>
      )}
      {tab === 'about' && (
        <div>
          <p style={{ color: 'var(--text)' }}>
            <strong>Tatbikati Reader</strong> {__APP_VERSION__}
          </p>
          <p>A lightweight PDF editor. Open, annotate, sign, fill and organise PDFs.</p>
          {isTauri && !isMobile && <CheckUpdatesButton />}
          <p style={{ fontSize: 12 }}>
            Built with Tauri, React, PDF.js (Apache-2.0), pdf-lib (MIT), fontkit (MIT), perfect-freehand (MIT), lucide (ISC). Fonts: Noto Sans/Serif/Mono, Great Vibes, Allura, Sacramento, Dancing Script (SIL Open Font License 1.1).
          </p>
        </div>
      )}
    </Dialog>
  );
}

function CheckUpdatesButton() {
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="btn sm"
      style={{ margin: '4px 0 12px' }}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await checkManually();
        setBusy(false);
      }}
    >
      {busy ? 'Checking…' : 'Check for updates'}
    </button>
  );
}
