/**
 * The person's account: one sign-in with Google opens it, or makes it. The texts go to the server of
 * the pore., and the pictures and files to the person's own Drive.
 */
import { disconnectMirrorDirectory } from './desktopSync';
import { logDiagnostic } from './diagnostics';
import {
  disableDriveSync,
  DRIVE_SCOPE,
  enableDriveSync,
  getBackendGoogleStatus,
  getDriveClientId,
  isAndroidDriveRuntime,
  isValidClientId,
  loadDriveState,
  pauseDriveSync,
  resumeDriveSync,
  signInWithGoogle,
  takeDriveToken,
  type SignInOptions,
} from './driveSync';
import { disconnectGoogleCalendar } from './googleCalendar';
import { disconnectGoogleMail } from './googleMail';
import { whenWritesSettled } from './persistence';
import {
  adoptSession,
  createNonce,
  deleteSupabaseAccount,
  disableSupabaseSync,
  enterWithGoogleProof,
  finishGooglePage,
  forgetOwner,
  googlePageUrl,
  isBackFromGoogle,
  OtherAccountError,
  supabaseSettled,
  takesGoogle,
} from './supabaseSync';

/** Someone who came with Google and is not who the notes here belong to: the person decides. */
export interface Newcomer {
  error: OtherAccountError;
  /** Whether Google let the app have the Drive folder too. */
  drive: boolean;
}

/** How it ended: in, with a question to answer, or gone to Google's page. */
export type Entry = { newcomer?: Newcomer; leaving?: boolean };

/** Whether one sign-in with Google is enough here. */
export async function accountsOpen(): Promise<boolean> {
  if (isAndroidDriveRuntime() && !isValidClientId(getDriveClientId())) return false;
  return takesGoogle();
}

/** Off, unless Google let the app have the folder. The account is in either way. */
async function turnDriveOn(allowed: boolean): Promise<void> {
  if (!allowed) return;
  try {
    await enableDriveSync();
  } catch (err) {
    logDiagnostic('warn', 'auth', `Drive ficou desligado: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** In a browser: to Google's page and back. `email`: only for the Drive of who is in already. */
export async function goToGoogle(email?: string): Promise<void> {
  const { origin, pathname } = window.location;
  window.location.assign(await googlePageUrl(`${origin}${pathname}`, DRIVE_SCOPE, email));
}

/** Whether signing in is by leaving the app for Google's page. */
export async function entersByPage(): Promise<boolean> {
  return !isAndroidDriveRuntime() && !(await getBackendGoogleStatus()).available;
}

export async function enterAccount(opts: Pick<SignInOptions, 'onAuthUrl' | 'signal'> = {}): Promise<Entry> {
  if (await entersByPage()) {
    await goToGoogle();
    return { leaving: true };
  }
  const { raw, hashed } = await createNonce();
  const wasOn = await pauseDriveSync();
  const before = loadDriveState().accountEmail;
  let drive = false;
  try {
    const google = await signInWithGoogle({ ...opts, chooseAccount: true, nonce: hashed });
    drive = google.drive;
    if (!google.idToken) throw new Error('O Google não disse qual é a conta. Tente entrar de novo.');
    await enterWithGoogleProof(google.idToken, raw);
  } catch (err) {
    if (err instanceof OtherAccountError) return { newcomer: { error: err, drive } };
    // It goes on as it was, if it is still of the same person.
    if (wasOn && loadDriveState().accountEmail === before) resumeDriveSync();
    throw err;
  }
  await turnDriveOn(drive);
  return {};
}

/** What came of Google's page, when the browser is back from it. */
let arrival: (Entry & { error?: Error }) | null = null;

/** Before the app is on screen, so that it opens already in the account. */
export async function arriveFromGoogle(): Promise<void> {
  const { search, pathname, hash } = window.location;
  if (!isBackFromGoogle(search)) return;
  const wasOn = await pauseDriveSync();
  const before = loadDriveState().accountEmail;
  try {
    const { session, driveToken } = await finishGooglePage(search);
    if (driveToken) takeDriveToken(driveToken, session.email);
    // Back only for a new key: what was agreed on with this Drive still holds.
    if (wasOn && driveToken && before === session.email) resumeDriveSync();
    else await turnDriveOn(Boolean(driveToken));
    arrival = {};
  } catch (err) {
    if (err instanceof OtherAccountError) arrival = { newcomer: { error: err, drive: Boolean(err.driveToken) } };
    else {
      if (wasOn) resumeDriveSync();
      arrival = { error: err instanceof Error ? err : new Error(String(err)) };
    }
  }
  // The code is spent, and should not stay in the address.
  window.history.replaceState(window.history.state, '', pathname + hash);
}

export const hasArrival = () => arrival !== null;

export const getArrival = () => arrival;

/** Once it is on screen. Not in the reading: React may start to draw a window and throw it away. */
export function arrivalTold(): void {
  arrival = null;
}

/** Both accounts are of the same person: the notes here go into the one that came. */
export async function joinNotes({ error, drive }: Newcomer): Promise<void> {
  await supabaseSettled();
  adoptSession(error.session);
  if (error.driveToken) takeDriveToken(error.driveToken, error.session.email);
  await turnDriveOn(drive);
}

/** Someone else's turn: what was here goes, and theirs comes. The app starts again after this. */
export async function startWithTheirs(newcomer: Newcomer, emptyWorkspace: () => Promise<void>): Promise<void> {
  await emptyDevice(emptyWorkspace);
  await joinNotes(newcomer);
}

/** Not in after all. The notes here stay with who they are of. */
export async function turnAway(): Promise<void> {
  await disableDriveSync();
}

/** What is of the person besides the notes. How the app looks stays, as it is of the device. */
const PERSONAL = /^pore\.(study|ai|activity|calendar\.(fired|nativeScheduled|lastCheck)|pinAttempts|dictionary|backup|active)\b/;

async function emptyDevice(emptyWorkspace: () => Promise<void>): Promise<void> {
  await supabaseSettled();
  // First, or the notes of the next person would go to the folder of this one.
  await disconnectMirrorDirectory();
  await disconnectGoogleCalendar();
  await disconnectGoogleMail();
  await emptyWorkspace();
  await whenWritesSettled();
  for (const key of Object.keys(localStorage)) if (PERSONAL.test(key)) localStorage.removeItem(key);
}

/** Out of the account. `emptyWorkspace`: and the notes go from this device too. */
export async function leaveAccount(emptyWorkspace?: () => Promise<void>): Promise<void> {
  await disableSupabaseSync();
  await pauseDriveSync();
  await disableDriveSync();
  if (!emptyWorkspace) return;
  await emptyDevice(emptyWorkspace);
  forgetOwner();
}

/** Every text of the account goes from the cloud, for good. What is on this device stays. */
export async function eraseAccount(): Promise<void> {
  await deleteSupabaseAccount();
  await pauseDriveSync();
  await disableDriveSync();
}
