// Runs browser-dependent library module tests (DOMParser, IndexedDB, Blob/File)
// inside real headless Chrome, matching storage-browser.test.mjs.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from 'vite';

const chrome = process.env.CHROME_BIN || ['/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')].find(existsSync);

test('Chrome: officeParsers XML/DOCX/XLSX, vaultImporter, workspaceReplace & knowledgeGraph', {
  skip: !chrome && !process.env.CI ? 'Install Chrome or set CHROME_BIN' : false,
  timeout: 60000,
}, async (t) => {
  assert.ok(chrome, 'Set CHROME_BIN to run browser tests');
  const bundle = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      minify: false,
      rollupOptions: {
        input: 'tests/browser/modules.ts',
        output: { inlineDynamicImports: true },
      },
    },
  });
  const code = bundle.output.find((x) => x.type === 'chunk' && x.isEntry).code;
  const profile = mkdtempSync(join(tmpdir(), 'pore-modules-'));
  let complete;
  const result = new Promise((resolve) => { complete = resolve; });

  const server = createServer(async (req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<script type="module" src="/test.js"></script>');
    } else if (req.url === '/test.js') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(code);
    } else if (req.url === '/result' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.end();
      complete(body);
    } else {
      res.writeHead(404).end();
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const child = spawn(
    chrome,
    [
      '--headless',
      '--disable-gpu',
      '--no-first-run',
      '--disable-background-networking',
      `--user-data-dir=${profile}`,
      `http://127.0.0.1:${server.address().port}/`,
    ],
    { stdio: 'ignore' },
  );
  const timer = setTimeout(() => complete('Browser timeout'), 45000);
  child.once('error', (e) => complete(e.message));
  child.once('exit', (exitCode) => complete(`Chrome exited ${exitCode}`));
  t.after(async () => {
    clearTimeout(timer);
    server.close();
    server.closeAllConnections();
    if (child.exitCode === null && child.kill()) await once(child, 'exit');
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
  });

  assert.equal(await result, 'ok');
});
