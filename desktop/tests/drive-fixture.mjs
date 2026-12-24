// Local in-memory transport shared by two disposable browser origins. No Google calls.
// `name` starts the ids of its files, which no two accounts have in common.
export function makeDriveFixture(name = 'fixture') {
  const files = new Map();
  const changes = [];
  let nextId = 0;
  return async (req, res) => {
    const json = body => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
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
    if (url.searchParams.get('uploadType') === 'media') {
      files.get(fileId).bytes = body;
      changes.push({ fileId, file: files.get(fileId).meta });
      return json({ id: fileId });
    }
    const boundary = body.subarray(0, body.indexOf('\r\n')).toString();
    const first = body.indexOf('\r\n\r\n') + 4;
    const second = body.indexOf('\r\n' + boundary, first);
    const descriptor = JSON.parse(body.subarray(first, second).toString());
    const id = fileId ?? name + '-' + (++nextId);
    const meta = { ...files.get(id)?.meta, ...descriptor, id };
    const bytes = body.subarray(body.indexOf('\r\n\r\n', second) + 4, body.lastIndexOf('\r\n' + boundary));
    files.set(id, { meta, bytes });
    changes.push({ fileId: id, file: meta });
    return json({ id });
  };
}
