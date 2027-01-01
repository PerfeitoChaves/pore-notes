// Where the PC keeps the automatic copies: the local server's side.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createCopies } from '../copies.mjs';
import { copiesBehind } from './copies-fixture.mjs';

const NAME = 'pore-copia-2027-01-05-070409.zip';

async function start(t) {
  const home = mkdtempSync(join(tmpdir(), 'pore-copias-'));
  const dir = join(home, 'copias');
  const answer = copiesBehind(() => createCopies({ dir }));
  const server = createServer((req, res) => answer(req, res) || res.writeHead(404).end());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => {
    server.close();
    rmSync(home, { recursive: true, force: true });
  });
  const ask = async (path, { method = 'POST', body } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/__pore_copies/${path}`, {
      method,
      body: body instanceof Uint8Array || typeof body !== 'object' ? body : JSON.stringify(body),
    });
    return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
  };
  const json = async (...args) => {
    const { status, bytes } = await ask(...args);
    return { status, ...JSON.parse(bytes) };
  };
  const put = async (name, ...pieces) => {
    const { token } = await json('begin');
    for (const piece of pieces) await json(`append?token=${token}`, { body: Buffer.from(piece) });
    return json('finish', { body: { token, name, size: Buffer.byteLength(pieces.join('')) } });
  };
  return { dir, home, ask, json, put };
}

describe('the automatic copies on the PC', () => {
  it('come in pieces, are whole at the end, and are read back', async (t) => {
    const { ask, json, put, dir } = await start(t);
    assert.equal((await put(NAME, 'um pedaço ', 'e outro')).status, 200);
    assert.equal(readFileSync(join(dir, NAME), 'utf8'), 'um pedaço e outro');
    const { copies, dir: told } = await json('list', { method: 'GET' });
    assert.deepEqual(copies, [{ name: NAME, size: Buffer.byteLength('um pedaço e outro') }]);
    assert.equal(told, dir);
    assert.equal(String((await ask(`file?name=${NAME}`, { method: 'GET' })).bytes), 'um pedaço e outro');
  });

  it('are not there while half made, nor when a piece never came', async (t) => {
    const { json, dir } = await start(t);
    const { token } = await json('begin');
    await json(`append?token=${token}`, { body: Buffer.from('metade') });
    assert.deepEqual((await json('list', { method: 'GET' })).copies, []);
    assert.equal((await json('finish', { body: { token, name: NAME, size: 999 } })).status, 409);
    assert.deepEqual(readdirSync(dir), [], 'the half is thrown away');
  });

  it('leave nothing behind when given up, nor of a day the PC was turned off in the middle', async (t) => {
    const { json, dir } = await start(t);
    const { token } = await json('begin');
    await json(`append?token=${token}`, { body: Buffer.from('metade') });
    await json('cancel', { body: { token } });
    assert.deepEqual(readdirSync(dir), []);
    const old = join(dir, 'sobra.part');
    writeFileSync(old, 'x');
    utimesSync(old, new Date(0), new Date(0));
    await json('begin');
    assert.equal(readdirSync(dir).includes('sobra.part'), false);
  });

  it('touch nothing outside their folder and no file that is not theirs', async (t) => {
    const { ask, json, put, dir, home } = await start(t);
    writeFileSync(join(home, 'notes.json'), 'minhas notas');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'tcc.zip'), 'meu tcc');
    for (const name of ['../notes.json', '..\\notes.json', 'tcc.zip', '', 'pore-copia-x.zip']) {
      assert.equal((await put(name, 'x')).status, 400, name);
      assert.equal((await ask(`file?name=${encodeURIComponent(name)}`, { method: 'GET' })).status, 404, name);
      await json('remove', { body: { names: [name] } });
    }
    assert.deepEqual((await json('list', { method: 'GET' })).copies, []);
    assert.equal(readFileSync(join(home, 'notes.json'), 'utf8'), 'minhas notas');
    assert.equal(readFileSync(join(dir, 'tcc.zip'), 'utf8'), 'meu tcc');
  });

  it('go away by name', async (t) => {
    const { json, put, dir } = await start(t);
    await put(NAME, 'x');
    await put('pore-antes-2027-01-06-070409.zip', 'y');
    await json('remove', { body: { names: [NAME] } });
    assert.deepEqual(readdirSync(dir), ['pore-antes-2027-01-06-070409.zip']);
  });
});
