/**
 * The person's Gmail: the newest unread and starred, only to look at. What comes is in memory alone,
 * so it is neither written in the device nor sent to the cloud with the pages.
 */
import { googleService } from './googleService';
import type { SignInOptions } from './driveSync';
import { conversations, gmailUrl, mailOf, type GmailMessage, type Mail, type MailId } from './mailList';

const google = googleService({
  service: 'mail',
  storageKey: 'pore.googleMail.v1',
  api: 'https://gmail.googleapis.com/gmail/v1/users/me',
  name: 'o Gmail',
  switchedOnAs: 'gmail.googleapis.com',
});

export interface MailLists {
  unread: Mail[];
  starred: Mail[];
  readAt: number;
}

/** What is worth a look in the Meu Dia. The rest is at Gmail. */
const MOST = 12;
/** Gmail refuses whoever asks for too many at the same time. */
const AT_ONCE = 6;

let lists: MailLists | null = null;
const watchers = new Set<() => void>();

function show(next: MailLists | null): void {
  lists = next;
  for (const watcher of watchers) watcher();
}

/** Null until they are read. */
export const getMailLists = () => lists;
export function onMailLists(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => watchers.delete(watcher);
}

export const getGoogleMailLink = google.getLink;
export const onGoogleMailLink = google.onLink;
export const inboxUrl = () => gmailUrl(google.getLink()?.email);

export async function connectGoogleMail(opts?: SignInOptions): Promise<void> {
  await google.connect(opts);
  show(null);
  // It may be of the account that was in before.
  await reading?.catch(() => {});
}

export function disconnectGoogleMail(): Promise<void> {
  const leaving = google.disconnect();
  show(null);
  return leaving;
}

/** The e-mails that have all of these labels. */
async function withLabels(...labels: string[]): Promise<MailId[]> {
  const page = await google.ask<{ messages?: MailId[] }>('messages', [
    ...labels.map((label): [string, string] => ['labelIds', label]),
    ['maxResults', '300'],
    ['fields', 'messages(id,threadId)'],
  ]);
  return page?.messages ?? [];
}

async function readLists(): Promise<void> {
  const link = google.getLink();
  const [unread, promotions, social, starred] = await Promise.all([
    withLabels('INBOX', 'UNREAD'),
    withLabels('UNREAD', 'CATEGORY_PROMOTIONS'),
    withLabels('UNREAD', 'CATEGORY_SOCIAL'),
    withLabels('STARRED'),
  ]);
  const noise = new Set([...promotions, ...social].map((mail) => mail.id));
  const wanted = { unread: conversations(unread, noise, MOST), starred: conversations(starred, new Set(), MOST) };

  // An e-mail does not change after it came: only the new ones are asked for.
  const known = new Map([...(lists?.unread ?? []), ...(lists?.starred ?? [])].map((mail) => [mail.id, mail]));
  const missing = [...new Set([...wanted.unread, ...wanted.starred].map((mail) => mail.id))].filter((id) => !known.has(id));
  for (let i = 0; i < missing.length; i += AT_ONCE) {
    await Promise.all(missing.slice(i, i + AT_ONCE).map(async (id) => {
      const message = await google.ask<GmailMessage>(`messages/${id}`, [
        ['format', 'metadata'],
        ['metadataHeaders', 'From'],
        ['metadataHeaders', 'Subject'],
        ['fields', 'id,threadId,internalDate,payload/headers'],
      ]);
      if (message) known.set(id, mailOf(message));
    }));
  }

  // Left, or went to another account, while it was being read.
  if (!link || google.getLink() !== link) return;
  const found = (ids: MailId[]) => ids.flatMap(({ id }) => known.get(id) ?? []).sort((a, b) => b.at - a.at);
  show({ unread: found(wanted.unread), starred: found(wanted.starred), readAt: Date.now() });
  if (link.problem) google.saveLink({ email: link.email });
}

let reading: Promise<void> | null = null;

export function readGoogleMail(): Promise<void> {
  reading ??= google.told(readLists).finally(() => {
    reading = null;
  });
  return reading;
}
