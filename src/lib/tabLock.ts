/**
 * One-tab guard. Every tab loads and saves the whole workspace, so two tabs editing at once
 * overwrite each other. Only the tab holding this Web Lock runs the app; others show a screen
 * offering to take over. A takeover asks the owner (over a BroadcastChannel) to save and let go;
 * a forced one steals the lock from an owner that does not answer.
 */

const LOCK_NAME = 'pore.workspace';
const CHANNEL_NAME = 'pore.tabs';
const TAKEOVER_MESSAGE = 'takeover';

let releaseHeldLock: (() => void) | null = null;
let channel: BroadcastChannel | null = null;

/** Without both APIs the guard cannot work; the app then runs unguarded, as before. */
export function isTabLockSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'locks' in navigator &&
    typeof BroadcastChannel !== 'undefined'
  );
}

function getChannel(): BroadcastChannel {
  channel ??= new BroadcastChannel(CHANNEL_NAME);
  return channel;
}

/**
 * Tries to become the owning tab. `try` gives up if another tab owns it, `wait` queues until it
 * is released, `steal` takes it from the owner. Resolves whether this tab now owns it.
 * `onLost` runs if the lock is later stolen from this tab.
 */
export function acquireTabLock(
  mode: 'try' | 'wait' | 'steal',
  onLost: () => void = () => {},
): Promise<boolean> {
  return new Promise((resolve) => {
    let held = false;
    const options: LockOptions =
      mode === 'try' ? { ifAvailable: true } : mode === 'steal' ? { steal: true } : {};
    navigator.locks
      .request(LOCK_NAME, options, (lock) => {
        if (!lock) {
          resolve(false);
          return undefined;
        }
        held = true;
        resolve(true);
        // Held until released on hand-over (or when the tab closes).
        return new Promise<void>((release) => {
          releaseHeldLock = release;
        });
      })
      .catch(() => {
        // Rejects with AbortError when another tab steals the lock.
        if (held) {
          releaseHeldLock = null;
          onLost();
        } else {
          resolve(false);
        }
      });
  });
}

export function releaseTabLock(): void {
  releaseHeldLock?.();
  releaseHeldLock = null;
}

/** Called in the owning tab when another tab asks to take over. */
export function onTakeoverRequest(handler: () => void): void {
  getChannel().onmessage = (event: MessageEvent) => {
    if (event.data === TAKEOVER_MESSAGE) handler();
  };
}

export function requestTakeover(): void {
  getChannel().postMessage(TAKEOVER_MESSAGE);
}
