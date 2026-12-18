/**
 * A small local log of what went wrong (and the sync milestones around it), so a problem
 * on the phone can be exported and read later instead of guessed at.
 *
 * Privacy: entries hold short technical messages only. Never pass note text, titles,
 * passphrases or tokens; `redact` also strips e-mails and long token-like strings in case
 * an error message carries one.
 */
import { Capacitor } from '@capacitor/core';

export type DiagLevel = 'info' | 'warn' | 'error';
export type DiagSource = 'sync' | 'auth' | 'save' | 'app';

export interface DiagEntry {
  /** Epoch ms. */
  t: number;
  level: DiagLevel;
  source: DiagSource;
  message: string;
}

const KEY = 'pore.diagnostics.v1';
const MAX_ENTRIES = 200;
const MAX_MESSAGE = 400;
export const DIAGNOSTICS_EVENT = 'pore:diagnostics';

/** Removes what must not leave the device: e-mail addresses and token-like strings. */
export function redact(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[e-mail]')
    .replace(/\b(ya29\.|Bearer\s+)[\w.-]+/gi, '[token]')
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, '[id]');
}

export function readDiagnostics(): DiagEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (e): e is DiagEntry =>
        Boolean(e) &&
        typeof e.t === 'number' &&
        typeof e.message === 'string' &&
        (e.level === 'info' || e.level === 'warn' || e.level === 'error'),
    );
  } catch {
    return [];
  }
}

export function logDiagnostic(level: DiagLevel, source: DiagSource, message: string): void {
  const clean = redact(String(message)).replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE);
  if (!clean) return;
  try {
    const entries = readDiagnostics();
    const last = entries[entries.length - 1];
    // The same failure every 10s poll would push everything else out: count it instead.
    if (last && last.level === level && last.source === source && last.message.replace(/ \(×\d+\)$/, '') === clean) {
      const count = Number(/ \(×(\d+)\)$/.exec(last.message)?.[1] ?? 1) + 1;
      last.message = `${clean} (×${count})`;
      last.t = Date.now();
    } else {
      entries.push({ t: Date.now(), level, source, message: clean });
    }
    localStorage.setItem(KEY, JSON.stringify(entries.slice(-MAX_ENTRIES)));
    window.dispatchEvent(new Event(DIAGNOSTICS_EVENT));
  } catch {
    // Storage full or blocked: diagnostics must never break the app.
  }
}

export function clearDiagnostics(): void {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(DIAGNOSTICS_EVENT));
  } catch {
    /* ignore */
  }
}

export function getBuildInfo(): { version: string; commit: string } {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  return {
    version: env.VITE_PORE_BUILD ? `1.0.${env.VITE_PORE_BUILD}` : 'local',
    commit: env.VITE_PORE_COMMIT?.slice(0, 7) || '',
  };
}

/** Everything a bug report needs, as pretty JSON. `extra` holds caller-provided context. */
export function buildDiagnosticsReport(extra: Record<string, unknown> = {}): string {
  const report = {
    generatedAt: new Date().toISOString(),
    build: getBuildInfo(),
    platform: Capacitor.isNativePlatform() ? Capacitor.getPlatform() : 'web',
    userAgent: navigator.userAgent,
    language: navigator.language,
    online: navigator.onLine,
    screen: `${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`,
    ...extra,
    entries: readDiagnostics().map((e) => ({ ...e, at: new Date(e.t).toISOString() })),
  };
  return JSON.stringify(report, null, 2);
}

let installed = false;

/** Records uncaught errors and rejected promises. Safe to call more than once. */
export function installGlobalDiagnostics(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('error', (e) => {
    const where = e.filename ? ` @ ${e.filename.split('/').pop()}:${e.lineno}` : '';
    logDiagnostic('error', 'app', `${e.message || 'Erro inesperado'}${where}`);
  });
  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason instanceof Error ? e.reason.message : String(e.reason ?? '');
    logDiagnostic('error', 'app', `Promessa rejeitada: ${reason || 'sem motivo'}`);
  });
}
