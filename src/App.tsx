import { Component, type ReactNode } from 'react';
import { TabStrip } from './components/layout/TabStrip';
import { Toolbar } from './components/layout/Toolbar';
import { StatusBar } from './components/layout/StatusBar';
import { PropertiesPanel } from './components/layout/PropertiesPanel';
import { EmptyState, Toasts } from './components/layout/EmptyState';
import { Sidebar } from './components/sidebar/Sidebar';
import { Viewer } from './components/viewer/Viewer';
import { DialogHost } from './components/dialogs/Dialogs';
import { useActiveDoc } from './store/documentStore';
import { useUi } from './store/uiStore';
import { useShortcuts } from './hooks/useShortcuts';
import { useAppIntegration } from './hooks/useAppIntegration';

export default function App() {
  useShortcuts();
  useAppIntegration();
  const doc = useActiveDoc();
  const loading = useUi((s) => s.loading);
  const saving = useUi((s) => s.saving);
  const dragOver = useUi((s) => s.dragOver);

  return (
    <div className="app">
      <TabStrip />
      <Toolbar />
      <div className="main">
        {(loading || saving) && <div className="progress" role="progressbar" aria-label={saving ? 'Saving' : 'Loading'} />}
        <Sidebar />
        <ErrorBoundary key={doc?.id ?? 'none'}>{doc ? <Viewer key={doc.id} doc={doc} /> : <EmptyState />}</ErrorBoundary>
        <PropertiesPanel />
      </div>
      <StatusBar />
      <DialogHost />
      <Toasts />
      {saving && <div className="saving-lock" />}
      {dragOver && <div className="drop-overlay">Drop PDF to open</div>}
    </div>
  );
}

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error) {
    useUi.getState().toast('Something went wrong displaying this document.', 'error', String(error?.stack ?? error));
  }
  render() {
    if (this.state.error) {
      return (
        <div className="empty" style={{ flex: 1 }}>
          <h1>Something went wrong</h1>
          <p>{this.state.error.message}</p>
          <button className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
        </div>
      );
    }
    return this.props.children;
  }
}
