// What a page with a PIN says stays on this device, also when it is only said again in the chat.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

const SECRET = 'jabuticaba';

test('the chat takes nothing of a protected page to the cloud', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  const errors = [];
  /** What the engines were sent, and what they say back: the next answer in line. */
  const sent = [];
  const answers = [];
  await context.route('**/__pore_ping', (route) => route.fulfill({ status: 200, body: 'ok' }));
  await context.route('**/__pore_ai/stream', (route) => {
    sent.push(route.request().postDataJSON());
    const said = [{ t: 'token', v: answers.shift() }, { t: 'done' }];
    return route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: said.map((c) => `${JSON.stringify(c)}\n`).join('') });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url, { waitUntil: 'load' });

  const chat = page.locator('.ai-side-panel');
  const engine = async (name, key) => {
    await page.keyboard.press('Control+,');
    const settings = page.locator('.app-settings-modal');
    await settings.getByRole('button', { name: /^IA$/ }).click();
    await settings.getByRole('radio', { name }).click();
    if (key) await settings.getByPlaceholder('sk-...').fill(key);
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'detached' });
  };
  const ask = async (question, answer, about) => {
    answers.push(answer);
    if (!(await chat.isVisible())) await page.keyboard.press('Control+Shift+A');
    await chat.getByRole('group', { name: 'Contexto do chat' }).getByRole('button', { name: about }).click();
    await chat.locator('textarea').fill(question);
    await chat.getByRole('button', { name: 'Enviar' }).click();
    await chat.locator('.ai-msg--assistant').getByText(answer).waitFor();
    return sent.at(-1);
  };
  const said = (request) => request.messages.map((m) => m.content).join('\n');

  await newPage(page);
  await page.keyboard.type('Cofre');
  await page.keyboard.press('Enter');
  await page.keyboard.type(`a senha do cofre: ${SECRET}`);
  await page.getByRole('button', { name: 'Proteger com PIN' }).click();
  const pin = page.getByRole('dialog', { name: 'Proteger página com bloqueio' });
  for (const label of ['Novo PIN dígito 1 de 6', 'Confirmar PIN dígito 1 de 6']) {
    await pin.getByLabel(label).focus();
    await page.keyboard.type('135790');
  }
  await pin.getByRole('button', { name: 'Salvar proteção' }).click();
  await pin.waitFor({ state: 'detached' });

  await engine(/Ollama/);
  const local = await ask('Qual é a senha do cofre?', `A senha é ${SECRET}.`, 'Página');
  assert.equal(local.provider, 'ollama');
  assert.match(said(local), new RegExp(SECRET), 'an engine of this device may read it');
  // This answer does not come from the page, but from the one before it, which does.
  await ask('Repete ao contrário?', 'abacitubaj, ou seja, a fruta do cofre', 'Livre');
  await ask('Qual a capital do Peru?', 'É Lima.', 'Livre');

  await engine(/OpenAI/, 'sk-test');
  const cloud = await ask('Obrigada, e a do Chile?', 'É Santiago.', 'Livre');
  assert.equal(cloud.provider, 'openai');
  assert.doesNotMatch(said(cloud), /jabuticaba|abacitubaj|cofre/);
  await chat.getByText('O que veio de páginas com PIN não foi enviado a este motor.').waitFor();
  const next = await ask('E a da Bolívia?', 'É Sucre.', 'Livre');
  assert.deepEqual(next.messages.slice(1).map((m) => m.content), ['Obrigada, e a do Chile?', 'É Santiago.', 'E a da Bolívia?'],
    'what has nothing to do with the page is still remembered');

  await engine(/Ollama/);
  assert.match(said(await ask('E a senha?', 'Já falei.', 'Livre')), /abacitubaj/, 'back on this device, all is');
  assert.deepEqual(errors, []);
});
