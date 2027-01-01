// Keeps the automatic copies on the PC's disk, next to the notes. The page makes each one, whole,
// because only it has the files of the pages; here it comes in pieces and takes its name at the end.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const NAME = /^pore-(?:copia|antes)-\d{4}-\d{2}-\d{2}-\d{6}\.zip$/;
const MAX_PIECE_BYTES = 8 * 1024 * 1024;
/** More than any backup the app makes, so a page gone wrong does not fill the disk. */
const MAX_COPY_BYTES = 600 * 1024 * 1024;
const STALE_MS = 60 * 60 * 1000;

const isName = (name) => typeof name === 'string' && NAME.test(name);

async function readPiece(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total <= MAX_PIECE_BYTES) chunks.push(chunk);
  }
  return total <= MAX_PIECE_BYTES ? Buffer.concat(chunks) : null;
}

export function createCopies({ dir }) {
  /** The ones being made: token → where, and how much of it came. */
  const making = new Map();

  const list = () => {
    let names = [];
    try {
      names = fs.readdirSync(dir).filter(isName).sort();
    } catch {
      // No copy was ever made.
    }
    return names.flatMap((name) => {
      const stat = fs.statSync(path.join(dir, name), { throwIfNoEntry: false });
      return stat?.isFile() ? [{ name, size: stat.size }] : [];
    });
  };

  const giveUp = (token) => {
    const part = making.get(token);
    making.delete(token);
    if (part) fs.rmSync(part.file, { force: true });
  };

  /** What was left half made when the PC or the app was turned off. */
  const sweep = () => {
    const going = new Set([...making.values()].map(({ file }) => file));
    for (const name of fs.readdirSync(dir)) {
      const file = path.join(dir, name);
      if (!name.endsWith('.part') || going.has(file)) continue;
      if (Date.now() - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) > STALE_MS) fs.rmSync(file, { force: true });
    }
  };

  async function handle(req, res, url, readJson, sendJson) {
    const what = `${req.method} ${url.pathname.replace('/__pore_copies/', '')}`;

    if (what === 'GET list') return sendJson(res, 200, { ok: true, dir, copies: list() });

    if (what === 'GET file') {
      const copy = list().find(({ name }) => name === url.searchParams.get('name'));
      if (!copy) return sendJson(res, 404, { ok: false, error: 'Cópia não encontrada' });
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': copy.size,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      fs.createReadStream(path.join(dir, copy.name)).on('error', () => res.destroy()).pipe(res);
      return undefined;
    }

    if (what === 'POST begin') {
      fs.mkdirSync(dir, { recursive: true });
      sweep();
      const token = crypto.randomUUID();
      const file = path.join(dir, `${token}.part`);
      fs.writeFileSync(file, '', { mode: 0o600 });
      making.set(token, { file, size: 0 });
      return sendJson(res, 200, { ok: true, token });
    }

    if (what === 'POST append') {
      const token = url.searchParams.get('token');
      const part = making.get(token);
      const piece = await readPiece(req);
      if (!part) return sendJson(res, 404, { ok: false, error: 'Cópia desconhecida' });
      if (!piece || part.size + piece.length > MAX_COPY_BYTES) {
        giveUp(token);
        return sendJson(res, 413, { ok: false, error: 'Cópia grande demais' });
      }
      try {
        fs.appendFileSync(part.file, piece);
        part.size += piece.length;
      } catch (error) {
        giveUp(token);
        const full = error?.code === 'ENOSPC';
        return sendJson(res, full ? 507 : 500, { ok: false, error: full ? 'Sem espaço no disco' : 'Não foi possível gravar a cópia' });
      }
      return sendJson(res, 200, { ok: true });
    }

    if (what === 'POST finish') {
      const { token, name, size } = await readJson(req);
      const part = making.get(token);
      if (!part) return sendJson(res, 404, { ok: false, error: 'Cópia desconhecida' });
      // On the disk before it takes its name: a power cut must not leave an empty copy that looks whole.
      const written = fs.openSync(part.file, 'r+');
      let whole = false;
      try {
        whole = part.size === size && fs.fstatSync(written).size === size;
        if (whole) fs.fsyncSync(written);
      } finally {
        fs.closeSync(written);
      }
      if (!whole || !isName(name)) {
        giveUp(token);
        return sendJson(res, isName(name) ? 409 : 400, { ok: false, error: 'A cópia não chegou inteira' });
      }
      fs.renameSync(part.file, path.join(dir, name));
      making.delete(token);
      return sendJson(res, 200, { ok: true });
    }

    if (what === 'POST cancel') {
      giveUp((await readJson(req)).token);
      return sendJson(res, 200, { ok: true });
    }

    if (what === 'POST remove') {
      const { names } = await readJson(req);
      for (const name of Array.isArray(names) ? names : []) {
        if (isName(name)) fs.rmSync(path.join(dir, name), { force: true });
      }
      return sendJson(res, 200, { ok: true });
    }

    return sendJson(res, 404, { ok: false, error: 'Rota não encontrada' });
  }

  return { dir, handle };
}
