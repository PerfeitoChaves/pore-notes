import { StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { App } from './App';
import { OpenElsewhere } from './components/OpenElsewhere';
import { markDesktopFrame } from './components/WindowControls';
import { StorageUnavailable } from './components/StorageUnavailable';
import {
  getPersistenceStatus,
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
import './index.css';

markDesktopFrame();

// App de desktop: antes de fechar a janela, termina de salvar e avisa que pode fechar.
window.chrome?.webview?.addEventListener('message', (ev: MessageEvent) => {
  let msg: { type?: string } | null = null;
  try {
    msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
  } catch {
    return;
  }
  if (msg?.type !== 'host-before-close') return;
  // Os salvamentos pendentes rodam no "beforeunload"; depois espera terminarem.
  window.dispatchEvent(new Event('beforeunload'));
  void Promise.race([
    whenWritesSettled().then(() => new Promise((r) => setTimeout(r, 250))),
    new Promise((r) => setTimeout(r, 2000)),
  ]).finally(() => {
    window.chrome?.webview?.postMessage(JSON.stringify({ type: 'host-ready-to-close' }));
  });
});

const container = document.getElementById('root')!;
let root: Root = createRoot(container);

function render(node: ReactNode): void {
  root.render(<StrictMode>{node}</StrictMode>);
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
  render(getPersistenceStatus() === 'unavailable' ? <StorageUnavailable /> : <App />);
}

void start();

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js').catch(() => {
      // Ignore SW registration failure in restricted environments
    });
  });
}
