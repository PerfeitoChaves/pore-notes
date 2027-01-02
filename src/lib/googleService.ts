import { logDiagnostic } from './diagnostics';
import { GoogleOffError, switchOnAt, type GoogleRefusal } from './driveShared';
import {
  askGoogleOnPc,
  backendFetch,
  canUseBackendOrigin,
  isAndroidDriveRuntime,
  PoreGoogleAuth,
  refusedOnAndroid,
  type GoogleServiceName,
  type SignInOptions,
} from './driveSync';

/** How it stands between this device and one of the things the app reads at Google. */
export interface GoogleLink {
  email?: string;
  /** Why it could not be read the last time. */
  problem?: string;
  /** Google wants the person to say yes again: nothing else comes until then. */
  expired?: boolean;
}

interface KeyAnswer {
  ok?: boolean;
  accessToken?: string;
  expiresAt?: number;
  needsAuth?: boolean;
  error?: string;
}

/** Google wants the person to say yes again. */
class ExpiredError extends Error {}

/** In a browser with no app around it there is nowhere safe to keep the key. */
export const canReadGoogle = () => isAndroidDriveRuntime() || canUseBackendOrigin();

/**
 * Something of the person's that the app reads at Google: a permission of its own, apart from the
 * Drive's, and only to read. What comes stays on this device, and each device connects for itself.
 */
export function googleService<Link extends GoogleLink>({ service, storageKey, api, name, switchedOnAs }: {
  service: GoogleServiceName;
  storageKey: string;
  api: string;
  /** As the messages call it, with its article. */
  name: string;
  /** What Google's page calls it, where it is switched on. */
  switchedOnAs: string;
}) {
  function stored(): Link | null {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as unknown;
      return raw && typeof raw === 'object' ? (raw as Link) : null;
    } catch {
      return null;
    }
  }

  let link = stored();
  const watchers = new Set<() => void>();

  function saveLink(next: Link | null): void {
    link = next;
    if (next) localStorage.setItem(storageKey, JSON.stringify(next));
    else localStorage.removeItem(storageKey);
    for (const watcher of watchers) watcher();
  }

  let key: { token: string; until: number } | null = null;
  let asking: Promise<string> | null = null;
  const expired = () => new ExpiredError('O Google pede para você conectar de novo.');

  async function askForKey(forceRefresh: boolean): Promise<string> {
    const answer = isAndroidDriveRuntime()
      ? await PoreGoogleAuth.getToken({ service, forceRefresh })
      : await backendFetch('/__pore_google/token', { method: 'POST', body: JSON.stringify({ service, forceRefresh }) })
        .then((res) => res.json() as Promise<KeyAnswer>);
    if (answer.ok && answer.accessToken) {
      key = { token: answer.accessToken, until: answer.expiresAt ?? Date.now() + 50 * 60_000 };
      return key.token;
    }
    key = null;
    throw answer.needsAuth ? expired() : new Error(answer.error || 'O Google não respondeu.');
  }

  async function takeKey(forceRefresh: boolean): Promise<string> {
    if (!forceRefresh && key && key.until > Date.now() + 60_000) return key.token;
    asking ??= askForKey(forceRefresh).finally(() => {
      asking = null;
    });
    return asking;
  }

  return {
    /** Null while this device is not connected. */
    getLink: () => link,
    onLink(watcher: () => void): () => void {
      watchers.add(watcher);
      return () => watchers.delete(watcher);
    },
    saveLink,

    /** Null when the account does not have it. */
    async ask<T>(path: string, params: Record<string, string> | [string, string][]): Promise<T | null> {
      for (const forceRefresh of [false, true]) {
        const token = await takeKey(forceRefresh);
        const res = await fetch(`${api}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${token}` } })
          .catch(() => {
            throw new Error('Sem internet para falar com o Google.');
          });
        if (res.ok) return (await res.json()) as T;
        if (res.status === 404) return null;
        if (res.status === 403) {
          const { error } = (await res.json().catch(() => ({}))) as { error?: GoogleRefusal };
          const off = switchOnAt(error);
          if (off !== null) throw new GoogleOffError(name, switchedOnAs, off);
        }
        if (res.status !== 401) throw new Error(`O Google respondeu com erro ${res.status}. Tente daqui a pouco.`);
      }
      throw expired();
    },

    /** Keeps how the reading went, for the screen to tell. */
    async told<T>(reading: () => Promise<T>): Promise<T> {
      const before = link;
      try {
        return await reading();
      } catch (err) {
        const problem = err instanceof Error ? err.message : String(err);
        // Another account may have come in since.
        if (link && link === before) saveLink({ ...link, problem, expired: err instanceof ExpiredError });
        throw err;
      }
    },

    async connect(opts: SignInOptions = {}): Promise<void> {
      const { chooseAccount = false } = opts;
      const { accountEmail } = isAndroidDriveRuntime()
        ? await PoreGoogleAuth.connect({ service, chooseAccount }).catch(refusedOnAndroid)
        : await askGoogleOnPc({ ...opts, service });
      key = null;
      saveLink({ email: accountEmail ?? undefined } as Link);
    },

    /** Out of this device alone. At Google and in the other devices nothing changes. */
    async disconnect(): Promise<void> {
      key = null;
      saveLink(null);
      if (!canReadGoogle()) return;
      try {
        if (isAndroidDriveRuntime()) await PoreGoogleAuth.disconnect({ service });
        else await backendFetch('/__pore_google/disconnect', { method: 'POST', body: JSON.stringify({ service }), timeoutMs: 2500 });
      } catch (err) {
        logDiagnostic('warn', 'sync', `Google (${service}) ao desconectar: ${err instanceof Error ? err.message : String(err)}`);
      }
    },
  };
}
