import { installGlobalDiagnostics, logDiagnostic } from './lib/diagnostics';
import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { App } from './App';
import { ContextMenuProvider } from './components/ContextMenu';
import { OpenElsewhere } from './components/OpenElsewhere';
import { StorageUnavailable } from './components/StorageUnavailable';
import { forgetDriveBaseline, forgetDriveBaselineIfBehind } from './lib/driveSync';
import { arriveFromGoogle } from './lib/account';
import { forgetBaselineIfBehind, forgetSupabaseBaseline } from './lib/supabaseSync';
import {
  getPersistenceStatus,
  hasRecord,
  initPersistence,
  readRecord,
  requestPersistentStorage,
  storedMark,
  suspendPersistence,
  whenWritesSettled,
} from './lib/persistence';
import {
  acquireTabLock,
  isTabLockSupported,
  onTakeoverRequest,
  releaseTabLock,
  requestTakeover,
} from './lib/tabLock';
import { installMotion } from './lib/motion';
import { notesAreWhole } from './lib/storage';
import './index.css';

installMotion();

class RootBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    logDiagnostic('error', 'app', `Erro fatal na interface: ${error?.name || 'Error'}`);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main role="alert" style={{ maxWidth: 460, margin: '12vh auto', padding: 24, fontFamily: 'system-ui, sans-serif' }}>
        <h1 style={{ fontSize: 20, marginBottom: 8 }}>Algo deu errado ao exibir o pore.</h1>
        <p style={{ marginBottom: 16, opacity: 0.8 }}>
          Suas notas permanecem salvas no armazenamento local. Recarregue o aplicativo para continuar.
        </p>
        <button
          type="button"
          className="primary-mono-btn"
          onClick={() => window.location.reload()}
        >
          Recarregar pore.
        </button>
      </main>
    );
  }
}

const container = document.getElementById('root')!;
let root: Root = createRoot(container);

function render(node: ReactNode): void {
  root.render(
    <StrictMode>
      <RootBoundary>
        <ContextMenuProvider>{node}</ContextMenuProvider>
      </RootBoundary>
    </StrictMode>,
  );
}

/** Unmounts the app (its cleanup flushes pending edits) and mounts a fresh root. */
function replaceRoot(node: ReactNode): void {
  root.unmount();
  root = createRoot(container);
  render(node);
}

/** Takes the workspace over from the owning tab, then reloads to start as the owner. */
async function useHere(force: boolean): Promise<void> {
  if (!force) requestTakeover();
  const owner = await acquireTabLock(force ? 'steal' : 'wait');
  if (owner) window.location.reload();
}

/** Opens the workspace in synchronized read-only mode without stealing the lock. */
async function openReadOnly(): Promise<void> {
  suspendPersistence();
  await initPersistence({ readOnly: true });
  render(
    getPersistenceStatus() === 'unavailable' ? (
      <StorageUnavailable />
    ) : (
      <App readOnly onRequestWriteAccess={(force) => void useHere(force)} />
    ),
  );
}

const openElsewhere = (
  <OpenElsewhere
    onUseHere={(force) => void useHere(force)}
    onOpenReadOnly={() => void openReadOnly()}
  />
);

let handedOver = false;
let stopTakeoverListener: (() => void) | null = null;

/** Another tab asked to take over: save everything, stop writing, then let go. */
async function handOver(): Promise<void> {
  if (handedOver) return;
  handedOver = true;
  stopTakeoverListener?.();
  stopTakeoverListener = null;
  replaceRoot(openElsewhere);
  await whenWritesSettled();
  suspendPersistence();
  releaseTabLock();
}

/** Another tab forced a takeover: stop writing at once, before the app's cleanup can save. */
function lockLost(): void {
  handedOver = true;
  stopTakeoverListener?.();
  stopTakeoverListener = null;
  suspendPersistence();
  replaceRoot(openElsewhere);
}

async function start(): Promise<void> {
  requestPersistentStorage();

  if (isTabLockSupported()) {
    const owner = await acquireTabLock('try', lockLost);
    if (!owner || handedOver) {
      render(openElsewhere);
      return;
    }
    stopTakeoverListener = onTakeoverRequest(() => void handOver());
  }

  // Notes load from IndexedDB before the first render, so the app never shows seed or
  // empty content while real data is still loading.
  await initPersistence();
  if (handedOver) return;
  if (getPersistenceStatus() === 'unavailable') return render(<StorageUnavailable />);
  // A browser may clear the pages and leave the state of the sync. It is of a workspace that is not here
  // any more: with it, every page would pass for one deleted here, and go from the other devices too.
  // The same goes for one that no longer opens.
  if (!hasRecord('notes') || !notesAreWhole(readRecord('notes'))) {
    forgetDriveBaseline();
    forgetSupabaseBaseline();
  } else {
    forgetDriveBaselineIfBehind(storedMark());
    forgetBaselineIfBehind(storedMark());
  }
  await arriveFromGoogle();
  render(<App />);
}

installGlobalDiagnostics();
void start();

if ('serviceWorker' in navigator && import.meta.env.PROD && !Capacitor.isNativePlatform()) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore SW registration failure in restricted environments
    });
  });
}
