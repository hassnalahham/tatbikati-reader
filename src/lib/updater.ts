// Auto-update via tauri-plugin-updater + GitHub Releases (latest.json, signature-verified).
import { create } from 'zustand';
import type { Update } from '@tauri-apps/plugin-updater';
import { isMobile, isTauri } from './files';
import { useUi } from '../store/uiStore';
import { closeAll } from './actions';

export const REMIND_LATER_MS = 24 * 60 * 60 * 1000;

export type UpdatePhase = { kind: 'ask' } | { kind: 'downloading'; progress: number | null } | { kind: 'error'; message: string };
export const useUpdatePhase = create<{ phase: UpdatePhase }>(() => ({ phase: { kind: 'ask' } }));
const setPhase = (phase: UpdatePhase) => useUpdatePhase.setState({ phase });

/** Returns the available update, or null (also null outside the desktop app). */
export async function checkForUpdate(): Promise<Update | null> {
  if (!isTauri || isMobile) return null; // no auto-update on Android (updates come as a new APK)
  const { check } = await import('@tauri-apps/plugin-updater');
  return check({ timeout: 15_000 });
}

/** Startup check: respects "Skip this version" and "Remind me later". Never throws. */
export async function checkOnStartup() {
  try {
    const update = await checkForUpdate();
    if (!update) return;
    const s = useUi.getState().settings;
    if (s.skippedUpdateVersion === update.version) return;
    if (Date.now() < s.updateRemindAfter) return;
    if (useUi.getState().dialog) return; // don't interrupt another dialog (e.g. password prompt)
    resetUpdatePhase();
    useUi.getState().openDialog({ type: 'update', update });
  } catch (e) {
    // offline, GitHub unreachable, no release yet… — stay quiet on startup
    console.warn('update check failed', e);
  }
}

/** Manual check from Settings › About. */
export async function checkManually() {
  const ui = useUi.getState();
  try {
    const update = await checkForUpdate();
    if (update) {
      resetUpdatePhase();
      ui.openDialog({ type: 'update', update });
    }
    else ui.toast("You're on the latest version.");
  } catch (e) {
    ui.toast(`Couldn't check for updates: ${(e as Error)?.message ?? e}`, 'error');
  }
}

/**
 * Update now: unsaved documents get the usual Save / Don't save / Cancel prompt first (cancelling
 * aborts), then download + install with progress, then restart into the new version.
 */
export async function startUpdate(update: Update) {
  const ui = useUi.getState();
  ui.closeDialog(); // the unsaved-changes prompts need the dialog slot
  if (!(await closeAll())) {
    ui.toast('Update cancelled — nothing was changed.');
    return;
  }
  setPhase({ kind: 'downloading', progress: null });
  ui.openDialog({ type: 'update', update });
  try {
    let total = 0;
    let received = 0;
    await update.downloadAndInstall((ev) => {
      if (ev.event === 'Started') total = ev.data.contentLength ?? 0;
      else if (ev.event === 'Progress') received += ev.data.chunkLength;
      setPhase({ kind: 'downloading', progress: ev.event === 'Finished' ? 1 : total ? Math.min(1, received / total) : null });
    });
    // On Windows the installer closes and relaunches the app itself; this covers other cases.
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch (e) {
    setPhase({ kind: 'error', message: String((e as Error)?.message ?? e) });
  }
}

export function resetUpdatePhase() {
  setPhase({ kind: 'ask' });
}
