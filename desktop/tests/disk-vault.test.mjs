// On a PC the pages are also on the disk, and the disk may be all there is: a new profile of the
// browser, or its data cleaned. What the app must never do is start anew and save over them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { launch, serveApp, skip } from './app.mjs';

const page = (id, title, content) => ({
  id, title, content, pageType: 'note', createdAt: 1000, updatedAt: 1000, pinned: false, archived: false,
});
const onDisk = {
  ok: true, vaultDir: 'C:\\pore', snapshots: [],
  records: { notes: { savedAt: 1000, data: [page('only', 'Página do disco', 'só existe aqui')] }, workspace: null },
};

/** The app in a browser with nothing in it, and a disk that answers this way. */
async function openOver(t, read) {
  const written = [];
  const url = await serveApp(t, {
    local(req, res) {
      if (req.url === '/__pore_vault/read') {
        read(res);
        return true;
      }
      if (req.url !== '/__pore_vault/write') return false;
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        written.push(JSON.parse(body));
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"ok":true}');
      });
      return true;
    },
  });
  const browser = await launch();
  t.after(() => browser.close());
  const tab = await browser.newPage();
  await tab.goto(url);
  return { tab, written };
}
const json = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));

test('waits for a slow disk instead of starting with the sample pages', { skip, timeout: 60000 }, async (t) => {
  const { tab, written } = await openOver(t, async (res) => {
    await wait(1500);
    json(res, 200, onDisk);
  });
  await tab.getByText('Página do disco').first().waitFor({ timeout: 15000 });
  await wait(600);
  for (const { key, data } of written) if (key === 'notes') assert.ok(data.some((n) => n.id === 'only'), 'saved without the page of the disk');
});

test('does not start anew when the disk has an error', { skip, timeout: 60000 }, async (t) => {
  let broken = true;
  const { tab, written } = await openOver(t, (res) => (broken ? json(res, 500, { ok: false }) : json(res, 200, onDisk)));
  await tab.getByRole('heading', { name: 'Não foi possível abrir suas notas' }).waitFor({ timeout: 15000 });
  await wait(600);
  assert.deepEqual(written, [], 'wrote over a disk it could not read');
  broken = false;
  await tab.getByRole('button', { name: 'Tentar de novo' }).click();
  await tab.getByText('Página do disco').first().waitFor({ timeout: 15000 });
});
