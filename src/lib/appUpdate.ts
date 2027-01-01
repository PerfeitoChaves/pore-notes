/**
 * Tells of a new version of the app. Each release carries one file per device, and GitHub says
 * which is the latest to anyone who asks: the question takes nothing about the person or the notes.
 */
export type UpdatePlace = 'android' | 'windows';

export interface Release {
  version: string;
  /** Where this device's file is. */
  url: string;
}

/** Kept on the device. */
export interface UpdateState {
  on: boolean;
  /** When GitHub last answered. */
  checkedAt?: number;
  latest?: Release;
  /** The version whose notice was closed. */
  putAway?: string;
}

export const LATEST_RELEASE_URL = 'https://api.github.com/repos/PerfeitoChaves/pore-notes/releases/latest';
const FILES_URL = 'https://github.com/PerfeitoChaves/pore-notes/releases/download';
const FILE: Record<UpdatePlace, string> = { android: 'Pore.apk', windows: 'Pore-Setup.exe' };
const STATE_KEY = 'pore.update.v1';
const DAY_MS = 24 * 60 * 60 * 1000;

const numbersOf = (version: string) => (/^\d+\.\d+\.\d+$/.test(version) ? version.split('.').map(Number) : null);

export function isNewer(version: string, than: string): boolean {
  const [a, b] = [numbersOf(version), numbersOf(than)];
  if (!a || !b) return false;
  const i = a.findIndex((n, at) => n !== b[at]);
  return i >= 0 && a[i] > b[i];
}

/** Null where the app is not installed from a release: on the web, and in a build of one's own. */
export function updatePlace(here: {
  version: string;
  android: boolean;
  localServer: boolean;
  userAgent: string;
}): UpdatePlace | null {
  if (!numbersOf(here.version)) return null;
  if (here.android) return 'android';
  return here.localServer && /\bWindows\b/.test(here.userAgent) ? 'windows' : null;
}

/** What GitHub answers, or null while this device's file is not out: the EXE comes some minutes after the APK. */
export function readRelease(answer: unknown, place: UpdatePlace): Release | null {
  const { tag_name: tag, draft, prerelease, assets } = (answer ?? {}) as Record<string, unknown>;
  if (typeof tag !== 'string' || draft || prerelease || !Array.isArray(assets)) return null;
  const version = tag.replace(/^v/, '');
  if (!numbersOf(version)) return null;
  // The address is made here, not taken from the answer, and must be the one it gives.
  const url = `${FILES_URL}/${tag}/${FILE[place]}`;
  const out = (assets as Record<string, unknown>[]).some(
    (asset) => asset?.browser_download_url === url && asset.state === 'uploaded',
  );
  return out ? { version, url } : null;
}

export function checkIsDue({ on, checkedAt }: UpdateState, now: number): boolean {
  return on && (checkedAt === undefined || checkedAt > now || now - checkedAt >= DAY_MS);
}

/** The version to tell of, if any. */
export function noticeOf({ on, latest, putAway }: UpdateState, current: string): Release | null {
  return on && latest && latest.version !== putAway && isNewer(latest.version, current) ? latest : null;
}

export function loadUpdateState(): UpdateState {
  try {
    const kept = JSON.parse(localStorage.getItem(STATE_KEY) ?? '{}') as Partial<UpdateState> | null;
    const latest = kept?.latest;
    return {
      on: kept?.on !== false,
      ...(typeof kept?.checkedAt === 'number' ? { checkedAt: kept.checkedAt } : {}),
      ...(typeof kept?.putAway === 'string' ? { putAway: kept.putAway } : {}),
      ...(typeof latest?.version === 'string' && latest.url?.startsWith(`${FILES_URL}/`) ? { latest } : {}),
    };
  } catch {
    return { on: true };
  }
}

export function saveUpdateState(state: UpdateState): void {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(state));
  } catch {
    // Without room for it, the question is asked again next time.
  }
}

/** Asks GitHub. Throws when there is no answer. */
export async function askForRelease(place: UpdatePlace): Promise<Release | null> {
  const answer = await fetch(LATEST_RELEASE_URL, {
    headers: { Accept: 'application/vnd.github+json' },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
    signal: AbortSignal.timeout(15_000),
  });
  if (!answer.ok) throw new Error(`GitHub: ${answer.status}`);
  return readRelease(await answer.json(), place);
}
