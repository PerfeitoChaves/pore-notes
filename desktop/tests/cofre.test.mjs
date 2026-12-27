// The Cofre: what is on the disk says nothing, and only its password opens it, for as long as it is in use.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, truncateSync,
  writeFileSync,
} from 'node:fs';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { createCofre } from '../cofre.mjs';

const PASSWORD = 'manga verde no quintal';
/** The size of the pieces a file is cut in, to try the places where one ends and the next begins. */
const PIECE = 64 * 1024;

/** A Cofre behind a server, as in the app. Its password costs little here, so that the tests do not take minutes. */
async function makeCofre(t, options = {}) {
  const home = options.home ?? mkdtempSync(join(tmpdir(), 'pore-cofre-'));
  const dir = join(home, 'cofre');
  const cofre = createCofre({ dir, cost: 2 ** 10, ...options });
  const readJson = async (req) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  };
  const sendJson = (res, status, said) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(said));
  const server = createServer((req, res) => {
    cofre.handle(req, res, new URL(req.url, 'http://x'), readJson, sendJson).catch((error) => {
      if (res.headersSent) res.destroy();
      else sendJson(res, 500, { ok: false, error: String(error?.stack ?? error) });
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
    rmSync(home, { recursive: true, force: true });
  });

  const base = `http://127.0.0.1:${server.address().port}/__pore_cofre/`;
  let key = '';
  const ask = (what, { body, headers, ...init } = {}) => fetch(base + what, {
    ...init,
    method: init.method ?? (body === undefined ? 'GET' : 'POST'),
    headers: { ...(key && { 'x-pore-cofre': key }), ...headers },
    body: body === undefined || body instanceof Uint8Array ? body : JSON.stringify(body),
  });
  const said = async (what, init) => {
    const answer = await ask(what, init);
    return { status: answer.status, ...(await answer.json()) };
  };
  const enter = async (how, password) => {
    const answer = await said(how, { body: { password } });
    if (answer.key) ({ key } = answer);
    return answer;
  };
  const keep = async (name, bytes, more = {}) => {
    const about = new URLSearchParams({ name, type: '', modified: '1700000000000', ...more });
    const answer = await said(`add?${about}`, { method: 'POST', body: Uint8Array.from(bytes) });
    assert.equal(answer.status, 200, answer.error);
    return answer.item;
  };
  return {
    dir, home, base, ask, said, keep,
    create: (password = PASSWORD) => enter('create', password),
    open: (password = PASSWORD) => enter('open', password),
    lock: () => said('lock', { method: 'POST' }),
    names: async () => (await said('list')).items.map((item) => item.name).sort(),
    read: async (id, headers) => Buffer.from(await (await ask(`file/${id}`, { headers })).arrayBuffer()),
    key: () => key,
    useKey: (other) => { key = other; },
    fileOf: (id) => join(dir, 'arquivos', id),
  };
}

/** Every file of the Cofre on the disk. */
const onDisk = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile())
  .map((entry) => join(entry.parentPath, entry.name));

const until = async (what, check) => {
  for (const end = Date.now() + 10_000; !(await check()); await wait(20)) assert.ok(Date.now() < end, `never: ${what}`);
};

test('gives back what was kept, and only that is on the disk which says nothing', async (t) => {
  const cofre = await makeCofre(t);
  assert.deepEqual(await cofre.said('status'), { status: 200, ok: true, exists: false, open: false, idleMs: 300_000 });
  await cofre.create();
  const text = Buffer.from('uma linha que ninguém mais pode ler\n'.repeat(9000));
  const photo = randomBytes(3 * PIECE + 77);
  const kept = [
    await cofre.keep('Carta para a Lia.txt', text, { type: 'text/plain', folder: 'Gaveta/Cartas' }),
    await cofre.keep('praia.jpg', photo, { type: 'image/jpeg' }),
    await cofre.keep('vazio.bin', Buffer.alloc(0)),
    await cofre.keep('certinho.bin', photo.subarray(0, 2 * PIECE)),
  ];
  assert.deepEqual(
    { ...kept[0], id: '', added: 0 },
    { id: '', name: 'Carta para a Lia.txt', folder: 'Gaveta/Cartas', type: 'text/plain', size: text.length, modified: 1700000000000, added: 0 },
  );
  assert.ok(Math.abs(kept[0].added - Date.now()) < 60_000);

  await cofre.lock();
  await cofre.open();
  assert.deepEqual((await cofre.said('list')).items, kept, 'the same list after closing and opening');
  assert.deepEqual(await cofre.read(kept[0].id), text);
  assert.deepEqual(await cofre.read(kept[1].id), photo);
  assert.equal((await cofre.read(kept[2].id)).length, 0);
  assert.deepEqual(await cofre.read(kept[3].id), photo.subarray(0, 2 * PIECE));

  const files = onDisk(cofre.dir);
  const bytes = Buffer.concat(files.map((file) => readFileSync(file)));
  for (const trace of ['ninguém mais', 'Carta para a Lia', 'Gaveta', 'praia', 'text/plain', 'image/jpeg', PASSWORD, photo.subarray(500, 516)]) {
    assert.equal(bytes.includes(trace), false, `on the disk: ${trace}`);
    assert.equal(files.join('\n').includes(trace), false, `in a name: ${trace}`);
  }
  assert.match(readFileSync(join(cofre.dir, 'LEIA-ME.txt'), 'utf8'), /Cofre do pore/);
});

test('what is equal does not look equal on the disk', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  // The empty parts of a drawing, or the same file kept twice, would draw its shape for whoever looks.
  const same = Buffer.alloc(3 * PIECE, 7);
  const pieces = [];
  for (const { id } of [await cofre.keep('a', same), await cofre.keep('b', same)]) {
    const bytes = readFileSync(cofre.fileOf(id));
    for (let n = 0; n < 3; n++) pieces.push(bytes.subarray(4096 + n * (PIECE + 16)).subarray(0, 64).toString('hex'));
  }
  assert.equal(new Set(pieces).size, 6);
});

test('opens only with its password, and for whoever opened it', async (t) => {
  const cofre = await makeCofre(t);
  assert.equal((await cofre.open()).code, 'none', 'there is nothing to open yet');
  assert.equal((await cofre.create('curta')).code, 'short');
  assert.equal((await cofre.said('status')).exists, false);
  await cofre.create();
  const { id } = await cofre.keep('a.txt', Buffer.from('a'));
  assert.equal((await cofre.create('outra senha bem longa')).code, 'exists');

  const mine = cofre.key();
  assert.ok(mine.length > 40);
  const closed = async (why) => {
    for (const what of ['list', `file/${id}`, 'watch']) {
      const answer = await cofre.said(what);
      assert.deepEqual([answer.status, answer.code], [423, 'locked'], `${why}: ${what}`);
    }
    for (const [what, body] of [['add?name=x', new Uint8Array(3)], ['rename', { id, name: 'b' }], ['delete', { ids: [id] }], ['verify', { id }],
      [`thumb/${id}?w=1&h=1`, new Uint8Array(3)], ['alive', {}], ['password', { password: PASSWORD, next: 'outra senha bem longa' }]]) {
      assert.equal((await cofre.said(what, { body })).status, 423, `${why}: ${what}`);
    }
  };
  for (const other of ['', 'x', `${mine}x`, mine.slice(0, -1), randomBytes(32).toString('base64url')]) {
    cofre.useKey(other);
    await closed('with another key');
  }
  cofre.useKey(mine);
  assert.deepEqual(await cofre.names(), ['a.txt']);

  await cofre.lock();
  await closed('locked');
  assert.equal((await cofre.open('manga madura no quintal')).status, 401);
  assert.equal((await cofre.open('')).status, 401);
  assert.equal((await cofre.said('open', { body: { password: 7 } })).status, 401);
  await closed('after a wrong password');
  assert.equal((await cofre.said('status')).open, false);

  // Opened again it has a new key; the old one, in a page left open somewhere, is worth nothing.
  await cofre.open();
  assert.notEqual(cofre.key(), mine);
  assert.deepEqual(await cofre.names(), ['a.txt']);
  cofre.useKey(mine);
  await closed('with the key of before');
});

test('the same password opens it however the keyboard writes its accents', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create('coração de mãe'.normalize('NFC'));
  await cofre.lock();
  assert.equal((await cofre.open('coração de mãe'.normalize('NFD'))).status, 200);
});

test('makes a password slow to guess', async (t) => {
  const cofre = await makeCofre(t, { cost: undefined });
  await cofre.create();
  const { scrypt } = JSON.parse(readFileSync(join(cofre.dir, 'cofre.json'), 'utf8'));
  assert.ok(scrypt.N * scrypt.r * scrypt.p >= 2 ** 17 * 8, JSON.stringify(scrypt));
  await cofre.lock();
  assert.equal((await cofre.open()).status, 200);
});

test('opens the middle of a film without the rest of it', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const film = randomBytes(3 * PIECE + 1234);
  const { id } = await cofre.keep('festa.mp4', film, { type: 'video/mp4' });
  const last = film.length - 1;
  for (const [range, from, to] of [
    ['bytes=0-', 0, last], ['bytes=0-0', 0, 0], [`bytes=${PIECE - 1}-${PIECE}`, PIECE - 1, PIECE], [`bytes=${PIECE}-${2 * PIECE - 1}`, PIECE, 2 * PIECE - 1],
    ['bytes=70000-180000', 70000, 180000], [`bytes=${last}-`, last, last], ['bytes=-5', last - 4, last], [`bytes=100-${film.length * 9}`, 100, last],
  ]) {
    const answer = await cofre.ask(`file/${id}`, { headers: { Range: range } });
    assert.equal(answer.status, 206, range);
    assert.equal(answer.headers.get('content-range'), `bytes ${from}-${to}/${film.length}`, range);
    assert.deepEqual(Buffer.from(await answer.arrayBuffer()), film.subarray(from, to + 1), range);
  }
  const beyond = await cofre.ask(`file/${id}`, { headers: { Range: `bytes=${film.length}-` } });
  assert.deepEqual([beyond.status, beyond.headers.get('content-range')], [416, `bytes */${film.length}`]);
  const whole = await cofre.ask(`file/${id}`);
  assert.deepEqual([whole.status, whole.headers.get('accept-ranges'), whole.headers.get('content-length')], [200, 'bytes', String(film.length)]);
});

test('a file never opens as a page, is never stored, and is given only to the app', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const kept = {
    'pagina.html': await cofre.keep('pagina.html', Buffer.from('<script>alert(1)</script>'), { type: 'text/html' }),
    'desenho.svg': await cofre.keep('desenho.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { type: 'image/svg+xml' }),
    'foto.png': await cofre.keep('foto.png', Buffer.from('png'), { type: 'image/png' }),
    'filme.mp4': await cofre.keep('filme.mp4', Buffer.from('mp4'), { type: 'video/mp4' }),
    'torto': await cofre.keep('torto', Buffer.from('x'), { type: 'image/png\r\nSet-Cookie: a=b' }),
  };
  // A picture can say nothing but its address, so the key goes in it.
  const key = cofre.key();
  cofre.useKey('');
  const get = async (name, headers) => {
    const answer = await cofre.ask(`file/${kept[name].id}?k=${key}`, { headers });
    await answer.arrayBuffer();
    return answer;
  };
  for (const [name, type] of [['pagina.html', 'application/octet-stream'], ['desenho.svg', 'image/svg+xml'], ['foto.png', 'image/png'],
    ['filme.mp4', 'video/mp4'], ['torto', 'application/octet-stream']]) {
    const { status, headers } = await get(name);
    assert.deepEqual([status, headers.get('content-type')], [200, type], name);
    assert.equal(headers.get('cache-control'), 'no-store', name);
    assert.equal(headers.get('x-content-type-options'), 'nosniff', name);
    assert.equal(headers.get('cross-origin-resource-policy'), 'same-origin', name);
    assert.match(headers.get('content-security-policy'), /^sandbox; default-src 'none'/, name);
    assert.equal(headers.get('set-cookie'), null, name);
  }
  for (const [headers, status] of [
    [{ 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'image' }, 200],
    [{ 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'video' }, 200],
    [{ 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'empty' }, 200],
    [{ 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Dest': 'image' }, 403],
    // Another program's page on another port of this same PC.
    [{ 'Sec-Fetch-Site': 'same-site', 'Sec-Fetch-Dest': 'image' }, 403],
    [{ 'Sec-Fetch-Site': 'none', 'Sec-Fetch-Dest': 'document' }, 403],
    [{ 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'document' }, 403],
    [{ 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' }, 403],
  ]) assert.equal((await get('foto.png', headers)).status, status, JSON.stringify(headers));
});

test('a file that stops halfway leaves nothing behind', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const sending = request(`${cofre.base}add?name=metade.mp4`, { method: 'POST', headers: { 'x-pore-cofre': cofre.key(), 'Content-Length': 2_000_000 } });
  sending.on('error', () => {});
  sending.write(randomBytes(700_000));
  await until('the file starts to arrive', () => readdirSync(join(cofre.dir, 'arquivos')).length === 1);
  sending.destroy();
  await until('what came of it goes away', () => readdirSync(join(cofre.dir, 'arquivos')).length === 0);
  assert.deepEqual(await cofre.names(), []);

  // The PC went off while one was arriving.
  writeFileSync(cofre.fileOf(`${'a'.repeat(32)}.part`), randomBytes(5000));
  await cofre.lock();
  await cofre.open();
  assert.deepEqual(readdirSync(join(cofre.dir, 'arquivos')), []);
});

test('says there is no room before the file is sent', { timeout: 20_000 }, async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  assert.ok((await cofre.said('list')).free > 0);
  const sending = request(`${cofre.base}add?name=enorme.mkv`, { method: 'POST', headers: { 'x-pore-cofre': cofre.key(), 'Content-Length': 9e15 } });
  sending.on('error', () => {});
  sending.flushHeaders();
  const [answer] = await once(sending, 'response');
  assert.equal(answer.statusCode, 507);
  sending.destroy();
  assert.deepEqual(readdirSync(join(cofre.dir, 'arquivos')), []);
});

test('notices what was changed on the disk, and gives none of it', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const bytes = randomBytes(2 * PIECE + 500);
  const [one, two, three] = [await cofre.keep('1', bytes), await cofre.keep('2', bytes), await cofre.keep('3', bytes)];
  const good = async (item) => (await cofre.said('verify', { body: { id: item.id } })).good;
  for (const item of [one, two, three]) assert.equal(await good(item), true);

  // One byte of the second piece: the first is still right, and not a byte of the second gets out.
  const changed = readFileSync(cofre.fileOf(one.id));
  changed[4096 + PIECE + 16 + 1000] ^= 1;
  writeFileSync(cofre.fileOf(one.id), changed);
  await assert.rejects(cofre.read(one.id));
  assert.deepEqual(await cofre.read(one.id, { Range: `bytes=0-${PIECE - 1}` }), bytes.subarray(0, PIECE));
  assert.equal((await cofre.said(`file/${one.id}`, { headers: { Range: `bytes=${PIECE}-` } })).code, 'damaged');
  assert.equal(await good(one), false);

  // Two files with the names swapped.
  renameSync(cofre.fileOf(two.id), join(cofre.home, 'x'));
  renameSync(cofre.fileOf(three.id), cofre.fileOf(two.id));
  renameSync(join(cofre.home, 'x'), cofre.fileOf(three.id));
  assert.equal((await cofre.said(`file/${two.id}`)).code, 'damaged');
  renameSync(cofre.fileOf(two.id), join(cofre.home, 'x'));
  renameSync(cofre.fileOf(three.id), cofre.fileOf(two.id));
  renameSync(join(cofre.home, 'x'), cofre.fileOf(three.id));
  assert.equal(await good(two), true);

  // The first two pieces of a file, each in the place of the other.
  const straight = readFileSync(cofre.fileOf(three.id));
  const piece = (n) => straight.subarray(4096 + n * (PIECE + 16), 4096 + (n + 1) * (PIECE + 16));
  writeFileSync(cofre.fileOf(three.id), Buffer.concat([straight.subarray(0, 4096), piece(1), piece(0), piece(2)]));
  assert.equal((await cofre.said(`file/${three.id}`)).code, 'damaged');
  writeFileSync(cofre.fileOf(three.id), straight);

  // A file cut short, exactly where a piece ends.
  truncateSync(cofre.fileOf(two.id), 4096 + PIECE + 16);
  assert.equal((await cofre.said(`file/${two.id}`)).code, 'damaged');
  assert.equal(await good(two), false);
  assert.equal(await good(three), true);
});

test('a new name and a goodbye last', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const [a, b, c] = [await cofre.keep('a.txt', Buffer.from('a')), await cofre.keep('b.txt', Buffer.from('b')), await cofre.keep('c.txt', Buffer.from('c'))];
  assert.equal((await cofre.said('rename', { body: { id: a.id, name: ' férias\n../de julho.txt ' } })).item.name, 'férias .. de julho.txt');
  assert.equal((await cofre.said('rename', { body: { id: a.id, name: '  ' } })).status, 400);
  assert.equal((await cofre.said('rename', { body: { id: 'f'.repeat(32), name: 'x' } })).status, 404);
  assert.equal((await cofre.said(`thumb/${b.id}?w=2&h=1`, { body: Uint8Array.of(1) })).status, 200);
  assert.equal((await cofre.said('delete', { body: { ids: [b.id, c.id] } })).status, 200);
  assert.equal((await cofre.ask(`file/${b.id}`)).status, 404);
  for (const id of [b.id, c.id]) assert.equal(onDisk(cofre.dir).some((file) => file.includes(id)), false);
  await cofre.lock();
  await cofre.open();
  assert.deepEqual(await cofre.names(), ['férias .. de julho.txt']);
});

test('a file being deleted when the PC went off does not come back', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const { id } = await cofre.keep('não era pra voltar.txt', Buffer.from('x'));
  copyFileSync(cofre.fileOf(id), join(cofre.home, 'x'));
  await cofre.said('delete', { body: { ids: [id] } });
  await cofre.lock();
  // As it was between saying that the file goes and taking it from the disk: that list is the one before the last.
  copyFileSync(join(cofre.home, 'x'), cofre.fileOf(id));
  copyFileSync(join(cofre.dir, 'indice.anterior'), join(cofre.dir, 'indice'));
  assert.deepEqual((await cofre.open()).lost, []);
  assert.deepEqual(await cofre.names(), []);
  assert.equal(existsSync(cofre.fileOf(id)), false);
});

test('says which files were taken from its folder by hand', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const { id } = await cofre.keep('sumiu.txt', Buffer.from('x'));
  await cofre.keep('ficou.txt', Buffer.from('y'));
  await cofre.lock();
  renameSync(cofre.fileOf(id), join(cofre.home, 'x'));
  assert.deepEqual((await cofre.open()).lost, ['sumiu.txt']);
  assert.deepEqual(await cofre.names(), ['ficou.txt']);
  await cofre.lock();
  assert.deepEqual((await cofre.open()).lost, [], 'and says it once');
  // Put back in the folder, it is in the Cofre again.
  await cofre.lock();
  renameSync(join(cofre.home, 'x'), cofre.fileOf(id));
  await cofre.open();
  assert.deepEqual(await cofre.names(), ['ficou.txt', 'sumiu.txt']);
  assert.equal(String(await cofre.read(id)), 'x');
  await cofre.lock();
  rmSync(join(cofre.dir, 'arquivos'), { recursive: true });
  assert.deepEqual((await cofre.open()).lost.sort(), ['ficou.txt', 'sumiu.txt'], 'the whole folder went');
  await cofre.keep('novo.txt', Buffer.from('z'));
  assert.deepEqual(await cofre.names(), ['novo.txt']);
});

test('finds everything again when its list is lost', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const a = await cofre.keep('a.txt', Buffer.from('a'), { folder: 'Pasta', type: 'text/plain' });
  await cofre.keep('b.txt', Buffer.from('b'));
  await cofre.said('rename', { body: { id: a.id, name: 'novo nome.txt' } });
  await cofre.lock();

  writeFileSync(join(cofre.dir, 'indice'), randomBytes(300));
  assert.equal((await cofre.open()).status, 200);
  assert.equal((await cofre.names()).length, 2, 'from the list before that one');
  await cofre.lock();

  rmSync(join(cofre.dir, 'indice'));
  rmSync(join(cofre.dir, 'indice.anterior'), { force: true });
  await cofre.open();
  assert.deepEqual(await cofre.names(), ['a.txt', 'b.txt'], 'from the files themselves, with the names they came with');
  const back = (await cofre.said('list')).items.find((item) => item.name === 'a.txt');
  assert.deepEqual([back.folder, back.type, back.size, back.modified, back.added], ['Pasta', 'text/plain', 1, 1700000000000, a.added]);
  assert.equal(String(await cofre.read(a.id)), 'a');
});

test('changes the password without touching the files, and only for who knows it', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const { id } = await cofre.keep('a.txt', Buffer.from('a'));
  const before = readFileSync(cofre.fileOf(id));
  const NEXT = 'jabuticaba de setembro';
  const change = (password, next) => cofre.said('password', { body: { password, next } });
  assert.equal((await change('não é essa senha', NEXT)).code, 'wrong');
  assert.equal((await change(PASSWORD, 'curta')).code, 'short');
  assert.equal((await change(PASSWORD, NEXT)).status, 200);
  assert.deepEqual(await cofre.names(), ['a.txt'], 'still open');
  await cofre.lock();
  assert.equal((await cofre.open(PASSWORD)).code, 'wrong');
  assert.equal((await cofre.open(NEXT)).status, 200);
  assert.deepEqual(readFileSync(cofre.fileOf(id)), before);
  await cofre.lock();

  // What says how the password opens it is kept twice, and the old password is in neither.
  rmSync(join(cofre.dir, 'cofre.json'));
  assert.equal((await cofre.said('status')).exists, true);
  assert.equal((await cofre.open(PASSWORD)).code, 'wrong');
  assert.equal((await cofre.open(NEXT)).status, 200);
  await cofre.lock();
  assert.equal(existsSync(join(cofre.dir, 'cofre.json')), true, 'and made two again');
  writeFileSync(join(cofre.dir, 'cofre.json'), '{"scrypt":');
  assert.equal((await cofre.open(NEXT)).status, 200);
  await cofre.lock();
  // One that would ask for all the memory of the PC is not even tried.
  const greedy = JSON.parse(readFileSync(join(cofre.dir, 'cofre.json'), 'utf8'));
  greedy.scrypt.N = 2 ** 40;
  for (const broken of ['{}', JSON.stringify(greedy)]) {
    for (const file of ['cofre.json', 'cofre.copia.json']) writeFileSync(join(cofre.dir, file), broken);
    assert.equal((await cofre.open(NEXT)).code, 'damaged', broken);
  }
});

test('the small pictures are as closed as the files', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const { id } = await cofre.keep('praia.jpg', randomBytes(500), { type: 'image/jpeg' });
  const small = Buffer.from('RIFF a small picture WEBP');
  assert.equal((await cofre.said(`thumb/${id}`)).status, 404);
  assert.equal((await cofre.said(`thumb/${id}?w=0&h=3`, { body: Uint8Array.from(small) })).status, 400);
  assert.equal((await cofre.said(`thumb/${id}?w=560&h=373`, { body: randomBytes(3_000_000) })).status, 413);
  assert.deepEqual((await cofre.said(`thumb/${id}?w=560&h=373`, { body: Uint8Array.from(small) })).item.thumb, [560, 373]);
  await cofre.lock();
  await cofre.open();
  assert.deepEqual((await cofre.said('list')).items[0].thumb, [560, 373]);
  const answer = await cofre.ask(`thumb/${id}`);
  assert.deepEqual([answer.headers.get('content-type'), answer.headers.get('cache-control')], ['image/webp', 'no-store']);
  assert.deepEqual(Buffer.from(await answer.arrayBuffer()), small);
  assert.equal(Buffer.concat(onDisk(cofre.dir).map((file) => readFileSync(file))).includes('small picture'), false);
});

test('locks itself when it is left alone, and not before', { timeout: 20_000 }, async (t) => {
  const cofre = await makeCofre(t, { idleMs: 1200 });
  await cofre.create();
  await cofre.keep('a.txt', Buffer.from('a'));
  const told = cofre.ask('watch').then((answer) => answer.text());
  for (let i = 0; i < 8; i++) {
    await wait(300);
    assert.equal((await cofre.said('alive', { method: 'POST' })).status, 200);
  }
  assert.equal(await told, 'idle', 'the page hears that it locked, and why');
  assert.equal((await cofre.said('list')).status, 423);
});

test('a file that takes its time to arrive is use', async (t) => {
  const cofre = await makeCofre(t, { idleMs: 600 });
  await cofre.create();
  const sending = request(`${cofre.base}add?name=devagar.txt`, { method: 'POST', headers: { 'x-pore-cofre': cofre.key(), 'Content-Length': 100 } });
  const answered = once(sending, 'response');
  for (let i = 0; i < 10; i++) {
    sending.write('devagar...');
    await wait(150);
  }
  const [answer] = await answered;
  assert.equal(answer.statusCode, 200);
  assert.deepEqual(await cofre.names(), ['devagar.txt']);
});

test('locks when the page that opened it goes away', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const page = new AbortController();
  assert.equal((await cofre.ask('watch', { signal: page.signal })).status, 200);
  assert.equal((await cofre.said('status')).open, true);
  page.abort();
  await until('it locks', async () => !(await cofre.said('status')).open);
  assert.equal((await cofre.said('list')).status, 423);
});

test('tells the page that the window was closed, for it to lock once it is done', { timeout: 20_000 }, async (t) => {
  const cofre = await makeCofre(t);
  // The program asks for it without a key, and also when there is nothing to lock.
  const away = async () => assert.equal((await cofre.said('away', { method: 'POST' })).status, 200);
  await away();
  await cofre.create();
  const line = (await cofre.ask('watch')).body.pipeThrough(new TextDecoderStream()).getReader();
  const key = cofre.key();
  cofre.useKey('');
  await away();
  assert.equal((await line.read()).value, 'away\n');
  assert.equal((await cofre.said('status')).open, true);
  await cofre.lock();
  assert.equal((await line.read()).value, 'asked');
  assert.equal((await line.read()).done, true);

  // Nobody is there to be told.
  await cofre.open();
  assert.notEqual(cofre.key(), key);
  await away();
  assert.equal((await cofre.said('status')).open, false);
});

test('is open in one page at a time', { timeout: 20_000 }, async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const told = cofre.ask('watch').then((answer) => answer.text());
  const first = cofre.key();
  await cofre.open();
  assert.equal(await told, 'elsewhere');
  assert.deepEqual(await cofre.names(), []);
  cofre.useKey(first);
  assert.equal((await cofre.said('list')).status, 423);
});

test('locking cuts what was being read and what was arriving', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const film = randomBytes(40_000_000);
  const { id } = await cofre.keep('longo.mp4', film);
  const watching = (await cofre.ask(`file/${id}`)).body.getReader();
  let seen = (await watching.read()).value.length;
  const sending = request(`${cofre.base}add?name=metade.mp4`, { method: 'POST', headers: { 'x-pore-cofre': cofre.key(), 'Content-Length': 2_000_000 } });
  sending.on('error', () => {});
  sending.write(randomBytes(700_000));
  await until('the file starts to arrive', () => readdirSync(join(cofre.dir, 'arquivos')).length === 2);

  await cofre.lock();
  await assert.rejects(async () => {
    for (let next = await watching.read(); !next.done; next = await watching.read()) seen += next.value.length;
  });
  assert.ok(seen < film.length, `${seen} of ${film.length} bytes got out`);
  await until('what was arriving goes away', () => readdirSync(join(cofre.dir, 'arquivos')).length === 1);
  await cofre.open();
  assert.deepEqual(await cofre.names(), ['longo.mp4']);
});

test('leaves no file open behind who goes away', { skip: !existsSync('/proc/self/fd') && 'Only Linux tells which files are open' }, async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const { id } = await cofre.keep('longo.mp4', randomBytes(40 * PIECE));
  const left = () => readdirSync('/proc/self/fd').filter((fd) => {
    try {
      return readlinkSync(`/proc/self/fd/${fd}`).startsWith(cofre.dir);
    } catch {
      return false;
    }
  }).length;
  // Node closes a forgotten file some time later, and complains.
  let forgotten = 0;
  const complain = ({ message }) => { if (message.includes('garbage collection')) forgotten++; };
  process.on('warning', complain);
  t.after(() => process.off('warning', complain));

  for (let i = 0; i < 40; i++) {
    const page = connect(new URL(cofre.base).port, '127.0.0.1').on('error', () => {});
    page.write(`GET /__pore_cofre/file/${id} HTTP/1.1\r\nHost: x\r\nx-pore-cofre: ${cofre.key()}\r\n\r\n`);
    // Some go as soon as they asked, some in the middle of the film.
    if (i % 2) await once(page, 'data');
    else await new Promise((sent) => page.write('', sent));
    page.destroy();
    await once(page, 'close');
  }
  await until('they are all closed', () => left() === 0);
  assert.equal(forgotten, 0);
});

test('starts again without a forgotten password, and throws nothing away', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create('a senha que esqueci');
  const { id } = await cofre.keep('a.txt', Buffer.from('a'));
  assert.equal((await cofre.said('start-over', { method: 'POST' })).status, 409, 'not with it open');
  await cofre.lock();
  const { aside } = await cofre.said('start-over', { method: 'POST' });
  assert.match(aside, /^cofre-antigo-\d{4}-\d\d-\d\d/);
  assert.equal((await cofre.said('status')).exists, false);
  await cofre.create();
  assert.deepEqual(await cofre.names(), []);
  await cofre.lock();
  // The password came back to mind: the old folder takes its place again.
  renameSync(cofre.dir, join(cofre.home, 'o novo'));
  renameSync(join(cofre.home, aside), cofre.dir);
  await cofre.open('a senha que esqueci');
  assert.equal(String(await cofre.read(id)), 'a');
});

test('a Cofre without its key file is not mixed with a new one', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  await cofre.keep('a.txt', Buffer.from('a'));
  await cofre.lock();
  for (const file of ['cofre.json', 'cofre.copia.json']) renameSync(join(cofre.dir, file), join(cofre.home, file));
  await cofre.create('outra senha bem longa');
  assert.deepEqual(await cofre.names(), []);
  const old = readdirSync(cofre.home).find((name) => name.startsWith('cofre-antigo-'));
  assert.equal(readdirSync(join(cofre.home, old, 'arquivos')).length, 1);
});

test('takes many files at once without losing one', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create();
  const all = Array.from({ length: 60 }, (_, i) => `foto ${i}.jpg`);
  const kept = await Promise.all(all.map(async (name, i) => {
    const item = await cofre.keep(name, Buffer.from(name));
    if (i % 3 === 0) await cofre.said(`thumb/${item.id}?w=3&h=2`, { body: Uint8Array.of(i) });
    if (i % 5 === 0) await cofre.said('delete', { body: { ids: [item.id] } });
    return item;
  }));
  const left = all.filter((_, i) => i % 5).sort();
  assert.deepEqual(await cofre.names(), left);
  await cofre.lock();
  assert.deepEqual((await cofre.open()).lost, []);
  assert.deepEqual(await cofre.names(), left);
  assert.equal(String(await cofre.read(kept[7].id)), 'foto 7.jpg');
  assert.equal(statSync(cofre.fileOf(kept[7].id)).size, 4096 + 10 + 16);
});

test('racing change-password with lock never zeroes the stored master key (C1)', async (t) => {
  const cofre = await makeCofre(t, { cost: 2 ** 14 });
  await cofre.create(PASSWORD);
  const { id } = await cofre.keep('segredo.txt', Buffer.from('intacto-apos-corrida'));
  const nextPassword = 'nova senha bem segura para o cofre';

  // Trigger password change and immediate concurrent lock in parallel.
  const [changeRes, lockRes] = await Promise.all([
    cofre.said('password', { body: { password: PASSWORD, next: nextPassword } }),
    cofre.lock(),
  ]);
  assert.equal(lockRes.status, 200);
  assert.ok([200, 423].includes(changeRes.status), `unexpected status ${changeRes.status}`);

  // Whichever password won, the vault must still open cleanly and decrypt the file.
  const openNext = await cofre.open(nextPassword);
  const openOld = openNext.status === 200 ? null : await cofre.open(PASSWORD);
  assert.equal(openNext.status === 200 || openOld?.status === 200, true, 'master key must not be corrupted');
  assert.equal(String(await cofre.read(id)), 'intacto-apos-corrida');
});

test('start-over refuses to move an active vault while open races with it (M2)', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create(PASSWORD);
  const { id } = await cofre.keep('guardado.txt', Buffer.from('fica-no-cofre'));
  await cofre.lock();

  // Race open() against start-over: either open succeeds (and start-over gets 409) or start-over moves first (and open gets 404/401).
  const [openRes, resetRes] = await Promise.all([
    cofre.open(PASSWORD),
    cofre.said('start-over', { method: 'POST' }),
  ]);
  if (openRes.status === 200) {
    assert.equal(resetRes.status, 409);
    assert.equal(String(await cofre.read(id)), 'fica-no-cofre');
  } else {
    assert.equal(resetRes.status, 200);
    assert.equal((await cofre.said('status')).exists, false);
  }
});

test('rejects malformed or out-of-bounds scrypt parameters in key file (M3)', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create(PASSWORD);
  await cofre.lock();
  const keyPath = join(cofre.dir, 'cofre.json');
  const backupPath = join(cofre.dir, 'cofre.copia.json');
  const original = JSON.parse(readFileSync(keyPath, 'utf8'));

  for (const badScrypt of [
    { N: 3, r: 8, p: 1 },
    { N: 512, r: 8, p: 1 },
    { N: 2 ** 24, r: 8, p: 1 },
    { N: 1024, r: 0, p: 1 },
    { N: 1024, r: 8, p: 0 },
  ]) {
    const tampered = JSON.stringify({ ...original, scrypt: badScrypt });
    writeFileSync(keyPath, tampered);
    writeFileSync(backupPath, tampered);
    const res = await cofre.open(PASSWORD);
    assert.notEqual(res.status, 200, `must reject scrypt ${JSON.stringify(badScrypt)}`);
  }
});

test('restricts ?k= query auth strictly to GET file/thumb and accepts X-Pore-Meta header on add (M4)', async (t) => {
  const cofre = await makeCofre(t);
  await cofre.create(PASSWORD);
  const key = cofre.key();
  const metaHeader = Buffer.from(
    JSON.stringify({ name: 'via-header.txt', type: 'text/plain', modified: 1700000000000 }),
    'utf8',
  ).toString('base64');
  const added = await cofre.said('add', {
    method: 'POST',
    headers: { 'x-pore-meta': metaHeader },
    body: Buffer.from('cabecalho-seguro'),
  });
  assert.equal(added.status, 200);
  assert.equal(added.item.name, 'via-header.txt');

  // Drop the header key so only ?k= is supplied.
  cofre.useKey('');
  assert.equal((await cofre.ask(`list?k=${key}`)).status, 423);
  assert.equal((await cofre.ask(`delete?k=${key}`, { method: 'POST', body: { ids: [added.item.id] } })).status, 423);
  assert.equal((await cofre.ask(`file/${added.item.id}?k=${key}`)).status, 200);
});

