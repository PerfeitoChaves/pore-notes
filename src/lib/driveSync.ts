/**
 * Google Drive sync: one file per note in the app's hidden folder (drive.appdata scope),
 * plus workspace.json (folders/categories), study.json (study progress kept outside notes)
 * and one file per media item.
 *
 * Signing in (`signInWithGoogle`) goes by what there is here:
 *  - Android's own Google window, through the PoreGoogleAuth plugin.
 *  - Persistent PKCE + refresh_token via local pore server (`/__pore_google/*`),
 *    keeping desktop (`Pore.exe`) and local dev sessions connected indefinitely.
 *  - Pure browser GIS Token Model fallback when hosted without a local Node backend.
 *
 * Sync uses Google Drive's incremental Changes API (`changes.list?spaces=appDataFolder`)
 * for near-real-time updates, with periodic full reconciliation.
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { Note, WorkspaceStructure } from '../types/note';
import { createSeedNotes } from '../data/seedNotes';
import { syncFiles, type FileVersion, type StuckFile } from './driveFiles';
import {
  DriveAuthError,
  DriveDropError,
  DriveFullError,
  DriveOffError,
  hashText,
  pool,
  switchOnAt,
  type GoogleRefusal,
} from './driveShared';
import { mediaInUse } from './mediaRefs.ts';
import {
  inferMimeFromFilename,
  isSvgMedia,
  listMediaIds,
  putRawMediaRecords,
  sanitizeSvgBlob,
  type StoredMediaRecord,
} from './mediaStore';
import {
  isStudySyncDataEmpty,
  mergeStudySyncData,
  normalizeStudySyncData,
  readStudySyncData,
  writeStudySyncData,
  type StudySyncData,
} from './studySystem';

export { DriveAuthError, DriveOffError } from './driveShared';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const CLIENT_KEY = 'pore.drive.clientId.v1';
const TOKEN_KEY = 'pore.drive.token.v1';
const STATE_KEY = 'pore.drive.state.v1';
const META_NAME = 'pore-sync.json';
const STUDY_NAME = 'study.json';
const KDF_ITERATIONS = 600_000;
const TOKEN_VALID_MARGIN_MS = 90_000;
const FULL_SYNC_INTERVAL_MS = 15 * 60_000;
/** Google documents 5 MB as the most for a file sent in one piece, with what it says of itself. */
const ONE_PIECE = 4_500_000;
/** Above it, what goes at a time, in the blocks of 256 KiB that Google counts in. */
const PART = 16 * 256 * 1024;

/* ───────────────────────── settings & state ───────────────────────── */

export function getDriveClientId(): string {
  const stored = localStorage.getItem(CLIENT_KEY)?.trim();
  if (stored) return stored;
  const env = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_GOOGLE_CLIENT_ID;
  return env?.trim() ?? '';
}

export function setDriveClientId(id: string): void {
  if (id.trim()) localStorage.setItem(CLIENT_KEY, id.trim());
  else localStorage.removeItem(CLIENT_KEY);
}

export function isValidClientId(id: string): boolean {
  return /^[\w-]+\.apps\.googleusercontent\.com$/.test(id.trim());
}

export interface DriveSyncState {
  enabled: boolean;
  /** The folder was locked by a version up to 1.0.101, and this device has the key: the next sync opens it. */
  encrypted: boolean;
  authMode?: 'android' | 'backend' | 'gis';
  accountEmail?: string;
  lastSyncAt?: number;
  lastFullSyncAt?: number;
  lastError?: string;
  changePageToken?: string;
  metaFileId?: string;
  /** id → hash of the note as last agreed with Drive, its Drive file id and its `updatedAt`. */
  notes: Record<string, { h: string; f: string; u?: number }>;
  /** id → other Drive files of the same note (two devices each created one); never the newest. */
  extraNoteFiles?: Record<string, string[]>;
  /** `u`: when workspace.json was written, to tell duplicates apart. */
  structure?: { h: string; f: string; u?: number };
  /** Hash and Drive file id of study.json as last agreed with Drive. */
  study?: { h: string; f: string };
  /** A full listing ran since study sync existed, so a study.json made elsewhere is known. */
  studyScanned?: boolean;
  /** mediaId → Drive file id, while Drive has the version of it that this device last agreed on. */
  media: Record<string, string>;
  /** mediaId → Drive file id known to exist on Drive (even before local download). */
  remoteMedia?: Record<string, string>;
  mediaVersions?: Record<string, FileVersion>;
  /** mediaId → what keeps it from going or coming. */
  stuck?: Record<string, StuckFile>;
  /** mediaId of a file on Drive that no page uses → from when it may be erased. */
  unused?: Record<string, number>;
  /** mediaId → where Google takes the rest of a file that goes in parts, and which file that is. */
  uploads?: Record<string, { uri: string; key: string }>;
  /** How far the storage of this device has to be for `notes` and `structure` to be true. */
  saved?: SavedMark;
  /** Passes that only looked at the files went by, and what they saw of the notes is not known. */
  notesSkipped?: boolean;
}

export function loadDriveState(): DriveSyncState {
  try {
    const raw = JSON.parse(localStorage.getItem(STATE_KEY) ?? 'null') as Partial<DriveSyncState> | null;
    if (raw && typeof raw === 'object') {
      return {
        enabled: Boolean(raw.enabled),
        encrypted: Boolean(raw.encrypted),
        authMode:
          raw.authMode === 'android' || raw.authMode === 'backend' || raw.authMode === 'gis'
            ? raw.authMode
            : undefined,
        accountEmail: typeof raw.accountEmail === 'string' && raw.accountEmail ? raw.accountEmail : undefined,
        lastSyncAt: typeof raw.lastSyncAt === 'number' ? raw.lastSyncAt : undefined,
        lastFullSyncAt: typeof raw.lastFullSyncAt === 'number' ? raw.lastFullSyncAt : undefined,
        lastError: typeof raw.lastError === 'string' ? raw.lastError : undefined,
        changePageToken: typeof raw.changePageToken === 'string' && raw.changePageToken ? raw.changePageToken : undefined,
        metaFileId: typeof raw.metaFileId === 'string' && raw.metaFileId ? raw.metaFileId : undefined,
        notes: raw.notes && typeof raw.notes === 'object' ? raw.notes : {},
        extraNoteFiles:
          raw.extraNoteFiles && typeof raw.extraNoteFiles === 'object' ? raw.extraNoteFiles : undefined,
        structure: raw.structure,
        study:
          raw.study && typeof raw.study.h === 'string' && typeof raw.study.f === 'string'
            ? raw.study
            : undefined,
        studyScanned: raw.studyScanned === true,
        media: raw.media && typeof raw.media === 'object' ? raw.media : {},
        remoteMedia: raw.remoteMedia && typeof raw.remoteMedia === 'object' ? raw.remoteMedia : undefined,
        mediaVersions: raw.mediaVersions,
        stuck: raw.stuck,
        unused: raw.unused,
        uploads: raw.uploads,
        saved: raw.saved && typeof raw.saved.notes === 'number' ? raw.saved : undefined,
        notesSkipped: raw.notesSkipped === true,
      };
    }
  } catch {
    /* fall through */
  }
  return { enabled: false, encrypted: false, notes: {}, media: {} };
}

export const DRIVE_STATE_EVENT = 'pore:drive-state-updated';

function saveDriveState(state: DriveSyncState): void {
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(DRIVE_STATE_EVENT));
  }
}

/** Nothing was agreed with Drive yet. */
const NO_BASELINE = {
  changePageToken: undefined,
  lastFullSyncAt: undefined,
  notes: {},
  extraNoteFiles: undefined,
  structure: undefined,
  study: undefined,
  studyScanned: false,
  media: {},
  remoteMedia: undefined,
  mediaVersions: undefined,
  stuck: undefined,
  unused: undefined,
  uploads: undefined,
  saved: undefined,
} satisfies Partial<DriveSyncState>;

/**
 * Forgets what was last agreed with Drive, as on a device that just connected. Needed when this
 * device starts a new workspace: with the old record, every page missing here would read as
 * "deleted on this device" and be erased from Drive and from the other devices.
 */
export function forgetDriveBaseline(): void {
  saveDriveState({ ...loadDriveState(), ...NO_BASELINE });
}

/** See `forgetBaselineIfBehind` in `supabaseSync.ts`: the same, for the notes in Drive. */
export function forgetDriveBaselineIfBehind(loaded: SavedMark): void {
  const { saved } = loadDriveState();
  if (saved && (loaded.notes < saved.notes || loaded.workspace < saved.workspace)) forgetDriveBaseline();
}

/* ───────────────────────── token cache & local backend auth ───────────────────────── */

interface CachedTokenRecord {
  token: string;
  exp: number;
  mode?: 'android' | 'backend' | 'gis';
  email?: string;
}

/** Why Google did not let the person in, for the screen to know what to offer. */
export type SignInRefusal = 'unregistered' | 'cancelled' | 'offline';

export class GoogleSignInError extends Error {
  readonly reason?: SignInRefusal;
  constructor(message: string, reason?: SignInRefusal | null) {
    super(message);
    this.reason = reason ?? undefined;
  }
}

export interface SignInOptions {
  /** Shows the person's accounts, instead of going back to the last one. */
  chooseAccount?: boolean;
  /** Brings the proof of who it is too, to open an account with, and with this number in it. */
  nonce?: string;
  /** On the PC: the address of Google's page, for whoever closed it. */
  onAuthUrl?: (url: string) => void;
  signal?: AbortSignal;
}

/** What Google let the app have. */
export interface GoogleEntry {
  /** Who it is, for the account to be opened. Only when it was asked for. */
  idToken?: string;
  /** With more than one thing asked for, the person may leave the Drive out. */
  drive: boolean;
}

/** Who is in now. An account that was just chosen keeps nothing of the last one. */
function saveAccount(authMode: DriveSyncState['authMode'], email: string | null | undefined, chosen = false): void {
  const prev = loadDriveState();
  saveDriveState({ ...prev, authMode, accountEmail: email || (chosen ? undefined : prev.accountEmail) });
}

/** What the app reads at Google besides the Drive. */
export type GoogleServiceName = 'calendar' | 'mail';

/** Each thing the app asks Google for has a key of its own. Without a name, it is the Drive's. */
export interface GoogleService {
  service?: GoogleServiceName;
}

interface PoreGoogleAuthPlugin {
  getAppInfo(opts?: GoogleService): Promise<{
    available: boolean;
    packageName: string;
    sha1: string;
    connected: boolean;
    accountEmail: string | null;
  }>;
  /** The phone's own list of accounts. Rejects as `connect` does, which then goes on with the one chosen. */
  signIn(opts: { serverClientId: string; nonce: string }): Promise<{ idToken: string; accountEmail: string }>;
  /** Rejects with a `SignInRefusal` as its code. */
  connect(opts: { chooseAccount: boolean } & GoogleService): Promise<{
    ok: boolean;
    accessToken: string;
    expiresAt: number;
    accountEmail: string | null;
  }>;
  getToken(opts: { forceRefresh?: boolean } & GoogleService): Promise<{
    ok: boolean;
    accessToken?: string;
    expiresAt?: number;
    accountEmail?: string | null;
    needsAuth?: boolean;
    error?: string;
  }>;
  disconnect(opts?: GoogleService): Promise<{ ok: boolean }>;
}

export const PoreGoogleAuth = registerPlugin<PoreGoogleAuthPlugin>('PoreGoogleAuth');

export interface AndroidGoogleStatus {
  available: boolean;
  packageName: string;
  sha1: string;
  connected: boolean;
  accountEmail: string | null;
}

const UNAVAILABLE_ANDROID: AndroidGoogleStatus = {
  available: false,
  packageName: '',
  sha1: '',
  connected: false,
  accountEmail: null,
};

export function isAndroidDriveRuntime(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function getAndroidGoogleStatus(): Promise<AndroidGoogleStatus> {
  if (!isAndroidDriveRuntime()) return UNAVAILABLE_ANDROID;
  try {
    const info = await PoreGoogleAuth.getAppInfo();
    return {
      available: Boolean(info?.available),
      packageName: typeof info?.packageName === 'string' ? info.packageName : 'app.pore.notes',
      sha1: typeof info?.sha1 === 'string' ? info.sha1 : '',
      connected: Boolean(info?.connected),
      accountEmail: typeof info?.accountEmail === 'string' && info.accountEmail ? info.accountEmail : null,
    };
  } catch {
    return UNAVAILABLE_ANDROID;
  }
}

export const refusedOnAndroid = (err: { message?: string; code?: SignInRefusal }) => {
  throw new GoogleSignInError(err.message || 'O Google não respondeu.', err.code);
};

async function signInOnAndroid({ chooseAccount = false, nonce }: SignInOptions): Promise<GoogleEntry> {
  if (nonce) {
    const { idToken } = await PoreGoogleAuth.signIn({ serverClientId: getDriveClientId(), nonce }).catch(refusedOnAndroid);
    localStorage.removeItem(TOKEN_KEY);
    // Whoever says no to the Drive is in all the same.
    const drive = await signInOnAndroid({}).then(() => true, () => false);
    return { idToken, drive };
  }
  const res = await PoreGoogleAuth.connect({ chooseAccount }).catch(refusedOnAndroid);
  const exp = typeof res.expiresAt === 'number' ? res.expiresAt : Date.now() + 50 * 60 * 1000;
  writeTokenRecord({ token: res.accessToken, exp, mode: 'android', email: res.accountEmail || undefined });
  saveAccount('android', res.accountEmail, chooseAccount);
  return { drive: true };
}

async function requestAndroidToken(forceRefresh: boolean): Promise<string> {
  if (!forceRefresh) {
    const cached = readTokenRecord();
    if (cached) return cached.token;
  }
  if (tokenRefreshInFlight) {
    if (!forceRefresh || tokenRefreshForced) return tokenRefreshInFlight;
    try {
      await tokenRefreshInFlight;
    } catch {
      // Fall through to perform the forced refresh.
    }
  }

  const task = (async () => {
    const res = await PoreGoogleAuth.getToken({ forceRefresh });
    if (res?.ok && typeof res.accessToken === 'string' && res.accessToken) {
      const exp = typeof res.expiresAt === 'number' ? res.expiresAt : Date.now() + 50 * 60 * 1000;
      const email = typeof res.accountEmail === 'string' && res.accountEmail ? res.accountEmail : undefined;
      writeTokenRecord({ token: res.accessToken, exp, mode: 'android', email });
      const prev = loadDriveState();
      if (prev.authMode !== 'android' || (email && prev.accountEmail !== email)) {
        saveDriveState({ ...prev, authMode: 'android', accountEmail: email ?? prev.accountEmail });
      }
      return res.accessToken;
    }
    if (res?.needsAuth) {
      localStorage.removeItem(TOKEN_KEY);
      throw new DriveAuthError(res.error || 'Sessão do Google desconectada no Android.');
    }
    throw new Error(res?.error || 'Falha temporária ao renovar sessão do Google no Android.');
  })().finally(() => {
    tokenRefreshInFlight = null;
    tokenRefreshForced = false;
  });

  tokenRefreshForced = forceRefresh;
  tokenRefreshInFlight = task;
  return task;
}

export interface BackendGoogleStatus {
  available: boolean;
  connected: boolean;
  accountEmail: string | null;
  /** Signs in with a registration at Google that the person brought… */
  ownClient: boolean;
  /** …and the app has one of its own to go back to. */
  builtIn: boolean;
}

const UNAVAILABLE_BACKEND: BackendGoogleStatus = {
  available: false,
  connected: false,
  accountEmail: null,
  ownClient: false,
  builtIn: false,
};

let backendAvailableHint: boolean | null = null;
let tokenRefreshInFlight: Promise<string> | null = null;
let tokenRefreshForced = false;

export function canUseBackendOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  if (Capacitor.isNativePlatform()) return false;
  return window.location.hostname === '127.0.0.1' || window.location.hostname === 'localhost';
}

function readTokenRecord(): CachedTokenRecord | null {
  try {
    const t = JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null') as CachedTokenRecord | null;
    if (t && typeof t.token === 'string' && typeof t.exp === 'number' && t.exp > Date.now() + TOKEN_VALID_MARGIN_MS) {
      return t;
    }
  } catch {
    /* ignore */
  }
  return null;
}

function writeTokenRecord(rec: CachedTokenRecord): void {
  localStorage.setItem(TOKEN_KEY, JSON.stringify(rec));
}

function readToken(): string | null {
  return readTokenRecord()?.token ?? null;
}

export function hasValidDriveToken(): boolean {
  return readToken() !== null;
}

export async function backendFetch(
  path: string,
  init: RequestInit & { timeoutMs?: number } = {},
): Promise<Response> {
  const { timeoutMs, ...rest } = init;
  const controller = timeoutMs && !rest.signal ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const headers: Record<string, string> = {
      'X-Pore-Client': '1',
      ...(rest.body ? { 'Content-Type': 'application/json' } : {}),
      ...((rest.headers as Record<string, string> | undefined) ?? {}),
    };
    return await fetch(path, {
      ...rest,
      cache: 'no-store',
      headers,
      signal: rest.signal ?? controller?.signal,
    });
  } finally {
    if (timer !== null) window.clearTimeout(timer);
  }
}

export async function getBackendGoogleStatus(): Promise<BackendGoogleStatus> {
  if (!canUseBackendOrigin()) {
    backendAvailableHint = false;
    return UNAVAILABLE_BACKEND;
  }
  try {
    const res = await backendFetch('/__pore_google/status', { method: 'GET', timeoutMs: 2500 });
    if (!res.ok) {
      backendAvailableHint = false;
      return UNAVAILABLE_BACKEND;
    }
    const body = (await res.json()) as Partial<BackendGoogleStatus> & { ok?: boolean };
    if (!body?.ok || !body.available) {
      backendAvailableHint = false;
      return UNAVAILABLE_BACKEND;
    }
    backendAvailableHint = true;
    return {
      available: true,
      connected: Boolean(body.connected),
      accountEmail: typeof body.accountEmail === 'string' ? body.accountEmail : null,
      ownClient: Boolean(body.ownClient),
      builtIn: Boolean(body.builtIn),
    };
  } catch {
    backendAvailableHint = false;
    return UNAVAILABLE_BACKEND;
  }
}

/** The registration to sign in with on the PC: one the person brought, or the one of the app. */
export async function configureBackendGoogle(
  input: { clientId: string; clientSecret: string } | { credentialsJson: string } | { builtIn: true },
): Promise<void> {
  const res = await backendFetch('/__pore_google/configure', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  const body = (await res.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
  if (!res.ok || !body?.ok) {
    throw new Error(body?.error || 'Não foi possível guardar o registro do Google.');
  }
}

async function cancelGoogleBackendConnect(): Promise<void> {
  if (!canUseBackendOrigin()) return;
  try {
    await backendFetch('/__pore_google/cancel', { method: 'POST', timeoutMs: 2000 });
  } catch {
    /* ignore */
  }
}

async function requestBackendToken(forceRefresh: boolean): Promise<string> {
  if (!forceRefresh) {
    const cached = readTokenRecord();
    if (cached) return cached.token;
  }
  if (tokenRefreshInFlight) {
    if (!forceRefresh || tokenRefreshForced) return tokenRefreshInFlight;
    try {
      await tokenRefreshInFlight;
    } catch {
      // Fall through to perform the forced refresh.
    }
  }

  const task = (async () => {
    let res: Response;
    try {
      res = await backendFetch('/__pore_google/token', {
        method: 'POST',
        body: JSON.stringify({ forceRefresh }),
      });
    } catch {
      throw new Error('Servidor local do pore. indisponível para renovar a sessão do Google.');
    }

    const body = (await res.json().catch(() => null)) as {
      ok?: boolean;
      accessToken?: string;
      expiresAt?: number;
      accountEmail?: string | null;
      needsAuth?: boolean;
      error?: string;
    } | null;

    if (res.ok && body?.ok && typeof body.accessToken === 'string') {
      const exp = typeof body.expiresAt === 'number' ? body.expiresAt : Date.now() + 3600 * 1000;
      const email = typeof body.accountEmail === 'string' && body.accountEmail ? body.accountEmail : undefined;
      writeTokenRecord({ token: body.accessToken, exp, mode: 'backend', email });
      const prev = loadDriveState();
      if (prev.authMode !== 'backend' || (email && prev.accountEmail !== email)) {
        saveDriveState({ ...prev, authMode: 'backend', accountEmail: email ?? prev.accountEmail });
      }
      return body.accessToken;
    }

    if (body?.needsAuth === true || res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      throw new DriveAuthError(body?.error || 'A sessão com o Google terminou.');
    }

    throw new Error(body?.error || 'Falha temporária ao renovar sessão do Google.');
  })().finally(() => {
    tokenRefreshInFlight = null;
    tokenRefreshForced = false;
  });

  tokenRefreshForced = forceRefresh;
  tokenRefreshInFlight = task;
  return task;
}

interface PcAnswer {
  ok?: boolean;
  status?: string;
  error?: string | null;
  code?: SignInRefusal | null;
  accountEmail?: string | null;
  drive?: boolean;
  idToken?: string;
}

/** Google's page in the PC's own browser, until the person says yes or no there. */
export async function askGoogleOnPc({
  chooseAccount = false,
  nonce,
  onAuthUrl,
  signal,
  service,
}: SignInOptions & GoogleService): Promise<PcAnswer> {
  const giveUp = async () => {
    await cancelGoogleBackendConnect();
    return new GoogleSignInError('Login cancelado.', 'cancelled');
  };

  const startRes = await backendFetch('/__pore_google/connect', {
    method: 'POST',
    body: JSON.stringify({ chooseAccount, nonce, service }),
  });
  const start = (await startRes.json().catch(() => null)) as {
    flowId?: string;
    authUrl?: string;
    error?: string;
    code?: SignInRefusal | null;
  } | null;
  if (!start?.flowId || !start.authUrl) {
    throw new GoogleSignInError(start?.error || 'Não foi possível iniciar o login com o Google.', start?.code);
  }
  backendAvailableHint = true;
  onAuthUrl?.(start.authUrl);

  const deadline = Date.now() + 3 * 60 * 1000 + 15_000;
  while (Date.now() < deadline) {
    if (signal?.aborted) throw await giveUp();

    let waitRes: Response;
    try {
      const of = service ? `&service=${service}` : '';
      waitRes = await backendFetch(`/__pore_google/wait?flowId=${encodeURIComponent(start.flowId)}${of}`, { signal });
    } catch (err) {
      if (signal?.aborted) throw await giveUp();
      throw err instanceof Error ? err : new Error('Conexão interrompida durante o login.');
    }

    const wait = (await waitRes.json().catch(() => null)) as PcAnswer | null;
    if (!waitRes.ok || !wait?.ok) {
      throw new Error(wait?.error || 'Erro ao aguardar confirmação do Google.');
    }
    if (wait.status === 'done') return wait;
    if (wait.status === 'cancelled') throw new GoogleSignInError(wait.error || 'Login cancelado.', 'cancelled');
    if (wait.status === 'error') {
      throw new GoogleSignInError(wait.error || 'Login com o Google não foi concluído.', wait.code);
    }
  }

  await cancelGoogleBackendConnect();
  throw new GoogleSignInError('O Google não respondeu a tempo.');
}

async function signInOnPc(opts: SignInOptions): Promise<GoogleEntry> {
  const answer = await askGoogleOnPc(opts);
  // What is kept here still opens the Drive of the account that was in before.
  localStorage.removeItem(TOKEN_KEY);
  const drive = answer.drive !== false;
  if (drive) await requestBackendToken(false);
  saveAccount('backend', answer.accountEmail, Boolean(opts.chooseAccount));
  return { idToken: answer.idToken, drive };
}

export async function ensureDriveAccessToken(opts?: { forceRefresh?: boolean }): Promise<string> {
  if (!opts?.forceRefresh) {
    const cached = readToken();
    if (cached) return cached;
  }

  if (isAndroidDriveRuntime()) {
    return requestAndroidToken(Boolean(opts?.forceRefresh));
  }

  if (canUseBackendOrigin()) {
    const state = loadDriveState();
    let shouldTryBackend = state.authMode === 'backend' || backendAvailableHint === true;
    if (!shouldTryBackend && backendAvailableHint === null) {
      const status = await getBackendGoogleStatus();
      shouldTryBackend = status.available && status.connected;
    }
    if (shouldTryBackend) {
      return requestBackendToken(Boolean(opts?.forceRefresh));
    }
  }

  throw new DriveAuthError('Conexão com o Google expirou.');
}

export async function checkDriveAuthReady(): Promise<{
  ready: boolean;
  backendAvailable: boolean;
  androidAvailable: boolean;
  backendConnected: boolean;
  accountEmail?: string;
}> {
  const state = loadDriveState();

  if (isAndroidDriveRuntime()) {
    const info = await getAndroidGoogleStatus();
    const email = info.accountEmail || state.accountEmail;
    if (info.available && info.connected) {
      if (readToken()) {
        return { ready: true, backendAvailable: false, androidAvailable: true, backendConnected: true, accountEmail: email };
      }
      try {
        await requestAndroidToken(false);
        return { ready: true, backendAvailable: false, androidAvailable: true, backendConnected: true, accountEmail: email };
      } catch (err) {
        if (err instanceof DriveAuthError) {
          return { ready: false, backendAvailable: false, androidAvailable: true, backendConnected: false, accountEmail: email };
        }
        return { ready: true, backendAvailable: false, androidAvailable: true, backendConnected: true, accountEmail: email };
      }
    }
    return {
      ready: hasValidDriveToken(),
      backendAvailable: false,
      androidAvailable: info.available,
      backendConnected: false,
      accountEmail: email,
    };
  }

  const status = await getBackendGoogleStatus();

  if (status.available && status.connected) {
    const email = status.accountEmail || state.accountEmail;
    if (readToken()) {
      return { ready: true, backendAvailable: true, androidAvailable: false, backendConnected: true, accountEmail: email };
    }
    try {
      await requestBackendToken(false);
      return { ready: true, backendAvailable: true, androidAvailable: false, backendConnected: true, accountEmail: email };
    } catch (err) {
      if (err instanceof DriveAuthError) {
        return { ready: false, backendAvailable: true, androidAvailable: false, backendConnected: false, accountEmail: email };
      }
      // Transient network error: keep ready=true so sync enters retryable 'error' instead of 'needs-auth'.
      return { ready: true, backendAvailable: true, androidAvailable: false, backendConnected: true, accountEmail: email };
    }
  }

  return {
    ready: hasValidDriveToken(),
    backendAvailable: status.available,
    androidAvailable: false,
    backendConnected: false,
    accountEmail: state.accountEmail,
  };
}

/* ───────────────────────── browser GIS fallback auth ───────────────────────── */

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}
interface GisTokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}
interface GisWindow {
  google?: {
    accounts?: {
      oauth2?: {
        initTokenClient: (cfg: {
          client_id: string;
          scope: string;
          callback: (r: TokenResponse) => void;
          error_callback?: (e: { type?: string; message?: string }) => void;
        }) => GisTokenClient;
        revoke?: (token: string, done?: () => void) => void;
      };
    };
  };
}

let gisPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if ((window as GisWindow).google?.accounts?.oauth2) return Promise.resolve();
  if (gisPromise) return gisPromise;
  gisPromise = new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      gisPromise = null;
      reject(new Error('Não foi possível carregar o login do Google. Verifique a internet.'));
    };
    document.head.appendChild(s);
  });
  return gisPromise;
}

/** Opens Google's popup (browser-only fallback). Must run from a click. */
async function signInOnPage({ chooseAccount = false }: SignInOptions): Promise<GoogleEntry> {
  const clientId = getDriveClientId();
  if (!isValidClientId(clientId)) throw new GoogleSignInError('Falta registrar o pore. no Google.', 'unregistered');
  await loadGis();
  const oauth2 = (window as GisWindow).google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Login do Google indisponível.');
  await new Promise<void>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: DRIVE_SCOPE,
      callback: (r) => {
        if (r.error || !r.access_token) {
          reject(new GoogleSignInError(r.error_description || 'O Google recusou o acesso.'));
          return;
        }
        writeTokenRecord({
          token: r.access_token,
          exp: Date.now() + (r.expires_in ?? 3600) * 1000,
          mode: 'gis',
        });
        saveAccount('gis', null, chooseAccount);
        resolve();
      },
      error_callback: (e) =>
        reject(
          e?.type === 'popup_closed'
            ? new GoogleSignInError('Você saiu da janela do Google antes de entrar.', 'cancelled')
            : new GoogleSignInError(e?.message || 'Falha no login do Google.'),
        ),
    });
    client.requestAccessToken({ prompt: chooseAccount ? 'select_account' : '' });
  });
  return { drive: true };
}

/** What Google's page brought back to a browser that went to it. */
export function takeDriveToken(token: string, email: string): void {
  writeTokenRecord({ token, exp: Date.now() + 3600 * 1000, mode: 'gis', email });
  saveAccount('gis', email, true);
}

/** Signs in with what there is here. Must run from a click. */
export async function signInWithGoogle(opts: SignInOptions = {}): Promise<GoogleEntry> {
  if (isAndroidDriveRuntime()) return signInOnAndroid(opts);
  const pc = await getBackendGoogleStatus();
  return pc.available ? signInOnPc(opts) : signInOnPage(opts);
}

export function forgetDriveToken(): void {
  const token = readToken();
  localStorage.removeItem(TOKEN_KEY);
  if (token) (window as GisWindow).google?.accounts?.oauth2?.revoke?.(token);
}

/* ───────────────────────── Drive REST & Changes API ───────────────────────── */

interface DriveFile {
  id: string;
  name: string;
  trashed?: boolean;
  appProperties?: Record<string, string>;
}

interface DriveChangeItem {
  fileId: string;
  removed?: boolean;
  file?: DriveFile;
}

async function shouldRetry(res: Response, method = 'GET'): Promise<boolean> {
  if (res.status === 429) return true;
  if (res.status === 403) return /rateLimitExceeded/i.test(await res.clone().text().catch(() => ''));
  // After a 5xx a POST may already have created its file: sending it again would duplicate it.
  return res.status >= 500 && method !== 'POST';
}

function randomUnit(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0] / 0x1_0000_0000;
}

function randomHex(byteLength = 12): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
}

const waitToRetry = (attempt: number) =>
  new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt + randomUnit() * 250));

/** Why Google refused it, for the person to read. */
async function refusalOf(res: Response): Promise<Error> {
  const { error } = (await res.json().catch(() => ({}))) as { error?: GoogleRefusal };
  const detail = error?.message ?? '';
  if (res.status === 403) {
    const off = switchOnAt(error);
    if (off !== null) return new DriveOffError(off);
    if (/storage/i.test(detail)) return new DriveFullError();
  }
  if (res.status === 413) return new Error('O Google Drive recusou o arquivo por ser grande demais.');
  return new Error(`Google Drive respondeu ${res.status}${detail ? `: ${detail}` : ''}`);
}

async function driveFetch(
  url: string,
  init: RequestInit = {},
  allowStatuses: number[] = [404],
): Promise<Response> {
  let token = await ensureDriveAccessToken();
  const ask = () =>
    fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } }).catch(() => {
      throw new DriveDropError();
    });
  let res = await ask();

  // Drive asks heavy syncs to slow down. Without waiting, one refusal among hundreds of
  // files would restart the whole pass from zero.
  for (let attempt = 0; attempt < 4 && (await shouldRetry(res, init.method)); attempt += 1) {
    await waitToRetry(attempt);
    res = await ask();
  }

  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    token = await ensureDriveAccessToken({ forceRefresh: true });
    res = await ask();
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      throw new DriveAuthError('Conexão com o Google expirou.');
    }
  }

  if (!res.ok && !allowStatuses.includes(res.status)) throw await refusalOf(res);
  return res;
}

async function listFiles(): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken = '';
  do {
    const q = new URLSearchParams({
      spaces: 'appDataFolder',
      pageSize: '1000',
      fields: 'nextPageToken,incompleteSearch,files(id,name,trashed,appProperties)',
    });
    if (pageToken) q.set('pageToken', pageToken);
    const res = await driveFetch(`${API}/files?${q}`);
    const body = (await res.json()) as { incompleteSearch?: boolean; files?: DriveFile[]; nextPageToken?: string };
    if (body.incompleteSearch || !Array.isArray(body.files)) {
      throw new Error('O Drive retornou uma lista incompleta. A sincronização foi interrompida.');
    }
    out.push(...body.files);
    pageToken = body.nextPageToken ?? '';
  } while (pageToken);
  return out;
}

async function getStartPageToken(): Promise<string> {
  const res = await driveFetch(`${API}/changes/startPageToken`);
  const body = (await res.json()) as { startPageToken?: string };
  if (!body.startPageToken) throw new Error('Google Drive não retornou startPageToken.');
  return body.startPageToken;
}

async function listChanges(
  startToken: string,
): Promise<{ newStartPageToken: string; changes: DriveChangeItem[] } | null> {
  const changes: DriveChangeItem[] = [];
  let pageToken: string | undefined = startToken;
  let newStartPageToken = startToken;

  while (pageToken) {
    const q = new URLSearchParams({
      pageToken,
      spaces: 'appDataFolder',
      pageSize: '1000',
      fields: 'newStartPageToken,nextPageToken,changes(fileId,removed,file(id,name,trashed,appProperties))',
    });
    const res = await driveFetch(`${API}/changes?${q}`, {}, [400, 404, 410]);
    if (res.status === 400 || res.status === 404 || res.status === 410) {
      return null;
    }
    const body = (await res.json()) as {
      changes?: DriveChangeItem[];
      nextPageToken?: string;
      newStartPageToken?: string;
    };
    if (!Array.isArray(body.changes) || (!body.nextPageToken && !body.newStartPageToken)) {
      throw new Error('O Drive não confirmou todas as alterações. Tente novamente.');
    }
    if (body.changes.length) changes.push(...body.changes);
    if (body.newStartPageToken) newStartPageToken = body.newStartPageToken;
    pageToken = body.nextPageToken;
  }

  return { newStartPageToken, changes };
}

async function downloadBlob(fileId: string): Promise<Blob | null> {
  const res = await driveFetch(`${API}/files/${encodeURIComponent(fileId)}?alt=media`);
  if (res.status === 404) return null;
  return res.blob().catch(() => {
    throw new DriveDropError();
  });
}

const downloadFile = async (fileId: string): Promise<ArrayBuffer | null> =>
  (await downloadBlob(fileId))?.arrayBuffer() ?? null;

/** How a file that goes in parts goes on in the next sync. */
interface Resume {
  /** Where Google takes the rest of it. */
  uri?: string;
  /** Keeps that, or forgets it. */
  save: (uri?: string) => void;
  /** Whether to leave the rest for the next sync. */
  pause: () => boolean;
}

/**
 * Sends a big file in parts. What got there stays there for some days, so after a drop, in this sync or
 * in another, it goes on from that. Gives undefined when it paused, and null where the browser does not
 * let what Drive says of the upload be read.
 */
async function sendInParts(start: () => Promise<Response>, data: Blob, resume?: Resume): Promise<string | null | undefined> {
  let uri = resume?.uri;
  /** Where the next part begins. Unknown after a drop, and in an upload of before: Drive tells. */
  let from: number | undefined;
  let reached = 0;
  let misses = 0;
  let restarted = false;
  for (;;) {
    if (!uri) {
      uri = (await start()).headers.get('Location') ?? undefined;
      if (!uri) return null;
      resume?.save(uri);
      from = 0;
      reached = 0;
    }
    const part = from === undefined ? undefined : data.slice(from, from + PART);
    const range = part ? `${from}-${from! + part.size - 1}` : '*';
    const putHeaders: Record<string, string> = { 'Content-Range': `bytes ${range}/${data.size}` };
    if (part) putHeaders['Content-Type'] = 'application/octet-stream';
    // The address is the permission: it takes nothing else.
    const res = await fetch(uri, { method: 'PUT', headers: putHeaders, body: part })
      .catch(() => null);

    const id = res?.ok && ((await res.json().catch(() => null)) as { id?: string } | null)?.id;
    if (id) {
      resume?.save();
      return id;
    }
    if (res?.status === 308) {
      const kept = res.headers.get('Range');
      if (part && !kept) {
        resume?.save();
        // When CORS hides Range on 308, a fresh resumable URI accepts the entire body in one PUT
        // without Content-Range and responds directly with 200 OK { id } (supporting files > 5 MB).
        const wholeUri = (await start()).headers.get('Location');
        if (!wholeUri) return null;
        const wholeRes = await fetch(wholeUri, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/octet-stream' },
          body: data,
        }).catch(() => null);
        if (!wholeRes) throw new DriveDropError();
        if (!wholeRes.ok) throw await refusalOf(wholeRes);
        const wholeId = ((await wholeRes.json().catch(() => null)) as { id?: string } | null)?.id;
        if (!wholeId) throw new Error('O Google Drive não confirmou o envio do arquivo.');
        return wholeId;
      }
      const got = Number(/\d+$/.exec(kept ?? '')?.[0] ?? -1) + 1;
      const isMore = got > reached;
      if (isMore) misses = 0;
      reached = got;
      from = got < data.size ? got : undefined;
      if (part && isMore && resume?.pause()) return undefined;
      if (from !== undefined && (!part || isMore)) continue;
    } else if (res && !res.ok && !(await shouldRetry(res, 'PUT'))) {
      const refusal = await refusalOf(res);
      resume?.save();
      if (restarted || refusal instanceof DriveFullError) throw refusal;
      // Google forgot it, as it does after some days.
      restarted = true;
      uri = undefined;
      continue;
    } else {
      from = undefined;
    }
    misses += 1;
    if (misses > 4) {
      if (res || part || restarted) throw res && !res.ok ? await refusalOf(res) : new DriveDropError();
      // What a forgotten address answers, the browser takes for a drop. With internet, it starts over
      // here. Without, this throws, and the address stays for when there is.
      restarted = true;
      uri = undefined;
      misses = 0;
      continue;
    }
    await waitToRetry(misses - 1);
  }
}

async function uploadFile(
  name: string,
  appProperties: Record<string, string>,
  content: Blob | Bytes,
  fileId?: string,
): Promise<string>;
/** With `resume`, it may stop at some part of the file, and give nothing. */
async function uploadFile(
  name: string,
  appProperties: Record<string, string>,
  content: Blob | Bytes,
  fileId: string | undefined,
  resume: Resume,
): Promise<string | undefined>;
async function uploadFile(
  name: string,
  appProperties: Record<string, string>,
  content: Blob | Bytes,
  fileId?: string,
  resume?: Resume,
): Promise<string | undefined> {
  const data = new Blob([content]);
  /** Over the file it replaces or, if that was erased meanwhile, as a new one. */
  const ask = async (type: string, headers: Record<string, string>, body: (meta: string) => BodyInit): Promise<Response> => {
    const meta = fileId ? { appProperties } : { name, parents: ['appDataFolder'], appProperties };
    const res = await driveFetch(
      `${UPLOAD}/files${fileId ? `/${encodeURIComponent(fileId)}` : ''}?uploadType=${type}&fields=id`,
      { method: fileId ? 'PATCH' : 'POST', headers, body: body(JSON.stringify(meta)) },
      fileId ? [404] : [],
    );
    if (res.status !== 404) return res;
    fileId = undefined;
    return ask(type, headers, body);
  };

  if (data.size > ONE_PIECE) {
    const id = await sendInParts(() => ask('resumable', {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': 'application/octet-stream',
      'X-Upload-Content-Length': String(data.size),
    }, (meta) => meta), data, resume);
    if (id !== null) return id;
  }
  const boundary = `pore${randomHex(12)}`;
  const res = await ask('multipart', { 'Content-Type': `multipart/related; boundary=${boundary}` }, (meta) => new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n`,
    `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
    data,
    `\r\n--${boundary}--`,
  ]));
  return ((await res.json()) as { id: string }).id;
}

/** New content for a file, and nothing else about it: a file erased meanwhile stays erased. */
async function replaceContent(fileId: string, bytes: Bytes): Promise<void> {
  await driveFetch(`${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=media&fields=id`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: bytes,
  });
}

async function deleteFile(fileId: string): Promise<void> {
  await driveFetch(`${API}/files/${encodeURIComponent(fileId)}`, { method: 'DELETE' });
}

/* ───────────────────────── folders locked by older versions ───────────────────────── */

// Up to 1.0.101 the folder could have a passphrase: every file in it, but the settings, was "PEK1"
// followed by the iv and the AES-GCM content. Nothing is locked any more, and this opens those.

type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder();
const dec = new TextDecoder();

function unb64(s: string): Bytes {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const KEY_DB = 'pore-drive-key';
function keyDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function keyStore(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<unknown> {
  const db = await keyDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', mode);
      const req = fn(tx.objectStore('kv'));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('Transação abortada'));
    });
  } finally {
    db.close();
  }
}

const getStoredKey = () =>
  keyStore('readonly', (s) => s.get('key')).then((key) => (key as CryptoKey | undefined) ?? null, () => null);
const storeKey = (key: CryptoKey | null) =>
  keyStore('readwrite', (s) => (key ? s.put(key, 'key') : s.delete('key')));

async function deriveKey(passphrase: string, salt: Bytes): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: KDF_ITERATIONS, hash: 'SHA-256' },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

const isLocked = (data: Bytes) => dec.decode(data.subarray(0, 4)) === 'PEK1';

async function unlock(key: CryptoKey, data: Bytes): Promise<Bytes> {
  return new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(4, 16) }, key, data.subarray(16)),
  );
}

/** What a file says. A locked one, by now, only comes from a device that was not updated. */
function readable(bytes: ArrayBuffer): Bytes {
  const data = new Uint8Array(bytes);
  if (isLocked(data)) {
    throw new Error('Outro aparelho, com uma versão antiga do pore., enviou notas trancadas. Atualize o pore. nele.');
  }
  return data;
}

/* ───────────────────────── setup (first device vs. joining) ───────────────────────── */

interface RemoteMeta {
  v: 1;
  encrypted: boolean;
  salt?: string;
  check?: string;
  createdAt: number;
}

async function readRemoteMeta(files: DriveFile[]): Promise<{ file: DriveFile; meta: RemoteMeta } | null> {
  const f = files.find((x) => x.name === META_NAME && !x.trashed);
  if (!f) return null;
  const bytes = await downloadFile(f.id);
  if (!bytes) {
    throw new Error('Falha ao ler metadados do Drive. Tente sincronizar novamente.');
  }
  try {
    const parsed = JSON.parse(dec.decode(bytes)) as RemoteMeta;
    if (!parsed || typeof parsed !== 'object') {
      throw new Error('Metadados remotos inválidos.');
    }
    return { file: f, meta: parsed };
  } catch {
    throw new Error('Metadados do Drive corrompidos ou ilegíveis.');
  }
}

/** The folder has the passphrase of an older version, and this device does not have the key. */
export class DriveLockedError extends Error {
  /** Its erasing stopped midway: no passphrase opens what was left. */
  readonly half: boolean;
  constructor(half = false) {
    super(
      half
        ? 'O que está no Drive ficou pela metade e não abre mais. Apague para recomeçar.'
        : 'Uma versão antiga do pore. trancou este Drive com uma frase-senha.',
    );
    this.half = half;
  }
}

/**
 * The settings file of the folder this device is in. Another account, or another registration of the
 * app at Google, has a folder of its own: what was agreed with this one would read there as nearly
 * every page having been deleted.
 */
function settingsOf(state: DriveSyncState, files: DriveFile[]): DriveFile {
  const folders = files.filter((f) => f.name === META_NAME && !f.trashed);
  const mine = state.metaFileId ? folders.find((f) => f.id === state.metaFileId) : folders[0];
  if (mine) return mine;
  throw new Error(
    folders.length
      ? 'Esta conta do Google tem outra pasta do pore., com outras notas. Para juntar as duas, desligue e ligue a sincronização de novo.'
      : 'A pasta do pore. no Drive foi apagada. Desligue e ligue a sincronização de novo.',
  );
}

/**
 * Opens the folder for every device, with the key that this one kept. The files are opened one by
 * one, where they are, and the settings last: until then the others wait outside, and a sync cut
 * short is picked up by the next one.
 */
async function openLockedFolder(state: DriveSyncState): Promise<void> {
  const files = (await listFiles()).filter((f) => !f.trashed);
  const { file, meta } = (await readRemoteMeta([settingsOf(state, files)]))!;
  const key = await getStoredKey();
  if (!key && meta.encrypted) {
    throw new Error('Este aparelho perdeu a chave das notas do Drive. Desligue e ligue a sincronização de novo.');
  }
  if (key) {
    await pool(files.filter((f) => f.name !== META_NAME), 4, async (f) => {
      const data = new Uint8Array((await downloadFile(f.id)) ?? []);
      if (isLocked(data)) await replaceContent(f.id, await unlock(key, data));
    });
  }
  if (meta.encrypted) {
    const open: RemoteMeta = { v: 1, encrypted: false, createdAt: meta.createdAt };
    await replaceContent(file.id, enc.encode(JSON.stringify(open)));
  }
  state.encrypted = false;
  saveDriveState({ ...loadDriveState(), encrypted: false });
  await storeKey(null);
}

/**
 * The settings go first. Without them the other devices stop, and keep what they have; the other
 * way round, they would take each file that is gone for a page deleted here.
 */
async function eraseFolder(files: DriveFile[]): Promise<void> {
  for (const f of files.filter((x) => x.name === META_NAME)) await deleteFile(f.id);
  await pool(files.filter((x) => x.name !== META_NAME), 6, (f) => deleteFile(f.id));
}

/**
 * Turns sync on: makes the folder on the first device, joins it on the others. A folder that an older
 * version locked takes the key that this device kept, or the `passphrase`; `startOver` erases it
 * first, for whoever has neither, and from here on it has the pages of this device.
 */
export async function enableDriveSync(
  { passphrase = '', startOver = false }: { passphrase?: string; startOver?: boolean } = {},
): Promise<void> {
  const files = (await listFiles()).filter((f) => !f.trashed);
  if (startOver) await eraseFolder(files);
  const found = startOver ? null : await readRemoteMeta(files);
  if (!found && files.length && !startOver) throw new DriveLockedError(true);

  const meta: RemoteMeta = found?.meta ?? { v: 1, encrypted: false, createdAt: Date.now() };
  if (meta.encrypted) {
    const key = passphrase ? await deriveKey(passphrase, unb64(meta.salt ?? '')) : await getStoredKey();
    const opens = key && (await unlock(key, unb64(meta.check ?? '')).then(() => true, () => false));
    if (!opens) throw passphrase ? new Error('Frase-senha incorreta.') : new DriveLockedError();
    await storeKey(key);
  }
  const metaFileId = found?.file.id ?? (await uploadFile(META_NAME, { k: 'meta' }, enc.encode(JSON.stringify(meta))));

  const prev = loadDriveState();
  saveDriveState({
    ...prev,
    ...NO_BASELINE,
    enabled: true,
    encrypted: meta.encrypted,
    metaFileId,
    lastError: undefined,
  });
}

/**
 * Stops the sync, and waits for what was on its way: nothing of this device may go with the key of
 * someone who is just signing in. Tells whether it was on.
 */
export async function pauseDriveSync(): Promise<boolean> {
  const state = loadDriveState();
  if (state.enabled) saveDriveState({ ...state, enabled: false });
  await activeSyncPromise?.catch(() => {});
  return state.enabled;
}

/** Goes on from where it was. */
export function resumeDriveSync(): void {
  saveDriveState({ ...loadDriveState(), enabled: true });
}

export async function disableDriveSync(): Promise<void> {
  forgetDriveToken();
  if (isAndroidDriveRuntime()) {
    try {
      await PoreGoogleAuth.disconnect();
    } catch {
      /* ignore */
    }
  } else if (canUseBackendOrigin()) {
    try {
      await backendFetch('/__pore_google/disconnect', { method: 'POST', timeoutMs: 2500 });
    } catch {
      /* ignore */
    }
  }
  saveDriveState({ enabled: false, encrypted: false, notes: {}, media: {} });
}

/* ───────────────────────── sync engine ───────────────────────── */

/** JSON with sorted keys and no undefined/false-y defaults, so equal notes hash equally on every device. */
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

export function noteHash(raw: Note, normalize: SyncAdapter['normalize']): string {
  const n = normalize(raw) ?? raw;
  // Protected notes are re-encrypted with a fresh IV on every save, so their ciphertext
  // changes without edits; updatedAt (inside the rest of the note) tracks real changes.
  return hashText(canonical(n.lock ? { ...n, lock: { hideTitle: n.lock.hideTitle } } : n));
}
function studyHash(d: StudySyncData): string {
  return hashText(canonical(d));
}
export function structureHash(s: WorkspaceStructure): string {
  const strip = (x: { collapsed?: boolean }) => ({ ...x, collapsed: undefined });
  return hashText(canonical({ f: s.folders.map(strip), c: s.categories.map(strip) }));
}

/** How far the storage of this device is, by record: see `savedMark` in `persistence.ts`. */
export interface SavedMark {
  notes: number;
  workspace: number;
}

export interface SyncAdapter {
  getSnapshot: () => Promise<{ notes: Note[]; structure: WorkspaceStructure }>;
  /** From when it resolves, `getSnapshot` gives what it applied. */
  apply: (changes: { upserts: Note[]; deletes: string[]; structure?: WorkspaceStructure;
    expected: Map<string, string>; expectedStructure: string }) => Promise<void>;
  /** Keeps the losing side of a conflict in the note's version history. */
  keepConflictCopy: (
    note: Note,
    meta?: { side: 'local' | 'remote'; isSeed?: boolean },
  ) => Promise<void>;
  /** What the storage must have on the next start for what was agreed on now to be true there. */
  savedMark?: () => SavedMark;
  normalize: (raw: unknown) => Note | null;
  normalizeStructure: (raw: unknown) => WorkspaceStructure | null;
}

export interface SyncResult {
  uploaded: number;
  downloaded: number;
  deletedLocal: number;
  deletedRemote: number;
  conflicts: number;
}

export interface SyncOptions {
  forceFull?: boolean;
  /** When true (e.g. Supabase handles text sync), Drive only synchronizes binary media files. */
  mediaOnly?: boolean;
  /** False when text sync (Supabase) has not completed yet, so missing notes must not prune Drive media. */
  notesSynced?: boolean;
}

/** A file as it goes to Drive: the length of its header, the header and the content. */
function packMedia(rec: StoredMediaRecord): { header: string; data: Blob } {
  const header = JSON.stringify({
    id: rec.id,
    name: rec.name,
    mime: rec.mime,
    size: rec.size,
    createdAt: rec.createdAt,
    ownerNoteId: rec.ownerNoteId,
    encrypted: rec.encrypted ? { noteId: rec.encrypted.noteId, iv: rec.encrypted.iv } : undefined,
  });
  const bytes = enc.encode(header);
  const length = new DataView(new ArrayBuffer(4));
  length.setUint32(0, bytes.length);
  return { header, data: new Blob([length, bytes, rec.encrypted?.ciphertext ?? rec.blob!]) };
}
async function unpackMedia(data: Blob): Promise<StoredMediaRecord> {
  const start = readable(await data.slice(0, 4).arrayBuffer());
  if (start.byteLength < 4) {
    throw new Error('Anexo remoto inválido ou truncado.');
  }
  const len = new DataView(start.buffer, start.byteOffset, start.byteLength).getUint32(0);
  if (len > data.size - 4) {
    throw new Error('Cabeçalho de anexo remoto inválido.');
  }
  const head = JSON.parse(await data.slice(4, 4 + len).text()) as StoredMediaRecord & {
    encrypted?: { noteId: string; iv: string };
  };
  if (!head || typeof head !== 'object' || typeof head.id !== 'string' || !head.id) {
    throw new Error('Metadados de anexo remoto inválidos.');
  }
  const name = typeof head.name === 'string' && head.name ? head.name : 'arquivo';
  const rawMime = typeof head.mime === 'string' && head.mime ? head.mime : '';
  const mime =
    !rawMime || rawMime === 'application/octet-stream' ? inferMimeFromFilename(name) : rawMime;
  const payload = data.slice(4 + len, data.size, mime);
  const rec: StoredMediaRecord = {
    id: head.id,
    name,
    mime,
    size: typeof head.size === 'number' ? head.size : payload.size,
    createdAt: typeof head.createdAt === 'number' ? head.createdAt : Date.now(),
    ownerNoteId: typeof head.ownerNoteId === 'string' ? head.ownerNoteId : undefined,
  };
  if (head.encrypted && typeof head.encrypted.noteId === 'string' && typeof head.encrypted.iv === 'string') {
    rec.encrypted = {
      noteId: head.encrypted.noteId,
      iv: head.encrypted.iv,
      ciphertext: await payload.arrayBuffer(),
    };
  } else {
    const safeBlob = isSvgMedia(mime, name) ? await sanitizeSvgBlob(payload) : payload;
    rec.blob = safeBlob;
    rec.mime = safeBlob.type || mime;
    rec.size = safeBlob.size;
  }
  return rec;
}

/** `updatedAt` of the note a Drive file holds (0 when the file predates that property). */
const fileStamp = (f: DriveFile): number => Number(f.appProperties?.u) || 0;

/** Newest of several Drive files of the same thing; ties go to `current`, then to the lowest id. */
function newestFile(files: DriveFile[], current?: string): DriveFile {
  return files.reduce((best, f) => {
    const diff = fileStamp(f) - fileStamp(best);
    if (diff !== 0) return diff > 0 ? f : best;
    if (best.id === current) return best;
    return f.id === current || f.id < best.id ? f : best;
  });
}

/**
 * Sample page of a new install that nobody edited. Its ids are the same on every device and its
 * date is the install date, so by date alone it would beat pages really edited elsewhere.
 */
function isUntouchedSeed(n: Note): boolean {
  const seed = createSeedNotes().find((s) => s.id === n.id);
  return Boolean(seed && n.updatedAt - n.createdAt === seed.updatedAt - seed.createdAt);
}

interface InternalSyncOutcome {
  result: SyncResult;
  needsFollowUp: boolean;
}

interface QueuedSyncEntry {
  adapter: SyncAdapter;
  forceFull: boolean;
  mediaOnly: boolean;
  notesSynced: boolean;
  promise: Promise<SyncResult>;
  resolve: (r: SyncResult) => void;
  reject: (err: unknown) => void;
}

let activeSyncPromise: Promise<SyncResult> | null = null;
let queuedSync: QueuedSyncEntry | null = null;

function launchSyncChain(
  adapter: SyncAdapter,
  forceFull: boolean,
  mediaOnly: boolean,
  notesSynced: boolean,
): Promise<SyncResult> {
  const promise = (async (): Promise<SyncResult> => {
    let outcome = await runSync(adapter, { forceFull, mediaOnly, notesSynced });
    let followUps = 0;
    while (outcome.needsFollowUp && followUps < 2) {
      followUps += 1;
      const next = await runSync(adapter, { forceFull: false, mediaOnly, notesSynced });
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
      launchSyncChain(next.adapter, next.forceFull, next.mediaOnly, next.notesSynced).then(next.resolve, next.reject);
    }
  });

  activeSyncPromise = promise;
  return promise;
}

/**
 * One two-way sync pass. Calls arriving while a pass is already in flight are coalesced
 * into a guaranteed follow-up pass so edits made mid-sync are never dropped.
 */
export function syncWithDrive(adapter: SyncAdapter, opts?: SyncOptions): Promise<SyncResult> {
  const forceFull = Boolean(opts?.forceFull);
  const mediaOnly = Boolean(opts?.mediaOnly);
  const notesSynced = opts?.notesSynced !== false;
  if (!activeSyncPromise) {
    return launchSyncChain(adapter, forceFull, mediaOnly, notesSynced);
  }
  if (!queuedSync) {
    let resolve!: (r: SyncResult) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<SyncResult>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    queuedSync = { adapter, forceFull, mediaOnly, notesSynced, promise, resolve, reject };
  } else {
    queuedSync.adapter = adapter;
    queuedSync.forceFull = queuedSync.forceFull || forceFull;
    queuedSync.mediaOnly = mediaOnly;
    queuedSync.notesSynced = notesSynced;
  }
  return queuedSync.promise;
}

/** What is in a page's file is not a page that this version can read. */
class BrokenPage extends Error {
  constructor() {
    super('Página inválida no Drive. A cópia local foi mantida.');
  }
}

async function runSync(adapter: SyncAdapter, opts?: SyncOptions): Promise<InternalSyncOutcome> {
  const state = loadDriveState();
  if (!state.enabled) throw new Error('Sincronização desligada.');

  const result: SyncResult = { uploaded: 0, downloaded: 0, deletedLocal: 0, deletedRemote: 0, conflicts: 0 };
  let needsFollowUp = false;
  let remoteMutated = false;
  const extras: Record<string, string[]> = { ...state.extraNoteFiles };
  /**
   * What is agreed on even if what came does not get saved here. Otherwise, in the next pass a new page
   * would pass for one deleted on this device, and the old version of another for an edit.
   */
  let beforeApply: Pick<DriveSyncState, 'notes' | 'structure'> | undefined;
  /** One broken page does not hold the others, but the sync is not all right until it goes. */
  let broken: BrokenPage | undefined;

  try {
    if (state.encrypted) await openLockedFolder(state);
    let useFull =
      Boolean(opts?.forceFull) ||
      !state.changePageToken ||
      !state.metaFileId ||
      !state.remoteMedia ||
      !state.mediaVersions ||
      !state.studyScanned ||
      (state.notesSkipped && !opts?.mediaOnly) ||
      Date.now() - (state.lastFullSyncAt ?? 0) > FULL_SYNC_INTERVAL_MS;

    const remoteNotesFull = new Map<string, DriveFile>();
    const changedRemoteNotes = new Map<string, DriveFile | 'removed'>();
    let remoteStructureFull: DriveFile | undefined;
    let changedRemoteStructure: DriveFile | 'removed' | undefined;
    let remoteStudyFull: DriveFile | undefined;
    let changedRemoteStudy: DriveFile | 'removed' | undefined;
    let remoteMediaMap = new Map<string, string>(Object.entries(state.remoteMedia ?? {}));
    let mediaVersions = { ...state.mediaVersions };
    const removedMedia = new Set<string>();
    const noteUploads = new Set<string>();
    const unsettled = new Set<string>();
    function trackMedia(file: DriveFile) {
      const p = file.appProperties!;
      remoteMediaMap.set(p.id, file.id);
      mediaVersions[p.id] = { owner: p.owner ?? '', rev: p.rev ?? '' };
    }
    let nextPageToken = state.changePageToken ?? '';

    if (!useFull) {
      const delta = await listChanges(state.changePageToken!);
      if (!delta) {
        useFull = true;
      } else {
        const noteByFileId = new Map<string, string>();
        for (const [noteId, entry] of Object.entries(state.notes)) {
          noteByFileId.set(entry.f, noteId);
        }
        const mediaByFileId = new Map<string, string>();
        for (const [mediaId, fileId] of [...Object.entries(state.media), ...remoteMediaMap]) {
          mediaByFileId.set(fileId, mediaId);
        }
        const structureFileId = state.structure?.f;
        const noteFiles = new Map<string, DriveFile>();
        const removedNoteFiles = new Set<string>();
        const touchedNotes = new Set<string>();

        for (const change of delta.changes) {
          const isRemoved = Boolean(change.removed || change.file?.trashed || !change.file);
          if (
            (change.fileId === state.metaFileId && isRemoved) ||
            (!isRemoved && change.file?.name === META_NAME && change.file.id !== state.metaFileId)
          ) {
            useFull = true;
            break;
          }
          if (!isRemoved && change.file) {
            const p = change.file.appProperties ?? {};
            if (p.k === 'note' && p.id) {
              noteFiles.set(change.file.id, change.file);
              removedNoteFiles.delete(change.file.id);
              touchedNotes.add(p.id);
              noteByFileId.set(change.file.id, p.id);
            } else if (p.k === 'ws') {
              const known: DriveFile | undefined =
                changedRemoteStructure && changedRemoteStructure !== 'removed'
                  ? changedRemoteStructure
                  : changedRemoteStructure === undefined && state.structure
                    ? { id: state.structure.f, name: 'workspace.json', appProperties: { u: String(state.structure.u ?? 0) } }
                    : undefined;
              if (!known || known.id === change.file.id || newestFile([known, change.file], known.id) === change.file) {
                changedRemoteStructure = change.file;
              }
            } else if (p.k === 'study') {
              changedRemoteStudy = change.file;
            } else if (p.k === 'media' && p.id) {
              trackMedia(change.file);
              mediaByFileId.set(change.file.id, p.id);
            }
          } else {
            const noteId = noteByFileId.get(change.fileId);
            noteFiles.delete(change.fileId);
            removedNoteFiles.add(change.fileId);
            if (noteId) touchedNotes.add(noteId);
            if (
              typeof changedRemoteStructure === 'object'
                ? changedRemoteStructure.id === change.fileId
                : structureFileId && change.fileId === structureFileId
            ) {
              changedRemoteStructure = 'removed';
            }
            if (state.study && change.fileId === state.study.f) changedRemoteStudy = 'removed';
            const mediaId = mediaByFileId.get(change.fileId);
            if (mediaId) {
              removedMedia.add(mediaId);
              // Two devices may each have sent it, and the other copy is still there.
              if (remoteMediaMap.get(mediaId) === change.fileId) {
                remoteMediaMap.delete(mediaId);
                delete mediaVersions[mediaId];
              }
            }
          }
        }
        for (const id of touchedNotes) {
          const S = state.notes[id];
          const files = [...noteFiles.values()].filter((f) => f.appProperties?.id === id);
          if (S && !noteFiles.has(S.f) && !removedNoteFiles.has(S.f)) {
            files.push({ id: S.f, name: `note-${id}.json`, appProperties: { k: 'note', id, h: S.h, u: String(S.u ?? 0) } });
          }
          // Losing one of two copies is not losing the note, unless it was the one in use here.
          const chosen = files.length ? newestFile(files, S?.f) : undefined;
          changedRemoteNotes.set(id, chosen ?? 'removed');
          const others = new Set([...(extras[id] ?? []), ...files.map((f) => f.id)]);
          for (const f of removedNoteFiles) others.delete(f);
          if (chosen) others.delete(chosen.id);
          extras[id] = [...others];
        }
        nextPageToken = delta.newStartPageToken;
      }
    }

    if (!useFull && opts?.mediaOnly && Date.now() - (state.lastFullSyncAt ?? 0) > 60_000) {
      const snap = await adapter.getSnapshot();
      const used = mediaInUse(snap.notes);
      const here = await listMediaIds();
      for (const id of [...used.open, ...used.locked]) {
        if (!here.has(id) && !remoteMediaMap.has(id)) {
          useFull = true;
          break;
        }
      }
    }

    if (useFull) {
      // Capture startPageToken before listFiles so changes happening during listing are replayed next pass.
      nextPageToken = await getStartPageToken();
      const files = await listFiles();
      state.metaFileId = settingsOf(state, files).id;
      remoteMediaMap = new Map<string, string>();
      mediaVersions = {};
      const noteFiles = new Map<string, DriveFile[]>();
      const structureFiles: DriveFile[] = [];
      for (const f of files) {
        if (f.trashed) continue;
        const p = f.appProperties ?? {};
        if (p.k === 'note' && p.id) noteFiles.set(p.id, [...(noteFiles.get(p.id) ?? []), f]);
        else if (p.k === 'media' && p.id) trackMedia(f);
        else if (p.k === 'ws') structureFiles.push(f);
        // Two devices may each create study.json before seeing the other's; both stay in step
        // because merging is order-independent, so any fixed pick works.
        else if (p.k === 'study' && (!remoteStudyFull || f.id < remoteStudyFull.id)) remoteStudyFull = f;
      }
      if (structureFiles.length) remoteStructureFull = newestFile(structureFiles, state.structure?.f);
      for (const id of Object.keys(extras)) if (!noteFiles.has(id)) delete extras[id];
      for (const [id, copies] of noteFiles) {
        const S = state.notes[id];
        // The copy in use here is gone and only known old ones are left: the note was deleted.
        const onlyLeftovers =
          S && !copies.some((f) => f.id === S.f) && copies.every((f) => state.extraNoteFiles?.[id]?.includes(f.id));
        const chosen = onlyLeftovers ? undefined : newestFile(copies, S?.f);
        if (chosen) remoteNotesFull.set(id, chosen);
        extras[id] = copies.filter((f) => f !== chosen).map((f) => f.id);
      }
    }

    const finalUpserts: Note[] = [];

    if (!opts?.mediaOnly) {
    const snap0 = await adapter.getSnapshot();
    const { notes, structure } = snap0;
    const local = new Map(notes.map((n) => [n.id, n]));
    const ids = useFull
      ? new Set([...local.keys(), ...remoteNotesFull.keys(), ...Object.keys(state.notes)])
      : new Set([...local.keys(), ...changedRemoteNotes.keys(), ...Object.keys(state.notes)]);

    const getRemoteNote = (id: string): DriveFile | undefined => {
      if (useFull) return remoteNotesFull.get(id);
      if (changedRemoteNotes.has(id)) {
        const entry = changedRemoteNotes.get(id)!;
        return entry === 'removed' ? undefined : entry;
      }
      const S = state.notes[id];
      if (!S) return undefined;
      return { id: S.f, name: `note-${id}.json`, appProperties: { k: 'note', id, h: S.h } };
    };

    const pendingUpserts: Array<{ note: Note; rh: string; fileId: string }> = [];
    const pendingDeletes: string[] = [];

    const fetchNote = async (f: DriveFile): Promise<Note> => {
      const bytes = await downloadFile(f.id);
      if (!bytes) throw new Error('Página indisponível no Drive. Tente novamente.');
      const text = dec.decode(readable(bytes));
      let raw: Partial<Note> | undefined;
      try {
        raw = JSON.parse(text);
      } catch {
        // Cut in the middle.
      }
      const note = adapter.normalize(raw);
      if (!note || note.id !== f.appProperties?.id || (raw?.lock && !note.lock)) throw new BrokenPage();
      return note;
    };
    const ownNoteState = (id: string) =>
      Object.prototype.hasOwnProperty.call(state.notes, id) ? state.notes[id] : undefined;
    const push = async (n: Note, h: string, fileId?: string) => {
      const f = await uploadFile(
        `note-${n.id}.json`,
        { k: 'note', id: n.id, h, u: String(n.updatedAt) },
        enc.encode(JSON.stringify(n)),
        fileId,
      );
      state.notes[n.id] = { h, f, u: n.updatedAt };
      remoteMutated = true;
      noteUploads.add(n.id);
      result.uploaded += 1;
    };

    /** Old copies of a deleted note would bring it back on the next full listing. */
    const dropExtraFiles = async (id: string) => {
      for (const f of extras[id] ?? []) {
        await deleteFile(f);
        remoteMutated = true;
      }
      delete extras[id];
    };

    const compare = async (id: string) => {
      const L = local.get(id);
      const R = getRemoteNote(id);
      const S = ownNoteState(id);
      const lh = L ? noteHash(L, adapter.normalize) : '';
      const rh = R?.appProperties?.h ?? '';
      const localChanged = !S || lh !== S.h;
      const remoteChanged = !S || rh !== S.h;

      if (L && R) {
        if (lh === rh) {
          state.notes[id] = { h: lh, f: R.id, u: L.updatedAt };
        } else if (localChanged && !remoteChanged) {
          await push(L, lh, R.id);
        } else if (!localChanged && remoteChanged) {
          const n = await fetchNote(R);
          if (n) {
            pendingUpserts.push({ note: n, rh, fileId: R.id });
          }
        } else {
          // Both sides changed since last sync (or this device just connected): newest wins,
          // the other goes to version history.
          const remote = await fetchNote(R);
          const seed = !S && isUntouchedSeed(L);
          if (!seed) result.conflicts += 1;
          if (remote && (seed || remote.updatedAt > L.updatedAt)) {
            await adapter.keepConflictCopy(L, { side: 'local', isSeed: seed });
            pendingUpserts.push({ note: remote, rh, fileId: R.id });
          } else {
            if (remote) await adapter.keepConflictCopy(remote, { side: 'remote', isSeed: seed });
            await push(L, lh, R.id);
          }
        }
      } else if (L && !R) {
        if (S && !localChanged) {
          await dropExtraFiles(id);
          pendingDeletes.push(id);
        } else {
          await push(L, lh);
        }
      } else if (!L && R) {
        if (S && !remoteChanged) {
          await deleteFile(R.id);
          remoteMutated = true;
          await dropExtraFiles(id);
          delete state.notes[id];
          result.deletedRemote += 1;
        } else {
          const n = await fetchNote(R);
          if (n) {
            pendingUpserts.push({ note: n, rh, fileId: R.id });
          }
        }
      } else {
        await dropExtraFiles(id);
        delete state.notes[id];
      }
    };
    await pool([...ids], 4, async (id) => {
      try {
        await compare(id);
      } catch (err) {
        if (!(err instanceof BrokenPage)) throw err;
        broken = err;
        unsettled.add(id);
      }
    });

    // Folders and categories.
    const remoteStructure: DriveFile | undefined = useFull
      ? remoteStructureFull
      : changedRemoteStructure !== undefined
        ? changedRemoteStructure === 'removed'
          ? undefined
          : changedRemoteStructure
        : state.structure
          ? { id: state.structure.f, name: 'workspace.json', appProperties: { k: 'ws', h: state.structure.h } }
          : undefined;

    let pendingStructure: { value: WorkspaceStructure; h: string; f: string; u?: number } | undefined;
    const lsh = structureHash(adapter.normalizeStructure(structure) ?? structure);
    const rsh = remoteStructure?.appProperties?.h ?? '';

    const agreedStructure = state.structure;
    const pushStructure = async (s: WorkspaceStructure, h: string) => {
      const u = Date.now();
      const f = await uploadFile(
        'workspace.json',
        { k: 'ws', h, u: String(u) },
        enc.encode(JSON.stringify(s)),
        remoteStructure?.id,
      );
      state.structure = { h, f, u };
      remoteMutated = true;
    };
    const fetchStructure = async (): Promise<WorkspaceStructure | null> => {
      if (!remoteStructure) return null;
      const bytes = await downloadFile(remoteStructure.id);
      if (!bytes) return null;
      return adapter.normalizeStructure(JSON.parse(dec.decode(readable(bytes))));
    };

    if (!remoteStructure) {
      await pushStructure(structure, lsh);
    } else if (lsh !== rsh) {
      // Another file than the one in use here: two devices each created theirs, so both hold
      // folders the other lacks and they must be merged, not replaced.
      const otherFile = Boolean(state.structure && remoteStructure.id !== state.structure.f);
      const localChanged = !state.structure || otherFile || lsh !== state.structure.h;
      const remoteChanged = !state.structure || rsh !== state.structure.h;
      if (localChanged && !remoteChanged) {
        await pushStructure(structure, lsh);
      } else {
        const remote = await fetchStructure();
        if (remote) {
          if (localChanged) {
            const merge = <T extends { id: string }>(a: T[], b: T[]) => {
              const ids2 = new Set(a.map((x) => x.id));
              return [...a, ...b.filter((x) => !ids2.has(x.id))];
            };
            const merged = state.structure
              ? {
                  folders: merge(structure.folders, remote.folders),
                  categories: merge(structure.categories, remote.categories),
                }
              : {
                  folders: merge(remote.folders, structure.folders),
                  categories: merge(remote.categories, structure.categories),
                };
            const mh = structureHash(adapter.normalizeStructure(merged) ?? merged);
            await pushStructure(merged, mh);
            // Agreed on once it is here too.
            beforeApply = { notes: state.notes, structure: agreedStructure };
            pendingStructure = { value: merged, h: mh, f: state.structure!.f, u: state.structure!.u };
          } else {
            pendingStructure = { value: remote, h: rsh, f: remoteStructure.id, u: fileStamp(remoteStructure) };
          }
        }
      }
    } else {
      state.structure = { h: lsh, f: remoteStructure.id, u: fileStamp(remoteStructure) };
    }

    // Study progress: merging is order-independent, so both sides converge without conflicts.
    const remoteStudy: DriveFile | undefined = useFull
      ? remoteStudyFull
      : changedRemoteStudy !== undefined
        ? changedRemoteStudy === 'removed'
          ? undefined
          : changedRemoteStudy
        : state.study
          ? { id: state.study.f, name: STUDY_NAME, appProperties: { k: 'study', h: state.study.h } }
          : undefined;
    const pushStudy = async (data: StudySyncData, h: string, fileId?: string) => {
      const f = await uploadFile(STUDY_NAME, { k: 'study', h }, enc.encode(JSON.stringify(data)), fileId);
      state.study = { h, f };
      remoteMutated = true;
    };
    const localStudy = readStudySyncData();
    const lsth = studyHash(localStudy);
    const rsth = remoteStudy?.appProperties?.h ?? '';
    if (!remoteStudy) {
      state.study = undefined;
      if (!isStudySyncDataEmpty(localStudy)) await pushStudy(localStudy, lsth);
    } else if (lsth !== rsth) {
      const localChanged = !state.study || lsth !== state.study.h;
      const remoteChanged = !state.study || rsth !== state.study.h;
      if (localChanged && !remoteChanged) {
        await pushStudy(localStudy, lsth, remoteStudy.id);
      } else {
        const bytes = await downloadFile(remoteStudy.id);
        const remote = bytes
          ? normalizeStudySyncData(JSON.parse(dec.decode(readable(bytes))))
          : null;
        if (remote) {
          // Read again: reviews graded while Drive calls were in flight must be kept.
          const current = readStudySyncData();
          const merged = mergeStudySyncData(current, remote);
          const mh = studyHash(merged);
          if (mh !== studyHash(current)) writeStudySyncData(merged, 'sync');
          if (mh !== rsth) await pushStudy(merged, mh, remoteStudy.id);
          else state.study = { h: rsth, f: remoteStudy.id };
        }
      }
    } else {
      state.study = { h: lsth, f: remoteStudy.id };
    }

    // Mid-flight local edit guard: never clobber a note the user edited while Drive calls were in flight.
    const finalDeletes: string[] = [];
    let finalStructure: WorkspaceStructure | undefined;
    beforeApply = { notes: { ...state.notes }, structure: pendingStructure ? agreedStructure : state.structure };

    if (pendingUpserts.length || pendingDeletes.length || pendingStructure) {
      const snapNow = await adapter.getSnapshot();
      const latestLocal = new Map(snapNow.notes.map((n) => [n.id, n]));

      for (const item of pendingUpserts) {
        const initialL = local.get(item.note.id);
        const currentL = latestLocal.get(item.note.id);
        const editedMidFlight =
          Boolean(initialL) !== Boolean(currentL) ||
          (currentL && initialL && noteHash(currentL, adapter.normalize) !== noteHash(initialL, adapter.normalize));
        if (editedMidFlight) {
          needsFollowUp = true;
          unsettled.add(item.note.id);
          continue;
        }
        finalUpserts.push(item.note);
        state.notes[item.note.id] = { h: item.rh, f: item.fileId, u: item.note.updatedAt };
        result.downloaded += 1;
      }

      for (const id of pendingDeletes) {
        const initialL = local.get(id);
        const currentL = latestLocal.get(id);
        if (currentL && initialL && noteHash(currentL, adapter.normalize) !== noteHash(initialL, adapter.normalize)) {
          needsFollowUp = true;
          unsettled.add(id);
          continue;
        }
        finalDeletes.push(id);
        delete state.notes[id];
        result.deletedLocal += 1;
      }

      if (pendingStructure) {
        const latestSh = structureHash(adapter.normalizeStructure(snapNow.structure) ?? snapNow.structure);
        if (latestSh !== lsh) {
          // Folders changed here meanwhile, so the merge was not applied: forget it was agreed,
          // or the next pass would send the local folders over it and drop the remote ones.
          state.structure = agreedStructure;
          needsFollowUp = true;
        } else {
          finalStructure = pendingStructure.value;
          state.structure = { h: pendingStructure.h, f: pendingStructure.f, u: pendingStructure.u };
        }
      }
    }

    if (finalUpserts.length || finalDeletes.length || finalStructure) {
      const expected = new Map<string, string>();
      for (const id of [...finalUpserts.map((n) => n.id), ...finalDeletes]) {
        const n = local.get(id);
        expected.set(id, n ? noteHash(n, adapter.normalize) : '');
      }
      await adapter.apply({
        upserts: finalUpserts, deletes: finalDeletes, structure: finalStructure, expected, expectedStructure: lsh,
      });
    }
    beforeApply = undefined;
    }

    // The files of the pages, now that these are through. What was agreed on of one that changed on
    // Drive is not so any more.
    for (const [id, { rev }] of Object.entries(mediaVersions)) {
      if (state.mediaVersions?.[id]?.rev !== rev) delete state.media[id];
    }
    state.extraNoteFiles = Object.fromEntries(Object.entries(extras).filter(([, f]) => f.length));
    if (!needsFollowUp) {
      // With a broken page, everything is listed again: what it holds must not be taken for agreed on.
      state.changePageToken = broken ? undefined : nextPageToken || state.changePageToken;
    }
    if (useFull && !needsFollowUp) state.lastFullSyncAt = Date.now();
    if (useFull) state.studyScanned = true;
    if (!opts?.mediaOnly) state.saved = adapter.savedMark?.();
    state.notesSkipped = Boolean(opts?.mediaOnly);
    state.lastSyncAt = Date.now();
    state.lastError = undefined;
    const keep = () => {
      state.remoteMedia = Object.fromEntries(remoteMediaMap);
      state.mediaVersions = mediaVersions;
      const latest = loadDriveState();
      saveDriveState({
        ...latest,
        ...state,
        enabled: latest.enabled,
        authMode: latest.authMode ?? state.authMode,
        accountEmail: latest.accountEmail ?? state.accountEmail,
      });
    };
    // The pages are done, whatever comes of the files. With the app closed in the middle of a big one,
    // a page that was sent now and edited later would pass for one edited on two devices.
    keep();
    await syncFiles({
      state, remote: remoteMediaMap, versions: mediaVersions, removed: removedMedia,
      full: useFull, allowRemotePrune: !broken && (!opts?.mediaOnly || opts.notesSynced !== false),
      asked: Boolean(opts?.forceFull), conflicts: result.conflicts > 0,
      came: new Set(finalUpserts.map((n) => n.id)), sent: noteUploads, unsettled,
      pages: async () => new Map((await adapter.getSnapshot()).notes.map((n) => [n.id, n])),
      hurry: () => queuedSync !== null,
      send: (rec, { owner, rev }, fileId) => {
        const { header, data } = packMedia(rec);
        const key = hashText(`${fileId ?? ''}\n${header}`);
        const begun = state.uploads?.[rec.id];
        return uploadFile(
          `media-${rec.id}.bin`,
          { k: 'media', id: rec.id, rev, ...(owner ? { owner } : {}) },
          data,
          fileId,
          {
            uri: begun?.key === key ? begun.uri : undefined,
            save: (uri) => {
              const { [rec.id]: _, ...others } = state.uploads ?? {};
              state.uploads = uri ? { ...others, [rec.id]: { uri, key } } : others;
              // At once: the app may be closed before the sync ends.
              saveDriveState({ ...loadDriveState(), uploads: state.uploads });
            },
            pause: () => queuedSync !== null,
          },
        );
      },
      fetch: async (fileId) => {
        const data = await downloadBlob(fileId);
        if (!data) throw new Error('O arquivo não está mais no Drive.');
        return unpackMedia(data);
      },
      erase: deleteFile,
    }).finally(keep);
    if (broken) throw broken;

    return { result, needsFollowUp };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao sincronizar.';
    // Checkpoint any remote uploads/deletes that already landed on Drive, without advancing
    // changePageToken so remaining remote deltas are still replayed on the next pass.
    const latest = loadDriveState();
    if (latest.enabled) {
      if (remoteMutated) {
        saveDriveState({
          ...latest,
          notes: (beforeApply ?? state).notes,
          extraNoteFiles: Object.fromEntries(Object.entries(extras).filter(([, f]) => f.length)),
          structure: (beforeApply ?? state).structure,
          study: state.study,
          saved: adapter.savedMark?.() ?? latest.saved,
          lastError: message,
        });
      } else {
        saveDriveState({ ...latest, lastError: message });
      }
    }
    throw err;
  }
}

/* ───────────────────────── on-demand media download ───────────────────────── */

export type FetchDriveMediaStatus =
  | 'downloaded'
  | 'not-found'
  | 'disabled'
  | 'needs-auth'
  | 'error';

const ON_DEMAND_CONCURRENCY = 2;
const inFlightMediaFetches = new Map<string, Promise<FetchDriveMediaStatus>>();
const onDemandQueue: Array<() => void> = [];
let activeOnDemandCount = 0;

function acquireOnDemandSlot(): Promise<void> {
  if (activeOnDemandCount < ON_DEMAND_CONCURRENCY) {
    activeOnDemandCount += 1;
    return Promise.resolve();
  }
  return new Promise<void>((resolve) => {
    onDemandQueue.push(() => {
      activeOnDemandCount += 1;
      resolve();
    });
  });
}

function releaseOnDemandSlot(): void {
  activeOnDemandCount = Math.max(0, activeOnDemandCount - 1);
  const next = onDemandQueue.shift();
  if (next) next();
}

/**
 * Downloads a single missing media file directly from Google Drive (deduplicated per ID
 * and throttled to 2 concurrent downloads so mobile WebView stays responsive).
 */
export function fetchDriveMediaNow(mediaId: string): Promise<FetchDriveMediaStatus> {
  const existing = inFlightMediaFetches.get(mediaId);
  if (existing) return existing;

  const task = (async (): Promise<FetchDriveMediaStatus> => {
    await acquireOnDemandSlot();
    try {
      if ((await listMediaIds()).has(mediaId)) return 'downloaded';
      const state = loadDriveState();
      if (!state.enabled) return 'disabled';
      const fileId = state.remoteMedia?.[mediaId];
      if (!fileId) return 'not-found';

      try {
        await ensureDriveAccessToken();
      } catch (err) {
        return err instanceof DriveAuthError ? 'needs-auth' : 'error';
      }

      const blob = await downloadBlob(fileId);
      if (!blob) {
        const latest = loadDriveState();
        if (latest.remoteMedia?.[mediaId] === fileId) {
          const nextRemote = { ...latest.remoteMedia };
          delete nextRemote[mediaId];
          saveDriveState({ ...latest, remoteMedia: nextRemote });
        }
        return 'not-found';
      }

      const rec = await unpackMedia(blob);
      if (rec.id !== mediaId) {
        throw new Error('O arquivo no Drive não é o que a página usa.');
      }

      if (!(await listMediaIds()).has(mediaId)) {
        await putRawMediaRecords([rec]);
      }

      const latest = loadDriveState();
      const nextStuck = latest.stuck ? { ...latest.stuck } : undefined;
      if (nextStuck) delete nextStuck[mediaId];
      saveDriveState({
        ...latest,
        media: { ...latest.media, [mediaId]: fileId },
        ...(nextStuck ? { stuck: nextStuck } : {}),
      });
      return 'downloaded';
    } catch (err) {
      if (err instanceof DriveAuthError) return 'needs-auth';
      const why = err instanceof Error ? err.message : 'Falha ao baixar arquivo.';
      const latest = loadDriveState();
      if (latest.enabled) {
        const prev = latest.stuck?.[mediaId];
        if (!prev || prev.way === 'down') {
          saveDriveState({
            ...latest,
            stuck: {
              ...(latest.stuck ?? {}),
              [mediaId]: {
                name: prev?.name ?? 'Anexo',
                way: 'down',
                why,
                tries: (prev?.way === 'down' ? prev.tries : 0) + 1,
                next: Date.now() + 5 * 60_000,
              },
            },
          });
        }
      }
      return 'error';
    } finally {
      releaseOnDemandSlot();
    }
  })().finally(() => {
    inFlightMediaFetches.delete(mediaId);
  });

  inFlightMediaFetches.set(mediaId, task);
  return task;
}
