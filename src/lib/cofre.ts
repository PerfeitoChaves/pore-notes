import { useSyncExternalStore } from 'react';
import type { Original } from './cofreFiles';
import { canUseNativeVaultOrigin } from './persistence';

/**
 * The Cofre: files that stay scrambled on this PC and open only with a password
 * of their own. The app's local server does the scrambling (desktop/cofre.mjs);
 * this is the page's side of it.
 *
 * The key is in this module's memory and nowhere else, so it goes away with the
 * page. An error says what happened and never to which file: errors get written
 * down, and what is in here must not be.
 */

export const COFRE_ROOT = '/__pore_cofre/';

export interface CofreItem {
  id: string;
  name: string;
  /** Where it was, inside the folder it came with: “Viagem/fotos”, or nothing. */
  folder: string;
  type: string;
  size: number;
  modified: number;
  added: number;
  /** Width and height of its small picture, once it has one. */
  thumb?: [number, number];
}

/** `absent`: this is not the PC, or its app is from before the Cofre. */
export type CofrePhase = 'absent' | 'new' | 'locked' | 'open';

/** What the server says when it locks. `closed`: the line to it dropped. */
export type LockReason = 'asked' | 'idle' | 'elsewhere' | 'closed';

/** What is going in, out or away, one file at a time. */
export interface CofreWork {
  way: 'in' | 'out' | 'erase';
  name: string;
  /** Which of how many it is. */
  at: number;
  count: number;
  /** From 0 to 1, of everything there is to do. */
  done: number;
}

/** What is left to say when that ends, until the person closes it. */
export interface CofreNotice {
  text: string;
  /** Files it did not go well with, and why. */
  troubles: { name: string; why: string }[];
  /** What is still outside, unprotected, and can be deleted from here. */
  originals: Original[];
}

export interface CofreState {
  phase: CofrePhase;
  /** How long it stays open with nobody using it. */
  idleMs: number;
  why: LockReason | null;
  /** What was cut in the middle by the lock, to say at the door. */
  cut: string | null;
  /** The folder a Cofre nobody could open was moved to. */
  aside: string | null;
  items: CofreItem[];
  /** Bytes left on the disk. */
  free: number;
  /** Files that someone took out of its folder by hand. */
  lost: string[];
  work: CofreWork | null;
  notice: CofreNotice | null;
}

let state: CofreState = {
  phase: 'absent',
  idleMs: 5 * 60_000,
  why: null,
  cut: null,
  aside: null,
  items: [],
  free: 0,
  lost: [],
  work: null,
  notice: null,
};
let key = '';
/** The request that is open for as long as the Cofre is. */
let line: AbortController | null = null;
/** Whoever went away wants it locked at the end of what is going in or out. */
let lockAfterWork = false;
const listeners = new Set<() => void>();

export const cofre = (): CofreState => state;

export function changeCofre(change: Partial<CofreState>): void {
  state = { ...state, ...change };
  for (const tell of listeners) tell();
}

function subscribe(tell: () => void): () => void {
  listeners.add(tell);
  return () => listeners.delete(tell);
}

/** One part of the state: whoever asks for it is not bothered by the others. */
export function useCofre<T>(pick: (state: CofreState) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

export class CofreError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const whyOf = (error: unknown): string =>
  error instanceof CofreError ? error.message : 'Algo deu errado. Tente de novo.';

export const cofreHeaders = (): Record<string, string> => ({
  'X-Pore-Client': '1',
  ...(key && { 'X-Pore-Cofre': key }),
});

/** Addresses that only answer while it is open, for pictures and players. */
export const cofreFileUrl = (id: string) => `${COFRE_ROOT}file/${id}?k=${key}`;
export const cofreThumbUrl = (id: string) => `${COFRE_ROOT}thumb/${id}?k=${key}`;

export async function askCofre<T>(what: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(COFRE_ROOT + what, {
      method: body === undefined ? 'GET' : 'POST',
      cache: 'no-store',
      headers: { ...cofreHeaders(), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new CofreError('away', 'O pore. do PC não respondeu. Feche e abra o app de novo.');
  }
  const said = (await res.json().catch(() => null)) as (T & { ok: boolean; code?: string; error?: string }) | null;
  if (!res.ok || !said?.ok) {
    throw new CofreError(said?.code ?? 'unknown', said?.error ?? 'O pore. do PC não entendeu o pedido. Atualize o app.');
  }
  return said;
}

/** Whether there is a Cofre here, and whether it was made already. */
export async function findCofre(): Promise<void> {
  if (!canUseNativeVaultOrigin() || state.phase === 'open') return;
  try {
    const { exists, idleMs } = await askCofre<{ exists: boolean; idleMs: number }>('status');
    if (cofre().phase !== 'open') changeCofre({ phase: exists ? 'locked' : 'new', idleMs });
  } catch {
    // Not the PC, or an app from before the Cofre: there is none to offer.
  }
}

/* ── Opening and locking ── */

function notifyHostCofreState(open: boolean): void {
  try {
    const wv = (window as unknown as { chrome?: { webview?: { postMessage?: (msg: string) => void } } }).chrome?.webview;
    wv?.postMessage?.(JSON.stringify({ type: 'cofre-state', open }));
  } catch {
    // Web or non-WebView2 desktop host
  }
}

function shut(why: LockReason): void {
  if (!key) return;
  key = '';
  lockAfterWork = false;
  line?.abort();
  line = null;
  notifyHostCofreState(false);
  // The browser keeps a list of the addresses it asked for, and those of new files carry their names.
  performance.clearResourceTimings();
  changeCofre({ phase: 'locked', why, items: [], free: 0, lost: [], notice: null });
}

/**
 * The line to the server, for as long as it is open. It says “away” when the window of the program was closed or
 * Windows was locked, and last of all why it locked. The line dropping locks it there too.
 */
async function watch(opened: string): Promise<void> {
  const held = new AbortController();
  line = held;
  let said = '';
  try {
    const res = await fetch(`${COFRE_ROOT}watch`, { headers: cofreHeaders(), cache: 'no-store', signal: held.signal });
    const words = res.body!.getReader();
    for (let part = await words.read(); !part.done; part = await words.read()) {
      said += new TextDecoder().decode(part.value);
      if (said.endsWith('away\n')) lockCofreWhenDone();
    }
  } catch {
    // Dropped: nothing more is known.
  }
  const why = said.split('\n').pop();
  if (key === opened) shut(why === 'idle' || why === 'elsewhere' || why === 'asked' ? why : 'closed');
}

async function enter(how: 'create' | 'open', password: string): Promise<void> {
  try {
    const { key: opened, lost } = await askCofre<{ key: string; lost: string[] }>(how, { password });
    key = opened;
    notifyHostCofreState(true);
    void watch(opened);
    const { items, free } = await askCofre<Pick<CofreState, 'items' | 'free'>>('list');
    if (key !== opened) return;
    changeCofre({ phase: 'open', why: null, cut: null, aside: null, items, free, lost });
  } catch (error) {
    // Made, or started over, in another window since this door was drawn.
    if (error instanceof CofreError && (error.code === 'exists' || error.code === 'none')) await findCofre();
    throw error;
  }
}

export const makeCofre = (password: string) => enter('create', password);
export const openCofre = (password: string) => enter('open', password);

export function lockCofre(): void {
  if (state.phase !== 'open') return;
  shut('asked');
  // Dropping the line locks it as well: this only makes it sooner.
  askCofre('lock', {}).catch(() => {});
}

/** The person went away and wants it locked by then, or is back. What is going in or out gets to end first. */
export function lockCofreWhenDone(away = true): void {
  if (away && !state.work) lockCofre();
  else lockAfterWork = away;
}

/** Says that nothing is going in or out any more. */
export function endCofreWork(): void {
  changeCofre({ work: null });
  if (lockAfterWork) lockCofre();
}

let usedAt = 0;

/** Someone is using it: it does not lock by itself meanwhile. Cheap enough for every move of the mouse. */
export function cofreInUse(sign?: Event): void {
  // A film plays on with nobody there: it does not say that whoever went away is back.
  if (sign?.type !== 'timeupdate') lockAfterWork = false;
  if (state.phase !== 'open' || Date.now() - usedAt < state.idleMs / 10) return;
  usedAt = Date.now();
  askCofre('alive', {}).catch(() => {});
}

/** Reads again what is inside: after files went in or out. */
export async function refreshCofre(): Promise<void> {
  const { items, free } = await askCofre<Pick<CofreState, 'items' | 'free'>>('list');
  if (state.phase === 'open') changeCofre({ items, free });
}

/** For a lost password: what it closed stays on the disk, under another name, and a new Cofre can be made. */
export async function startCofreOver(): Promise<void> {
  const { aside } = await askCofre<{ aside: string }>('start-over', {});
  changeCofre({ phase: 'new', why: null, cut: null, aside });
}

export const changeCofrePassword = (password: string, next: string) => askCofre('password', { password, next });
export const showCofreFolder = () => askCofre('open-folder', {});

/* ── One file ── */

function put(item: CofreItem): void {
  changeCofre({ items: state.items.map((one) => (one.id === item.id ? item : one)) });
}

export async function renameInCofre(id: string, name: string): Promise<void> {
  put((await askCofre<{ item: CofreItem }>('rename', { id, name })).item);
}

export async function deleteFromCofre(ids: string[]): Promise<void> {
  await askCofre('delete', { ids });
  await refreshCofre();
}

/** Keeps a small picture of a file, scrambled beside it, so that it is made only once. */
export async function keepCofreThumb(id: string, picture: Uint8Array<ArrayBuffer>, width: number, height: number): Promise<void> {
  const res = await fetch(`${COFRE_ROOT}thumb/${id}?w=${width}&h=${height}`, {
    method: 'POST',
    headers: cofreHeaders(),
    body: picture,
  });
  const said = (await res.json()) as { ok: boolean; item: CofreItem };
  if (said.ok) put(said.item);
}
