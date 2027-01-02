/** The e-mails as Gmail tells of them, made ready to be shown. Nothing here talks to Gmail. */

/** A conversation, as one line of the list. */
export interface Mail {
  thread: string;
  /** Another one as soon as anything in it changes. */
  version: string;
  /** Who it is from: the last one that wrote, other than the person. */
  from: string;
  /** All that are in it, as the line shows them. */
  who: string;
  subject: string;
  snippet: string;
  at: number;
  count: number;
  unread: boolean;
  starred: boolean;
  labels: string[];
  /** What came with it, the newest first. */
  files: MailFile[];
}

interface GmailPart {
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { size?: number; data?: string; attachmentId?: string };
  parts?: GmailPart[];
}

export interface GmailMessage {
  id: string;
  labelIds?: string[];
  /** In milliseconds. */
  internalDate?: string;
  payload?: GmailPart;
}

export interface GmailThread {
  id: string;
  /** Changes with anything in the conversation, its labels too. */
  historyId?: string;
  snippet?: string;
  messages?: GmailMessage[];
}

/* ───────────────────────── who wrote, and when ───────────────────────── */

interface Person {
  name: string;
  address: string;
}

/** `"Souza, Bia" <bia@exemplo.com>`, `<bia@exemplo.com>` or the address alone. */
function personOf(written: string): Person {
  const [, name, address] = /^(.*?)\s*<([^<>]*)>$/s.exec(written) ?? [null, '', written];
  const quoted = /^"(.*)"$/s.exec(name)?.[1].replace(/\\(.)/g, '$1');
  return { name: quoted || name || address || 'Remetente desconhecido', address };
}

/** A comma inside quotes is part of a name. */
const peopleOf = (written: string) => (written.match(/(?:"(?:\\.|[^"\\])*"|[^,"])+/g) ?? []).map((one) => personOf(one.trim()));

const headerOf = (part: GmailPart | undefined, name: string) =>
  (part?.headers?.find((h) => h.name.toLowerCase() === name)?.value ?? '').replace(/\s+/g, ' ').trim();

const same = (a: string, b: string | undefined) => Boolean(b) && a.toLowerCase() === b!.toLowerCase();

/** What Gmail's own list leaves out of a conversation. */
const isOut = ({ labelIds = [] }: GmailMessage) => ['DRAFT', 'TRASH', 'SPAM'].some((label) => labelIds.includes(label));

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
/** Gmail sends the first words as HTML. */
const plainSnippet = (html: string) =>
  html
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec?: string, hex?: string, name?: string) => {
      if (name) return NAMED[name.toLowerCase()] ?? all;
      const code = dec ? Number(dec) : parseInt(hex!, 16);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    // What some letters put there so that nothing else shows.
    .replace(/[\u034f\u00ad\u200b-\u200f\u2060\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Null when nothing of it is left to show. `own` is the person's address. */
export function mailOf({ id, historyId = '', snippet = '', messages = [] }: GmailThread, own?: string): Mail | null {
  const shown = messages.filter((message) => !isOut(message));
  const last = shown.at(-1);
  if (!last) return null;
  const senders = new Map<string, string>();
  let from = '';
  for (const { payload } of shown) {
    const { name, address } = personOf(headerOf(payload, 'from'));
    const own_ = same(address, own);
    if (!own_) from = name;
    // Whoever wrote last stands last.
    senders.delete(address.toLowerCase());
    senders.set(address.toLowerCase(), own_ ? 'eu' : name);
  }
  const names = [...senders.values()];
  const to = peopleOf(headerOf(last.payload, 'to')).map(({ name }) => name).join(', ');
  const short = names.map((name) => name.split(/[\s,]+/)[0]);
  return {
    thread: id,
    version: historyId,
    from: from || 'mim',
    who: !from
      ? `Para: ${to || 'ninguém'}`
      : names.length === 1
        ? names[0]
        : (short.length > 3 ? [short[0], '…', ...short.slice(-2)] : short).join(', ').replace(', …, ', ' … '),
    subject: headerOf(shown[0].payload, 'subject') || '(sem assunto)',
    snippet: plainSnippet(snippet),
    at: Number(last.internalDate ?? 0),
    count: shown.length,
    unread: shown.some(({ labelIds }) => labelIds?.includes('UNREAD')),
    starred: shown.some(({ labelIds }) => labelIds?.includes('STARRED')),
    labels: [...new Set(shown.flatMap(({ labelIds = [] }) => labelIds))],
    files: [...shown].reverse().flatMap(filesOf),
  };
}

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

/* ───────────────────────── which ones ───────────────────────── */

/** What the list shows: one of the boxes or a tag, and what was asked of it. */
export interface MailQuery {
  box: string;
  unread: boolean;
  files: boolean;
  search: string;
}

interface MailBox {
  id: string;
  name: string;
  labels?: string[];
  q?: string;
}

export const MAIL_BOXES: readonly MailBox[] = [
  // Promotions and Social are apart, as in Gmail's own tabs.
  { id: 'inbox', name: 'Entrada', labels: ['INBOX'], q: '-category:promotions -category:social' },
  { id: 'starred', name: 'Com estrela', labels: ['STARRED'] },
  { id: 'sent', name: 'Enviados', labels: ['SENT'] },
  { id: 'promotions', name: 'Promoções', labels: ['CATEGORY_PROMOTIONS'] },
  { id: 'social', name: 'Social', labels: ['CATEGORY_SOCIAL'] },
  { id: 'all', name: 'Todos', q: '-in:drafts' },
];

export const INBOX: MailQuery = { box: 'inbox', unread: false, files: false, search: '' };

/** As Gmail takes it. A box that is none of ours is the id of a tag. */
export function gmailQuery({ box, unread, files, search }: MailQuery): [string, string][] {
  const { labels = [], q } = MAIL_BOXES.find(({ id }) => id === box) ?? { labels: [box] };
  const words = search.trim();
  const all = [
    q,
    unread && 'is:unread',
    files && 'has:attachment',
    // "a OR b" and a box: either of them, but in the box.
    /\bOR\b|\|/.test(words) ? `(${words})` : words,
  ].filter(Boolean);
  return [...labels.map((label): [string, string] => ['labelIds', label]), ...(all.length ? [['q', all.join(' ')] as [string, string]] : [])];
}

/** A label that the person made, which Gmail calls a marcador. */
export interface MailTag {
  id: string;
  name: string;
  /** As it is at Gmail. Null for one that has none. */
  color: string | null;
}

/* ───────────────────────── what one says ───────────────────────── */

export interface MailFile {
  /** Always the same one. What Gmail calls it changes each time it is asked. */
  key: string;
  message: string;
  /** What Gmail wants, with the id of the message, to give it. */
  id: string;
  name: string;
  type: string;
  size: number;
  cid?: string;
  /** By what it says of itself, a picture of the text. */
  drawn?: boolean;
}

/** A piece of what is written. `later`: too long to come along, it has to be asked for. */
export interface MailText {
  html: boolean;
  text: string;
  later?: string;
  charset?: string;
}

/** One message of a conversation, whole. */
export interface Letter {
  id: string;
  from: Person;
  to: string;
  at: number;
  unread: boolean;
  texts: MailText[];
  files: MailFile[];
}

export function bytesOf(data: string): Uint8Array<ArrayBuffer> {
  const raw = atob(data.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Gmail sends nearly all of them as UTF-8, whatever they say they are. What is not, is as it says. */
export function textOf(data: string, charset?: string): string {
  const bytes = bytesOf(data);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder(charset).decode(bytes);
    } catch {
      return new TextDecoder('windows-1252').decode(bytes);
    }
  }
}

/** A name to save under: no folders, and none of the marks that turn "exe.pdf" around. */
const fileName = (name: string) =>
  name.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/[\\/:*?"<>|]/g, '_').trim() || 'arquivo';

function textsIn(part: GmailPart, message: string, files: MailFile[]): MailText[] {
  const { mimeType: type = 'text/plain', filename, body = {}, parts = [] } = part;
  const isText = (type === 'text/html' || type === 'text/plain') && !filename;
  if (!isText && (filename || body.attachmentId)) {
    if (body.attachmentId) {
      const cid = headerOf(part, 'content-id').replace(/^<|>$/g, '');
      files.push({
        key: `${message}/${files.length}`,
        message,
        id: body.attachmentId,
        name: fileName(filename || 'arquivo'),
        type,
        size: body.size ?? 0,
        ...(cid && { cid }),
        ...(cid && type.startsWith('image/') && !/^attachment/i.test(headerOf(part, 'content-disposition')) && { drawn: true }),
      });
    }
    return [];
  }
  if (type.startsWith('multipart/')) {
    const ways = parts.map((one) => textsIn(one, message, files));
    if (type !== 'multipart/alternative') return ways.flat();
    // The same thing said in many ways, the best one last.
    ways.reverse();
    return ways.find((way) => way.some(({ html }) => html)) ?? ways.find((way) => way.length > 0) ?? [];
  }
  if (!isText || (!body.data && !body.attachmentId)) return [];
  const charset = /charset="?([\w-]+)/i.exec(headerOf(part, 'content-type'))?.[1];
  return [{
    html: type === 'text/html',
    text: body.data ? textOf(body.data, charset) : '',
    ...(!body.data && { later: body.attachmentId, charset }),
  }];
}

/** Without what is written in it, that is all there is to go by to leave the pictures of the text out. */
function filesOf({ id, payload = {} }: GmailMessage): MailFile[] {
  const files: MailFile[] = [];
  textsIn(payload, id, files);
  return files.filter(({ drawn }) => !drawn);
}

export function letterOf({ id, labelIds = [], internalDate, payload = {} }: GmailMessage): Letter {
  const files: MailFile[] = [];
  return {
    id,
    from: personOf(headerOf(payload, 'from')),
    to: peopleOf([headerOf(payload, 'to'), headerOf(payload, 'cc')].filter(Boolean).join(', ')).map(({ name }) => name).join(', '),
    at: Number(internalDate ?? 0),
    unread: labelIds.includes('UNREAD'),
    texts: textsIn(payload, id, files),
    files,
  };
}

/** A picture that stands in the text. Some programs name every file that way: only what the text calls for is in it. */
export const isInText = ({ texts }: Letter, { cid }: MailFile) =>
  cid !== undefined && texts.some(({ html, text }) => html && [cid, encodeURIComponent(cid)].some((name) => text.includes(`cid:${name}`)));

export const lettersOf = ({ messages = [] }: GmailThread) => messages.filter((message) => !isOut(message)).map(letterOf);

/** A plain text in pieces, so that what it only repeats from the one before can be folded away. */
export function foldQuotes(text: string): { quoted: boolean; text: string }[] {
  const pieces: { quoted: boolean; lines: string[] }[] = [];
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const quoted = line.startsWith('>');
    const last = pieces.at(-1);
    if (last && (last.quoted === quoted || (last.quoted && !line.trim()))) last.lines.push(line);
    else {
      const piece = { quoted, lines: [line] };
      // "Em 3 de jan., Bia escreveu:", which may take two lines, goes with what it announces.
      if (quoted && last) {
        let end = last.lines.length - 1;
        while (end >= 0 && !last.lines[end].trim()) end -= 1;
        const start = [end, end - 1].find((i) => i >= 0 && /^(Em|On|Le|El) .*\d/.test(last.lines[i]));
        if (end >= 0 && last.lines[end].trimEnd().endsWith(':') && start !== undefined) piece.lines.unshift(...last.lines.splice(start));
      }
      pieces.push(piece);
    }
  }
  return pieces.map(({ quoted, lines }) => ({ quoted, text: lines.join('\n').trim() })).filter((piece) => piece.text);
}

/* ───────────────────────── out of here ───────────────────────── */

export const gmailUrl = (email?: string) => `https://mail.google.com/mail/${email ? `?authuser=${encodeURIComponent(email)}` : ''}`;
export const mailUrl = (thread: string, email?: string) => `${gmailUrl(email)}#all/${thread}`;

/** The text of a page made from it. Whoever wrote the e-mail chose that name: it makes no links here. */
export const pageFromMail = ({ from, at }: Pick<Mail, 'from' | 'at'>, url: string) =>
  `E-mail de ${from.replace(/[[\]<>*`]/g, '')}, ${new Date(at).toLocaleDateString('pt-BR')}.\n\n[Abrir no Gmail](${url})\n\n`;
