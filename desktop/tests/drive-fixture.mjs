/** The most Google documents for a file sent in one piece. Above it, it goes in parts. */
const ONE_PIECE = 5_000_000;
/** What arrives of a part that is cut off is kept in blocks of this size. */
const BLOCK = 256 * 1024;

// Local in-memory transport shared by two disposable browser origins. No Google calls.
// `name` starts the ids of its files, which no two accounts have in common.
export function makeDriveFixture(name = 'fixture') {
  const files = new Map();
  const changes = [];
  /** The files being sent in parts: what each says of itself and what came of it so far. */
  const sending = new Map();
  let nextId = 0;
  return async (req, res) => {
    const json = body => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    const keep = (id = name + '-' + (++nextId), descriptor, bytes) => {
      const meta = { ...files.get(id)?.meta, ...descriptor, id };
      files.set(id, { meta, bytes });
      changes.push({ fileId: id, file: meta });
      return id;
    };
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname.split('/drive/v3/')[1];
    if (path === 'changes/startPageToken') return json({ startPageToken: String(changes.length) });
    if (path === 'changes') return json({
      changes: changes.slice(Number(url.searchParams.get('pageToken'))), newStartPageToken: String(changes.length),
    });
    if (req.method === 'GET' && path === 'files') {
      return json({ files: [...files.values()].map(entry => entry.meta) });
    }
    const fileId = path?.split('/')[1];
    if (fileId && !files.has(fileId)) return res.writeHead(404).end();
    if (req.method === 'GET') return res.end(files.get(fileId).bytes);
    if (req.method === 'DELETE') {
      files.delete(fileId);
      changes.push({ removed: true, fileId });
      return res.writeHead(204).end();
    }

    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (req.method === 'PUT') {
      const file = sending.get(url.searchParams.get('upload_id'));
      if (!file) return res.writeHead(404).end();
      const range = req.headers['content-range'] ?? `bytes 0-${body.length - 1}/${body.length}`;
      const [, first, last, total] = /^bytes (?:(\d+)-(\d+)|\*)\/(\d+)$/.exec(range) ?? [];
      if (Number(total) !== file.size) return res.writeHead(400).end();
      if (first !== undefined && !file.id) {
        if (Number(first) !== file.bytes.length) return res.writeHead(400).end();
        const whole = Number(first) + body.length === Number(last) + 1 && Number(last) + 1 === file.size;
        file.bytes = Buffer.concat([file.bytes, whole ? body : body.subarray(0, body.length - (body.length % BLOCK))]);
        if (whole) file.id = keep(file.replaces, file.descriptor, file.bytes);
      }
      if (file.id) return json({ id: file.id });
      return res.writeHead(308, file.bytes.length ? { Range: `bytes=0-${file.bytes.length - 1}` } : {}).end();
    }
    if (url.searchParams.get('uploadType') === 'resumable') {
      const key = String(sending.size + 1);
      sending.set(key, { descriptor: JSON.parse(body.toString()), size: Number(req.headers['x-upload-content-length']),
        replaces: fileId, bytes: Buffer.alloc(0) });
      return res.writeHead(200, {
        Location: 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=' + key,
      }).end();
    }
    if (body.length > ONE_PIECE) return res.writeHead(413).end('Request Entity Too Large');
    if (url.searchParams.get('uploadType') === 'media') return json({ id: keep(fileId, {}, body) });
    const boundary = body.subarray(0, body.indexOf('\r\n')).toString();
    const first = body.indexOf('\r\n\r\n') + 4;
    const second = body.indexOf('\r\n' + boundary, first);
    const descriptor = JSON.parse(body.subarray(first, second).toString());
    const bytes = body.subarray(body.indexOf('\r\n\r\n', second) + 4, body.lastIndexOf('\r\n' + boundary));
    return json({ id: keep(fileId, descriptor, bytes) });
  };
}

/** One Drive for each account, told apart by the token that the page shows: `de ana@exemplo.com`. Goes in `route`. */
export function manyDrives(emails) {
  const all = Object.fromEntries(emails.map((email) => [email, makeDriveFixture(email.split('@')[0])]));
  const asked = [];
  /** What the Drive of `who` answers to one request. */
  const call = async (who, method, url, body) => {
    const incoming = Object.assign((async function* () { if (body) yield body; })(), { method, url });
    const res = { status: 200, writeHead: (status, headers) => Object.assign(res, { status, headers }) };
    await new Promise((resolve) => {
      res.end = (sent) => resolve(Object.assign(res, { body: sent }));
      void all[who](incoming, res);
    });
    return res;
  };
  const answer = async (route) => {
    const req = route.request();
    const who = (await req.headerValue('authorization')).replace('Bearer de ', '');
    const { pathname, search } = new URL(req.url());
    asked.push({ who, method: req.method(), sent: req.postData() ?? '' });
    if (answer.off) return route.fulfill({ status: 403, json: answer.off });
    const res = await call(who, req.method(), pathname + search, req.postDataBuffer());
    await route.fulfill({ status: res.status, headers: res.headers, body: res.body && Buffer.from(res.body) });
  };
  return Object.assign(answer, {
    asked, call, pagesOf: (who) => asked.filter((a) => a.who === who && a.sent.includes('"k":"note"')).length,
  });
}
