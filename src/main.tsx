import { installGlobalDiagnostics } from './lib/diagnostics';
import { StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import { App } from './App';
import { ContextMenuProvider } from './components/ContextMenu';
import { OpenElsewhere } from './components/OpenElsewhere';
import { StorageUnavailable } from './components/StorageUnavailable';
import { forgetDriveBaseline } from './lib/driveSync';
import {
  getPersistenceStatus,
  hasRecord,
  initPersistence,
  requestPersistentStorage,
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
import './index.css';

installMotion();

const container = document.getElementById('root')!;
let root: Root = createRoot(container);

function render(node: ReactNode): void {
  root.render(
    <StrictMode>
      <ContextMenuProvider>{node}</ContextMenuProvider>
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

/** Another tab asked to take over: save everything, stop writing, then let go. */
async function handOver(): Promise<void> {
  replaceRoot(openElsewhere);
  await whenWritesSettled();
  suspendPersistence();
  releaseTabLock();
}

/** Another tab forced a takeover: stop writing at once, before the app's cleanup can save. */
function lockLost(): void {
  suspendPersistence();
  replaceRoot(openElsewhere);
}

async function start(): Promise<void> {
  requestPersistentStorage();

  if (isTabLockSupported()) {
    const owner = await acquireTabLock('try', lockLost);
    if (!owner) {
      render(openElsewhere);
      return;
    }
    onTakeoverRequest(() => void handOver());
  }

  // Notes load from IndexedDB before the first render, so the app never shows seed or
  // empty content while real data is still loading.
  await initPersistence();
  if (getPersistenceStatus() === 'unavailable') return render(<StorageUnavailable />);
  // A browser may clear the pages and leave the state of the sync. It is of a workspace that is not here
  // any more: with it, every page would pass for one deleted here, and go from the other devices too.
  if (!hasRecord('notes')) forgetDriveBaseline();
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
