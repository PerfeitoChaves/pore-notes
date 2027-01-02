/**
 * The person's Gmail, only to look at. What comes is in memory alone, so it is neither written in the
 * device nor sent to the cloud with the pages. Nothing changes at Gmail: what is read here stays unread there.
 */
import { googleService } from './googleService';
import type { SignInOptions } from './driveSync';
import {
  bytesOf,
  gmailQuery,
  gmailUrl,
  INBOX,
  lettersOf,
  mailOf,
  textOf,
  type GmailThread,
  type Letter,
  type Mail,
  type MailFile,
  type MailQuery,
  type MailTag,
} from './mailList';

const google = googleService({
  service: 'mail',
  storageKey: 'pore.googleMail.v1',
  api: 'https://gmail.googleapis.com/gmail/v1/users/me',
  name: 'o Gmail',
  switchedOnAs: 'gmail.googleapis.com',
});

export interface MailList {
  mails: Mail[];
  /** What to ask Gmail for to get the ones after these. */
  next: string | null;
  readAt: number;
}

/** Gmail refuses whoever asks for too many at the same time. */
const AT_ONCE = 6;
/** Conversations kept open in memory, for going back to them. */
const OPEN = 20;
/** Files kept in memory, in bytes: one that was looked at is often saved next. */
const HELD = 40 * 1024 * 1024;
/** All there is to an e-mail but what is written in it, which a list has no need of. */
const PART = 'mimeType,filename,headers,body(attachmentId,size)';
const PARTS = Array.from({ length: 5 }).reduce<string>((inside) => `${PART},parts(${inside})`, PART);

const nothing = () => ({
  lists: new Map<string, MailList>(),
  mails: new Map<string, Mail>(),
  letters: new Map<string, Letter[]>(),
  files: new Map<string, { size: number; coming: Promise<Blob> }>(),
  tags: null as MailTag[] | null,
});
/** All that is known of this account. Another one starts from nothing. */
let known = nothing();
const watchers = new Set<() => void>();
const tell = () => {
  for (const watcher of watchers) watcher();
};

export function onMail(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

export const getGoogleMailLink = google.getLink;
export const onGoogleMailLink = google.onLink;
export const inboxUrl = () => gmailUrl(google.getLink()?.email);

function forget(): void {
  known = nothing();
  place = { query: INBOX, thread: null };
  tell();
}

export async function connectGoogleMail(opts?: SignInOptions): Promise<void> {
  await google.connect(opts);
  forget();
}

export function disconnectGoogleMail(): Promise<void> {
  const leaving = google.disconnect();
  forget();
  return leaving;
}

/** One after the other, a few at a time. */
async function each<T>(all: T[], run: (one: T) => Promise<void>): Promise<void> {
  const left = all.values();
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (const one of left) await run(one);
  }));
}

/* ───────────────────────── the lists ───────────────────────── */

const keyOf = (query: MailQuery) => JSON.stringify(gmailQuery(query));
const reading = new Map<string, Promise<void>>();

/** Null until it is read. */
export const getMailList = (query: MailQuery) => known.lists.get(keyOf(query)) ?? null;

async function readList(query: MailQuery, size: number, more: boolean): Promise<void> {
  const mine = known;
  const key = keyOf(query);
  const before = mine.lists.get(key);
  const page = await google.ask<{ threads?: GmailThread[]; nextPageToken?: string }>('threads', [
    ...gmailQuery(query),
    // Looking again does not take away the ones that were asked for.
    ['maxResults', String(more ? size : Math.max(size, before?.mails.length ?? 0))],
    ...(more && before?.next ? [['pageToken', before.next] as [string, string]] : []),
    ['fields', 'nextPageToken,threads(id,historyId,snippet)'],
  ]);
  const threads = page?.threads ?? [];
  // Only what changed since the last look is asked for.
  await each(threads.filter(({ id, historyId }) => mine.mails.get(id)?.version !== historyId), async ({ id, snippet }) => {
    const thread = await google.ask<GmailThread>(`threads/${id}`, [
      ['format', 'full'],
      ['fields', `id,historyId,messages(id,labelIds,internalDate,payload(${PARTS}))`],
    ]);
    const mail = thread && mailOf({ ...thread, snippet }, google.getLink()?.email);
    if (mail) mine.mails.set(id, mail);
    else mine.mails.delete(id);
  });
  // Left, or went to another account, while it was being read.
  if (known !== mine) return;
  const found = threads.flatMap(({ id }) => mine.mails.get(id) ?? []);
  const had = new Set(found.map(({ thread }) => thread));
  mine.lists.set(key, {
    // One that moved up since the page before would be in both.
    mails: more ? [...(mine.lists.get(key)?.mails ?? []).filter(({ thread }) => !had.has(thread)), ...found] : found,
    next: page?.nextPageToken ?? null,
    readAt: Date.now(),
  });
  tell();
  const link = google.getLink();
  if (link?.problem) google.saveLink({ email: link.email });
}

/** The newest ones, or with `more` the ones after those that are there. */
export function readMailList(query: MailQuery, { size = 20, more = false } = {}): Promise<void> {
  const key = keyOf(query);
  const under = reading.get(key);
  // In line, so that one does not write over what the other brought.
  const now = (under ?? Promise.resolve()).catch(() => {}).then(() => google.told(() => readList(query, size, more)));
  reading.set(key, now);
  return now.finally(() => {
    if (reading.get(key) === now) reading.delete(key);
  });
}

/* ───────────────────────── the tags ───────────────────────── */

interface GmailLabel {
  id: string;
  name: string;
  type?: string;
  labelListVisibility?: string;
  color?: { backgroundColor?: string };
}

export const getMailTags = () => known.tags;

export async function readMailTags(): Promise<void> {
  const mine = known;
  const answer = await google.ask<{ labels?: GmailLabel[] }>('labels', {});
  const labels = (answer?.labels ?? []).filter(({ type, labelListVisibility }) => type === 'user' && labelListVisibility !== 'labelHide');
  // The list may come without the colours: then each one tells its own.
  if (!labels.some(({ color }) => color)) {
    await each([...labels], async (label) => {
      label.color = (await google.ask<GmailLabel>(`labels/${encodeURIComponent(label.id)}`, { fields: 'color' }))?.color;
    });
  }
  if (known !== mine) return;
  mine.tags = labels
    .map(({ id, name, color }) => ({ id, name, color: /^#[\da-f]{6}$/i.exec(color?.backgroundColor ?? '')?.[0] ?? null }))
    .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  tell();
}

/* ───────────────────────── one of them, open ───────────────────────── */

const fileAt = (message: string, id: string) => google.ask<{ data?: string }>(`messages/${message}/attachments/${id}`, { fields: 'data' });

export const getLetters = ({ thread, version }: Mail) => known.letters.get(`${thread} ${version}`) ?? null;

/** Nothing when the conversation is no longer there. */
export function readLetters(mail: Mail): Promise<Letter[]> {
  return google.told(async () => {
    const mine = known;
    const there = getLetters(mail);
    if (there) return there;
    const thread = await google.ask<GmailThread>(`threads/${mail.thread}`, { format: 'full' });
    const letters = thread ? lettersOf(thread) : [];
    for (const letter of letters) {
      for (const text of letter.texts) {
        if (text.later) text.text = textOf((await fileAt(letter.id, text.later))?.data ?? '', text.charset);
      }
    }
    mine.letters.set(`${mail.thread} ${mail.version}`, letters);
    if (mine.letters.size > OPEN) mine.letters.delete(mine.letters.keys().next().value!);
    return letters;
  });
}

export function readMailFile({ key, message, id, type, size }: MailFile): Promise<Blob> {
  const { files } = known;
  const coming = files.get(key)?.coming ?? fileAt(message, id).then((answer) => {
    if (answer?.data === undefined) throw new Error('Este arquivo não está mais no Gmail.');
    return new Blob([bytesOf(answer.data)], { type });
  });
  // The one that was last asked for is the last to go.
  files.delete(key);
  files.set(key, { size, coming });
  coming.catch(() => files.delete(key));
  let held = [...files.values()].reduce((sum, file) => sum + file.size, 0);
  for (const [oldest, file] of files) {
    if (held <= HELD || oldest === key) break;
    files.delete(oldest);
    held -= file.size;
  }
  return coming;
}

/* ───────────────────────── where the screen is ───────────────────────── */

export interface MailPlace {
  query: MailQuery;
  /** The one that is open. */
  thread: string | null;
}

/** Kept here so that coming back to the screen is coming back to where it was. */
let place: MailPlace = { query: INBOX, thread: null };

export const getMailPlace = () => place;
export function goToMail(next: Partial<MailPlace>): void {
  place = { ...place, ...next };
  tell();
}
/** As it was last seen in any of the lists. */
export const getMail = (thread: string | null) => (thread && known.mails.get(thread)) || null;
