import { useCallback, useEffect, useRef, useState } from 'react';
import {
  askForRelease, checkIsDue, isNewer, loadUpdateState, noticeOf, saveUpdateState, updatePlace,
  type Release, type UpdatePlace, type UpdateState,
} from '../lib/appUpdate';
import { getBuildInfo } from '../lib/diagnostics';
import { canUseNativeVaultOrigin } from '../lib/persistence';
import { isNativeAndroid } from '../lib/poreNative';

const FIRST_MS = 15_000;
const AGAIN_MS = 60 * 60_000;

export interface AppUpdate {
  place: UpdatePlace;
  version: string;
  on: boolean;
  setOn: (on: boolean) => void;
  /** The newer version, whether or not its notice was closed. */
  newer: Release | null;
  /** The one to tell of. */
  notice: Release | null;
  putAway: () => void;
  checkedAt?: number;
  checking: boolean;
  /** What the person is told after asking for it. */
  check: () => Promise<'newer' | 'same' | 'soon' | 'failed'>;
}

/** Null where there is nothing to install: on the web, and in a build of one's own. */
export function useAppUpdate(): AppUpdate | null {
  const [{ version, place }] = useState(() => {
    const { version } = getBuildInfo();
    const here = { version, android: isNativeAndroid(), localServer: canUseNativeVaultOrigin(), userAgent: navigator.userAgent };
    return { version, place: updatePlace(here) };
  });
  const [state, setState] = useState<UpdateState>(loadUpdateState);
  const [checking, setChecking] = useState(false);
  const latest = useRef(state);

  const change = useCallback((patch: Partial<UpdateState>) => {
    latest.current = { ...latest.current, ...patch };
    setState(latest.current);
    saveUpdateState(latest.current);
  }, []);

  const check = useCallback(async () => {
    if (!place) return 'same';
    setChecking(true);
    try {
      const release = await askForRelease(place);
      // Not the end of it: this device's file is on its way up. It is asked for again within the hour.
      if (!release) return 'soon';
      change({ checkedAt: Date.now(), latest: release });
      return isNewer(release.version, version) ? 'newer' : 'same';
    } catch {
      return 'failed';
    } finally {
      setChecking(false);
    }
  }, [change, place, version]);

  useEffect(() => {
    if (!place || !state.on) return;
    const daily = () => {
      if (document.visibilityState === 'visible' && navigator.onLine && checkIsDue(latest.current, Date.now())) void check();
    };
    const first = window.setTimeout(daily, FIRST_MS);
    const again = window.setInterval(daily, AGAIN_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(again);
    };
  }, [check, place, state.on]);

  if (!place) return null;
  const { on, latest: release, checkedAt } = state;
  return {
    place,
    version,
    on,
    setOn: (next) => change({ on: next }),
    newer: release && isNewer(release.version, version) ? release : null,
    notice: noticeOf(state, version),
    putAway: () => change({ putAway: latest.current.latest?.version }),
    checkedAt,
    checking,
    check,
  };
}
