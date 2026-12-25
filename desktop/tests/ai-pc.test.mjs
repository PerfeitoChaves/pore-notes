// The AI on the PC, through the app's own server, with an engine that is closed, goes away, or is where LM Studio says it is.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { handleAiRoute } from '../ai-bridge.mjs';
import { openApp, skip } from './app.mjs';

test('the AI on the PC', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);

  /** A server at an address of its own, gone when the test is. */
  const serve = async (t, answer) => {
    const server = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      answer(req, res, Buffer.concat(chunks).toString('utf8'));
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const close = () => {
      server.closeAllConnections();
      server.close();
    };
    t.after(close);
    return { at: `http://127.0.0.1:${server.address().port}`, close };
  };

  /** The AI's settings, with the app's own server behind them. */
  const settings = async (t, config) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    t.after(() => context.close());
    const bridge = await serve(t, (req, res, body) => handleAiRoute(req, res, new URL(req.url, 'http://x'),
      async () => JSON.parse(body), (_res, status, said) => res.writeHead(status).end(JSON.stringify(said))));
    await context.route('**/__pore_ping', (route) => route.fulfill({ status: 200, body: 'ok' }));
    await context.route('**/__pore_ai/*', async (route) => {
      const asked = route.request();
      const answer = await fetch(bridge.at + new URL(asked.url()).pathname, { method: 'POST', body: asked.postData() });
      await route.fulfill({ status: answer.status, body: await answer.text() });
    });
    await context.addInitScript((config) => localStorage.setItem('pore.ai.config.v1', JSON.stringify(config)), config);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await page.keyboard.press('Control+,');
    const screen = page.locator('.app-settings-modal');
    await screen.getByRole('button', { name: /^IA$/ }).click();
    /** The answer is in the line of the button that asked for it. */
    const says = async (button, text) => {
      const line = screen.locator('.page-settings-row').filter({ has: page.getByRole('button', { name: button }) });
      await line.getByRole('button', { name: button }).click();
      await line.getByText(text).waitFor();
    };
    return { says };
  };

  await t.test('says that an engine is closed, and which', async (t) => {
    const gone = await serve(t, () => {});
    gone.close();
    for (const [config, said] of [
      [{ provider: 'ollama', ollamaBaseUrl: gone.at }, `O Ollama não respondeu em ${gone.at}.`],
      [{ provider: 'lmstudio', lmstudioBaseUrl: `${gone.at}/v1` }, `O LM Studio não respondeu em ${gone.at}/v1.`],
    ]) {
      const { says } = await settings(t, config);
      await says('Testar a IA', said);
      await says('Atualizar lista', said);
    }
  });

  await t.test('says so when an engine goes away before its first word', async (t) => {
    const engine = await serve(t, (_req, res) => {
      res.writeHead(200);
      res.write('\n');
      setTimeout(() => res.destroy(), 50);
    });
    const { says } = await settings(t, { provider: 'ollama', ollamaBaseUrl: engine.at });
    await says('Testar a IA', 'A resposta da IA foi interrompida. Tente de novo.');
  });

  await t.test('finds LM Studio at the address its own screen shows', async (t) => {
    const engine = await serve(t, (req, res) => {
      if (req.url === '/v1/models') res.end(JSON.stringify({ data: [{ id: 'um-modelo' }] }));
      else if (req.url === '/v1/chat/completions') res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: 'OK' }, finish_reason: 'stop' }] })}\n\n`);
      // LM Studio says 200 to any address it does not know.
      else res.end(JSON.stringify({ error: `Unexpected endpoint or method. (${req.method} ${req.url})` }));
    });
    const { says } = await settings(t, { provider: 'lmstudio', lmstudioBaseUrl: engine.at });
    await says('Atualizar lista', '1 modelo encontrado.');
    await says('Testar a IA', 'Conexão confirmada! A IA respondeu.');
  });
});
