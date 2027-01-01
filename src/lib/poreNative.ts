import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { WidgetEntry, WidgetPacket } from './homeWidgets';

export interface SharedNativeImage {
  name: string;
  mimeType: string;
  base64: string;
}

export type InboundNativeAction =
  | {
      kind: 'shortcut';
      target: 'new_note' | 'quick_capture' | 'my_day' | 'calendar' | 'voice_note' | 'finances' | 'subscriptions' | 'events';
    }
  | {
      kind: 'share';
      title?: string;
      text?: string;
      images?: SharedNativeImage[];
    }
  | {
      kind: 'reminder_open';
      noteId: string;
      itemId: string;
      date: string;
    };

export interface NativeScheduledReminderInput {
  id: string;
  triggerAtMs: number;
  title: string;
  body: string;
  noteId: string;
  itemId: string;
  date: string;
}

interface PoreNativePluginContract {
  drainInboundActions(): Promise<{ items: InboundNativeAction[] }>;
  ensureAudioPermission(): Promise<{ granted: boolean }>;
  ensureNotificationPermission(): Promise<{ granted: boolean }>;
  showReminderNotification(options: {
    id: string;
    title: string;
    body: string;
    noteId: string;
    itemId: string;
    date: string;
  }): Promise<{ ok: boolean }>;
  syncScheduledReminders(options: {
    reminders: NativeScheduledReminderInput[];
  }): Promise<{ scheduled: number; ids?: string[] }>;
  // Field names must match PoreNativePlugin's widget methods (checked by tests/nativeBridge.test.ts).
  updateHomeWidgets(options: { packet: string; settled: string[] }): Promise<void>;
  saveWidgetIcons(options: { icons: Record<string, string> }): Promise<void>;
  readWidgetInbox(): Promise<{ entries: WidgetEntry[] }>;
  getBiometricStatus(options?: { noteId?: string }): Promise<{
    available: boolean;
    hasSecret: boolean;
  }>;
  saveBiometricSecret(options: {
    noteId: string;
    secret: string;
    title?: string;
  }): Promise<{ ok: boolean; error?: string }>;
  unlockWithBiometric(options: {
    noteId: string;
    title?: string;
  }): Promise<{ ok: boolean; secret?: string; cancelled?: boolean; error?: string }>;
  clearBiometricSecret(options: { noteId: string }): Promise<{ ok: boolean }>;
  // Field names must match PoreNativePlugin's *SaveFile methods (checked by tests/nativeBridge.test.ts).
  beginSaveFile(): Promise<{ token: string }>;
  appendSaveFile(options: { token: string; dataBase64: string }): Promise<void>;
  finishSaveFile(options: {
    token: string;
    filename: string;
    mimeType: string;
  }): Promise<{ saved: boolean; shared?: boolean; filename?: string; uri?: string }>;
  cancelSaveFile(options: { token: string }): Promise<void>;
  // Field names must match PoreNativePlugin's *Cop(y|ies) methods (checked by tests/nativeBridge.test.ts).
  listCopies(): Promise<{ available: boolean; copies: { name: string; size: number }[] }>;
  keepCopy(options: { token: string; filename: string }): Promise<void>;
  readCopy(options: { filename: string; offset: number; length: number }): Promise<{ dataBase64: string }>;
  removeCopies(options: { filenames: string[] }): Promise<void>;
  // Field names must match PoreNativePlugin.setBackHandler (checked by tests/nativeBridge.test.ts).
  setBackHandler(options: { enabled: boolean }): Promise<void>;
  // Field names must match PoreNativePlugin.setReading (checked by tests/nativeBridge.test.ts).
  setReading(options: { keepAwake: boolean; fullScreen: boolean }): Promise<void>;
  // Field names must match PoreNativePlugin.setFrame (checked by tests/nativeBridge.test.ts).
  setFrame(options: { color: string; dark: boolean }): Promise<void>;
  // Field names must match PoreNativePlugin.setSecureScreen (checked by tests/nativeBridge.test.ts).
  setSecureScreen(options: { enabled: boolean }): Promise<void>;
  // Field names must match PoreNativePlugin.printPage (checked by tests/nativeBridge.test.ts).
  printPage(options: { title: string }): Promise<void>;
  addListener(
    eventName: 'inboundAction',
    listenerFunc: (action: InboundNativeAction) => void,
  ): Promise<PluginListenerHandle>;
  addListener(eventName: 'homeScreenEntry', listenerFunc: () => void): Promise<PluginListenerHandle>;
}

export const PoreNative = registerPlugin<PoreNativePluginContract>('PoreNative');

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

let reportedBackHandling: boolean | null = null;
let reportedSecureScreen: boolean | null = null;

/**
 * Tells Android whether the page has a use for back right now (something to
 * close, an earlier page to return to). The app only takes the back gesture
 * while it does; otherwise the system handles back itself and can play the
 * predictive back-to-home animation. Sends only changes.
 */
export function reportNativeBackHandling(canHandle: boolean): void {
  if (!isNativeAndroid() || reportedBackHandling === canHandle) return;
  reportedBackHandling = canHandle;
  PoreNative.setBackHandler({ enabled: canHandle }).catch(() => {
    // Native keeps taking every back (the old behaviour); retry on the next change.
    reportedBackHandling = null;
  });
}

/** While a book is read: keeps the screen on and takes the status bar away, as asked. */
export function setNativeReading(options: { keepAwake: boolean; fullScreen: boolean }): void {
  if (!isNativeAndroid()) return;
  PoreNative.setReading({ keepAwake: options.keepAwake, fullScreen: options.fullScreen }).catch(() => {
    // The book reads the same; the screen just sleeps when it always did.
  });
}

/** Paints what Android draws around the page: `color` beside it, and a clock that shows on it. */
export function setNativeFrame(options: { color: string; dark: boolean }): void {
  if (!isNativeAndroid()) return;
  PoreNative.setFrame({ color: options.color, dark: options.dark }).catch(() => {
    // The page is the same; around it stay the phone's own colours.
  });
}

/** Prevents Android recents thumbnails and screenshots while viewing sensitive unlocked notes. */
export function setNativeSecureScreen(enabled: boolean): void {
  if (!isNativeAndroid() || reportedSecureScreen === enabled) return;
  reportedSecureScreen = enabled;
  PoreNative.setSecureScreen({ enabled }).catch(() => {
    reportedSecureScreen = null;
  });
}

/** Opens the print window of the system, where a page can also be saved as PDF. */
export async function printPage(title: string): Promise<boolean> {
  if (!isNativeAndroid()) {
    window.print();
    return true;
  }
  return PoreNative.printPage({ title: title.trim() || 'pore.' }).then(
    () => true,
    () => false,
  );
}

export async function ensureNativeAudioPermission(): Promise<boolean> {
  if (!isNativeAndroid()) return true;
  try {
    const res = await PoreNative.ensureAudioPermission();
    return Boolean(res.granted);
  } catch {
    return true;
  }
}

export async function ensureNativeNotificationPermission(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await PoreNative.ensureNotificationPermission();
    return Boolean(res.granted);
  } catch {
    return false;
  }
}

export async function showNativeReminderNotification(options: {
  id: string;
  title: string;
  body: string;
  noteId: string;
  itemId: string;
  date: string;
}): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await PoreNative.showReminderNotification(options);
    return Boolean(res.ok);
  } catch {
    return false;
  }
}

/** Returns the reminder ids AlarmManager accepted (the native side posts those itself). */
export async function syncNativeScheduledReminders(
  reminders: NativeScheduledReminderInput[],
): Promise<string[]> {
  if (!isNativeAndroid()) return [];
  try {
    const res = await PoreNative.syncScheduledReminders({ reminders });
    return Array.isArray(res?.ids) ? res.ids.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    // Best-effort background schedule sync
    return [];
  }
}

/**
 * Each native sync replaces every alarm, so features (calendar, study…) hand in their own
 * group here and one combined list goes to Android. Resolves with the ids AlarmManager
 * accepted across all groups.
 */
const nativeReminderGroups = new Map<string, NativeScheduledReminderInput[]>();
let pendingGroupFlush: { waiters: ((ids: string[]) => void)[] } | null = null;

export function setNativeReminderGroup(
  group: string,
  reminders: NativeScheduledReminderInput[],
): Promise<string[]> {
  if (!isNativeAndroid()) return Promise.resolve([]);
  nativeReminderGroups.set(group, reminders);
  return new Promise((resolve) => {
    if (!pendingGroupFlush) {
      const batch: { waiters: ((ids: string[]) => void)[] } = { waiters: [] };
      pendingGroupFlush = batch;
      window.setTimeout(() => {
        pendingGroupFlush = null;
        const all = [...nativeReminderGroups.values()]
          .flat()
          .sort((a, b) => a.triggerAtMs - b.triggerAtMs);
        void syncNativeScheduledReminders(all).then((ids) => {
          for (const done of batch.waiters) done(ids);
        });
      }, 250);
    }
    pendingGroupFlush.waiters.push(resolve);
  });
}

/**
 * Leaves with the phone what its home screen shows while the app is closed. `settled` are the things
 * done there that are already in the pages, and saved: the phone forgets them in the same move.
 */
export async function updateNativeHomeWidgets(packet: WidgetPacket, settled: readonly string[]): Promise<void> {
  try {
    await PoreNative.updateHomeWidgets({ packet: JSON.stringify(packet), settled: [...settled] });
  } catch {
    // The widgets keep what they had; the next change of the pages sends it all again.
  }
}

/** The pictures of the icons that a packet names, as PNG in base64. False when the phone did not take them. */
export async function saveNativeWidgetIcons(icons: Record<string, string>): Promise<boolean> {
  try {
    await PoreNative.saveWidgetIcons({ icons });
    return true;
  } catch {
    return false;
  }
}

/** What was ticked and spent on the home screen and has not entered the pages yet. */
export async function readNativeWidgetInbox(): Promise<WidgetEntry[]> {
  try {
    const res = await PoreNative.readWidgetInbox();
    return Array.isArray(res?.entries) ? res.entries : [];
  } catch {
    return [];
  }
}

/** Calls back when something is ticked or spent on the home screen while the app is open. Returns how to stop it. */
export function subscribeNativeWidgetInbox(onEntry: () => void): () => void {
  if (!isNativeAndroid()) return () => {};
  const handle = PoreNative.addListener('homeScreenEntry', onEntry);
  handle.catch(() => {});
  return () => void handle.then((h) => h.remove(), () => {});
}

export async function drainInboundNativeActions(): Promise<InboundNativeAction[]> {
  if (!isNativeAndroid()) return [];
  try {
    const res = await PoreNative.drainInboundActions();
    return Array.isArray(res.items) ? res.items : [];
  } catch {
    return [];
  }
}

export async function subscribeInboundNativeActions(
  onAction: (action: InboundNativeAction) => void,
): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  try {
    const handle = await PoreNative.addListener('inboundAction', onAction);
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function getBiometricNoteStatus(
  noteId?: string,
): Promise<{ available: boolean; hasSecret: boolean }> {
  if (!isNativeAndroid()) {
    return { available: false, hasSecret: false };
  }
  try {
    const res = await PoreNative.getBiometricStatus(noteId ? { noteId } : {});
    return {
      available: Boolean(res.available),
      hasSecret: Boolean(res.hasSecret),
    };
  } catch {
    return { available: false, hasSecret: false };
  }
}

export async function saveBiometricNoteSecret(
  noteId: string,
  secret: string,
  title?: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeAndroid()) return { ok: false, error: 'Disponível apenas no aplicativo Android.' };
  try {
    return await PoreNative.saveBiometricSecret({ noteId, secret, title });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Falha na biometria.' };
  }
}

export async function unlockNoteWithBiometric(
  noteId: string,
  title?: string,
): Promise<{ ok: boolean; secret?: string; cancelled?: boolean; error?: string }> {
  if (!isNativeAndroid()) return { ok: false };
  try {
    return await PoreNative.unlockWithBiometric({ noteId, title });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Falha na leitura biométrica.' };
  }
}

export async function clearBiometricNoteSecret(noteId: string): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await PoreNative.clearBiometricSecret({ noteId });
  } catch {
    // Ignore
  }
}

export function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType || 'application/octet-stream' });
}

async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

/** Bytes per bridge call: a backup can reach 250 MB, so it crosses in pieces this size. */
export const SAVE_CHUNK_BYTES = 1024 * 1024;

/**
 * Saves a Blob to Downloads (Android 10+) or hands it to the share sheet (Android 7–9).
 * The Blob is streamed into a native temp file chunk by chunk, so no step holds a second
 * full copy of it as one base64 string or one byte array.
 */
export async function saveNativeFile(
  blob: Blob,
  filename: string,
  mimeType = blob.type || 'application/octet-stream',
): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  let token: string | null = null;
  try {
    ({ token } = await PoreNative.beginSaveFile());
    for (let start = 0; start < blob.size; start += SAVE_CHUNK_BYTES) {
      const dataBase64 = await blobToBase64(blob.slice(start, start + SAVE_CHUNK_BYTES));
      await PoreNative.appendSaveFile({ token, dataBase64 });
    }
    const res = await PoreNative.finishSaveFile({ token, filename: filename || 'arquivo', mimeType });
    token = null;
    return res?.saved === true;
  } catch {
    if (token) void PoreNative.cancelSaveFile({ token }).catch(() => {});
    return false;
  }
}
