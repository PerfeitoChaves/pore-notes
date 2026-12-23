import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import { createNeuralVoice } from '../neural-voice.mjs';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const model = Buffer.alloc(300_000, 'voz');
const sha256 = createHash('sha256').update(model).digest('hex');

describe('voices that live inside the app, on a computer', () => {
  let root;
  let home;
  let assets;
  let site;
  /** How the site behaves: 'whole', 'cut' (half, then drops), 'slow' (never ends), 'other' (another file), 'gone'. */
  let mood;
  let ranges;
  const open = [];

  before(async () => {
    site = http.createServer((req, res) => {
      const from = Number(/bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
      ranges.push(from);
      if (mood === 'gone') {
        res.writeHead(404).end();
        return;
      }
      const body = mood === 'other' ? Buffer.alloc(model.length, 'x') : model;
      res.writeHead(from ? 206 : 200, { 'Content-Length': body.length - from });
      if (mood === 'cut' && from === 0) {
        res.write(body.subarray(0, 100_000), () => setTimeout(() => res.destroy(), 30));
      } else if (mood === 'slow') res.write(body.subarray(from, from + 50_000));
      else res.end(body.subarray(from));
    });
    await new Promise((resolve) => site.listen(0, '127.0.0.1', resolve));
  });
  after(() => {
    site.closeAllConnections();
    site.close();
  });

  beforeEach(() => {
    mood = 'whole';
    ranges = [];
    // The library cannot open files under a name like this one: the worker must never see it.
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'pore vozes ção '));
    home = path.join(root, 'casa');
    assets = path.join(root, 'assets');
    fs.mkdirSync(assets);
    fs.writeFileSync(
      path.join(assets, 'packs.json'),
      JSON.stringify({
        packs: [
          {
            id: 'teste', name: 'Teste', kind: 'vits', about: '', license: '', quality: 80, memory: 0, tokens: 't.txt',
            files: [{ name: 'model.onnx', url: `http://127.0.0.1:${site.address().port}/m`, bytes: model.length, sha256 }],
            voices: [
              { id: 'um', name: 'Um', lang: 'pt-BR', espeak: 'pt-br', sid: 7 },
              { id: 'dois', name: 'Dois', lang: 'pt-BR', espeak: '', sid: 8 },
            ],
          },
        ],
      }),
    );
    // Speaks by saying back what it was asked.
    fs.writeFileSync(
      path.join(root, 'worker.mjs'),
      `import fs from 'node:fs';
       process.on('message', (m) => {
         if (m.text === 'cai') process.exit(3);
         if (m.text === 'erra' || !fs.existsSync(m.pack.id + '/model.onnx') || !fs.existsSync('shared/packs.json')) return process.send({ error: 'x' });
         setTimeout(() => process.send({ audio: Buffer.from(JSON.stringify([m.sid, m.lang, m.text, process.pid])), seconds: 4, speed: 5 }), m.text === 'demora' ? 150 : 0);
       });
       process.on('disconnect', () => process.exit(0));`,
    );
  });
  afterEach(async () => {
    for (const v of open.splice(0)) {
      v.cancel('teste');
      v.close();
    }
    // Windows keeps the folder until the process that worked in it is gone.
    await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 10 });
  });

  const start = (options) => {
    const v = createNeuralVoice({ assets, home, workerFile: path.join(root, 'worker.mjs'), ...options });
    open.push(v);
    return v;
  };
  const state = (v) => v.status()[0].state;
  const settled = async (v) => {
    for (let i = 0; i < 400 && ['downloading', 'checking'].includes(state(v)); i++) await wait(20);
    return v.status()[0];
  };
  const said = async (v, id, text, signal) => JSON.parse(String(await v.say(id, text, signal)));

  it('has its library on this system', () => {
    const { OfflineTts } = createRequire(import.meta.url)('sherpa-onnx-node');
    assert.equal(typeof OfflineTts, 'function');
    assert.equal(start().status().length, 1);
  });

  it('downloads a voice, tries it, and speaks with it', async () => {
    const v = start();
    assert.equal(state(v), 'absent');
    assert.deepEqual(v.voices(), []);
    v.install('teste');
    v.install('teste');
    assert.equal(state(v), 'downloading');
    const pack = await settled(v);
    assert.deepEqual([pack.state, pack.speed, pack.error], ['ready', 5, '']);
    assert.equal(ranges.length, 1);
    assert.deepEqual(v.voices().map((x) => [x.id, x.quality]), [['pore|teste/um', 80], ['pore|teste/dois', 79]]);
    assert.deepEqual((await said(v, 'pore|teste/um', 'Olá.')).slice(0, 3), [7, 'pt-br', 'Olá.']);
    // Another run of the app finds it, and how fast it is.
    const again = start().status()[0];
    assert.deepEqual([again.state, again.speed], ['ready', 5]);
    v.remove('teste');
    assert.deepEqual([state(v), v.status()[0].speed, v.voices().length], ['absent', 0, 0]);
    await assert.rejects(v.say('pore|teste/um', 'Olá.'));
  });

  it('goes on from where the connection dropped', async () => {
    mood = 'cut';
    const v = start();
    v.install('teste');
    assert.equal((await settled(v)).state, 'ready');
    assert.equal(ranges[0], 0);
    assert.equal(ranges.at(-1), 100_000);
  });

  it('goes on with what was arriving when the app closed', async () => {
    fs.mkdirSync(path.join(home, 'teste.part'), { recursive: true });
    fs.writeFileSync(path.join(home, 'teste.part', 'model.onnx'), model.subarray(0, 120_000));
    const v = start();
    v.status();
    assert.equal((await settled(v)).state, 'ready');
    assert.deepEqual(ranges, [120_000]);
  });

  it('forgets a cancelled download', async () => {
    mood = 'slow';
    const v = start();
    v.install('teste');
    await wait(100);
    v.cancel('teste');
    await wait(100);
    assert.equal(state(v), 'absent');
    assert.equal(fs.existsSync(path.join(home, 'teste.part')), false);
  });

  it('never keeps a file that is not the one it asked for', { timeout: 20_000 }, async () => {
    mood = 'other';
    const v = start();
    v.install('teste');
    const pack = await settled(v);
    assert.deepEqual([pack.state, pack.error], ['failed', 'damaged']);
    assert.deepEqual(v.voices(), []);
    mood = 'whole';
    v.install('teste');
    assert.equal((await settled(v)).state, 'ready');
  });

  it('drops lines nobody waits for, and gets over a crash', async () => {
    const v = start();
    v.install('teste');
    await settled(v);
    const gone = new AbortController();
    const first = said(v, 'pore|teste/um', 'demora');
    const second = v.say('pore|teste/um', 'não', gone.signal);
    const third = said(v, 'pore|teste/dois', 'fica');
    gone.abort();
    await assert.rejects(second, /cancelled/);
    assert.equal((await first)[2], 'demora');
    const [sid, , text, pid] = await third;
    assert.deepEqual([sid, text], [8, 'fica']);
    await assert.rejects(v.say('pore|teste/um', 'erra'));
    await assert.rejects(v.say('pore|teste/um', 'cai'));
    const after = await said(v, 'pore|teste/um', 'voltei');
    assert.equal(after[2], 'voltei');
    assert.notEqual(after[3], pid);
  });

  // The library itself, with the voices that get-voice.mjs left there.
  for (const id of ['faber', 'kokoro']) {
    const from = path.join(process.env.PORE_TEST_VOICES ?? 'none', id);
    const skip = fs.existsSync(from) ? false : `no ${id} in PORE_TEST_VOICES`;
    it(`speaks with ${id} for real, and lets go of it while it is in memory`, { skip }, async () => {
      fs.mkdirSync(path.join(home, id), { recursive: true });
      for (const name of fs.readdirSync(from)) fs.copyFileSync(path.join(from, name), path.join(home, id, name));
      const v = start({ assets: path.resolve(import.meta.dirname, '../../public/voice'), workerFile: undefined });
      for (const { id: voice, name } of v.voices()) {
        const wav = await v.say(voice, 'Clara fechou o livro devagar.');
        const seconds = (wav.length - 44) / 2 / wav.readUInt32LE(24);
        assert.ok(seconds > 1 && seconds < 6, `${name}: ${seconds} s`);
      }
      v.remove(id);
      assert.equal(fs.existsSync(path.join(home, id)), false);
    });
  }
});
