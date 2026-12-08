// Window-level integration: settings load, theme, title, file drop, launch files,
// single-instance "open-files" events and close-with-unsaved-changes interception.
import { useEffect } from 'react';
import { isDirty, useDocs } from '../store/documentStore';
import { useUi } from '../store/uiStore';
import { DEFAULT_SETTINGS, kvGet, type RecentFile, type Settings } from '../lib/settings';
import { fileToOpened, getLaunchFiles, isTauri } from '../lib/files';
import { closeAll, openFiles, openPaths } from '../lib/actions';

let booted = false;

export function useAppIntegration() {
  // settings + recent files (once, even under StrictMode double effects)
  useEffect(() => {
    if (booted) return;
    booted = true;
    void (async () => {
      const settings = await kvGet<Partial<Settings>>('settings', {});
      const recent = await kvGet<RecentFile[]>('recent', []);
      useUi.getState().set({ settings: { ...DEFAULT_SETTINGS, ...settings }, recent });
      // phones: the page needs the whole width — thumbnails open on demand as an overlay
      if (window.matchMedia('(max-width: 760px)').matches) useUi.getState().set({ sidebarOpen: false });
      if (isTauri) setTimeout(() => void import('../lib/updater').then((m) => m.checkOnStartup()), 3000);
      const launch = await getLaunchFiles().catch(() => []);
      if (launch.length) await openPaths(launch);
      // dev-only convenience: http://localhost:1420/?open=/tests/fixtures/sample.pdf
      const devOpen = import.meta.env.DEV ? new URLSearchParams(location.search).get('open') : null;
      if (devOpen) {
        const bytes = new Uint8Array(await (await fetch(devOpen)).arrayBuffer());
        await openFiles([{ path: null, name: devOpen.split('/').pop() || 'dev.pdf', bytes }]);
      }
    })();
  }, []);

  // theme
  const theme = useUi((s) => s.settings.theme);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && mq.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  // window title: "● contract.pdf — Tatbikati Reader"
  const title = useDocs((s) => {
    const d = s.docs.find((x) => x.id === s.activeId);
    return d ? `${isDirty(d) ? '● ' : ''}${d.fileName} — Tatbikati Reader` : 'Tatbikati Reader';
  });
  useEffect(() => {
    document.title = title;
    if (isTauri) void import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow().setTitle(title)).catch(() => {});
  }, [title]);

  // file drop + single instance + close interception
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    let disposed = false;
    if (isTauri) {
      void (async () => {
        const { getCurrentWebview } = await import('@tauri-apps/api/webview');
        const { getCurrentWindow } = await import('@tauri-apps/api/window');
        const { listen } = await import('@tauri-apps/api/event');
        const un1 = await getCurrentWebview().onDragDropEvent((ev) => {
          const p = ev.payload;
          if (p.type === 'enter' || p.type === 'over') useUi.getState().set({ dragOver: true });
          else if (p.type === 'leave') useUi.getState().set({ dragOver: false });
          else if (p.type === 'drop') {
            useUi.getState().set({ dragOver: false });
            const pdfs = p.paths.filter((x) => /\.pdf$/i.test(x));
            if (pdfs.length) void openPaths(pdfs);
          }
        });
        const un2 = await listen<string[]>('open-files', (ev) => void openPaths(ev.payload));
        const win = getCurrentWindow();
        const un3 = await win.onCloseRequested(async (ev) => {
          if (!useDocs.getState().docs.some(isDirty)) {
            await closeAll();
            return;
          }
          ev.preventDefault();
          if (await closeAll()) await win.destroy();
        });
        if (disposed) [un1, un2, un3].forEach((u) => u());
        else cleanups.push(un1, un2, un3);
      })();
    } else {
      const over = (e: DragEvent) => {
        if (!e.dataTransfer?.types.includes('Files')) return;
        e.preventDefault();
        useUi.getState().set({ dragOver: true });
      };
      const leave = (e: DragEvent) => {
        if (e.relatedTarget === null) useUi.getState().set({ dragOver: false });
      };
      const drop = async (e: DragEvent) => {
        if (!e.dataTransfer?.files.length) return;
        e.preventDefault();
        useUi.getState().set({ dragOver: false });
        const files = Array.from(e.dataTransfer.files).filter((f) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf');
        await openFiles(await Promise.all(files.map(fileToOpened)));
      };
      const before = (e: BeforeUnloadEvent) => {
        if (useDocs.getState().docs.some(isDirty)) e.preventDefault();
      };
      window.addEventListener('dragover', over);
      window.addEventListener('dragleave', leave);
      window.addEventListener('drop', drop);
      window.addEventListener('beforeunload', before);
      cleanups.push(() => {
        window.removeEventListener('dragover', over);
        window.removeEventListener('dragleave', leave);
        window.removeEventListener('drop', drop);
        window.removeEventListener('beforeunload', before);
      });
    }
    return () => {
      disposed = true;
      cleanups.forEach((c) => c());
    };
  }, []);
}
