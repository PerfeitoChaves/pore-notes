/**
 * The screen while a book is open. Phones dim and lock after half a minute
 * without a touch, which is about how long a page takes to read; and the
 * status bar over the page keeps bringing the rest of the phone back in.
 */
import { isNativeAndroid, setNativeReading } from './poreNative.ts';

/** With no page turned for this long, the phone may sleep: the reader probably did. */
const AWAKE_FOR_MS = 10 * 60_000;
const CHECK_MS = 30_000;

/** True where the app can take the status bar away while reading. */
export function readsFullScreen(): boolean {
  return isNativeAndroid();
}

/**
 * Holds the screen for reading until the returned function is called.
 * `lastActivity` tells when the reader last did something.
 */
export function holdReadingScreen(options: { fullScreen: boolean; lastActivity: () => number }): () => void {
  const native = isNativeAndroid();
  let released = false;
  let awake = false;
  let lock: WakeLockSentinel | null = null;

  const setAwake = async (on: boolean) => {
    if (native) {
      if (on !== awake) setNativeReading({ keepAwake: on, fullScreen: options.fullScreen });
      awake = on;
      return;
    }
    awake = on;
    try {
      if (!on) {
        await lock?.release();
        lock = null;
      } else if ((!lock || lock.released) && navigator.wakeLock) {
        const got = await navigator.wakeLock.request('screen');
        // Asked for and no longer wanted by the time it came.
        if (released || !awake) void got.release();
        else lock = got;
      }
    } catch {
      // Refused (battery saver, for one): the screen sleeps as it always did.
    }
  };

  const check = () => {
    if (released) return;
    const reading =
      document.visibilityState === 'visible' && Date.now() - options.lastActivity() < AWAKE_FOR_MS;
    void setAwake(reading);
  };
  if (native) setNativeReading({ keepAwake: false, fullScreen: options.fullScreen });
  check();
  const timer = window.setInterval(check, CHECK_MS);
  document.addEventListener('visibilitychange', check);
  return () => {
    released = true;
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
    if (native) setNativeReading({ keepAwake: false, fullScreen: false });
    else void setAwake(false);
  };
}
