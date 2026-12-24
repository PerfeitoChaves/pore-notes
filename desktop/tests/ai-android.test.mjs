// The AI on Android, where the app lives at https://localhost: it is not the PC, whatever answers there.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

test('the AI on Android', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);

  /** The app as on a phone, with a page written in it and its AI menu open. */
  const phone = async (t, config) => {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    t.after(() => context.close());
    const asked = [];
    // Capacitor answers any path without a dot with the app's own page, and says 200.
    await context.route('**/__pore_*', (route) => {
      asked.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>pore.</title>' });
    });
    await context.route('**/__pore_*/**', (route) => {
      asked.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>pore.</title>' });
    });
    await context.addInitScript((config) => {
      window.androidBridge = { postMessage() {} };
      localStorage.setItem('pore.ai.config.v1', JSON.stringify(config));
    }, config);
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    await newPage(page);
    await page.keyboard.type('Uma nota');
    await page.keyboard.press('Enter');
    await page.keyboard.type('com algo escrito');
    await page.locator('.mobile-topbar-btn[data-page-dots-trigger]').click();
    await page.getByRole('menuitem', { name: 'Ações de IA' }).click();
    const menu = page.locator('.ai-page-popover');
    await menu.waitFor();
    const box = await menu.boundingBox();
    assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, 'the menu fits the phone');
    const back = await menu.evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.match(back, /^rgb\(/, `the page is not seen through the menu: ${back}`);
    return { context, menu, asked, summarize: () => menu.getByRole('menuitem', { name: /Resumir página/i }).click() };
  };

  await t.test('goes straight to the provider, and shows what it answers', async (t) => {
    const { context, menu, asked, summarize } = await phone(t, {
      provider: 'openai', openaiApiKey: 'sk-test', openaiBaseUrl: 'https://ai.example.com/v1',
    });
    await context.route('https://ai.example.com/v1/chat/completions', (route) => route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content: 'Resposta de verdade' } }] })}\n\ndata: [DONE]\n\n`,
    }));
    await summarize();
    await menu.getByText('Resposta de verdade').waitFor({ timeout: 10000 });
    if (process.env.FOTO) await menu.page().screenshot({ path: process.env.FOTO });
    assert.deepEqual(asked.filter((path) => path.startsWith('/__pore_ai')), []);
  });

  await t.test('says why an http:// address cannot be reached', async (t) => {
    const { menu, summarize } = await phone(t, { provider: 'ollama', ollamaBaseUrl: 'http://192.168.0.10:11434' });
    await summarize();
    await menu.getByText(/Android.*https/).waitFor({ timeout: 10000 });
  });
  await t.test("shows Google's own words when it refuses", async (t) => {
    const { context, menu, summarize } = await phone(t, { provider: 'gemini', geminiApiKey: 'wrong' });
    await context.route('https://generativelanguage.googleapis.com/**', (route) => route.fulfill({
      status: 400,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' },
      body: JSON.stringify({ error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT' } }),
    }));
    await summarize();
    await menu.getByText('API key not valid.', { exact: true }).waitFor({ timeout: 10000 });
  });
});
