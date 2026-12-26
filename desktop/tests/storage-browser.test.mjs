import { test } from 'node:test';
import { makeDriveFixture } from './drive-fixture.mjs';
import assert from 'node:assert/strict';
import { build } from 'vite';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);

for (const [entry, title] of [
  ['storage', 'migration, 10k note delta, rollback, backup and PIN rotation'],
  ['drive', 'two clients, offline conflicts and rotated media'],
  ['driveCopies', 'duplicate Drive files, reconnecting, merged folders, a new workspace, another account and the lock of older versions'],
  ['driveFiles', 'files erased, refused, big, locked and left behind on Drive'],
]) test('Chrome: ' + title, {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false, timeout: 60000,
}, async t => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const bundle = await build({
    configFile: false, logLevel: 'error', publicDir: false,
    build: { write: false, minify: false, rollupOptions: {
      input: 'tests/browser/' + entry + '.ts', output: { inlineDynamicImports: true },
    } },
  });
  const code = bundle.output.find(x => x.type === 'chunk' && x.isEntry).code;
  const profile = mkdtempSync(join(tmpdir(), 'pore-browser-'));
  let complete;
  const result = new Promise(resolve => { complete = resolve; });
  const accounts = { mock: makeDriveFixture(), other: makeDriveFixture('other'), locked: makeDriveFixture('locked') };
  const handle = async (req, res) => {
    const drive = accounts[req.url.split('/')[1]];
    if (drive) {
      try { await drive(req, res); } catch (error) { res.writeHead(500).end(); complete(error.stack); }
    }
    else if (req.url === '/' || req.url === '/peer') {
      res.end('<body data-peer="http://127.0.0.1:' + peer.address().port + '"><script type="module" src="/test.js"></script>');
    }
    else if (req.url === '/test.js') res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(code);
    else if (req.url.startsWith('/assets/')) {
      const asset = bundle.output.find(x => '/' + x.fileName === req.url);
      if (asset) res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(asset.source ?? asset.code);
      else res.writeHead(404).end();
    }
    else if (req.url === '/result' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.end();
      complete(body);
    } else res.writeHead(404).end();
  };
  const server = createServer(handle);
  const peer = createServer(handle);
  peer.listen(0, '127.0.0.1');
  await once(peer, 'listening');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const child = spawn(chrome, ['--headless', '--disable-gpu', '--no-first-run', '--disable-background-networking',
    '--user-data-dir=' + profile, 'http://127.0.0.1:' + server.address().port + '/'], { stdio: 'ignore' });
  const timer = setTimeout(() => complete('Browser timeout'), 45000);
  child.once('error', e => complete(e.message));
  child.once('exit', code => complete('Chrome exited ' + code));
  t.after(async () => {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
    peer.close();
    peer.closeAllConnections();
    if (child.exitCode === null && child.kill()) await once(child, 'exit');
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  });
  assert.equal(await result, 'ok');
});
