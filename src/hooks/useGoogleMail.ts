import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { connectGoogleMail, disconnectGoogleMail, getGoogleMailLink, onGoogleMailLink } from '../lib/googleMail';

const EVERY_MS = 5 * 60_000;
/** Who comes back may have just read one of them at Gmail. */
const ON_RETURN_MS = 20_000;

const errorOf = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

/**
 * Gmail for something that shows e-mails: connecting, leaving, and keeping what is on screen new.
 * `readAll` reads what is shown, and `readAt` says when that was last done.
 */
export function useGoogleMail(readAll: () => Promise<unknown>, readAt: () => number) {
  const link = useSyncExternalStore(onGoogleMailLink, getGoogleMailLink);
  const connected = Boolean(link && !link.expired);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const leaving = useRef<AbortController | null>(null);
  const latest = useRef<object | null>(null);

  const read = useCallback(async (reading = readAll) => {
    const mine = {};
    latest.current = mine;
    let went: Error | null = null;
    try {
      await reading();
    } catch (err) {
      // That it is over is what the whole place says by then.
      went = getGoogleMailLink()?.expired ? null : errorOf(err);
    }
    // What was asked for before says nothing about what is on screen now.
    if (latest.current === mine) setError(went);
  }, [readAll]);

  useEffect(() => {
    if (!connected) return;
    setError(null);
    const readAfter = (ms: number) => {
      if (document.visibilityState === 'visible' && Date.now() - readAt() >= ms) void read();
    };
    const onReturn = () => readAfter(ON_RETURN_MS);
    onReturn();
    const timer = window.setInterval(() => readAfter(EVERY_MS), EVERY_MS);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [connected, read, readAt]);
  // Going to another screen while Google's page is open is giving up on it.
  useEffect(() => () => leaving.current?.abort(), []);

  const connect = async (chooseAccount: boolean) => {
    const controller = new AbortController();
    leaving.current = controller;
    setBusy(true);
    setError(null);
    try {
      await connectGoogleMail({ chooseAccount, onAuthUrl: setAuthUrl, signal: controller.signal });
      await read();
    } catch (err) {
      if (!controller.signal.aborted) setError(errorOf(err));
    } finally {
      leaving.current = null;
      setAuthUrl(null);
      setBusy(false);
    }
  };

  return {
    link,
    /** What to show: the e-mails, or the way in. */
    isIn: connected && !authUrl,
    error,
    read,
    connect,
    disconnect: () => {
      latest.current = null;
      setError(null);
      void disconnectGoogleMail();
    },
    signIn: {
      label: 'Conectar o Gmail',
      busy,
      authUrl,
      error,
      onEnter: () => void connect(false),
      onCancel: () => leaving.current?.abort(),
    },
  };
}
