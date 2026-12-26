/**
 * The Cofre: files kept scrambled on this PC, that open only in the app and with their password.
 *
 * In its folder:
 *   cofre.json, cofre.copia.json  how the password opens the key of the Cofre
 *   indice, indice.anterior       what there is in it, scrambled
 *   arquivos/<id>                 one for each file, scrambled, with its own name inside
 *   miniaturas/<id>               its small picture, scrambled
 *
 * The password does not scramble the files. It scrambles a key made at random, and that key does the
 * rest: a new password writes one small file again, and not every film. Open, the key is only in the
 * memory of this process. Locked, it is nowhere, and there is no way around the password.
 */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { setMaxListeners } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdir, open, readdir, readFile, rename, statfs, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { addAbortSignal, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';

const MIN_PASSWORD = 8;
/** What each guess at the password costs: some 128 MB and a quarter of a second. */
const COST = 2 ** 17;
/** Nobody used it for this long: it locks. */
const IDLE_MS = 5 * 60_000;

const MAGIC = Buffer.from('PoreCof1');
/** A file is cut in pieces, each scrambled by itself, so that the middle of a film opens alone. */
const PIECE = 64 * 1024;
/** What proves, at the end of each piece, that not a bit of it changed. */
const TAG = 16;
/** What comes before the pieces: the id of the file and, scrambled, its name, kind, size and dates. */
const HEAD = 4096;
const MAX_THUMB = 2 * 1024 * 1024;

/** What a page may show by its address. The rest goes as plain bytes, which no window opens by itself. */
const SHOWN = /^(image\/(png|jpeg|gif|webp|avif|bmp|x-icon|svg\+xml)|(video|audio)\/[\w.+-]+)$/;

const README = [
  'Esta pasta é o Cofre do pore.',
  '',
  'O que está aqui foi embaralhado (criptografado) e só abre dentro do pore., com a senha do Cofre.',
  'Não renomeie nem apague nada daqui: cada arquivo desta pasta é um arquivo guardado.',
  'Para ter uma cópia de segurança, copie a pasta inteira.',
  '',
  'Sem a senha não há como abrir. Nem o pore. consegue.',
  '',
].join('\r\n');

/** An answer that is a no: the page is told why. */
class Refusal extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const locked = () => new Refusal(423, 'locked', 'O Cofre está trancado.');
const damaged = () => new Refusal(500, 'damaged', 'Este arquivo está danificado no disco.');
const noRoom = () => new Refusal(507, 'no-room', 'Não há espaço no disco para guardar este arquivo.');

const nonce = (n) => {
  const bytes = Buffer.alloc(12);
  bytes.writeBigUInt64BE(BigInt(n), 4);
  return bytes;
};

function seal(key, iv, plain) {
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([cipher.update(plain), cipher.final(), cipher.getAuthTag()]);
}

/** Throws when a single bit of it is not as it was written. */
function unseal(key, iv, sealed) {
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG });
  decipher.setAuthTag(sealed.subarray(-TAG));
  return Buffer.concat([decipher.update(sealed.subarray(0, -TAG)), decipher.final()]);
}

/** For what is written more than once with the same key: a new nonce each time, kept at its start. */
function pack(key, plain) {
  const iv = randomBytes(12);
  return Buffer.concat([iv, seal(key, iv, plain)]);
}
const unpack = (key, packed) => unseal(key, packed.subarray(0, 12), packed.subarray(12));

/** A key for each file and each use, all from the key of the Cofre: two things never share one. */
const keyFor = (master, use, id = '') => Buffer.from(hkdfSync('sha256', master, Buffer.from(id, 'hex'), `pore. cofre: ${use}`, 32));

const stretch = (password, { N, r, p, salt }) =>
  promisify(scrypt)(password.normalize('NFC'), Buffer.from(salt, 'base64'), 32, { N, r, p, maxmem: 256 * N * r });

/** Antivirus and backup programs hold a file they are looking at for a moment. */
async function patiently(work) {
  for (let times = 1; ; times++) {
    try {
      return await work();
    } catch (error) {
      if (times === 12 || !['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) throw error;
      await wait(25 * times);
    }
  }
}

/** Either the old content or the new one is on the disk, never half of it, even if the power goes. */
async function replaceFile(file, bytes) {
  const next = `${file}.novo`;
  const out = await open(next, 'w', 0o600);
  try {
    await out.writeFile(bytes);
    await out.sync();
  } finally {
    await out.close();
  }
  await patiently(() => rename(next, file));
}

const removeFile = (file) => patiently(() => unlink(file)).catch((error) => {
  if (error.code !== 'ENOENT') throw error;
});

/** A stream in pieces of the same size, the last one with what is left. Each is gone when the next comes. */
async function* inPieces(stream, onArrival) {
  const piece = Buffer.alloc(PIECE);
  let filled = 0;
  for await (const chunk of stream) {
    onArrival();
    for (let at = 0; at < chunk.length;) {
      const took = chunk.copy(piece, filled, at);
      at += took;
      filled += took;
      if (filled < PIECE) continue;
      yield piece;
      filled = 0;
    }
  }
  if (filled) yield piece.subarray(0, filled);
}

const cleanText = (text) => String(text ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim();
/** A name for people to read, with nothing in it that could make a path. */
const cleanName = (name) => cleanText(String(name ?? '').replace(/[/\\]+/g, ' ')).slice(0, 200);
const cleanFolder = (folder) => cleanText(folder).split(/[/\\]+/).map(cleanName).filter((part) => part && part !== '..').join('/').slice(0, 300);

/** The bytes a film asks for when it jumps: from here to there. Null is all of it. */
function rangeOf(header, size) {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
  if (!from && !to) return null;
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  return { start, end: from && to ? Math.min(Number(to) + 1, size) : size };
}

export function createCofre({ dir, cost = COST, idleMs = IDLE_MS }) {
  const files = path.join(dir, 'arquivos');
  const thumbs = path.join(dir, 'miniaturas');
  const indexFile = path.join(dir, 'indice');
  const keyFiles = [path.join(dir, 'cofre.json'), path.join(dir, 'cofre.copia.json')];

  /** All there is in memory while it is open. Null is locked. */
  let session = null;

  const exists = () => keyFiles.some((file) => existsSync(file));

  function lock(why) {
    if (!session) return;
    const { master, stop, clock, pages } = session;
    session = null;
    clearInterval(clock);
    // Films being watched and files arriving stop here, in the middle.
    stop.abort();
    master.fill(0);
    for (const page of pages) page.end(why);
  }

  function start(master, items) {
    lock('elsewhere');
    const stop = new AbortController();
    setMaxListeners(0, stop.signal);
    // By the clock on the wall: a PC that slept for an hour wakes up with it locked.
    const clock = setInterval(() => {
      if (Date.now() - session.usedAt > idleMs) lock('idle');
    }, Math.min(idleMs / 4, 5000));
    clock.unref();
    session = { key: randomBytes(32).toString('base64url'), master, items, stop, clock, pages: new Set(), usedAt: Date.now() };
    return session.key;
  }

  /** The open Cofre, for whoever brings the key given when it opened. */
  function enter(req, url, allowQueryKey = false) {
    if (session && Date.now() - session.usedAt > idleMs) lock('idle');
    const raw = req.headers['x-pore-cofre'] || (allowQueryKey ? url.searchParams.get('k') : '') || '';
    const given = Buffer.from(String(raw));
    const right = Buffer.from(session?.key ?? '');
    if (!session || given.length !== right.length || !timingSafeEqual(given, right)) throw locked();
    session.usedAt = Date.now();
    return session;
  }

  // The password

  let turn = Promise.resolve();
  let waiting = 0;
  /** One password at a time: each takes a lot of memory for a moment. */
  function inTurn(work) {
    if (waiting === 4) throw new Refusal(429, 'busy', 'Muitas tentativas ao mesmo tempo. Espere um pouco.');
    waiting++;
    const mine = turn.then(work).finally(() => { waiting--; });
    turn = mine.catch(() => {});
    return mine;
  }

  const readKeyFile = async (file) => {
    try {
      const text = await readFile(file, 'utf8');
      const { scrypt: how, key } = JSON.parse(text);
      // Bounds, so that a changed file cannot ask for all the memory of the PC.
      const sane =
        Boolean(how) &&
        Number.isInteger(how.N) &&
        how.N >= 2 ** 10 &&
        how.N <= 2 ** 20 &&
        (how.N & (how.N - 1)) === 0 &&
        how.r === 8 &&
        Number.isInteger(how.p) &&
        how.p >= 1 &&
        how.p <= 4;
      return sane && typeof how.salt === 'string' && how.salt && typeof key === 'string' && key
        ? { text, how, key: Buffer.from(key, 'base64') }
        : null;
    } catch {
      return null;
    }
  };

  /** The key of the Cofre, or null when the password is not the one. */
  const openKey = async (password, copy) => {
    let kek = null;
    try {
      kek = await stretch(password, copy.how);
      return unpack(kek, copy.key);
    } catch {
      return null;
    } finally {
      kek?.fill(0);
    }
  };

  async function writeKeyFiles(text) {
    // The copy goes first: halfway, one of the two passwords opens it, and the one used is the one that stays.
    for (const file of keyFiles.toReversed()) await replaceFile(file, text);
  }

  async function setPassword(password, master, beforeWrite) {
    const how = { N: cost, r: 8, p: 1, salt: randomBytes(16).toString('base64') };
    const kek = await stretch(password, how);
    let key;
    try {
      key = pack(kek, master).toString('base64');
    } finally {
      kek.fill(0);
    }
    beforeWrite?.();
    await writeKeyFiles(`${JSON.stringify({ app: 'pore. cofre', version: 1, scrypt: how, key }, null, 2)}\n`);
  }

  const checkNew = (password) => {
    if (typeof password !== 'string' || [...password].length < MIN_PASSWORD) {
      throw new Refusal(400, 'short', `A senha precisa de pelo menos ${MIN_PASSWORD} caracteres.`);
    }
  };
  const wrong = () => new Refusal(401, 'wrong', 'Senha errada.');

  const makeFolders = async () => {
    for (const folder of [files, thumbs]) await mkdir(folder, { recursive: true, mode: 0o700 });
  };

  /** Whatever is in the folder steps aside with another name. Nothing is erased. */
  async function setAside() {
    const now = new Date();
    const two = (n) => String(n).padStart(2, '0');
    const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
    let name = `cofre-antigo-${day}`;
    for (let n = 2; existsSync(path.join(path.dirname(dir), name)); n++) name = `cofre-antigo-${day}-${n}`;
    await patiently(() => rename(dir, path.join(path.dirname(dir), name)));
    return name;
  }

  async function create(password) {
    checkNew(password);
    if (exists()) throw new Refusal(409, 'exists', 'Já existe um Cofre neste PC.');
    if (existsSync(files) && (await readdir(files)).length) await setAside();
    await makeFolders();
    await writeFile(path.join(dir, 'LEIA-ME.txt'), README);
    const master = randomBytes(32);
    try {
      await setPassword(password, master);
      return { key: start(master, new Map()), lost: [] };
    } catch (error) {
      master.fill(0);
      throw error;
    }
  }

  async function unlock(password) {
    if (!exists()) throw new Refusal(404, 'none', 'Ainda não há um Cofre neste PC.');
    if (typeof password !== 'string') throw wrong();
    const copies = await Promise.all(keyFiles.map(readKeyFile));
    if (!copies.some(Boolean)) {
      throw new Refusal(500, 'damaged', 'O arquivo cofre.json está danificado, e sem ele a senha não abre o Cofre. Se tiver uma cópia da pasta, traga esse arquivo de volta.');
    }
    const same = copies[0]?.text === copies[1]?.text;
    for (const copy of same ? copies.slice(0, 1) : copies.filter(Boolean)) {
      const master = await openKey(password, copy);
      if (!master) continue;
      try {
        if (!same) await writeKeyFiles(copy.text);
        await makeFolders();
        const { items, lost } = await takeStock(master);
        return { key: start(master, items), lost };
      } catch (error) {
        master.fill(0);
        throw error;
      }
    }
    throw wrong();
  }

  async function changePassword(now, password, next) {
    const [copy] = (await Promise.all(keyFiles.map(readKeyFile))).filter(Boolean);
    if (typeof password !== 'string' || !copy) throw wrong();
    const master = await openKey(password, copy);
    if (!master) throw wrong();
    try {
      checkNew(next);
      if (now.stop.signal.aborted) throw locked();
      await setPassword(next, master, () => {
        if (now.stop.signal.aborted) throw locked();
      });
    } finally {
      master.fill(0);
    }
  }

  // What there is in it

  /** The head of a file tells what it is, so a lost list is made again from the files. */
  function sealHead(key, id, item) {
    const room = Buffer.alloc(HEAD - MAGIC.length - 16 - TAG);
    room.write(JSON.stringify(item));
    return Buffer.concat([MAGIC, Buffer.from(id, 'hex'), seal(key, nonce(0), room)]);
  }

  async function readHead(master, id) {
    const file = await open(path.join(files, id), 'r');
    const key = keyFor(master, 'arquivo', id);
    try {
      const { buffer, bytesRead } = await file.read(Buffer.alloc(HEAD), 0, HEAD, 0);
      if (
        bytesRead < HEAD ||
        !buffer.subarray(0, MAGIC.length).equals(MAGIC) ||
        !buffer.subarray(MAGIC.length, MAGIC.length + 16).equals(Buffer.from(id, 'hex'))
      ) {
        throw damaged();
      }
      const text = unseal(key, nonce(0), buffer.subarray(MAGIC.length + 16)).toString('utf8');
      const end = text.indexOf('\0');
      return JSON.parse(end === -1 ? text : text.slice(0, end));
    } finally {
      key.fill(0);
      await file.close();
    }
  }

  async function readIndex(master) {
    const key = keyFor(master, 'indice');
    try {
      for (const file of [indexFile, `${indexFile}.anterior`]) {
        try {
          return JSON.parse(unpack(key, await readFile(file)).toString('utf8')).items;
        } catch {
          // Missing or damaged: there is the one before it and, last of all, the files themselves.
        }
      }
      return [];
    } finally {
      key.fill(0);
    }
  }

  let saving = Promise.resolve();
  let next = null;
  /** Writes the list as it is now. Of the ones that pile up behind a slow disk, only the last is written. */
  function saveIndex({ master, items, stop }) {
    if (stop?.signal.aborted) throw locked();
    const waits = next !== null;
    const key = keyFor(master, 'indice');
    try {
      next = pack(key, Buffer.from(JSON.stringify({ items: [...items.values()] })));
    } finally {
      key.fill(0);
    }
    if (!waits) {
      saving = saving.catch(() => {}).then(async () => {
        const bytes = next;
        next = null;
        if (existsSync(indexFile)) await patiently(() => rename(indexFile, `${indexFile}.anterior`));
        await replaceFile(indexFile, bytes);
      });
    }
    return saving;
  }

  /** The list and the folder are made to agree, whatever happened while it was locked. */
  async function takeStock(master) {
    await saving.catch(() => {});
    const listed = await readIndex(master);
    const items = new Map(listed.map((item) => [item.id, item]));
    const found = new Set();
    const lost = [];
    let changed = false;
    for (const name of await readdir(files)) {
      const file = path.join(files, name);
      if (name.endsWith('.part')) await removeFile(file);
      if (!/^[0-9a-f]{32}$/.test(name)) continue;
      found.add(name);
      if (items.has(name)) continue;
      try {
        items.set(name, await readHead(master, name));
        changed = true;
      } catch {
        // Not of this Cofre, or damaged from its first bytes. It stays where it is.
      }
    }
    for (const item of listed) {
      if (found.has(item.id) && !item.deleting) continue;
      if (item.deleting) await erase(item);
      else lost.push(item.name);
      items.delete(item.id);
      changed = true;
    }
    if (changed) await saveIndex({ master, items });
    return { items, lost };
  }

  const itemOf = (now, id) => {
    const item = now.items.get(id);
    if (!item || item.deleting) throw new Refusal(404, 'gone', 'Este arquivo não está mais no Cofre.');
    return item;
  };

  /** Its pieces, open, from one byte to another. */
  async function* read(now, { id, size }, start = 0, end = size) {
    if (now.stop.signal.aborted) throw locked();
    const key = keyFor(now.master, 'arquivo', id);
    let file = null;
    try {
      file = await open(path.join(files, id), 'r');
      if ((await file.stat()).size !== HEAD + size + Math.ceil(size / PIECE) * TAG) throw damaged();
      const sealed = Buffer.alloc(PIECE + TAG);
      for (let n = Math.floor(start / PIECE); n * PIECE < end; n++) {
        if (now.stop.signal.aborted) throw locked();
        const length = Math.min(PIECE, size - n * PIECE) + TAG;
        await file.read(sealed, 0, length, HEAD + n * (PIECE + TAG));
        let plain;
        try {
          plain = unseal(key, nonce(n + 1), sealed.subarray(0, length));
        } catch {
          throw damaged();
        }
        yield plain.subarray(Math.max(0, start - n * PIECE), end - n * PIECE);
      }
    } finally {
      key.fill(0);
      await file?.close().catch(() => {});
    }
  }

  async function add(now, req, about) {
    const size = Number(req.headers['content-length'] ?? 0);
    const disk = await statfs(files);
    if (size > disk.bavail * disk.bsize - 50_000_000) throw noRoom();
    if (now.stop.signal.aborted) throw locked();

    let headerMeta = null;
    const rawMeta = req.headers['x-pore-meta'];
    if (typeof rawMeta === 'string' && rawMeta) {
      try {
        headerMeta = JSON.parse(Buffer.from(rawMeta, 'base64').toString('utf8'));
      } catch {
        headerMeta = null;
      }
    }
    const metaOf = (k) => (headerMeta && headerMeta[k] != null ? String(headerMeta[k]) : about.get(k));

    const id = randomBytes(16).toString('hex');
    const key = keyFor(now.master, 'arquivo', id);
    const part = path.join(files, `${id}.part`);
    const rawType = metaOf('type') ?? '';
    const item = {
      id,
      name: cleanName(metaOf('name')) || 'sem nome',
      folder: cleanFolder(metaOf('folder')),
      type: /^[\w.+-]+\/[\w.+-]+$/.test(rawType) ? rawType.toLowerCase().slice(0, 100) : '',
      size: 0,
      modified: Number(metaOf('modified')) || Date.now(),
      added: Date.now(),
    };
    let out = null;
    try {
      out = await open(part, 'wx', 0o600);
      let n = 0;
      const arriving = inPieces(addAbortSignal(now.stop.signal, req), () => { now.usedAt = Date.now(); });
      for await (const piece of arriving) {
        await out.write(seal(key, nonce(n + 1), piece), 0, piece.length + TAG, HEAD + n * (PIECE + TAG));
        item.size += piece.length;
        n++;
      }
      await out.write(sealHead(key, id, item), 0, HEAD, 0);
      await out.sync();
      await out.close();
      out = null;
      if (now.stop.signal.aborted) throw locked();
      await patiently(() => rename(part, path.join(files, id)));
    } catch (error) {
      await out?.close().catch(() => {});
      await removeFile(part);
      if (now.stop.signal.aborted) throw locked();
      throw error;
    } finally {
      key.fill(0);
    }
    if (now.stop.signal.aborted) throw locked();
    now.items.set(id, item);
    await saveIndex(now);
    return item;
  }

  async function erase({ id }) {
    await removeFile(path.join(thumbs, id));
    await removeFile(path.join(files, id));
  }

  async function remove(now, ids) {
    const going = ids.filter((id) => now.items.has(id)).map((id) => now.items.get(id));
    // Written before the files go, so that the power going off in between does not bring one back.
    for (const item of going) item.deleting = true;
    await saveIndex(now);
    for (const item of going) {
      await erase(item);
      now.items.delete(item.id);
    }
    await saveIndex(now);
  }

  async function setThumb(now, item, req, about) {
    const thumb = [Number(about.get('w')), Number(about.get('h'))];
    if (!thumb.every((side) => side >= 1 && side <= 4096)) throw new Refusal(400, 'thumb', 'Miniatura inválida.');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size <= MAX_THUMB) chunks.push(chunk);
    }
    if (size > MAX_THUMB) throw new Refusal(413, 'thumb', 'Miniatura grande demais.');
    if (now.stop.signal.aborted) throw locked();
    const thumbKey = keyFor(now.master, 'miniatura', item.id);
    let sealedThumb;
    try {
      sealedThumb = pack(thumbKey, Buffer.concat(chunks));
    } finally {
      thumbKey.fill(0);
    }
    await replaceFile(path.join(thumbs, item.id), sealedThumb);
    // Deleted while its picture was being made.
    if (now.items.get(item.id) !== item || item.deleting) return removeFile(path.join(thumbs, item.id));
    if (now.stop.signal.aborted) throw locked();
    item.thumb = thumb;
    return saveIndex(now);
  }

  // What the page asks

  const HEADERS = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
    // Were it ever to open as a page, nothing in it would run.
    'Content-Security-Policy': "sandbox; default-src 'none'; style-src 'unsafe-inline'",
  };

  async function sendFile(now, item, req, res) {
    const range = rangeOf(req.headers.range, item.size);
    const { start, end } = range ?? { start: 0, end: item.size };
    if (range && start >= end) {
      res.writeHead(416, { ...HEADERS, 'Content-Range': `bytes */${item.size}` }).end();
      return;
    }
    const pieces = read(now, item, start, end);
    // The first piece comes before the answer: a damaged file is still in time to say so.
    const first = await pieces.next();
    res.writeHead(range ? 206 : 200, {
      ...HEADERS,
      'Content-Type': SHOWN.test(item.type) ? item.type : 'application/octet-stream',
      'Content-Length': end - start,
      'Accept-Ranges': 'bytes',
      ...(range && { 'Content-Range': `bytes ${start}-${end - 1}/${item.size}` }),
    });
    const body = Readable.from((async function* () {
      if (first.done) return;
      yield first.value;
      for await (const piece of pieces) {
        now.usedAt = Date.now();
        yield piece;
      }
    })(), { objectMode: false });
    // Whoever watches jumps to another part, closes, or the Cofre locks: the rest is not sent.
    await pipeline(body, res, { signal: now.stop.signal }).catch(() => {});
    await pieces.return();
  }

  /** Whole and just as it was written: read again from the disk, piece by piece. */
  async function isGood(now, item) {
    try {
      for await (const _ of read(now, item)) {
        if (now.stop.signal.aborted) throw locked();
        now.usedAt = Date.now();
      }
      return true;
    } catch (error) {
      if (error.code === 'locked') throw error;
      return false;
    }
  }

  async function answer(req, res, url, readJson) {
    const [what, id] = url.pathname.replace('/__pore_cofre/', '').split('/');
    const about = url.searchParams;
    switch (`${req.method} ${what}`) {
      case 'GET status':
        if (session && Date.now() - session.usedAt > idleMs) lock('idle');
        return { exists: exists(), open: Boolean(session), idleMs };
      case 'POST create': {
        const { password } = await readJson(req);
        return inTurn(() => create(password));
      }
      case 'POST open': {
        const { password } = await readJson(req);
        return inTurn(() => unlock(password));
      }
      case 'POST lock':
        // No key needed: closing the window, or the PC, locks it too.
        lock('asked');
        return {};
      case 'POST away':
        // The same, but what is going in or out gets to end first: only the page knows of it.
        if (session?.pages.size) for (const page of session.pages) page.write('away\n');
        else lock('asked');
        return {};
      case 'POST start-over':
        return {
          aside: await inTurn(async () => {
            if (session) throw new Refusal(409, 'open', 'O Cofre está aberto.');
            await saving.catch(() => {});
            return setAside();
          }),
        };
    }

    const allowQueryKey = req.method === 'GET' && (what === 'file' || what === 'thumb') && /^[0-9a-f]{32}$/.test(id ?? '');
    const now = enter(req, url, allowQueryKey);
    switch (`${req.method} ${what}`) {
      case 'GET watch':
        // It stays open as long as the page does. Cut, the page is gone, and it locks.
        now.pages.add(res);
        res.on('close', () => {
          if (session === now) lock('closed');
        });
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'text/plain; charset=utf-8' }).flushHeaders();
        return null;
      case 'POST alive':
        return {};
      case 'GET list': {
        const disk = await statfs(files);
        return { items: [...now.items.values()].filter((item) => !item.deleting), free: disk.bavail * disk.bsize };
      }
      case 'POST add':
        return { item: await add(now, req, about) };
      case 'GET file':
        await sendFile(now, itemOf(now, id), req, res);
        return null;
      case 'POST verify':
        return { good: await isGood(now, itemOf(now, (await readJson(req)).id)) };
      case 'POST rename': {
        const asked = await readJson(req);
        const item = itemOf(now, asked.id);
        const name = cleanName(asked.name);
        if (!name) throw new Refusal(400, 'name', 'O arquivo precisa de um nome.');
        item.name = name;
        await saveIndex(now);
        return { item };
      }
      case 'POST delete': {
        const { ids } = await readJson(req);
        await remove(now, Array.isArray(ids) ? ids : []);
        return {};
      }
      case 'GET thumb': {
        const item = itemOf(now, id);
        if (!item.thumb) throw new Refusal(404, 'gone', 'Este arquivo não tem miniatura.');
        let rawThumb;
        try {
          rawThumb = await readFile(path.join(thumbs, id));
        } catch (error) {
          if (error?.code === 'ENOENT') throw new Refusal(404, 'gone', 'Este arquivo não tem miniatura.');
          throw damaged();
        }
        if (now.stop.signal.aborted) throw locked();
        const thumbKey = keyFor(now.master, 'miniatura', id);
        let picture;
        try {
          picture = unpack(thumbKey, rawThumb);
        } catch {
          throw damaged();
        } finally {
          thumbKey.fill(0);
        }
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'image/webp', 'Content-Length': picture.length }).end(picture);
        return null;
      }
      case 'POST thumb': {
        const item = itemOf(now, id);
        await setThumb(now, item, req, about);
        return { item };
      }
      case 'POST password': {
        const { password, next: chosen } = await readJson(req);
        await inTurn(() => changePassword(now, password, chosen));
        return {};
      }
    }
    throw new Refusal(404, 'route', 'Rota não encontrada');
  }

  return {
    dir,
    lock,
    async handle(req, res, url, readJson, sendJson) {
      const site = req.headers['sec-fetch-site'];
      const use = req.headers['sec-fetch-dest'];
      if ((site && site !== 'same-origin') || (use && !['empty', 'image', 'video', 'audio'].includes(use))) {
        sendJson(res, 403, { ok: false, error: 'Não autorizado' });
        return;
      }
      try {
        const said = await answer(req, res, url, readJson);
        if (said) sendJson(res, 200, { ok: true, ...said });
      } catch (failure) {
        const error = failure.code === 'ENOSPC' ? noRoom() : failure;
        if (!(error instanceof Refusal)) throw error;
        // What is still arriving is let through and forgotten, so that the page gets to read the answer.
        req.resume();
        if (res.headersSent) res.destroy();
        else sendJson(res, error.status, { ok: false, code: error.code, error: error.message });
      }
    },
  };
}
