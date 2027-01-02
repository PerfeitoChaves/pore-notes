/**
 * Text-only synchronization with Supabase (Postgres + Auth + Realtime).
 *
 * Scope:
 *  - Syncs pages/notes (text, Markdown, structured JSON pages like Finances/Calendar/Routine/Kanban,
 *    and encrypted lock envelopes), workspace folders/categories, and study/reading progress.
 *  - NEVER uploads binary media (images, PDFs, EPUBs, audio, video) — those remain in local
 *    IndexedDB and Google Drive (`mediaOnly` mode when Supabase is active).
 *  - Zero external SDK dependencies: native Fetch (GoTrue + PostgREST) and Phoenix v1 WebSocket
 *    for Supabase Realtime, with automatic token refresh and strict client-side key validation.
 */
import type { Note, WorkspaceStructure } from '../types/note.ts';
import { createSeedNotes, createSeedWorkspace } from '../data/seedNotes.ts';
import { hashText, pool } from './driveShared.ts';
import type { SavedMark, SyncAdapter, SyncResult } from './driveSync.ts';
import {
  isStudySyncDataEmpty,
  mergeStudySyncData,
  normalizeStudySyncData,
  readStudySyncData,
  writeStudySyncData,
  type StudySyncData,
} from './studySystem.ts';

/* ───────────────────────────── Types & Constants ───────────────────────────── */

export class SupabaseAuthError extends Error {}
export class SupabaseConfigError extends Error {}

/**
 * Someone else signed in on a device that has the notes of another account. Nothing was joined:
 * only the person knows if both are theirs. `adoptSession` goes on, with the session kept here.
 */
export class OtherAccountError extends Error {
  readonly session: SupabaseSession;
  /** The account the notes of this device belong to, when its address is known. */
  readonly owner?: string;
  /** What Google gave for the Drive, when it came through the browser. */
  driveToken?: string;
  constructor(session: SupabaseSession, owner?: string) {
    super(`As notas deste aparelho são de ${owner ?? 'outra conta'}.`);
    this.session = session;
    this.owner = owner;
  }
}

export interface SupabaseConfig {
  url: string;
  anonKey: string;
}

export interface SupabaseSession {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  userId: string;
  email: string;
}

/** A page, or the folders, that the cloud does not have as it is here. */
export interface RefusedPage {
  h: string;
  title: string;
  why: string;
  at: number;
}

export interface SupabaseSyncState {
  enabled: boolean;
  lastSyncAt?: number;
  lastError?: string;
  accountEmail?: string;
  /**
   * noteId -> last agreed hash and updatedAt timestamp. `r` is the one the cloud has, when it is not
   * the same: a page with something this version does not know has another hash here.
   */
  notes: Record<string, { h: string; r?: string; u?: number }>;
  structure?: { h: string; u?: number };
  study?: { h: string };
  /** What does not go up, and why. `h` is the text that was refused, `at` when it was last tried. */
  refused?: Record<string, RefusedPage>;
  /** Pages a backup brought back: that they were deleted in the cloud does not count. */
  restored?: string[];
  /** How far the storage of this device has to be for `notes` and `structure` to be true. */
  saved?: SavedMark;
}

export interface SupabaseNoteRow {
  user_id: string;
  id: string;
  title: string;
  content: string;
  page_type: string;
  meta: Record<string, unknown>;
  content_hash: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
}

export interface SupabaseStateRow {
  user_id: string;
  key: 'workspace' | 'study' | 'prefs';
  payload: unknown;
  content_hash: string;
  updated_at: number;
}

export interface SupabaseSignUpResult {
  signedIn: boolean;
  email: string;
  needsEmailConfirmation: boolean;
}

const CONFIG_KEY = 'pore.supabase.config.v1';
const SESSION_KEY = 'pore.supabase.session.v1';
const STATE_KEY = 'pore.supabase.state.v1';
/** Whose notes are on this device. It outlives the sign-out, as the notes do. */
const OWNER_KEY = 'pore.supabase.owner.v1';
/** The proof that whoever comes back from Google's page is who left from here. */
const VERIFIER_KEY = 'pore.supabase.verifier.v1';
const FETCH_TIMEOUT_MS = 18_000;
const TOKEN_REFRESH_MARGIN_MS = 90_000;
/** How long a page the server refused waits before it is tried again as it is. */
const REFUSED_WAIT_MS = 5 * 60_000;
const NO_ROOM = 'Sua conta chegou ao limite de espaço para textos.';
/** Mirrors the 2 MB CHECK constraint in `supabase/schema.sql`. */
export const MAX_TEXT_CONTENT_BYTES = 2 * 1024 * 1024;
const enc = new TextEncoder();

/* ───────────────────────────── Safe Storage Helpers ───────────────────────────── */

function storageGet(key: string): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
  } catch {
    // Ignore quota/private mode errors
  }
}

function storageRemove(key: string): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

/* ───────────────────────────── Validation ───────────────────────────── */

export function normalizeSupabaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function isValidSupabaseUrl(raw: string): boolean {
  const normalized = normalizeSupabaseUrl(raw);
  if (!normalized) return false;
  try {
    const u = new URL(normalized);
    if (u.protocol === 'https:') {
      return Boolean(u.hostname && u.hostname.includes('.'));
    }
    if (u.protocol === 'http:') {
      return u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    }
    return false;
  } catch {
    return false;
  }
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const pad = b64.length % 4 === 0 ? '' : '='.repeat(4 - (b64.length % 4));
    const json = atob(b64 + pad);
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Validates that the key is a client-safe Supabase key (`anon` JWT or `sb_publishable_*`),
 * and explicitly refuses server-only secret / `service_role` keys.
 */
export function validateSupabaseAnonKey(raw: string): { ok: true } | { ok: false; error: string } {
  const key = raw.trim();
  if (!key || key.length < 20) {
    return { ok: false, error: 'Informe a chave pública (anon / publishable) do Supabase.' };
  }
  if (/^sb_secret_/i.test(key)) {
    return {
      ok: false,
      error: 'Chave secreta (sb_secret_) recusada. Use apenas a chave pública (anon / publishable).',
    };
  }
  const payload = decodeJwtPayload(key);
  if (payload && payload.role === 'service_role') {
    return {
      ok: false,
      error: 'Chave service_role recusada por segurança. Use apenas a chave pública (anon).',
    };
  }
  return { ok: true };
}

/* ───────────────────────────── Config, Session & State ───────────────────────────── */

function envFallbackConfig(): SupabaseConfig | null {
  try {
    const env = (import.meta as { env?: Record<string, string | undefined> }).env;
    const url = normalizeSupabaseUrl(env?.VITE_SUPABASE_URL ?? '');
    const anonKey = (env?.VITE_SUPABASE_PUBLISHABLE_KEY || env?.VITE_SUPABASE_ANON_KEY || '').trim();
    if (isValidSupabaseUrl(url) && validateSupabaseAnonKey(anonKey).ok) {
      return { url, anonKey };
    }
  } catch {
    // Running outside Vite
  }
  return null;
}

export function loadSupabaseConfig(): SupabaseConfig | null {
  try {
    const raw = JSON.parse(storageGet(CONFIG_KEY) ?? 'null') as Partial<SupabaseConfig> | null;
    if (raw && typeof raw.url === 'string' && typeof raw.anonKey === 'string') {
      const url = normalizeSupabaseUrl(raw.url);
      const anonKey = raw.anonKey.trim();
      if (isValidSupabaseUrl(url) && validateSupabaseAnonKey(anonKey).ok) {
        return { url, anonKey };
      }
    }
  } catch {
    // Ignore corrupt JSON
  }
  return envFallbackConfig();
}

export function saveSupabaseConfig(config: SupabaseConfig | null): void {
  if (!config) {
    storageRemove(CONFIG_KEY);
    return;
  }
  const url = normalizeSupabaseUrl(config.url);
  const anonKey = config.anonKey.trim();
  if (!isValidSupabaseUrl(url)) {
    throw new SupabaseConfigError('URL do Supabase inválida. Use https://<projeto>.supabase.co');
  }
  const check = validateSupabaseAnonKey(anonKey);
  if (!check.ok) {
    throw new SupabaseConfigError(check.error);
  }
  storageSet(CONFIG_KEY, JSON.stringify({ url, anonKey }));
}

export function loadSupabaseSession(): SupabaseSession | null {
  try {
    const raw = JSON.parse(storageGet(SESSION_KEY) ?? 'null') as Partial<SupabaseSession> | null;
    if (
      raw &&
      typeof raw.accessToken === 'string' &&
      raw.accessToken &&
      typeof raw.refreshToken === 'string' &&
      raw.refreshToken &&
      typeof raw.userId === 'string' &&
      raw.userId
    ) {
      return {
        accessToken: raw.accessToken,
        refreshToken: raw.refreshToken,
        expiresAt: typeof raw.expiresAt === 'number' ? raw.expiresAt : 0,
        userId: raw.userId,
        email: typeof raw.email === 'string' ? raw.email : '',
      };
    }
  } catch {
    // Ignore corrupt JSON
  }
  return null;
}

export function saveSupabaseSession(session: SupabaseSession | null): void {
  if (!session) {
    storageRemove(SESSION_KEY);
    return;
  }
  storageSet(SESSION_KEY, JSON.stringify(session));
}

export function loadSupabaseState(): SupabaseSyncState {
  try {
    const raw = JSON.parse(storageGet(STATE_KEY) ?? 'null') as Partial<SupabaseSyncState> | null;
    if (raw && typeof raw === 'object') {
      return {
        enabled: Boolean(raw.enabled),
        lastSyncAt: typeof raw.lastSyncAt === 'number' ? raw.lastSyncAt : undefined,
        lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
        accountEmail: typeof raw.accountEmail === 'string' && raw.accountEmail ? raw.accountEmail : undefined,
        notes: raw.notes && typeof raw.notes === 'object' ? raw.notes : {},
        structure:
          raw.structure && typeof raw.structure.h === 'string' ? raw.structure : undefined,
        study: raw.study && typeof raw.study.h === 'string' ? raw.study : undefined,
        refused: raw.refused && typeof raw.refused === 'object' ? raw.refused : undefined,
        restored: Array.isArray(raw.restored) ? raw.restored : undefined,
        saved: raw.saved && typeof raw.saved.notes === 'number' ? raw.saved : undefined,
      };
    }
  } catch {
    // Fall through
  }
  return { enabled: false, notes: {} };
}

export function saveSupabaseState(state: SupabaseSyncState): void {
  storageSet(STATE_KEY, JSON.stringify(state));
}

/**
 * Forgets what was last agreed with the cloud, as on a device that just connected. Without this, a
 * device that lost its pages and kept this record would erase every one of them from the cloud.
 */
export function forgetSupabaseBaseline(): void {
  saveSupabaseState({ ...loadSupabaseState(), notes: {}, structure: undefined, study: undefined, saved: undefined });
}

/**
 * Forgets it too when the storage has an older version of the pages than the one that was agreed on:
 * the app closed before saving, or the save failed. What is missing here would pass for something
 * deleted, and what is old here for something new, and the cloud has the only good copy.
 */
export function forgetBaselineIfBehind(loaded: SavedMark): void {
  const { saved } = loadSupabaseState();
  if (saved && (loaded.notes < saved.notes || loaded.workspace < saved.workspace)) forgetSupabaseBaseline();
}

/** A backup brought these back: they go up again, even the ones that were deleted in the cloud. */
export function markRestoredNotes(ids: string[]): void {
  const state = loadSupabaseState();
  const fresh = ids.filter((id) => !Object.prototype.hasOwnProperty.call(state.notes, id));
  if (fresh.length) saveSupabaseState({ ...state, restored: [...new Set([...(state.restored ?? []), ...fresh])] });
}

/* ───────────────────────────── Canonical Hashing ───────────────────────────── */

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined && v !== null && v !== false && v !== '')
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function computeNoteSyncHash(raw: Note, normalize: SyncAdapter['normalize']): string {
  const n = normalize(raw) ?? raw;
  return hashText(canonical(n.lock ? { ...n, lock: { hideTitle: n.lock.hideTitle } } : n));
}

export function computeStructureSyncHash(s: WorkspaceStructure): string {
  const strip = (x: { collapsed?: boolean }) => ({ ...x, collapsed: undefined });
  return hashText(canonical({ f: s.folders.map(strip), c: s.categories.map(strip) }));
}

function computeStudySyncHash(d: StudySyncData): string {
  return hashText(canonical(d));
}

/** The folders of a new install that nobody used, which the other devices may have deleted long ago. */
function withoutUnusedSeeds(s: WorkspaceStructure, notes: Note[]): WorkspaceStructure {
  const used = new Set(notes.filter((n) => !isUntouchedSeed(n)).flatMap((n) => [n.folderId, n.categoryId]));
  const seed = createSeedWorkspace().structure;
  const categories = s.categories.filter(
    (c) => used.has(c.id) || !seed.categories.some((x) => x.id === c.id && x.name === c.name && x.folderId === c.folderId),
  );
  const folders = s.folders.filter(
    (f) =>
      used.has(f.id) ||
      categories.some((c) => c.folderId === f.id) ||
      s.folders.some((x) => x.parentId === f.id) ||
      !seed.folders.some((x) => x.id === f.id && x.name === f.name),
  );
  return { folders, categories };
}

function isUntouchedSeed(n: Note): boolean {
  const seed = createSeedNotes().find((s) => s.id === n.id);
  return Boolean(seed && n.updatedAt - n.createdAt === seed.updatedAt - seed.createdAt);
}

/* ───────────────────────────── Row Serialization (Text Only) ───────────────────────────── */

class PageTooBig extends Error {}

/** Without the two things JSON takes and Postgres does not: a null character and half of an emoji. */
function storable<T>(value: T): T {
  if (typeof value === 'string') {
    return value
      .split('\0')
      .join('')
      .replace(/[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDFFF]/g, (c) => (c.length === 2 ? c : '\uFFFD')) as T;
  }
  if (Array.isArray(value)) return value.map(storable) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [storable(k), storable(v)])) as T;
  }
  return value;
}

export function noteToSupabaseRow(
  note: Note,
  userId: string,
  contentHash: string,
): SupabaseNoteRow {
  const contentBytes = enc.encode(note.content ?? '').byteLength;
  if (contentBytes > MAX_TEXT_CONTENT_BYTES) {
    throw new PageTooBig(
      `A página "${note.title || 'Sem título'}" excede 2 MB de texto e não pôde subir para o Supabase.`,
    );
  }

  const {
    id,
    title,
    content,
    pageType,
    createdAt,
    updatedAt,
    ...rest
  } = note;

  return {
    user_id: userId,
    id,
    title: storable(title ?? ''),
    content: storable(content ?? ''),
    page_type: pageType ?? 'note',
    meta: storable(rest as Record<string, unknown>),
    content_hash: contentHash,
    created_at: createdAt,
    updated_at: updatedAt,
    deleted_at: null,
  };
}

export function supabaseRowToNote(
  row: SupabaseNoteRow,
  normalize: SyncAdapter['normalize'],
): Note | null {
  if (!row || typeof row.id !== 'string' || !row.id) return null;
  const meta =
    row.meta && typeof row.meta === 'object' && !Array.isArray(row.meta) ? row.meta : {};
  const reconstructed: Record<string, unknown> = {
    ...meta,
    id: row.id,
    title: typeof row.title === 'string' ? row.title : '',
    content: typeof row.content === 'string' ? row.content : '',
    pageType: typeof row.page_type === 'string' ? row.page_type : 'note',
    createdAt: Number(row.created_at) || Date.now(),
    updatedAt: Number(row.updated_at) || Date.now(),
  };
  const note = normalize(reconstructed);
  if (!note || note.id !== row.id) return null;
  if (reconstructed.lock && !note.lock) return null;
  return note;
}

/* ───────────────────────────── HTTP & Error Translation ───────────────────────────── */

function translateSupabaseError(status: number, body: Record<string, unknown> | null): string {
  const msg = String(
    body?.error_description ?? body?.msg ?? body?.message ?? body?.error ?? '',
  ).trim();
  const code = String(body?.code ?? '').trim();

  if (code === '42P01' || /relation .* does not exist/i.test(msg)) {
    return 'Tabelas ainda não criadas no Supabase. Copie e execute o SQL no SQL Editor do projeto.';
  }
  const reason = String(body?.error_code ?? '');
  if (reason === 'signup_disabled' || /signups? not allowed/i.test(msg)) {
    return 'O pore. não está aceitando contas novas agora.';
  }
  if (reason === 'provider_disabled' || /provider .*not enabled/i.test(msg)) {
    return 'O login com o Google ainda não foi ligado no servidor do pore.';
  }
  if (/audience/i.test(msg)) {
    return 'Este app entra no Google com um registro que o servidor do pore. não conhece.';
  }
  if (body?.code === 'PGRST202') {
    return 'Este servidor ainda não sabe apagar contas: falta rodar nele o SQL novo do pore.';
  }
  if (/pore_quota_exceeded/.test(msg)) {
    return 'Sua conta chegou ao limite de espaço para textos. Esvazie a lixeira ou apague páginas grandes.';
  }
  if (/invalid login credentials/i.test(msg)) {
    return 'E-mail ou senha incorretos.';
  }
  if (/email not confirmed/i.test(msg)) {
    return 'Confirme seu e-mail pelo link enviado pelo Supabase antes de entrar.';
  }
  if (/user already registered/i.test(msg)) {
    return 'Este e-mail já está cadastrado. Clique em "Entrar".';
  }
  if (/password should be at least/i.test(msg)) {
    return 'A senha precisa ter pelo menos 6 caracteres.';
  }
  if (/row-level security/i.test(msg) || status === 403) {
    return 'Permissão negada (verifique as políticas RLS do SQL no Supabase).';
  }
  if (status === 401) {
    return 'Sessão do Supabase expirada. Entre novamente para continuar.';
  }
  if (status === 429) {
    return 'Muitas requisições ao Supabase. Aguarde alguns segundos.';
  }
  return msg || `Erro HTTP ${status} ao comunicar com o Supabase.`;
}

async function parseJsonSafe(res: Response): Promise<unknown> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function sbFetch(
  config: SupabaseConfig,
  path: string,
  init: RequestInit & { accessToken?: string } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; data: unknown; total?: number }> {
  const { accessToken, headers, ...rest } = init;
  const reqHeaders: Record<string, string> = {
    apikey: config.anonKey,
    ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
    ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
    ...(headers ? (headers as Record<string, string>) : {}),
  };

  let res: Response;
  try {
    res = await fetchImpl(`${config.url}${path}`, {
      ...rest,
      headers: reqHeaders,
      signal: rest.signal ?? AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'TimeoutError') {
      throw new Error('Tempo esgotado ao conectar ao Supabase.');
    }
    throw new Error('Não foi possível alcançar o Supabase. Verifique a URL e a conexão.');
  }

  const data = await parseJsonSafe(res);
  // "0-999/2300": how many there are in all, when it was asked with `count=exact`.
  const total = Number(res.headers.get('Content-Range')?.split('/')[1] || NaN);
  return { ok: res.ok, status: res.status, data, total: Number.isFinite(total) ? total : undefined };
}

const bodyOf = (res: { data: unknown }) => (res.data as Record<string, unknown>) ?? null;

/** What went wrong with a request, to be thrown. */
function failure(res: { status: number; data: unknown }): Error {
  const message = translateSupabaseError(res.status, bodyOf(res));
  return res.status === 401 ? new SupabaseAuthError(message) : new Error(message);
}

/**
 * Whether the server refused what was in the request, and not who asked or the moment. Of the codes of
 * Postgres: 22 is a value it does not take, 23 a rule of the table, 54 a size, and P0001 our own limit.
 */
function isRefusal(res: { status: number; data: unknown }): boolean {
  return res.status === 413 || (res.status < 500 && /^(22|23|54|P0001)/.test(String(bodyOf(res)?.code ?? '')));
}

/** The ids a write really reached. A server that does not say is taken at its word. */
function reached(res: { data: unknown }, asked: string[]): Set<string> {
  return new Set(Array.isArray(res.data) ? res.data.map((r: { id?: string; key?: string }) => r.id ?? r.key ?? '') : asked);
}

/** The rows a request brought. Throws what to tell the person if it was refused. */
function rowsOf<T>(res: { ok: boolean; status: number; data: unknown }): T[] {
  if (res.ok) return Array.isArray(res.data) ? (res.data as T[]) : [];
  if (res.status === 401) throw new SupabaseAuthError(translateSupabaseError(401, null));
  throw new Error(translateSupabaseError(res.status, (res.data as Record<string, unknown>) ?? null));
}

/** What tells one version of a note from another, without its text. */
type NoteIndexRow = Pick<SupabaseNoteRow, 'id' | 'content_hash' | 'updated_at' | 'deleted_at'>;

const PAGE_ROWS = 1000;

/**
 * Every note of the account, without the text. The server cuts an answer at 1000 rows and says
 * nothing about it: whoever took the first page for all would erase from the device the notes that
 * did not come.
 */
async function listRemoteNotes(
  config: SupabaseConfig,
  accessToken: string,
  fetchImpl: typeof fetch,
): Promise<Map<string, NoteIndexRow>> {
  const all = new Map<string, NoteIndexRow>();
  let last = '';
  for (;;) {
    const after = last ? `&id=gt.${encodeURIComponent(last)}` : '';
    const res = await sbFetch(
      config,
      `/rest/v1/pore_notes?select=id,content_hash,updated_at,deleted_at&order=id.asc&limit=${PAGE_ROWS}${after}`,
      { method: 'GET', accessToken, headers: { Prefer: 'count=exact' } },
      fetchImpl,
    );
    const rows = rowsOf<NoteIndexRow>(res);
    const before = all.size;
    for (const row of rows) {
      if (row && typeof row.id === 'string' && row.id) {
        all.set(row.id, row);
        last = row.id;
      }
    }
    // The total counts from `last` on. Without it, only a page with nothing new is the end.
    if (all.size === before || (res.total !== undefined && rows.length >= res.total)) return all;
  }
}

/** These notes, whole. One that was deleted meanwhile does not come. */
async function fetchRemoteNotes(
  config: SupabaseConfig,
  accessToken: string,
  ids: string[],
  fetchImpl: typeof fetch,
): Promise<Map<string, SupabaseNoteRow>> {
  const found = new Map<string, SupabaseNoteRow>();
  const batches: string[][] = [];
  for (let i = 0; i < ids.length; i += 50) batches.push(ids.slice(i, i + 50));
  await pool(batches, 4, async (batch) => {
    const list = batch.map((id) => `"${id.replace(/[\\"]/g, '\\$&')}"`).join(',');
    const res = await sbFetch(
      config,
      `/rest/v1/pore_notes?select=user_id,id,title,content,page_type,meta,content_hash,created_at,updated_at,deleted_at&id=in.(${encodeURIComponent(list)})`,
      { method: 'GET', accessToken },
      fetchImpl,
    );
    for (const row of rowsOf<SupabaseNoteRow>(res)) if (row.deleted_at == null) found.set(row.id, row);
  });
  return found;
}

function parseSessionPayload(
  payload: unknown,
  fallbackEmail: string,
): SupabaseSession | null {
  if (!payload || typeof payload !== 'object') return null;
  const obj = payload as Record<string, unknown>;
  const accessToken = typeof obj.access_token === 'string' ? obj.access_token : '';
  const refreshToken = typeof obj.refresh_token === 'string' ? obj.refresh_token : '';
  const expiresIn = typeof obj.expires_in === 'number' ? obj.expires_in : 3600;
  const user = obj.user && typeof obj.user === 'object' ? (obj.user as Record<string, unknown>) : null;
  const userId = typeof user?.id === 'string' ? user.id : '';
  const email = typeof user?.email === 'string' && user.email ? user.email : fallbackEmail;

  if (!accessToken || !refreshToken || !userId) return null;
  return {
    accessToken,
    refreshToken,
    expiresAt: Date.now() + expiresIn * 1000,
    userId,
    email,
  };
}

/* ───────────────────────────── Auth Operations ───────────────────────────── */

function localOwner(): { id?: string; email?: string } | null {
  try {
    const raw = JSON.parse(storageGet(OWNER_KEY) ?? 'null') as { id?: string; email?: string } | null;
    if (raw && typeof raw.id === 'string') return raw;
  } catch {
    // Ignore corrupt JSON
  }
  // Signed in before the owner was kept.
  const session = loadSupabaseSession();
  if (session) return { id: session.userId, email: session.email };
  const email = loadSupabaseState().accountEmail;
  return email ? { email } : null;
}

/** This account is the one of this device from here on. `join`: with the notes of another in it. */
export function adoptSession(session: SupabaseSession, join = true): void {
  const owner = localOwner();
  const same =
    !owner || (owner.id ? owner.id === session.userId : owner.email?.toLowerCase() === session.email.toLowerCase());
  if (!same && !join) throw new OtherAccountError(session, owner.email);
  const prev = loadSupabaseState();
  saveSupabaseSession(session);
  storageSet(OWNER_KEY, JSON.stringify({ id: session.userId, email: session.email }));
  saveSupabaseState({
    ...(same ? prev : { notes: {} }),
    enabled: true,
    accountEmail: session.email,
    lastError: undefined,
  });
}

/** The account is of nobody on this device any more: whoever comes next is not asked about it. */
export function forgetOwner(): void {
  storageRemove(OWNER_KEY);
}

/** Signs in, and makes the account if there is none, with what `body` proves. */
async function enterWith(
  grant: 'id_token' | 'pkce',
  body: Record<string, unknown>,
  fetchImpl: typeof fetch,
): Promise<{ session: SupabaseSession; data: Record<string, unknown> }> {
  const config = loadSupabaseConfig();
  if (!config) throw new SupabaseConfigError('Supabase não configurado.');
  const res = await sbFetch(
    config,
    `/auth/v1/token?grant_type=${grant}`,
    { method: 'POST', body: JSON.stringify(body) },
    fetchImpl,
  );
  const data = (res.data as Record<string, unknown>) ?? {};
  if (!res.ok) throw new SupabaseAuthError(translateSupabaseError(res.status, data));
  const session = parseSessionPayload(data, '');
  if (!session) throw new SupabaseAuthError('Resposta de login inválida do Supabase.');
  return { session, data };
}

const randomText = () =>
  btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));

/**
 * A number used once. Google writes `hashed` in the proof it gives, and only who has `raw` can use
 * it: a proof that leaks is worth nothing.
 */
export async function createNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = randomText();
  const hashed = Array.from(await sha256(raw), (b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

/** Enters with the proof that Google gave to the app: on the PC and on the phone. */
export async function enterWithGoogleProof(
  idToken: string,
  nonce: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SupabaseSession> {
  const { session } = await enterWith('id_token', { provider: 'google', id_token: idToken, nonce }, fetchImpl);
  adoptSession(session, false);
  return session;
}

/** In a browser: the address to go to, which comes back to `returnTo`. */
export async function googlePageUrl(returnTo: string, scope: string, email?: string): Promise<string> {
  const config = loadSupabaseConfig();
  if (!config) throw new SupabaseConfigError('Supabase não configurado.');
  const verifier = randomText() + randomText();
  storageSet(VERIFIER_KEY, verifier);
  const challenge = btoa(String.fromCharCode(...(await sha256(verifier))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const ask = new URLSearchParams({
    provider: 'google',
    redirect_to: returnTo,
    scopes: scope,
    code_challenge: challenge,
    code_challenge_method: 's256',
    // The one who is in already only goes back for the Drive, whose key lasts an hour in a browser.
    ...(email ? { login_hint: email } : { prompt: 'select_account' }),
  });
  return `${config.url}/auth/v1/authorize?${ask}`;
}

/** Whether this page is the way back from Google's. */
export function isBackFromGoogle(search: string): boolean {
  const q = new URLSearchParams(search);
  return Boolean(storageGet(VERIFIER_KEY)) && (q.has('code') || q.has('error'));
}

/** What the browser brought back from Google's page: the account, and the key to the Drive folder. */
export async function finishGooglePage(
  search: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ session: SupabaseSession; driveToken?: string }> {
  const q = new URLSearchParams(search);
  const verifier = storageGet(VERIFIER_KEY) ?? '';
  storageRemove(VERIFIER_KEY);
  const code = q.get('code');
  if (!code) {
    if (q.get('error') === 'access_denied') throw new SupabaseAuthError('Você saiu da página do Google antes de entrar.');
    throw new SupabaseAuthError(
      translateSupabaseError(400, { error_code: q.get('error_code'), msg: q.get('error_description') }),
    );
  }
  const { session, data } = await enterWith('pkce', { auth_code: code, code_verifier: verifier }, fetchImpl);
  const driveToken = typeof data.provider_token === 'string' ? data.provider_token : undefined;
  try {
    adoptSession(session, false);
  } catch (err) {
    if (err instanceof OtherAccountError) err.driveToken = driveToken;
    throw err;
  }
  return { session, driveToken };
}

/**
 * Whether the server takes whoever comes with Google. It is asked, because it is switched on in its
 * panel, and a button that only ends in a refusal is worse than none.
 */
export async function takesGoogle(fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const config = loadSupabaseConfig();
  if (!config) return false;
  const res = await sbFetch(config, '/auth/v1/settings', { method: 'GET' }, fetchImpl).catch(() => null);
  const external = (res?.data as { external?: { google?: boolean } } | null)?.external;
  return external?.google === true;
}

/** Waits for a sync that is still going, so that it writes nothing after what comes next. */
export async function supabaseSettled(): Promise<void> {
  await activeSyncPromise?.catch(() => {});
}

/** Erases the account and every text of it from the cloud. What is on this device stays. */
export async function deleteSupabaseAccount(fetchImpl: typeof fetch = fetch): Promise<void> {
  const { config, session } = await ensureSupabaseSession(fetchImpl);
  const res = await sbFetch(
    config,
    '/rest/v1/rpc/pore_delete_account',
    { method: 'POST', accessToken: session.accessToken, body: '{}' },
    fetchImpl,
  );
  if (!res.ok) throw new Error(translateSupabaseError(res.status, (res.data as Record<string, unknown>) ?? null));
  saveSupabaseSession(null);
  storageRemove(OWNER_KEY);
  saveSupabaseState({ enabled: false, notes: {} });
}

export async function signInWithSupabase(
  configInput: SupabaseConfig,
  email: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SupabaseSession> {
  saveSupabaseConfig(configInput);
  const config = loadSupabaseConfig()!;
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw new Error('Informe e-mail e senha.');
  }

  const res = await sbFetch(
    config,
    '/auth/v1/token?grant_type=password',
    {
      method: 'POST',
      body: JSON.stringify({ email: cleanEmail, password }),
    },
    fetchImpl,
  );
  if (!res.ok) {
    throw new SupabaseAuthError(
      translateSupabaseError(res.status, (res.data as Record<string, unknown>) ?? null),
    );
  }
  const session = parseSessionPayload(res.data, cleanEmail);
  if (!session) {
    throw new SupabaseAuthError('Resposta de login inválida do Supabase.');
  }
  adoptSession(session, false);
  return session;
}

export async function signUpWithSupabase(
  configInput: SupabaseConfig,
  email: string,
  password: string,
  fetchImpl: typeof fetch = fetch,
): Promise<SupabaseSignUpResult> {
  saveSupabaseConfig(configInput);
  const config = loadSupabaseConfig()!;
  const cleanEmail = email.trim();
  if (!cleanEmail || !password) {
    throw new Error('Informe e-mail e senha.');
  }

  const res = await sbFetch(
    config,
    '/auth/v1/signup',
    {
      method: 'POST',
      body: JSON.stringify({ email: cleanEmail, password }),
    },
    fetchImpl,
  );
  if (!res.ok) {
    throw new SupabaseAuthError(
      translateSupabaseError(res.status, (res.data as Record<string, unknown>) ?? null),
    );
  }

  const session = parseSessionPayload(res.data, cleanEmail);
  if (session) {
    adoptSession(session, false);
    return { signedIn: true, email: session.email, needsEmailConfirmation: false };
  }
  return { signedIn: false, email: cleanEmail, needsEmailConfirmation: true };
}

let activeRefreshPromise: Promise<SupabaseSession> | null = null;

export async function ensureSupabaseSession(
  fetchImpl: typeof fetch = fetch,
): Promise<{ config: SupabaseConfig; session: SupabaseSession }> {
  const config = loadSupabaseConfig();
  if (!config) {
    throw new SupabaseConfigError('Supabase não configurado.');
  }
  const session = loadSupabaseSession();
  if (!session) {
    throw new SupabaseAuthError('Entre na sua conta Supabase para sincronizar.');
  }

  if (session.expiresAt - Date.now() > TOKEN_REFRESH_MARGIN_MS) {
    return { config, session };
  }

  if (!activeRefreshPromise) {
    activeRefreshPromise = (async () => {
      const res = await sbFetch(
        config,
        '/auth/v1/token?grant_type=refresh_token',
        {
          method: 'POST',
          body: JSON.stringify({ refresh_token: session.refreshToken }),
        },
        fetchImpl,
      );
      if (!res.ok) {
        if (res.status === 400 || res.status === 401) {
          saveSupabaseSession(null);
          throw new SupabaseAuthError('Sessão do Supabase expirada. Entre novamente.');
        }
        throw new Error(
          translateSupabaseError(res.status, (res.data as Record<string, unknown>) ?? null),
        );
      }
      const next = parseSessionPayload(res.data, session.email);
      if (!next) {
        saveSupabaseSession(null);
        throw new SupabaseAuthError('Sessão do Supabase inválida. Entre novamente.');
      }
      saveSupabaseSession(next);
      return next;
    })().finally(() => {
      activeRefreshPromise = null;
    });
  }

  const fresh = await activeRefreshPromise;
  return { config, session: fresh };
}

export async function disableSupabaseSync(fetchImpl: typeof fetch = fetch): Promise<void> {
  const config = loadSupabaseConfig();
  const session = loadSupabaseSession();
  if (config && session) {
    await sbFetch(
      config,
      '/auth/v1/logout',
      { method: 'POST', accessToken: session.accessToken },
      fetchImpl,
    ).catch(() => {});
  }
  saveSupabaseSession(null);
  saveSupabaseState({ enabled: false, notes: {}, restored: loadSupabaseState().restored });
}

/* ───────────────────────────── Text-Only 3-Way Sync Engine ───────────────────────────── */

interface QueuedSupabaseSync {
  adapter: SyncAdapter;
  fetchImpl: typeof fetch;
  promise: Promise<SyncResult>;
  resolve: (r: SyncResult) => void;
  reject: (err: unknown) => void;
}

let activeSyncPromise: Promise<SyncResult> | null = null;
let queuedSync: QueuedSupabaseSync | null = null;

function launchSupabaseSyncChain(
  adapter: SyncAdapter,
  fetchImpl: typeof fetch,
): Promise<SyncResult> {
  const promise = (async (): Promise<SyncResult> => {
    let outcome = await runSupabaseSyncPass(adapter, fetchImpl);
    let followUps = 0;
    while (outcome.needsFollowUp && followUps < 2) {
      followUps += 1;
      const next = await runSupabaseSyncPass(adapter, fetchImpl);
      outcome = {
        result: {
          uploaded: outcome.result.uploaded + next.result.uploaded,
          downloaded: outcome.result.downloaded + next.result.downloaded,
          deletedLocal: outcome.result.deletedLocal + next.result.deletedLocal,
          deletedRemote: outcome.result.deletedRemote + next.result.deletedRemote,
          conflicts: outcome.result.conflicts + next.result.conflicts,
        },
        needsFollowUp: next.needsFollowUp,
      };
    }
    return outcome.result;
  })().finally(() => {
    activeSyncPromise = null;
    if (queuedSync) {
      const next = queuedSync;
      queuedSync = null;
      launchSupabaseSyncChain(next.adapter, next.fetchImpl).then(next.resolve, next.reject);
    }
  });

  activeSyncPromise = promise;
  return promise;
}

/**
 * Runs a single two-way text-only sync pass against Supabase. Concurrent calls coalesce
 * into one guaranteed follow-up pass so mid-sync keystrokes are never dropped.
 */
export function syncWithSupabase(
  adapter: SyncAdapter,
  opts?: { fetchImpl?: typeof fetch },
): Promise<SyncResult> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  if (!activeSyncPromise) {
    return launchSupabaseSyncChain(adapter, fetchImpl);
  }
  if (!queuedSync) {
    let resolve!: (r: SyncResult) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<SyncResult>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    queuedSync = { adapter, fetchImpl, promise, resolve, reject };
  } else {
    queuedSync.adapter = adapter;
    queuedSync.fetchImpl = fetchImpl;
  }
  return queuedSync.promise;
}

async function runSupabaseSyncPass(
  adapter: SyncAdapter,
  fetchImpl: typeof fetch,
): Promise<{ result: SyncResult; needsFollowUp: boolean }> {
  const state = loadSupabaseState();
  if (!state.enabled) {
    throw new Error('Sincronização Supabase desligada.');
  }

  const { config, session } = await ensureSupabaseSession(fetchImpl);
  const result: SyncResult = {
    uploaded: 0,
    downloaded: 0,
    deletedLocal: 0,
    deletedRemote: 0,
    conflicts: 0,
  };
  let needsFollowUp = false;
  /** What is true of the notes even if the rest of the pass fails. */
  let sentSoFar: SupabaseSyncState['notes'] | undefined;

  try {
    // 1. What the cloud has, by its hashes: the text only comes for what changed.
    const [remoteMap, stateRes] = await Promise.all([
      listRemoteNotes(config, session.accessToken, fetchImpl),
      sbFetch(
        config,
        '/rest/v1/pore_state?select=key,content_hash,updated_at',
        { method: 'GET', accessToken: session.accessToken },
        fetchImpl,
      ),
    ]);
    const remoteStateRows = rowsOf<Omit<SupabaseStateRow, 'payload' | 'user_id'>>(stateRes);
    const remotePayload = async (key: SupabaseStateRow['key']): Promise<unknown> => {
      const res = await sbFetch(
        config,
        `/rest/v1/pore_state?select=payload&key=eq.${key}`,
        { method: 'GET', accessToken: session.accessToken },
        fetchImpl,
      );
      return rowsOf<{ payload: unknown }>(res)[0]?.payload;
    };

    const snap0 = await adapter.getSnapshot();
    const { notes, structure } = snap0;
    const localMap = new Map(notes.map((n) => [n.id, n]));
    const allIds = new Set<string>([
      ...localMap.keys(),
      ...remoteMap.keys(),
      ...Object.keys(state.notes),
    ]);

    const restored = new Set(state.restored);
    const ownNoteState = (id: string): SupabaseSyncState['notes'][string] | undefined =>
      Object.prototype.hasOwnProperty.call(state.notes, id) ? state.notes[id] : restored.has(id) ? { h: '' } : undefined;
    const refused: NonNullable<SupabaseSyncState['refused']> = {};
    const refuse = (id: string, h: string, title: string, why: string) => {
      refused[id] = { h, title, why, at: Date.now() };
    };
    /** Refused a moment ago, and the same: the answer would be the same. */
    const stillRefused = (id: string, h: string) => {
      const before = state.refused?.[id];
      if (!before || before.h !== h || Date.now() - before.at > REFUSED_WAIT_MS) return false;
      refused[id] = before;
      return true;
    };

    /** `was` is the row that was there when this device looked, and the only one it may write over. */
    const toPush: Array<{ row: SupabaseNoteRow; was?: NoteIndexRow }> = [];
    const queuePush = (note: Note, h: string, was?: NoteIndexRow) => {
      if (stillRefused(note.id, h)) return;
      try {
        toPush.push({ row: noteToSupabaseRow(note, session.userId, h), was });
      } catch (err) {
        if (!(err instanceof PageTooBig)) throw err;
        refuse(note.id, h, note.title, 'Tem mais de 2 MB de texto, e a nuvem não aceita. Divida em mais de uma.');
      }
    };
    const toTombstone: NoteIndexRow[] = [];
    const pendingUpserts: Array<{ note: Note; rh: string }> = [];
    const pendingDeletes: string[] = [];

    const agreedThere = (id: string) => ownNoteState(id)?.r ?? ownNoteState(id)?.h;
    const localHashes = new Map(notes.map((n) => [n.id, computeNoteSyncHash(n, adapter.normalize)]));
    const changedThere = [...remoteMap.values()].filter(
      (row) =>
        row.deleted_at == null &&
        row.content_hash !== localHashes.get(row.id) &&
        row.content_hash !== agreedThere(row.id),
    );
    const texts = await fetchRemoteNotes(config, session.accessToken, changedThere.map((row) => row.id), fetchImpl);
    for (const { id } of changedThere) {
      const row = texts.get(id);
      if (row) {
        remoteMap.set(id, row);
      } else {
        // Deleted between the list and the text: the next pass sees it as it is.
        allIds.delete(id);
        needsFollowUp = true;
      }
    }

    for (const id of allIds) {
      const L = localMap.get(id);
      const R = remoteMap.get(id) as SupabaseNoteRow | undefined;
      const remoteActive = Boolean(R && R.deleted_at == null);
      const S = ownNoteState(id);
      const lh = localHashes.get(id) ?? '';
      const rh = remoteActive && R ? R.content_hash : '';
      const localChanged = !S || lh !== S.h;
      const remoteChanged = !S || rh !== agreedThere(id);

      if (L && remoteActive && R) {
        if (lh === rh) {
          state.notes[id] = { h: lh, u: L.updatedAt };
        } else if (!localChanged && !remoteChanged) {
          // The same page, with something in the cloud that this version does not know.
        } else if (localChanged && !remoteChanged) {
          queuePush(L, lh, R);
        } else if (!localChanged && remoteChanged) {
          const parsed = supabaseRowToNote(R, adapter.normalize);
          if (parsed) pendingUpserts.push({ note: parsed, rh });
        } else {
          // Both changed since last sync: newest wins, losing copy preserved in version history.
          const remoteNote = supabaseRowToNote(R, adapter.normalize);
          if (!remoteNote) {
            refuse(id, lh, L.title, 'Na nuvem está salva por uma versão mais nova do pore. Atualize o app neste aparelho.');
            continue;
          }
          const seed = !S && isUntouchedSeed(L);
          if (!seed) result.conflicts += 1;
          if (seed || remoteNote.updatedAt > L.updatedAt) {
            await adapter.keepConflictCopy(L, { side: 'local', isSeed: seed });
            pendingUpserts.push({ note: remoteNote, rh });
          } else {
            await adapter.keepConflictCopy(remoteNote, { side: 'remote', isSeed: seed });
            queuePush(L, lh, R);
          }
        }
      } else if (L && !remoteActive) {
        if (R && S && !localChanged) {
          // Deleted remotely while untouched locally -> remove local copy. A deletion always leaves
          // its mark there: with no row at all, it was the cloud that was emptied, and the note goes up again.
          pendingDeletes.push(id);
        } else if (R && !S && (Number(R.deleted_at) > L.updatedAt || isUntouchedSeed(L))) {
          // Deleted after it was last written here. A sample page is as new as the install, and says nothing.
          pendingDeletes.push(id);
        } else {
          queuePush(L, lh, R);
        }
      } else if (!L && remoteActive && R) {
        if (S && !remoteChanged) {
          // Deleted locally -> write tombstone remotely so other devices delete too.
          toTombstone.push(R);
        } else {
          const parsed = supabaseRowToNote(R, adapter.normalize);
          if (parsed) pendingUpserts.push({ note: parsed, rh });
        }
      } else {
        delete state.notes[id];
      }
    }

    // 2. Push. Each write says which row it is over: one that changed after the list was read is not
    // touched, and the next pass compares the two.
    sentSoFar = state.notes;
    const sent = (row: SupabaseNoteRow) => {
      state.notes[row.id] = { h: row.content_hash, u: row.updated_at };
      result.uploaded += 1;
    };
    const why = (res: { status: number; data: unknown }) =>
      /pore_quota_exceeded/.test(String(bodyOf(res)?.message ?? ''))
        ? NO_ROOM
        : `A nuvem recusou: ${translateSupabaseError(res.status, bodyOf(res))}`;
    /** New pages refused in a row for want of room. After three, the others would hear the same. */
    let noRoom = 0;
    const pushNew = async (rows: SupabaseNoteRow[]): Promise<void> => {
      if (noRoom >= 3) {
        for (const row of rows) refuse(row.id, row.content_hash, row.title, NO_ROOM);
        return;
      }
      const res = await sbFetch(
        config,
        '/rest/v1/pore_notes?on_conflict=user_id,id&select=id',
        {
          method: 'POST',
          accessToken: session.accessToken,
          headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
          body: JSON.stringify(rows),
        },
        fetchImpl,
      );
      if (res.ok) {
        noRoom = 0;
        const done = reached(res, rows.map((r) => r.id));
        for (const row of rows) {
          if (done.has(row.id)) sent(row);
          else needsFollowUp = true;
        }
        return;
      }
      if (!isRefusal(res)) throw failure(res);
      // One bad page and the server takes none of them: the good ones go by themselves.
      if (rows.length > 1) for (const row of rows) await pushNew([row]);
      else {
        if (why(res) === NO_ROOM) noRoom += 1;
        refuse(rows[0].id, rows[0].content_hash, rows[0].title, why(res));
      }
    };
    const isFresh = (x: (typeof toPush)[number]) => !x.was;
    let batch: SupabaseNoteRow[] = [];
    let size = 0;
    for (const { row } of toPush.filter(isFresh)) {
      if (batch.length && (batch.length === 50 || size + row.content.length > MAX_TEXT_CONTENT_BYTES)) {
        await pushNew(batch);
        batch = [];
        size = 0;
      }
      batch.push(row);
      size += row.content.length;
    }
    if (batch.length) await pushNew(batch);

    /** The row as this device saw it, and no other. */
    const sameRow = (was: NoteIndexRow) =>
      `/rest/v1/pore_notes?id=eq.${encodeURIComponent(was.id)}&user_id=eq.${encodeURIComponent(session.userId)}` +
      (was.deleted_at == null
        ? `&content_hash=eq.${encodeURIComponent(was.content_hash)}&deleted_at=is.null`
        : `&deleted_at=eq.${was.deleted_at}`) +
      '&select=id';
    const patchRow = (was: NoteIndexRow, body: Partial<SupabaseNoteRow>) =>
      sbFetch(
        config,
        sameRow(was),
        {
          method: 'PATCH',
          accessToken: session.accessToken,
          headers: { Prefer: 'return=representation' },
          body: JSON.stringify(body),
        },
        fetchImpl,
      );
    await pool(toPush.filter((x) => !isFresh(x)), 6, async ({ row, was }) => {
      const { user_id: _user, id, ...body } = row;
      const res = await patchRow(was!, body);
      if (res.ok) {
        if (reached(res, [id]).has(id)) sent(row);
        else needsFollowUp = true;
      } else if (isRefusal(res)) refuse(id, row.content_hash, row.title, why(res));
      else throw failure(res);
    });

    // 3. Push soft-delete tombstones for locally deleted notes
    const now = Date.now();
    await pool(toTombstone, 4, async (was) => {
      const res = await patchRow(was, { deleted_at: now, content: '', title: '', meta: {}, content_hash: '' });
      if (!res.ok) throw failure(res);
      if (!reached(res, [was.id]).has(was.id)) {
        // Someone wrote in it meanwhile: the next pass brings it back.
        needsFollowUp = true;
        return;
      }
      delete state.notes[was.id];
      result.deletedRemote += 1;
    });
    sentSoFar = { ...state.notes };

    // 4. Reconcile workspace structure (folders & categories)
    const remoteWsRow = remoteStateRows.find((r) => r.key === 'workspace');
    const lsh = computeStructureSyncHash(adapter.normalizeStructure(structure) ?? structure);
    const rsh = remoteWsRow?.content_hash ?? '';
    const agreedStructure = state.structure;
    let pendingStructure: { value: WorkspaceStructure; h: string; u: number } | undefined;

    /** Whether it went: another device may have written it meanwhile, or the server refused it. */
    const pushStateRow = async (
      key: 'workspace' | 'study',
      payload: unknown,
      contentHash: string,
      updatedAt: number,
    ): Promise<boolean> => {
      if (stillRefused(`#${key}`, contentHash)) return false;
      const was = remoteStateRows.find((r) => r.key === key);
      const body = { payload: storable(payload), content_hash: contentHash, updated_at: updatedAt };
      const mine = `user_id=eq.${encodeURIComponent(session.userId)}&key=eq.${key}`;
      const res = await sbFetch(
        config,
        was
          ? `/rest/v1/pore_state?${mine}&content_hash=eq.${encodeURIComponent(was.content_hash)}&select=key`
          : '/rest/v1/pore_state?on_conflict=user_id,key&select=key',
        {
          method: was ? 'PATCH' : 'POST',
          accessToken: session.accessToken,
          headers: { Prefer: `${was ? '' : 'resolution=ignore-duplicates,'}return=representation` },
          body: JSON.stringify(was ? body : { user_id: session.userId, key, ...body }),
        },
        fetchImpl,
      );
      if (res.ok) {
        const went = reached(res, [key]).has(key);
        if (!went) needsFollowUp = true;
        return went;
      }
      if (!isRefusal(res)) throw failure(res);
      refuse(`#${key}`, contentHash, key === 'study' ? 'Progresso de estudo' : 'Pastas e categorias', why(res));
      return false;
    };

    if (!remoteWsRow) {
      const u = Date.now();
      if (await pushStateRow('workspace', structure, lsh, u)) state.structure = { h: lsh, u };
    } else if (lsh !== rsh) {
      const localChanged = !state.structure || lsh !== state.structure.h;
      const remoteChanged = !state.structure || rsh !== state.structure.h;
      if (localChanged && !remoteChanged) {
        const u = Date.now();
        if (await pushStateRow('workspace', structure, lsh, u)) state.structure = { h: lsh, u };
      } else {
        const remoteStructure = adapter.normalizeStructure(await remotePayload('workspace'));
        if (remoteStructure) {
          if (localChanged) {
            const merge = <T extends { id: string }>(a: T[], b: T[]) => {
              const seen = new Set(a.map((x) => x.id));
              return [...a, ...b.filter((x) => !seen.has(x.id))];
            };
            const own = withoutUnusedSeeds(structure, notes);
            const merged: WorkspaceStructure = state.structure
              ? {
                  folders: merge(structure.folders, remoteStructure.folders),
                  categories: merge(structure.categories, remoteStructure.categories),
                }
              : {
                  folders: merge(remoteStructure.folders, own.folders),
                  categories: merge(remoteStructure.categories, own.categories),
                };
            const mh = computeStructureSyncHash(adapter.normalizeStructure(merged) ?? merged);
            const u = Date.now();
            if (mh === rsh || (await pushStateRow('workspace', merged, mh, u))) {
              pendingStructure = { value: merged, h: mh, u };
            }
          } else {
            pendingStructure = {
              value: remoteStructure,
              h: rsh,
              u: Number(remoteWsRow.updated_at) || Date.now(),
            };
          }
        }
      }
    } else {
      state.structure = { h: lsh, u: Number(remoteWsRow.updated_at) || Date.now() };
    }

    // 5. Reconcile study progress (SRS cards & reading pages) via commutative merge
    const remoteStudyRow = remoteStateRows.find((r) => r.key === 'study');
    const localStudy = readStudySyncData();
    const lsth = computeStudySyncHash(localStudy);
    const rsth = remoteStudyRow?.content_hash ?? '';
    if (!remoteStudyRow) {
      state.study = undefined;
      if (!isStudySyncDataEmpty(localStudy)) {
        if (await pushStateRow('study', localStudy, lsth, Date.now())) state.study = { h: lsth };
      }
    } else if (lsth !== rsth) {
      const localChanged = !state.study || lsth !== state.study.h;
      const remoteChanged = !state.study || rsth !== state.study.h;
      if (localChanged && !remoteChanged) {
        if (await pushStateRow('study', localStudy, lsth, Date.now())) state.study = { h: lsth };
      } else {
        const remoteStudy = normalizeStudySyncData(await remotePayload('study'));
        if (remoteStudy) {
          const current = readStudySyncData();
          const merged = mergeStudySyncData(current, remoteStudy);
          const mh = computeStudySyncHash(merged);
          if (mh !== computeStudySyncHash(current)) {
            writeStudySyncData(merged, 'sync');
          }
          if (mh === rsth || (await pushStateRow('study', merged, mh, Date.now()))) state.study = { h: mh };
        }
      }
    } else {
      state.study = { h: lsth };
    }

    // 6. Mid-flight local edit guard before applying remote updates locally
    const finalUpserts: Note[] = [];
    const finalDeletes: string[] = [];
    let finalStructure: WorkspaceStructure | undefined;

    if (pendingUpserts.length || pendingDeletes.length || pendingStructure) {
      const snapNow = await adapter.getSnapshot();
      const latestLocal = new Map(snapNow.notes.map((n) => [n.id, n]));

      for (const item of pendingUpserts) {
        const initialL = localMap.get(item.note.id);
        const currentL = latestLocal.get(item.note.id);
        const editedMidFlight =
          Boolean(initialL) !== Boolean(currentL) ||
          (currentL &&
            initialL &&
            computeNoteSyncHash(currentL, adapter.normalize) !==
              computeNoteSyncHash(initialL, adapter.normalize));
        if (editedMidFlight) {
          needsFollowUp = true;
          continue;
        }
        finalUpserts.push(item.note);
        const h = computeNoteSyncHash(item.note, adapter.normalize);
        state.notes[item.note.id] = { h, u: item.note.updatedAt, ...(h === item.rh ? {} : { r: item.rh }) };
        result.downloaded += 1;
      }

      for (const id of pendingDeletes) {
        const initialL = localMap.get(id);
        const currentL = latestLocal.get(id);
        if (
          currentL &&
          initialL &&
          computeNoteSyncHash(currentL, adapter.normalize) !==
            computeNoteSyncHash(initialL, adapter.normalize)
        ) {
          needsFollowUp = true;
          continue;
        }
        finalDeletes.push(id);
        delete state.notes[id];
        result.deletedLocal += 1;
      }

      if (pendingStructure) {
        const latestSh = computeStructureSyncHash(
          adapter.normalizeStructure(snapNow.structure) ?? snapNow.structure,
        );
        if (latestSh !== lsh) {
          state.structure = agreedStructure;
          needsFollowUp = true;
        } else {
          finalStructure = pendingStructure.value;
          state.structure = { h: pendingStructure.h, u: pendingStructure.u };
        }
      }
    }

    if (finalUpserts.length || finalDeletes.length || finalStructure) {
      const expected = new Map<string, string>();
      for (const id of [...finalUpserts.map((n) => n.id), ...finalDeletes]) {
        const n = localMap.get(id);
        expected.set(id, n ? computeNoteSyncHash(n, adapter.normalize) : '');
      }
      await adapter.apply({
        upserts: finalUpserts,
        deletes: finalDeletes,
        structure: finalStructure,
        expected,
        expectedStructure: lsh,
      });
    }

    state.lastSyncAt = Date.now();
    state.lastError = undefined;
    state.accountEmail = session.email;
    state.refused = Object.keys(refused).length ? refused : undefined;
    state.saved = adapter.savedMark?.();
    const latest = loadSupabaseState();
    saveSupabaseState({
      ...latest,
      ...state,
      // A backup may have been restored in the meantime.
      restored: latest.restored?.filter((id) => !(restored.has(id) && state.notes[id])),
      enabled: latest.enabled,
    });

    return { result, needsFollowUp };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao sincronizar com o Supabase.';
    const latest = loadSupabaseState();
    saveSupabaseState({
      ...latest,
      // What already went up: an edit made from now on is not one made on two devices.
      ...(sentSoFar && latest.enabled ? { notes: sentSoFar, saved: adapter.savedMark?.() } : {}),
      lastError: message,
    });
    throw err;
  }
}

/* ───────────────────────────── Realtime WebSocket (Phoenix v1) ───────────────────────────── */

export interface RealtimeSubscription {
  close: () => void;
  updateToken: (accessToken: string) => void;
}

/**
 * Lightweight zero-dep Supabase Realtime subscriber for `pore_notes` and `pore_state`.
 * Automatically reconnects with exponential backoff and sends 25s heartbeats.
 */
export function subscribeSupabaseRealtime(
  config: SupabaseConfig,
  session: SupabaseSession,
  onRemoteChange: () => void,
  onStateChange?: (connected: boolean) => void,
): RealtimeSubscription {
  let ws: WebSocket | null = null;
  let closed = false;
  let refCounter = 1;
  let heartbeatTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let backoffMs = 2_000;
  let currentToken = session.accessToken;

  const wsUrl = config.url
    .replace(/^https:\/\//i, 'wss://')
    .replace(/^http:\/\//i, 'ws://')
    .concat(`/realtime/v1/websocket?apikey=${encodeURIComponent(config.anonKey)}&vsn=1.0.0`);

  const clearTimers = () => {
    if (heartbeatTimer !== null) {
      window.clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const sendJson = (payload: Record<string, unknown>) => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const connect = () => {
    if (closed || typeof WebSocket === 'undefined') return;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      onStateChange?.(false);
      return;
    }

    ws.onopen = () => {
      if (closed) {
        ws?.close();
        return;
      }
      backoffMs = 2_000;
      const filter = `user_id=eq.${session.userId}`;
      sendJson({
        topic: 'realtime:pore-sync',
        event: 'phx_join',
        payload: {
          config: {
            broadcast: { self: false },
            presence: { key: '' },
            postgres_changes: [
              { event: '*', schema: 'public', table: 'pore_notes', filter },
              { event: '*', schema: 'public', table: 'pore_state', filter },
            ],
          },
          access_token: currentToken,
        },
        ref: String(refCounter++),
      });

      heartbeatTimer = window.setInterval(() => {
        sendJson({
          topic: 'phoenix',
          event: 'heartbeat',
          payload: {},
          ref: String(refCounter++),
        });
      }, 25_000);
    };

    ws.onmessage = (evt) => {
      if (closed || typeof evt.data !== 'string') return;
      try {
        const msg = JSON.parse(evt.data) as {
          event?: string;
          payload?: { status?: string };
        };
        if (msg.event === 'phx_reply' && msg.payload?.status === 'ok') {
          onStateChange?.(true);
        } else if (msg.event === 'postgres_changes') {
          onRemoteChange();
        }
      } catch {
        // Ignore malformed frame
      }
    };

    ws.onclose = () => {
      clearTimers();
      onStateChange?.(false);
      if (closed) return;
      reconnectTimer = window.setTimeout(() => {
        backoffMs = Math.min(30_000, backoffMs * 2);
        connect();
      }, backoffMs);
    };

    ws.onerror = () => {
      onStateChange?.(false);
    };
  };

  connect();

  return {
    close: () => {
      closed = true;
      clearTimers();
      try {
        ws?.close();
      } catch {
        // Ignore
      }
      ws = null;
      onStateChange?.(false);
    },
    updateToken: (nextToken: string) => {
      currentToken = nextToken;
      sendJson({
        topic: 'realtime:pore-sync',
        event: 'access_token',
        payload: { access_token: nextToken },
        ref: String(refCounter++),
      });
    },
  };
}
