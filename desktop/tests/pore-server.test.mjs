import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const SERVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'pore-server.mjs');

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = http.createServer();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** Raw GET: the path goes on the wire exactly as written (no URL normalization). */
function get(port, rawPath, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: rawPath, method: 'GET', headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
      },
    );
    req.on('error', reject);
    req.end();
  });
}

it('goes whole into the installer: with one file missing, the installed app would not open', () => {
  const folder = path.dirname(SERVER);
  const setup = fs.readFileSync(path.join(folder, 'installer', 'pore.iss'), 'utf8');
  const needed = new Set();
  const follow = (name) => {
    if (needed.has(name)) return;
    needed.add(name);
    // What it imports, and what it starts by name, like the worker of the voices.
    const names = fs.readFileSync(path.join(folder, name), 'utf8').matchAll(/'(?:\.\/)?([\w-]+\.mjs)'/g);
    for (const [, other] of names) follow(other);
  };
  follow(path.basename(SERVER));
  assert.ok(needed.has('neural-worker.mjs'), 'the files were not followed');
  assert.deepEqual([...needed].filter((name) => !setup.includes(`Source: "desktop\\${name}"; DestDir: "{app}\\desktop"`)), []);
});

describe('pore-server', () => {
  let child;
  let port;
  let vaultDir;
  let exited = false;

  before(async () => {
    port = await freePort();
    vaultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pore-vault-test-'));
    child = spawn(process.execPath, [SERVER, '--print-ready'], {
      env: { ...process.env, PORE_PORT: String(port), PORE_VAULT_DIR: vaultDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.on('exit', () => {
      exited = true;
    });
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('server did not start')), 10_000);
      child.stdout.on('data', (d) => {
        if (String(d).includes('listening')) {
          clearTimeout(timer);
          resolve();
        }
      });
      child.on('exit', (code) => reject(new Error(`server exited early (${code})`)));
    });
  });

  after(() => {
    child?.kill();
    fs.rmSync(vaultDir, { recursive: true, force: true });
  });

  it('keeps captures until acknowledged and preserves concurrent arrivals', async () => {
    const post = async (suffix, body = {}) => {
      const origin = 'http://127.0.0.1:' + port;
      const res = await fetch(origin + '/__pore_quick_capture' + suffix, {
        method: 'POST', headers: { Origin: origin, 'X-Pore-Client': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      assert.equal(res.status, 200);
      return res.json();
    };
    const first = (await post('', { content: 'a' })).item;
    for (const endpoint of ['/pending', '/pending', '/drain']) {
      assert.deepEqual((await post(endpoint)).items, [first]);
    }
    const second = (await post('', { content: 'b' })).item;
    await post('/ack', { ids: [first.id] });
    await post('/ack', { ids: [first.id] });
    assert.deepEqual((await post('/pending')).items, [second]);
  });

  it('keeps the automatic copies next to the notes, for the app alone', async () => {
    const origin = `http://127.0.0.1:${port}`;
    const list = (headers) => fetch(`${origin}/__pore_copies/list`, { headers });
    assert.equal((await list({})).status, 403, 'a page that does not say who it is');
    assert.equal((await list({ 'X-Pore-Client': '1', Origin: 'https://example.com' })).status, 403);
    const mine = await (await list({ 'X-Pore-Client': '1' })).json();
    assert.deepEqual([mine.dir, mine.copies], [path.join(vaultDir, 'copias'), []]);
  });

  it('never takes pages it cannot read for an empty disk, and brings back the last good copy of broken ones', async () => {
    const ask = async (action, body) => {
      const res = await fetch(`http://127.0.0.1:${port}/__pore_vault/${action}`, {
        method: body ? 'POST' : 'GET',
        headers: { 'X-Pore-Client': '1', 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      });
      return { status: res.status, ...(await res.json()) };
    };
    const file = path.join(vaultDir, 'notes.json');
    await ask('write', { key: 'notes', savedAt: 10, data: [{ id: 'a' }] });
    assert.deepEqual((await ask('read')).records.notes, { savedAt: 10, data: [{ id: 'a' }] });

    // Cut in the middle, as when the power goes.
    fs.writeFileSync(file, '{"savedAt":20,"data":[{"id":"a"},{"i');
    assert.deepEqual((await ask('read')).records.notes, { savedAt: 10, data: [{ id: 'a' }] });
    const aside = fs.readdirSync(vaultDir).find((name) => name.startsWith('notes-danificado-'));
    assert.match(fs.readFileSync(path.join(vaultDir, aside), 'utf8'), /"savedAt":20/, 'the broken one is kept');

    // Something there that does not open.
    fs.mkdirSync(file);
    assert.equal((await ask('read')).status, 500);
    assert.equal((await ask('write', { key: 'notes', savedAt: 30, data: [] })).ok, false);
    fs.rmdirSync(file);
    fs.rmSync(path.join(vaultDir, aside));
    fs.rmSync(path.join(vaultDir, 'snapshots'), { recursive: true, force: true });
  });

  it('lets the page ask GitHub for the latest version, and Google for the calendar and the e-mails', () => {
    const csp = /const CSP_HEADER =\s*"([^"]+)"/.exec(fs.readFileSync(SERVER, 'utf8'))[1];
    assert.match(csp, /connect-src [^;]*https:\/\/api\.github\.com /);
    assert.match(csp, /connect-src [^;]*https:\/\/www\.googleapis\.com /);
    assert.match(csp, /connect-src [^;]*https:\/\/gmail\.googleapis\.com /);
  });

  it('survives malformed percent-encoding in the path', async () => {
    const res = await get(port, '/%E0');
    assert.notEqual(res.status, 200);
    const ping = await get(port, '/__pore_ping');
    assert.equal(ping.status, 200, 'still answering after the bad request');
    assert.equal(exited, false);
  });

  it('allows Supabase HTTPS and Realtime WebSocket connections in desktop CSP', async () => {
    const src = fs.readFileSync(SERVER, 'utf8');
    const match = /const CSP_HEADER =\s*"([^"]+)"/.exec(src);
    assert.ok(match, 'CSP_HEADER definition found in pore-server.mjs');
    const cspFromSource = match[1];
    const connectSrc = cspFromSource.split(';').map((s) => s.trim()).find((s) => s.startsWith('connect-src ')) || '';
    assert.match(connectSrc, /https:\/\/\*\.supabase\.co\b/);
    assert.match(connectSrc, /wss:\/\/\*\.supabase\.co\b/);

    const res = await fetch(`http://127.0.0.1:${port}/`);
    if (res.status === 200) {
      assert.equal(res.headers.get('content-security-policy'), cspFromSource);
    }
  });

  it('refuses paths that leave dist/', async () => {
    // Encoded slashes survive URL parsing and decode to "../": these must be refused,
    // including a sibling folder whose name starts with "dist" (old startsWith check).
    for (const p of ['/..%2f..%2fetc%2fpasswd', '/..%2fdist-evil%2fx', '/%00']) {
      const res = await get(port, p);
      assert.equal(res.status, 404, p);
    }
    // Dot segments are resolved by the URL parser and stay inside dist/ (index.html fallback).
    for (const p of ['/%2e%2e/%2e%2e/etc/passwd', '/../../etc/passwd']) {
      const res = await get(port, p);
      assert.doesNotMatch(res.body, /root:/, p);
    }
  });

  it('keeps the Cofre to the app, and locks it as Pore.exe asks when its window closes', async () => {
    const origin = 'http://127.0.0.1:' + port;
    const client = { Origin: origin, 'X-Pore-Client': '1' };
    const post = (what, body, headers) => fetch(`${origin}/__pore_cofre/${what}`, { method: 'POST', headers: { ...client, ...headers }, body });
    assert.equal((await get(port, '/__pore_cofre/status')).status, 403, 'another program or page');
    assert.deepEqual(JSON.parse((await get(port, '/__pore_cofre/status', client)).body), { ok: true, exists: false, open: false, idleMs: 300_000 });

    const { key } = await (await post('create', JSON.stringify({ password: 'manga verde no quintal' }))).json();
    const { item } = await (await post('add?name=foto.png&type=image%2Fpng', 'uma foto', { 'X-Pore-Cofre': key })).json();
    assert.equal(fs.existsSync(path.join(vaultDir, 'cofre', 'arquivos', item.id)), true);

    // A picture asks by its address alone, and the key in it is what lets it in.
    const photo = `/__pore_cofre/file/${item.id}?k=${key}`;
    assert.deepEqual(await get(port, photo), { status: 200, body: 'uma foto' });
    assert.equal((await get(port, photo, { Host: 'evil.example' })).status, 403);
    assert.equal((await get(port, photo, { Origin: 'https://evil.example' })).status, 403);
    assert.equal((await get(port, photo, { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
    assert.equal((await get(port, `/__pore_cofre/file/${item.id}`)).status, 403);
    // The key does not stand in for the app where more than a picture is asked for.
    const erase = await fetch(`${origin}/__pore_cofre/delete?k=${key}`, { method: 'POST', body: JSON.stringify({ ids: [item.id] }) });
    assert.equal(erase.status, 403);

    const bye = await new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port, path: '/__pore_cofre/away', method: 'POST', headers: { 'X-Pore-Client': '1', 'Content-Length': 0 } }, resolve);
      req.on('error', reject);
      req.end();
    });
    assert.equal(bye.statusCode, 200);
    bye.resume();
    assert.equal((await get(port, photo)).status, 423);
  });

  it('rejects API calls from other origins', async () => {
    const res = await get(port, '/__pore_web/preview?url=https%3A%2F%2Fexample.com', {
      Origin: 'https://evil.example',
      'X-Pore-Client': '1',
    });
    assert.equal(res.status, 403);
  });

  it('only tells the app itself about its voices', async () => {
    assert.equal((await get(port, '/__pore_voice/packs')).status, 403);
    assert.equal((await get(port, '/__pore_voice/packs', { 'x-pore-client': '1', Origin: 'https://example.com' })).status, 403);
    const told = await get(port, '/__pore_voice/packs', { 'x-pore-client': '1' });
    assert.equal(told.status, 200);
    assert.ok(Array.isArray(JSON.parse(told.body).packs));
  });

  it('accepts case-insensitive local Origin, HEAD ping, and blocks unknown /__pore_ routes or spoofed Host', async () => {
    const headRes = await fetch(`http://127.0.0.1:${port}/__pore_ping`, {
      method: 'HEAD',
      headers: { Origin: `HTTP://LOCALHOST:${port}` },
    });
    assert.equal(headRes.status, 200);

    const unknownApi = await get(port, '/__pore_unknown');
    assert.equal(unknownApi.status, 404);

    const badHostStatic = await get(port, '/', { Host: 'evil.example' });
    assert.equal(badHostStatic.status, 403);
  });

  it('guards /__pore_ai/* against missing client header, foreign origins, and SSRF URLs', async () => {
    const origin = `http://127.0.0.1:${port}`;
    // Missing X-Pore-Client must be refused
    const noClient = await fetch(`${origin}/__pore_ai/models`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434' }),
    });
    assert.equal(noClient.status, 403);

    // Foreign Origin must be refused
    const badOrigin = await fetch(`${origin}/__pore_ai/models`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'X-Pore-Client': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ provider: 'ollama', baseUrl: 'http://127.0.0.1:11434' }),
    });
    assert.equal(badOrigin.status, 403);

    // Cloud metadata SSRF target must be rejected with 400
    const ssrfRes = await fetch(`${origin}/__pore_ai/models`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Pore-Client': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ provider: 'ollama', baseUrl: 'http://169.254.169.254/latest/meta-data' }),
    });
    assert.equal(ssrfRes.status, 400);
    const ssrfJson = await ssrfRes.json();
    assert.match(String(ssrfJson.error || ''), /bloqueado|segurança|inválid/i);

    // Non-HTTPS cloud provider URL must be rejected with 400
    const httpCloud = await fetch(`${origin}/__pore_ai/models`, {
      method: 'POST',
      headers: {
        Origin: origin,
        'X-Pore-Client': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ provider: 'openai', baseUrl: 'http://api.openai.com/v1', apiKey: 'sk-test' }),
    });
    assert.equal(httpCloud.status, 400);
  });
  describe('with a model answering behind it', () => {
    let upstream;
    let baseUrl;
    let dropped;
    before(async () => {
      // Answers as Ollama and LM Studio do; asked for "endless" it never stops by itself, and "full" runs out of room.
      // "dropped" is closed half way by something in between, with no sign of an error.
      // "reasoning" refuses a temperature, as OpenAI's own models do, and "breaks" fails once it has begun, as OpenRouter tells it.
      upstream = http.createServer(async (req, res) => {
        const chunks = [];
        for await (const chunk of req) chunks.push(chunk);
        const { model, temperature } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        if (model === 'reasoning' && temperature !== undefined) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: `Unsupported value: 'temperature' does not support ${temperature} with this model.` } }));
          return;
        }
        const say = (text) => res.write(req.url === '/api/chat'
          ? `${JSON.stringify({ message: { content: text } })}\n`
          : `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
        const finish = (reason) => res.end(req.url === '/api/chat'
          ? `${JSON.stringify({ message: { content: '' }, done: true, done_reason: reason })}\n`
          : `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: reason }] })}\n\ndata: [DONE]\n\n`);
        say('Olá, ');
        if (model === 'full') {
          finish('length');
          return;
        }
        if (model === 'dropped') {
          res.end();
          return;
        }
        if (model === 'breaks') {
          res.end(`data: ${JSON.stringify({ error: { message: 'Provider overloaded' }, choices: [{ delta: { content: '' }, finish_reason: 'error' }] })}\n\n`);
          return;
        }
        if (model !== 'endless') {
          say('mundo.');
          finish('stop');
          return;
        }
        const talking = setInterval(() => say('e '), 20);
        res.on('close', () => {
          clearInterval(talking);
          dropped?.();
        });
      });
      await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
      baseUrl = `http://127.0.0.1:${upstream.address().port}`;
    });
    after(() => {
      upstream.closeAllConnections();
      upstream.close();
    });

    const ask = (body, signal) => fetch(`http://127.0.0.1:${port}/__pore_ai/stream`, {
      method: 'POST',
      headers: { 'X-Pore-Client': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Oi' }], ...body }),
      signal,
    });

    it('asks again without a temperature when the model takes none', async () => {
      const answer = await (await ask({ provider: 'lmstudio', model: 'reasoning', temperature: 0.4, baseUrl: `${baseUrl}/v1` })).text();
      assert.deepEqual(answer.trim().split('\n').map((line) => JSON.parse(line)), [
        { t: 'token', v: 'Olá, ' }, { t: 'token', v: 'mundo.' }, { t: 'done' },
      ]);
    });

    it('tells what went wrong when the model fails half way', async () => {
      const answer = await (await ask({ provider: 'lmstudio', model: 'breaks', baseUrl: `${baseUrl}/v1` })).text();
      assert.deepEqual(answer.trim().split('\n').map((line) => JSON.parse(line)), [
        { t: 'token', v: 'Olá, ' }, { t: 'error', v: 'Provider overloaded' },
      ]);
    });

    for (const [provider, path] of [['ollama', ''], ['lmstudio', '/v1']]) {
      it(`streams what ${provider} answers`, async () => {
        const answer = await (await ask({ provider, model: 'short', baseUrl: baseUrl + path })).text();
        assert.deepEqual(answer.trim().split('\n').map((line) => JSON.parse(line)), [
          { t: 'token', v: 'Olá, ' }, { t: 'token', v: 'mundo.' }, { t: 'done' },
        ]);
      });

      it(`tells when ${provider} ran out of room before the end`, async () => {
        const answer = await (await ask({ provider, model: 'full', baseUrl: baseUrl + path })).text();
        assert.deepEqual(answer.trim().split('\n').map((line) => JSON.parse(line)), [
          { t: 'token', v: 'Olá, ' }, { t: 'done', cut: true },
        ]);
      });

      it(`does not take what ${provider} sent before the connection closed for all of it`, async () => {
        const answer = await (await ask({ provider, model: 'dropped', baseUrl: baseUrl + path })).text();
        assert.deepEqual(answer.trim().split('\n').map((line) => JSON.parse(line)), [
          { t: 'token', v: 'Olá, ' }, { t: 'error', v: 'A resposta da IA foi interrompida. Tente de novo.' },
        ]);
      });

      it(`makes ${provider} stop when the person does`, async () => {
        const stopped = new Promise((resolve) => { dropped = () => resolve(true); });
        const stop = new AbortController();
        const answer = await ask({ provider, model: 'endless', baseUrl: baseUrl + path }, stop.signal);
        await answer.body.getReader().read();
        stop.abort();
        const late = new Promise((resolve) => setTimeout(resolve, 3000, false).unref());
        assert.equal(await Promise.race([stopped, late]), true, 'the model went on by itself');
      });
    }
  });
});
