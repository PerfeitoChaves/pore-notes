/**
 * The computer's side of the voices that live inside the app (Android's is PoreNeural.java;
 * both read public/voice/packs.json). Downloads them when asked, checks them, and speaks
 * through neural-worker.mjs.
 */
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WORKER = path.join(path.dirname(fileURLToPath(import.meta.url)), 'neural-worker.mjs');
const TRIAL = 'De noite a gente senta na varanda, e o tio conta de novo o que aconteceu no dia da tempestade.';
/** Nobody spoke for this long: the model's memory goes back to the computer. */
const IDLE_LIMIT_MS = 3 * 60_000;
/** A line of a book is a sentence or two. */
const MAX_TEXT = 4000;

/** Beside the app's other local data: too big for the vault, which may be synced. */
export function voicesHome() {
  if (process.env.PORE_VOICE_DIR) return path.resolve(process.env.PORE_VOICE_DIR);
  if (process.platform === 'win32') {
    return path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'PoreNotes', 'voices');
  }
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support', 'PoreNotes', 'voices');
  return path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'pore-notes', 'voices');
}

/** The library is made for each system; without it here, the app goes on with the system's voices. */
function hasLibrary() {
  const { resolve } = createRequire(import.meta.url);
  const system = process.platform === 'win32' ? 'win' : process.platform;
  try {
    resolve('sherpa-onnx-node');
    resolve(`sherpa-onnx-${system}-${process.arch}/package.json`);
    return true;
  } catch {
    return false;
  }
}

const size = (pack) => pack.files.reduce((sum, f) => sum + f.bytes, 0);
const voiceId = (pack, voice) => `pore|${pack.id}/${voice.id}`;

/** `assets` is the folder that holds packs.json: dist/voice in the app, public/voice in development. */
export function createNeuralVoice({ assets, home = voicesHome(), workerFile = WORKER }) {
  const available = hasLibrary();
  /** id → { done, abort, state } of the packs on their way. */
  const arriving = new Map();
  const errors = new Map();
  let catalog = null;
  let speeds = null;

  const packs = () => {
    if (!available) return [];
    try {
      catalog ??= JSON.parse(fs.readFileSync(path.join(assets, 'packs.json'), 'utf8')).packs;
    } catch {
      return [];
    }
    return catalog;
  };
  const folder = (id) => path.join(home, id);
  /** The folder only gets its name once everything in it was checked. */
  const installed = (id) => fs.existsSync(folder(id));

  const speedOf = (id) => {
    if (!speeds) {
      try {
        speeds = JSON.parse(fs.readFileSync(path.join(home, 'speeds.json'), 'utf8'));
      } catch {
        speeds = {};
      }
    }
    return Number(speeds[id]) || 0;
  };
  const setSpeed = (id, speed) => {
    speedOf(id);
    if (speed) speeds[id] = speed;
    else delete speeds[id];
    try {
      fs.writeFileSync(path.join(home, 'speeds.json'), JSON.stringify(speeds));
    } catch {
      // It is measured again as the voice speaks.
    }
  };

  // ───────────── Downloading ─────────────

  /** Goes on from where an earlier try stopped, even one from before the app was closed. */
  async function fetchFile(file, dir, job) {
    const target = path.join(dir, file.name);
    for (let tries = 0; ; tries++) {
      const hash = createHash('sha256');
      let got = 0;
      const before = job.done;
      const out = await fs.promises.open(target, 'a+');
      let closed = false;
      const closeOut = async () => {
        if (!closed) {
          closed = true;
          await out.close();
        }
      };
      try {
        const readBuf = Buffer.allocUnsafe(64 * 1024);
        for (;;) {
          const { bytesRead } = await out.read(readBuf, 0, readBuf.length, got);
          if (bytesRead === 0) break;
          hash.update(readBuf.subarray(0, bytesRead));
          got += bytesRead;
        }
        job.done = before + got;
        if (got < file.bytes) {
          const res = await fetch(file.url, { signal: job.abort.signal, headers: got > 0 ? { Range: `bytes=${got}-` } : {} });
          if (!res.ok || !res.body || (got > 0 && res.status !== 206)) {
            await closeOut();
            fs.rmSync(target, { force: true });
            throw new Error(`HTTP ${res.status}`);
          }
          for await (const chunk of res.body) {
            got += chunk.length;
            if (got > file.bytes) break;
            hash.update(chunk);
            await out.write(chunk, 0, chunk.byteLength);
            job.done += chunk.length;
          }
        }
        if (got < file.bytes) throw new Error('cut short');
        if (got === file.bytes && hash.digest('hex') === file.sha256) return;
        await closeOut();
        fs.rmSync(target, { force: true });
        throw Object.assign(new Error('damaged'), { reason: 'damaged' });
      } catch (e) {
        await closeOut();
        if (job.abort.signal.aborted || e.code === 'ENOSPC' || tries >= 3) throw e;
        job.done = before;
        await new Promise((resolve) => setTimeout(resolve, 1000 * (tries + 1)));
      } finally {
        await closeOut();
      }
    }
  }

  function install(id) {
    const pack = packs().find((p) => p.id === id);
    if (!pack || installed(id) || arriving.has(id)) return;
    errors.delete(id);
    const job = { done: 0, abort: new AbortController(), state: 'downloading' };
    arriving.set(id, job);
    const part = `${folder(id)}.part`;
    void (async () => {
      try {
        fs.mkdirSync(part, { recursive: true });
        const { bavail, bsize } = await fs.promises.statfs(home);
        if (bavail * bsize < size(pack) * 1.1) throw Object.assign(new Error('full'), { code: 'ENOSPC' });
        for (const file of pack.files) await fetchFile(file, part, job);
        job.state = 'checking';
        fs.renameSync(part, folder(id));
        const heard = await say(voiceId(pack, pack.voices[0]), TRIAL).catch(() => null);
        // It arrived whole and does not speak: this computer cannot run it.
        if (!heard && !job.abort.signal.aborted) {
          remove(id);
          errors.set(id, 'voice');
        }
      } catch (e) {
        if (!job.abort.signal.aborted) {
          errors.set(id, e.code === 'ENOSPC' ? 'space' : (e.reason ?? 'network'));
          // What did arrive serves the next try, unless there is no room for it.
          if (e.code === 'ENOSPC') {
            try {
              fs.rmSync(part, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
            } catch {
              // Ignore Windows handle lock during cleanup
            }
          }
        }
      } finally {
        // Unless it was asked for again in the meantime.
        if (job.abort.signal.aborted && !arriving.has(id)) {
          try {
            fs.rmSync(part, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
          } catch {
            // Ignore Windows handle lock during cleanup
          }
        }
        if (arriving.get(id) === job) arriving.delete(id);
      }
    })();
  }

  function cancel(id) {
    errors.delete(id);
    const job = arriving.get(id);
    if (job?.state === 'checking') return;
    if (job) {
      job.abort.abort();
      arriving.delete(id);
    } else if (packs().some((p) => p.id === id)) {
      try {
        fs.rmSync(`${folder(id)}.part`, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  function remove(id) {
    if (!packs().some((p) => p.id === id)) return;
    errors.delete(id);
    // Windows does not delete files that are open.
    if (worker?.pack === id) hush();
    setSpeed(id, 0);
    try {
      fs.rmSync(folder(id), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch {
      // Ignore busy file removal error
    }
  }

  function status() {
    return packs().map((pack) => {
      const { id } = pack;
      // The app was closed in the middle: go on, as Android does.
      if (!arriving.has(id) && !errors.has(id) && !installed(id) && fs.existsSync(`${folder(id)}.part`)) install(id);
      const job = arriving.get(id);
      return {
        id,
        name: pack.name,
        about: pack.about,
        license: pack.license,
        voice: voiceId(pack, pack.voices[0]),
        bytes: size(pack),
        done: job?.done ?? 0,
        // Computers report a little less than they are sold with.
        fits: os.totalmem() >= pack.memory * 1e9,
        speed: speedOf(id),
        error: errors.get(id) ?? '',
        state: job ? job.state : installed(id) ? 'ready' : errors.has(id) ? 'failed' : 'absent',
      };
    });
  }

  function voices() {
    return packs()
      .filter((p) => installed(p.id) && !arriving.has(p.id))
      .flatMap((p) => {
        // One that cannot keep up is there to be chosen, never by itself.
        const slow = speedOf(p.id) > 0 && speedOf(p.id) < 1.3;
        return p.voices.map((v, i) => ({
          id: voiceId(p, v),
          name: v.name,
          lang: v.lang,
          engine: p.name,
          online: false,
          // The catalogue's order is that of preference.
          quality: (slow ? 45 : p.quality) - i,
        }));
      });
  }

  // ───────────── Speaking ─────────────

  let worker = null;
  let idle = null;
  const queue = [];
  let current = null;

  function hush() {
    clearTimeout(idle);
    const gone = worker;
    worker = null;
    gone?.process.kill();
    settle({ error: 'closed' });
  }

  function settle(result) {
    const line = current;
    current = null;
    if (!line) return;
    if (result.audio) {
      // Short lines say little about it: most of their time is getting ready.
      if (result.seconds > 1.5) {
        const known = speedOf(line.pack.id);
        setSpeed(line.pack.id, known ? known * 0.8 + result.speed * 0.2 : result.speed);
      }
      line.resolve(Buffer.from(result.audio));
    } else line.reject(new Error(result.error));
    next();
  }

  function next() {
    if (current) return;
    current = queue.shift() ?? null;
    clearTimeout(idle);
    if (!current) {
      idle = setTimeout(hush, IDLE_LIMIT_MS);
      idle.unref();
      return;
    }
    if (!worker) {
      try {
        const system = process.platform === 'win32' ? 'win' : process.platform;
        const library = path.dirname(createRequire(import.meta.url).resolve(`sherpa-onnx-${system}-${process.arch}/package.json`));
        const child = fork(workerFile, [], {
          cwd: home,
          serialization: 'advanced',
          windowsHide: true,
          stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
          env: { ...process.env, LD_LIBRARY_PATH: library, DYLD_LIBRARY_PATH: library },
        });
        const mine = { process: child, pack: '' };
        worker = mine;
        child.on('message', (m) => worker === mine && settle(m));
        const lost = () => {
          if (worker !== mine) return;
          worker = null;
          settle({ error: 'worker' });
        };
        child.on('exit', lost);
        child.on('error', lost);
      } catch {
        settle({ error: 'worker' });
        return;
      }
    }
    const { pack, voice, text } = current;
    worker.pack = pack.id;
    // Half of what a computer calls processors are the same ones twice.
    const threads = Math.max(1, Math.min(4, Math.floor(os.cpus().length / 2)));
    worker.process.send(
      { pack: { id: pack.id, kind: pack.kind, tokens: pack.tokens, threads }, sid: voice.sid, lang: voice.espeak, text },
      (e) => e && settle({ error: 'worker' }),
    );
  }

  /** What every voice shares, copied beside them once for each version of the app. */
  function share() {
    const shared = path.join(home, 'shared');
    const stamp = JSON.stringify(fs.readdirSync(assets).map((n) => [n, fs.statSync(path.join(assets, n)).mtimeMs]));
    try {
      if (fs.readFileSync(path.join(shared, 'stamp'), 'utf8') === stamp) return;
    } catch {
      // The first time.
    }
    fs.rmSync(shared, { recursive: true, force: true });
    // File by file: on Windows, fs.cpSync ends the whole process when the path has an accent in it.
    for (const name of fs.readdirSync(assets, { recursive: true })) {
      const from = path.join(assets, name);
      if (!fs.statSync(from).isFile()) continue;
      const to = path.join(shared, name);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
    fs.writeFileSync(path.join(shared, 'stamp'), stamp);
  }

  /** A line said by "pore|pack/voice", as a WAV at the voice's own pace. `signal` takes it off the queue. */
  function say(id, text, signal) {
    const pack = packs().find((p) => id.startsWith(`pore|${p.id}/`));
    const voice = pack?.voices.find((v) => voiceId(pack, v) === id);
    if (!voice || !installed(pack.id)) return Promise.reject(new Error('missing'));
    return new Promise((resolve, reject) => {
      try {
        share();
      } catch (e) {
        reject(e);
        return;
      }
      const line = { pack, voice, text, resolve, reject };
      queue.push(line);
      signal?.addEventListener('abort', () => {
        const i = queue.indexOf(line);
        if (i < 0) return;
        queue.splice(i, 1);
        reject(new Error('cancelled'));
      });
      next();
    });
  }

  return {
    status,
    voices,
    install,
    cancel,
    remove,
    say,
    close: hush,
    /** Answers the /__pore_voice/ routes. Who asks was already checked. */
    async handle(req, res, url, readJsonBody, sendJson) {
      const route = url.pathname.slice('/__pore_voice/'.length);
      if (route === 'packs' && req.method === 'GET') {
        sendJson(res, 200, { ok: true, packs: status(), voices: voices() });
        return;
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: 'Método não permitido' });
        return;
      }
      const body = (await readJsonBody(req).catch(() => null)) ?? {};
      const id = String(body.id ?? '');
      const actions = { install, cancel, remove };
      const change = Object.prototype.hasOwnProperty.call(actions, route) ? actions[route] : null;
      if (change) {
        change(id);
        sendJson(res, 200, { ok: true, packs: status(), voices: voices() });
        return;
      }
      if (route !== 'say') {
        sendJson(res, 404, { ok: false, error: 'Rota não encontrada' });
        return;
      }
      const text = String(body.text ?? '').trim();
      if (!text || text.length > MAX_TEXT) {
        sendJson(res, 400, { ok: false, error: 'Texto inválido' });
        return;
      }
      const gone = new AbortController();
      res.on('close', () => gone.abort());
      try {
        const audio = await say(id, text, gone.signal);
        res.writeHead(200, {
          'Content-Type': 'audio/wav',
          'Content-Length': audio.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(audio);
      } catch {
        if (!gone.signal.aborted) sendJson(res, 503, { ok: false, error: 'A voz falhou' });
      }
    },
  };
}
