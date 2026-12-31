// Real-browser Supabase sync E2E against a local mock GoTrue + PostgREST HTTP server.
// Verifies login UI, push of local notes, pull of remote note, remote tombstone delete,
// and zero unexpected CSP or runtime errors.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { guardPage, openApp, skip } from './app.mjs';

test('A server of one\'s own signs in, pushes, pulls remote note, and handles tombstone delete', { skip, timeout: 150000 }, async (t) => {
  const userId = '00000000-0000-4000-8000-0000000000aa';
  const notesStore = new Map();
  const stateStore = new Map();
  let authCalls = 0;

  // Seed one remote note that the browser client should pull down on sync
  const remoteNow = Date.now();
  notesStore.set('remote-note-1', {
    user_id: userId,
    id: 'remote-note-1',
    title: 'Nota da Nuvem Mock',
    content: 'Chegou via PostgREST mockado.',
    page_type: 'note',
    meta: { pinned: false, archived: false, folderId: null, parentId: null },
    content_hash: 'mock-hash-remote-1',
    created_at: remoteNow,
    updated_at: remoteNow,
    deleted_at: null,
  });

  const mock = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', 'authorization, apikey, content-type, prefer, x-client-info');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }

    const readJson = async () => {
      let body = '';
      for await (const chunk of req) body += chunk;
      return body ? JSON.parse(body) : null;
    };

    if (u.pathname === '/auth/v1/settings') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end('{"external":{"google":false}}');
      return;
    }

    if (u.pathname === '/auth/v1/token' && req.method === 'POST') {
      authCalls += 1;
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(
        JSON.stringify({
          access_token: 'mock-access-token-for-ci-only',
          refresh_token: 'mock-refresh-token-for-ci-only',
          expires_in: 3600,
          token_type: 'bearer',
          user: { id: userId, email: 'ci@example.test' },
        }),
      );
      return;
    }

    if (u.pathname === '/auth/v1/logout') {
      res.writeHead(204).end();
      return;
    }

    if (u.pathname === '/rest/v1/pore_notes') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify(Array.from(notesStore.values())),
        );
        return;
      }
      if (req.method === 'POST') {
        const body = await readJson();
        const rows = Array.isArray(body) ? body : [body];
        for (const r of rows) {
          notesStore.set(r.id, { ...r, user_id: userId });
        }
        res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows));
        return;
      }
      if (req.method === 'PATCH') {
        const idParam = u.searchParams.get('id')?.replace(/^eq\./, '');
        const patch = await readJson();
        if (idParam && notesStore.has(idParam)) {
          notesStore.set(idParam, { ...notesStore.get(idParam), ...patch });
        }
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('[]');
        return;
      }
    }

    if (u.pathname === '/rest/v1/pore_state') {
      if (req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(
          JSON.stringify(Array.from(stateStore.values())),
        );
        return;
      }
      if (req.method === 'POST') {
        const body = await readJson();
        const rows = Array.isArray(body) ? body : [body];
        for (const r of rows) stateStore.set(r.key, { ...r, user_id: userId });
        res.writeHead(201, { 'Content-Type': 'application/json' }).end(JSON.stringify(rows));
        return;
      }
    }

    res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: 'Not found' }));
  });

  mock.listen(0, '127.0.0.1');
  await once(mock, 'listening');
  t.after(() => {
    mock.close();
    mock.closeAllConnections();
  });
  const mockUrl = `http://127.0.0.1:${mock.address().port}`;
  const fakeKey = 'sb_publishable_ci_local_mock_value_only';

  const { browser, url } = await openApp(t);
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const guard = guardPage(t, page, {
    allowConsole: [/WebSocket|realtime|ERR_CONNECTION_REFUSED|Content Security Policy/i],
    allowCsp: [/^connect-src blocked ws:\/\/127\.0\.0\.1:/],
  });
  await page.goto(url, { waitUntil: 'networkidle' });

  // Open Settings -> Dados & nuvem -> the account -> DesktopSyncModal
  const openPanel = async (name) => {
    await page.locator('.app-rail button[aria-label^="Configurações"]').click();
    const settingsModal = page.locator('[aria-label="Configurações do aplicativo pore."]');
    await settingsModal.waitFor({ state: 'visible' });
    await settingsModal.locator('button', { hasText: 'Dados & nuvem' }).click();
    await settingsModal.locator('button', { hasText: /Entrar com o Google|Sua conta/ }).first().click();
    const syncModal = page.locator('[aria-label="Sincronização"]');
    await syncModal.waitFor({ state: 'visible' });
    // A server of one's own is not what most people come for.
    if (name === '.sb-panel') await syncModal.getByText('Avançado', { exact: true }).click();
    const panel = syncModal.locator(name);
    await panel.waitFor({ state: 'visible' });
    return panel;
  };

  let panel = await openPanel('.sb-panel');
  await panel.locator('input[type="url"]').fill(mockUrl);
  await panel.locator('input[placeholder*="sb_publishable"]').fill(fakeKey);
  await panel.locator('input[type="email"]').fill('ci@example.test');
  await panel.locator('input[autocomplete="current-password"]').fill('password123');
  await panel.locator('button[type="submit"]').click();

  // Wait for sign-in and initial sync to finish pushing local seed notes and pulling remote note
  await page.waitForTimeout(1500);
  assert.ok(authCalls >= 1, 'should call GoTrue token endpoint');
  assert.ok(notesStore.size >= 2, `expected local notes pushed to mock PostgREST (got ${notesStore.size})`);

  // Close sync modal and verify pulled remote note appears in sidebar
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  const pagesBtn = page.locator('.app-rail [aria-label="Painel lateral"] button').first();
  if (!((await pagesBtn.getAttribute('aria-label')) || '').includes('esconder painel')) {
    await pagesBtn.click();
    await page.waitForTimeout(250);
  }
  assert.match(await page.locator('.sidebar').innerText(), /Nota da Nuvem Mock/);

  // Simulate remote tombstone deletion and trigger manual sync
  const delAt = Date.now() + 5000;
  notesStore.set('remote-note-1', {
    ...notesStore.get('remote-note-1'),
    deleted_at: delAt,
    updated_at: delAt,
  });
  panel = await openPanel('.account-panel');
  await panel.locator('button', { hasText: /Sincronizar agora/i }).click();
  await page.waitForTimeout(1200);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  assert.doesNotMatch(await page.locator('.sidebar').innerText(), /Nota da Nuvem Mock/);

  await guard.check();
});
