// Gmail's side of it, for who reads e-mails: the conversations of an account, and what was asked of it.
const HOUR = 3_600_000;
const coded = (text) => Buffer.from(text).toString('base64url');

export const text = (words) => ({ mimeType: 'text/plain', body: { size: words.length, data: coded(words) } });
export const html = (words) => ({ mimeType: 'text/html', body: { size: words.length, data: coded(words) } });
/** With a `cid`, the text of the e-mail calls for it. */
export const file = (filename, mimeType, bytes, cid) => ({
  mimeType, filename, bytes,
  headers: [{ name: 'Content-Disposition', value: `${cid ? 'inline' : 'attachment'}; filename="${filename}"` }, ...(cid ? [{ name: 'Content-ID', value: `<${cid}>` }] : [])],
  body: { size: bytes.length, attachmentId: `anexo-${filename}` },
});
export const together = (...parts) => ({ mimeType: 'multipart/mixed', parts });

/** One e-mail. `hoursAgo` is when it came. */
export const letter = (from, subject, labels, hoursAgo, payload = text('Oi.'), to = 'ana@exemplo.com') =>
  ({ from, to, subject, labels, at: Date.now() - hoursAgo * HOUR, payload });

/** `threads`: each conversation by its id, the oldest e-mail first. `labels`: the tags of the account. */
export function pretendGmail({ threads, labels = [] }) {
  const gmail = { threads, labels, asked: [], refusal: null, offline: false, versions: {} };
  /** Something changed in this conversation at Gmail. */
  const touch = (id) => { gmail.versions[id] = (gmail.versions[id] ?? 1) + 1; };
  gmail.read = (id) => {
    for (const one of gmail.threads[id]) one.labels = one.labels.filter((label) => label !== 'UNREAD');
    touch(id);
  };
  gmail.arrive = (id, one) => {
    (gmail.threads[id] ??= []).push(one);
    touch(id);
  };
  const filesOf = (part) => [...(part.filename ? [part] : []), ...(part.parts ?? []).flatMap(filesOf)];
  const wordsOf = (part) => `${part.body?.data ? Buffer.from(part.body.data, 'base64url') : ''}${(part.parts ?? []).map(wordsOf).join(' ')}`;
  const matches = (one, wanted, q) => wanted.every((label) => one.labels.includes(label)) && q.every((word) => {
    if (word === 'is:unread') return one.labels.includes('UNREAD');
    if (word === 'has:attachment') return filesOf(one.payload).some((part) => part.headers.length === 1);
    if (word === '-in:drafts') return !one.labels.includes('DRAFT');
    if (word.startsWith('-category:')) return !one.labels.includes(`CATEGORY_${word.slice(10).toUpperCase()}`);
    return `${one.from} ${one.subject} ${wordsOf(one.payload)}`.toLowerCase().includes(word.toLowerCase());
  });
  const versionOf = (id) => String(gmail.versions[id] ?? 1);
  /** What is written in it only goes to who asks for it. */
  const sent = ({ bytes: _bytes, parts, body, ...part }, words) => {
    const { data, ...rest } = body ?? {};
    return { ...part, ...(body && { body: words && data ? { ...rest, data } : rest }), ...(parts && { parts: parts.map((one) => sent(one, words)) }) };
  };

  const answers = (path, search) => {
    if (path === 'labels') return { labels: [{ id: 'INBOX', name: 'INBOX', type: 'system' }, ...gmail.labels.map(({ color: _color, ...label }) => ({ ...label, type: 'user' }))] };
    const [, kind, id, , fileId] = /^(labels|threads|messages)\/([^/]+)(\/attachments\/(.+))?$/.exec(path) ?? [];
    if (kind === 'labels') return gmail.labels.find((label) => label.id === id);
    if (kind === 'messages') {
      const [thread, n] = id.split(/_(?=\d+$)/);
      const found = filesOf(gmail.threads[thread]?.[n]?.payload ?? {}).find((part) => part.body.attachmentId === decodeURIComponent(fileId));
      return found && { size: found.bytes.length, data: Buffer.from(found.bytes).toString('base64url') };
    }
    if (kind === 'threads') {
      const words = !search.has('fields') || /\bdata\b/.test(search.get('fields'));
      return gmail.threads[id] && {
        id, historyId: versionOf(id),
        messages: gmail.threads[id].map((one, n) => {
          const headers = [{ name: 'From', value: one.from }, { name: 'To', value: one.to }, { name: 'Subject', value: one.subject }];
          return { id: `${id}_${n}`, threadId: id, labelIds: one.labels, internalDate: String(one.at), payload: { ...sent(one.payload, words), headers: [...(one.payload.headers ?? []), ...headers] } };
        }),
      };
    }
    const q = (search.get('q') ?? '').split(' ').filter(Boolean);
    const all = Object.entries(gmail.threads)
      .filter(([, letters]) => letters.some((one) => matches(one, search.getAll('labelIds'), q)))
      .sort(([, a], [, b]) => b.at(-1).at - a.at(-1).at);
    const from = Number(search.get('pageToken') ?? 0);
    const to = from + Number(search.get('maxResults'));
    // With nothing to tell, Gmail leaves the list out.
    return {
      ...(all.length && {
        threads: all.slice(from, to).map(([id, letters]) => ({
          id, historyId: versionOf(id), snippet: wordsOf(letters.at(-1).payload).replace(/<[^>]*>/g, ' ').slice(0, 90),
        })),
      }),
      ...(to < all.length && { nextPageToken: String(to) }),
    };
  };

  gmail.answer = async (route) => {
    const req = route.request();
    const { pathname, searchParams } = new URL(req.url());
    const path = pathname.replace('/gmail/v1/users/me/', '');
    gmail.asked.push({ path, method: req.method(), key: await req.headerValue('authorization'), search: searchParams });
    if (gmail.offline) return route.abort();
    if (gmail.refusal) return route.fulfill(gmail.refusal);
    const json = answers(path, searchParams);
    return route.fulfill(json ? { json } : { status: 404, json: { error: { code: 404 } } });
  };
  return gmail;
}
