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
import {
  extractAllMediaIdsFromText,
  isSvgMedia,
  listAllRawMediaRecords,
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

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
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
  /** mediaId → Drive file id confirmed present both locally and remotely. */
  media: Record<string, string>;
  /** mediaId → Drive file id known to exist on Drive (even before local download). */
  remoteMedia?: Record<string, string>;
  mediaVersions?: Record<string, { owner: string; rev: string }>;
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
      };
    }
  } catch {
    /* fall through */
  }
  return { enabled: false, encrypted: false, notes: {}, media: {} };
}

function saveDriveState(state: DriveSyncState): void {
  localStorage.setItem(STATE_KEY, JSON.stringify(state));
}

/**
 * Forgets what was last agreed with Drive, as on a device that just connected. Needed when this
 * device starts a new workspace: with the old record, every page missing here would read as
 * "deleted on this device" and be erased from Drive and from the other devices.
 */
export function forgetDriveBaseline(): void {
  const state = loadDriveState();
  saveDriveState({
    ...state,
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
  });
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
  /** On the PC: the address of Google's page, for whoever closed it. */
  onAuthUrl?: (url: string) => void;
  signal?: AbortSignal;
}

/** Who is in now. An account that was just chosen keeps nothing of the last one. */
function saveAccount(authMode: DriveSyncState['authMode'], email: string | null | undefined, chosen = false): void {
  const prev = loadDriveState();
  saveDriveState({ ...prev, authMode, accountEmail: email || (chosen ? undefined : prev.accountEmail) });
}

interface PoreGoogleAuthPlugin {
  getAppInfo(): Promise<{
    available: boolean;
    packageName: string;
    sha1: string;
    connected: boolean;
    accountEmail: string | null;
  }>;
  /** Rejects with a `SignInRefusal` as its code. */
  connect(opts: { chooseAccount: boolean }): Promise<{
    ok: boolean;
    accessToken: string;
    expiresAt: number;
    accountEmail: string | null;
  }>;
  getToken(opts: { forceRefresh?: boolean }): Promise<{
    ok: boolean;
    accessToken?: string;
    expiresAt?: number;
    accountEmail?: string | null;
    needsAuth?: boolean;
    error?: string;
  }>;
  disconnect(): Promise<{ ok: boolean }>;
}

const PoreGoogleAuth = registerPlugin<PoreGoogleAuthPlugin>('PoreGoogleAuth');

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

async function signInOnAndroid({ chooseAccount = false }: SignInOptions): Promise<void> {
  const res = await PoreGoogleAuth.connect({ chooseAccount }).catch((err: { message?: string; code?: SignInRefusal }) => {
    throw new GoogleSignInError(err.message || 'O Google não respondeu.', err.code);
  });
  const exp = typeof res.expiresAt === 'number' ? res.expiresAt : Date.now() + 50 * 60 * 1000;
  writeTokenRecord({ token: res.accessToken, exp, mode: 'android', email: res.accountEmail || undefined });
  saveAccount('android', res.accountEmail, chooseAccount);
}

async function requestAndroidToken(forceRefresh: boolean): Promise<string> {
  if (!forceRefresh) {
    const cached = readTokenRecord();
    if (cached) return cached.token;
  }
  if (tokenRefreshInFlight) return tokenRefreshInFlight;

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
  });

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

function canUseBackendOrigin(): boolean {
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

async function backendFetch(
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
  if (tokenRefreshInFlight) return tokenRefreshInFlight;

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
  });

  tokenRefreshInFlight = task;
  return task;
}

async function signInOnPc({ chooseAccount = false, onAuthUrl, signal }: SignInOptions): Promise<void> {
  const giveUp = async () => {
    await cancelGoogleBackendConnect();
    return new GoogleSignInError('Login cancelado.', 'cancelled');
  };

  const startRes = await backendFetch('/__pore_google/connect', {
    method: 'POST',
    body: JSON.stringify({ chooseAccount }),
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
      waitRes = await backendFetch(`/__pore_google/wait?flowId=${encodeURIComponent(start.flowId)}`, { signal });
    } catch (err) {
      if (signal?.aborted) throw await giveUp();
      throw err instanceof Error ? err : new Error('Conexão interrompida durante o login.');
    }

    const wait = (await waitRes.json().catch(() => null)) as {
      ok?: boolean;
      status?: string;
      error?: string | null;
      code?: SignInRefusal | null;
      accountEmail?: string | null;
    } | null;
    if (!waitRes.ok || !wait?.ok) {
      throw new Error(wait?.error || 'Erro ao aguardar confirmação do Google.');
    }
    if (wait.status === 'done') {
      // What is kept here still opens the Drive of the account that was in before.
      localStorage.removeItem(TOKEN_KEY);
      await requestBackendToken(false);
      saveAccount('backend', wait.accountEmail, chooseAccount);
      return;
    }
    if (wait.status === 'cancelled') throw new GoogleSignInError(wait.error || 'Login cancelado.', 'cancelled');
    if (wait.status === 'error') {
      throw new GoogleSignInError(wait.error || 'Login com o Google não foi concluído.', wait.code);
    }
  }

  await cancelGoogleBackendConnect();
  throw new GoogleSignInError('O Google não respondeu a tempo.');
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
async function signInOnPage({ chooseAccount = false }: SignInOptions): Promise<void> {
  const clientId = getDriveClientId();
  if (!isValidClientId(clientId)) throw new GoogleSignInError('Falta registrar o pore. no Google.', 'unregistered');
  await loadGis();
  const oauth2 = (window as GisWindow).google?.accounts?.oauth2;
  if (!oauth2) throw new Error('Login do Google indisponível.');
  await new Promise<void>((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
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
}

/** Signs in with what there is here. Must run from a click. */
export async function signInWithGoogle(opts: SignInOptions = {}): Promise<void> {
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

export class DriveAuthError extends Error {}

/** The app's registration at Google has the Drive switched off. */
export class DriveOffError extends Error {
  /** Where to switch it on. */
  readonly url: string;
  constructor(activationUrl = '') {
    super('O registro do pore. no Google está com o Drive desligado.');
    // It came from the network and goes into a link: only a page of Google's will do.
    this.url = /^https:\/\/console\.(cloud|developers)\.google\.com\//.test(activationUrl)
      ? activationUrl
      : 'https://console.cloud.google.com/apis/library/drive.googleapis.com';
  }
}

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

async function driveFetch(
  url: string,
  init: RequestInit = {},
  allowStatuses: number[] = [404],
): Promise<Response> {
  let token = await ensureDriveAccessToken();
  let res = await fetch(url, {
    ...init,
    headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
  });

  // Drive asks heavy syncs to slow down. Without waiting, one refusal among hundreds of
  // files would restart the whole pass from zero.
  for (let attempt = 0; attempt < 4 && (await shouldRetry(res, init.method)); attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt + Math.random() * 250));
    res = await fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
  }

  if (res.status === 401) {
    localStorage.removeItem(TOKEN_KEY);
    token = await ensureDriveAccessToken({ forceRefresh: true });
    res = await fetch(url, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      throw new DriveAuthError('Conexão com o Google expirou.');
    }
  }

  if (!res.ok && !allowStatuses.includes(res.status)) {
    const { error } = (await res.json().catch(() => ({}))) as {
      error?: {
        message?: string;
        errors?: { reason?: string }[];
        details?: { reason?: string; metadata?: { activationUrl?: string } }[];
      };
    };
    const detail = error?.message ?? '';
    if (res.status === 403) {
      const off = error?.details?.find((d) => d.reason === 'SERVICE_DISABLED');
      if (off || error?.errors?.some((e) => e.reason === 'accessNotConfigured')) {
        throw new DriveOffError(off?.metadata?.activationUrl);
      }
      if (/quota|storage/i.test(detail)) throw new Error('Seu Google Drive está sem espaço.');
    }
    throw new Error(`Google Drive respondeu ${res.status}${detail ? `: ${detail}` : ''}`);
  }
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

async function downloadFile(fileId: string): Promise<ArrayBuffer | null> {
  const res = await driveFetch(`${API}/files/${encodeURIComponent(fileId)}?alt=media`);
  if (res.status === 404) return null;
  return res.arrayBuffer();
}

async function uploadFile(
  name: string,
  appProperties: Record<string, string>,
  bytes: ArrayBuffer | Bytes,
  fileId?: string,
): Promise<string> {
  const boundary = `pore${Math.random().toString(36).slice(2)}`;
  const meta = fileId ? { appProperties } : { name, parents: ['appDataFolder'], appProperties };
  const body = new Blob([
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n`,
    `--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`,
    bytes,
    `\r\n--${boundary}--`,
  ]);
  const url = fileId
    ? `${UPLOAD}/files/${encodeURIComponent(fileId)}?uploadType=multipart&fields=id`
    : `${UPLOAD}/files?uploadType=multipart&fields=id`;
  const res = await driveFetch(url, {
    method: fileId ? 'PATCH' : 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  });
  if (res.status === 404 && fileId) return uploadFile(name, appProperties, bytes);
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
  return new Promise((resolve, reject) => {
    const tx = db.transaction('kv', mode);
    const req = fn(tx.objectStore('kv'));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
  });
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
    enabled: true,
    encrypted: meta.encrypted,
    metaFileId,
    changePageToken: undefined,
    lastFullSyncAt: undefined,
    lastError: undefined,
    notes: {},
    extraNoteFiles: undefined,
    structure: undefined,
    study: undefined,
    studyScanned: false,
    media: {},
    remoteMedia: undefined,
  });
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

/** Short stable hash (FNV-1a, 53-bit) of a string. */
export function hashText(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).slice(0, 14);
}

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

export interface SyncAdapter {
  getSnapshot: () => Promise<{ notes: Note[]; structure: WorkspaceStructure }>;
  apply: (changes: { upserts: Note[]; deletes: string[]; structure?: WorkspaceStructure;
    media: StoredMediaRecord[]; expected: Map<string, string>; expectedStructure: string }) => Promise<void>;
  /** Keeps the losing side of a conflict in the note's version history. */
  keepConflictCopy: (
    note: Note,
    meta?: { side: 'local' | 'remote'; isSeed?: boolean },
  ) => Promise<void>;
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
}

async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const run = async () => {
    while (i < items.length) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
}

function packMedia(rec: StoredMediaRecord, payload: Bytes): Bytes {
  const header = enc.encode(
    JSON.stringify({
      id: rec.id,
      name: rec.name,
      mime: rec.mime,
      size: rec.size,
      createdAt: rec.createdAt,
      ownerNoteId: rec.ownerNoteId,
      encrypted: rec.encrypted ? { noteId: rec.encrypted.noteId, iv: rec.encrypted.iv } : undefined,
    }),
  );
  const out = new Uint8Array(4 + header.length + payload.length);
  new DataView(out.buffer).setUint32(0, header.length);
  out.set(header, 4);
  out.set(payload, 4 + header.length);
  return out;
}
async function unpackMedia(data: Bytes): Promise<StoredMediaRecord> {
  if (data.byteLength < 4) {
    throw new Error('Anexo remoto inválido ou truncado.');
  }
  const len = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
  if (len > data.byteLength - 4) {
    throw new Error('Cabeçalho de anexo remoto inválido.');
  }
  const head = JSON.parse(dec.decode(data.subarray(4, 4 + len))) as StoredMediaRecord & {
    encrypted?: { noteId: string; iv: string };
  };
  if (!head || typeof head !== 'object' || typeof head.id !== 'string' || !head.id) {
    throw new Error('Metadados de anexo remoto inválidos.');
  }
  const payload = data.slice(4 + len);
  const name = typeof head.name === 'string' && head.name ? head.name : 'arquivo';
  const mime = typeof head.mime === 'string' && head.mime ? head.mime : 'application/octet-stream';
  const rec: StoredMediaRecord = {
    id: head.id,
    name,
    mime,
    size: typeof head.size === 'number' ? head.size : payload.byteLength,
    createdAt: typeof head.createdAt === 'number' ? head.createdAt : Date.now(),
    ownerNoteId: typeof head.ownerNoteId === 'string' ? head.ownerNoteId : undefined,
  };
  if (head.encrypted && typeof head.encrypted.noteId === 'string' && typeof head.encrypted.iv === 'string') {
    rec.encrypted = { noteId: head.encrypted.noteId, iv: head.encrypted.iv, ciphertext: payload.buffer };
  } else {
    const rawBlob = new Blob([payload], { type: mime });
    const safeBlob = isSvgMedia(mime, name) ? await sanitizeSvgBlob(rawBlob) : rawBlob;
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
  promise: Promise<SyncResult>;
  resolve: (r: SyncResult) => void;
  reject: (err: unknown) => void;
}

let activeSyncPromise: Promise<SyncResult> | null = null;
let queuedSync: QueuedSyncEntry | null = null;

function launchSyncChain(adapter: SyncAdapter, forceFull: boolean): Promise<SyncResult> {
  const promise = (async (): Promise<SyncResult> => {
    let outcome = await runSync(adapter, { forceFull });
    let followUps = 0;
    while (outcome.needsFollowUp && followUps < 2) {
      followUps += 1;
      const next = await runSync(adapter, { forceFull: false });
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
      launchSyncChain(next.adapter, next.forceFull).then(next.resolve, next.reject);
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
  if (!activeSyncPromise) {
    return launchSyncChain(adapter, forceFull);
  }
  if (!queuedSync) {
    let resolve!: (r: SyncResult) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<SyncResult>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    queuedSync = { adapter, forceFull, promise, resolve, reject };
  } else {
    queuedSync.adapter = adapter;
    queuedSync.forceFull = queuedSync.forceFull || forceFull;
  }
  return queuedSync.promise;
}

async function runSync(adapter: SyncAdapter, opts?: SyncOptions): Promise<InternalSyncOutcome> {
  const state = loadDriveState();
  if (!state.enabled) throw new Error('Sincronização desligada.');

  const result: SyncResult = { uploaded: 0, downloaded: 0, deletedLocal: 0, deletedRemote: 0, conflicts: 0 };
  let needsFollowUp = false;

  try {
    if (state.encrypted) await openLockedFolder(state);
    let useFull =
      Boolean(opts?.forceFull) ||
      !state.changePageToken ||
      !state.metaFileId ||
      !state.remoteMedia ||
      !state.mediaVersions ||
      !state.studyScanned ||
      Date.now() - (state.lastFullSyncAt ?? 0) > FULL_SYNC_INTERVAL_MS;

    const remoteNotesFull = new Map<string, DriveFile>();
    const extras: Record<string, string[]> = { ...state.extraNoteFiles };
    const changedRemoteNotes = new Map<string, DriveFile | 'removed'>();
    let remoteStructureFull: DriveFile | undefined;
    let changedRemoteStructure: DriveFile | 'removed' | undefined;
    let remoteStudyFull: DriveFile | undefined;
    let changedRemoteStudy: DriveFile | 'removed' | undefined;
    let remoteMediaMap = new Map<string, string>(Object.entries(state.remoteMedia ?? {}));
    let mediaVersions = { ...state.mediaVersions };
    const noteUploads = new Set<string>();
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
        for (const [mediaId, fileId] of remoteMediaMap.entries()) {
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
            if (mediaId) remoteMediaMap.delete(mediaId);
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
      const raw = JSON.parse(dec.decode(readable(bytes)));
      const note = adapter.normalize(raw);
      if (!note || note.id !== f.appProperties?.id || (raw.lock && !note.lock)) {
        throw new Error('Página inválida no Drive. A cópia local foi mantida.');
      }
      return note;
    };
    const push = async (n: Note, h: string, fileId?: string) => {
      const f = await uploadFile(
        `note-${n.id}.json`,
        { k: 'note', id: n.id, h, u: String(n.updatedAt) },
        enc.encode(JSON.stringify(n)),
        fileId,
      );
      state.notes[n.id] = { h, f, u: n.updatedAt };
      noteUploads.add(n.id);
      result.uploaded += 1;
    };

    /** Old copies of a deleted note would bring it back on the next full listing. */
    const dropExtraFiles = async (id: string) => {
      for (const f of extras[id] ?? []) await deleteFile(f);
      delete extras[id];
    };

    await pool([...ids], 4, async (id) => {
      const L = local.get(id);
      const R = getRemoteNote(id);
      const S = state.notes[id];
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
    let finalUpserts: Note[] = [];
    let finalDeletes: string[] = [];
    let finalStructure: WorkspaceStructure | undefined;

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

    // Media sync BEFORE adapter.apply so incoming notes render images on first paint.
    const latestSnapshot = await adapter.getSnapshot();
    const finalNotes = new Map(latestSnapshot.notes.map((n) => [n.id, n]));
    for (const id of finalDeletes) finalNotes.delete(id);
    for (const n of finalUpserts) finalNotes.set(n.id, n);

    const referenced = new Set<string>();
    for (const n of finalNotes.values()) {
      for (const m of extractAllMediaIdsFromText(`${n.content}\n${n.icon ?? ''}`)) referenced.add(m);
    }

    // IDs survive PIN changes. Track the encryption revision as well as the owner.
    const incoming = new Set(finalUpserts.map(n => n.id));
    const changedMedia = new Set<string>();
    for (const [id, meta] of Object.entries(mediaVersions)) {
      if (meta.owner && finalNotes.has(meta.owner)) referenced.add(id);
      if (meta.rev && state.mediaVersions?.[id]?.rev !== meta.rev) changedMedia.add(id);
    }
    const fetched: StoredMediaRecord[] = [];
    const owner = (r: StoredMediaRecord) => r.encrypted?.noteId ?? r.ownerNoteId ?? '';
    if (useFull || noteUploads.size || incoming.size || changedMedia.size ||
        [...referenced].some(id => !state.media[id] || !remoteMediaMap.has(id))) {
      const records = await listAllRawMediaRecords();
      const localMedia = new Map(records.map(r => [r.id, r]));
      const revision = (r: StoredMediaRecord) => r.encrypted ? hashText(r.encrypted.iv) : 'plain';
      const toUpload = records.filter(r => {
        const oid = owner(r);
        if (!referenced.has(r.id) && !finalNotes.has(oid)) return false;
        if (incoming.has(oid) || (!r.blob && !r.encrypted)) return false;
        if (!remoteMediaMap.has(r.id)) return true;
        const remote = mediaVersions[r.id];
        if (remote?.rev === revision(r)) return false;
        if (changedMedia.has(r.id) && !noteUploads.has(oid)) return false;
        return !remote?.rev || noteUploads.has(oid) || Boolean(r.encrypted && remote.rev === 'plain');
      });
      await pool(toUpload, 3, async r => {
        const oid = owner(r);
        if (finalNotes.get(oid)?.lock && !r.encrypted) throw new Error('Anexo sem proteção. Envio interrompido.');
        const payload = r.encrypted ? new Uint8Array(r.encrypted.ciphertext) : new Uint8Array(await r.blob!.arrayBuffer());
        const packed = packMedia(r, payload);
        const rev = revision(r);
        const fid = await uploadFile('media-' + r.id + '.bin',
          { k: 'media', id: r.id, rev, ...(oid ? { owner: oid } : {}) },
          packed, remoteMediaMap.get(r.id));
        mediaVersions[r.id] = { owner: oid, rev };
        remoteMediaMap.set(r.id, fid);
        state.media[r.id] = fid;
      });

      const toDownload = [...referenced].filter(id => {
        if (!remoteMediaMap.has(id)) return false;
        const record = localMedia.get(id);
        if (!record) return true;
        const remote = mediaVersions[id];
        return Boolean(remote?.rev && remote.rev !== revision(record) &&
          (incoming.has(remote.owner) || changedMedia.has(id)));
      });
      await pool(toDownload, 3, async id => {
        const fileId = remoteMediaMap.get(id)!;
        const bytes = await downloadFile(fileId);
        if (!bytes) throw new Error('Anexo ausente no Drive. Tente sincronizar novamente.');
        const rec = await unpackMedia(readable(bytes));
        if (rec.id !== id || (finalNotes.get(owner(rec))?.lock && !rec.encrypted)) {
          throw new Error('Anexo incompatível com a página. Sincronização interrompida.');
        }
        fetched.push(rec);
        state.media[id] = fileId;
      });
      for (const id of referenced) {
        const fid = remoteMediaMap.get(id);
        if (fid && localMedia.has(id)) state.media[id] = fid;
      }
    }
    state.mediaVersions = mediaVersions;
    if (finalUpserts.length || finalDeletes.length || finalStructure || fetched.length) {
      const expected = new Map<string, string>();
      for (const id of [...finalUpserts.map(n => n.id), ...finalDeletes, ...fetched.map(owner)]) {
        const n = local.get(id);
        expected.set(id, n ? noteHash(n, adapter.normalize) : '');
      }
      await adapter.apply({ upserts: finalUpserts, deletes: finalDeletes, structure: finalStructure,
        media: fetched, expected, expectedStructure: lsh });
    }

    state.extraNoteFiles = Object.fromEntries(Object.entries(extras).filter(([, f]) => f.length));
    state.remoteMedia = Object.fromEntries(remoteMediaMap.entries());
    if (!needsFollowUp) {
      state.changePageToken = nextPageToken || state.changePageToken;
    }
    if (useFull && !needsFollowUp) state.lastFullSyncAt = Date.now();
    if (useFull) state.studyScanned = true;
    state.lastSyncAt = Date.now();
    state.lastError = undefined;

    const latest = loadDriveState();
    saveDriveState({
      ...latest,
      ...state,
      enabled: latest.enabled,
      authMode: latest.authMode ?? state.authMode,
      accountEmail: latest.accountEmail ?? state.accountEmail,
    });

    return { result, needsFollowUp };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao sincronizar.';
    // Keep the last agreed state: a partial run is simply redone next time.
    const latest = loadDriveState();
    if (latest.enabled) saveDriveState({ ...latest, lastError: message });
    throw err;
  }
}
