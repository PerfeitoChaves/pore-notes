/** The e-mails of the Meu Dia, as Gmail tells of them: who wrote, the subject and when. Never what they say. */

export interface Mail {
  id: string;
  /** The conversation it is in, which is what Gmail opens. */
  thread: string;
  from: string;
  subject: string;
  at: number;
}

/** What the list of Gmail brings: only which ones they are, the newest first. */
export interface MailId {
  id: string;
  threadId: string;
}

export interface GmailMessage extends MailId {
  /** In milliseconds. */
  internalDate?: string;
  payload?: { headers?: { name: string; value: string }[] };
}

/** `"Souza, Bia" <bia@exemplo.com>`, `<bia@exemplo.com>` or the address alone. */
function senderOf(from: string): string {
  const [, name, address] = /^(.*?)\s*<([^<>]*)>$/s.exec(from) ?? [null, from, ''];
  const quoted = /^"(.*)"$/s.exec(name)?.[1].replace(/\\(.)/g, '$1');
  return quoted || name || address || 'Remetente desconhecido';
}

export function mailOf({ id, threadId, internalDate, payload }: GmailMessage): Mail {
  const header = (name: string) =>
    (payload?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '').replace(/\s+/g, ' ').trim();
  return { id, thread: threadId, from: senderOf(header('from')), subject: header('subject') || '(sem assunto)', at: Number(internalDate ?? 0) };
}

/** Each conversation by its newest e-mail, as Gmail shows them. */
export function conversations(ids: MailId[], leftOut: ReadonlySet<string>, most: number): MailId[] {
  const newest = new Map<string, MailId>();
  for (const mail of ids) if (!leftOut.has(mail.id) && !newest.has(mail.threadId)) newest.set(mail.threadId, mail);
  return [...newest.values()].slice(0, most);
}

export const gmailUrl = (email?: string) => `https://mail.google.com/mail/${email ? `?authuser=${encodeURIComponent(email)}` : ''}`;
export const mailUrl = (thread: string, email?: string) => `${gmailUrl(email)}#all/${thread}`;

export function mailWhen(at: number, now = new Date()): string {
  const day = new Date(at);
  if (day.toDateString() === now.toDateString()) return day.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (day.toDateString() === yesterday.toDateString()) return 'ontem';
  // Without the year only while no other day of the last months has the same name.
  return day > new Date(now.getFullYear(), now.getMonth() - 11, 1)
    ? day.toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' })
    : day.toLocaleDateString('pt-BR');
}

/** The text of a page made from it. Whoever wrote the e-mail chose that name: it makes no links here. */
export const pageFromMail = ({ from, at }: Mail, url: string) =>
  `E-mail de ${from.replace(/[[\]<>*`]/g, '')}, ${new Date(at).toLocaleDateString('pt-BR')}.\n\n[Abrir no Gmail](${url})\n\n`;
