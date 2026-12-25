// The AI's settings: the way to a key, what each provider costs and does with the notes, and a key to each.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

test('the AI settings', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);

  const settings = async (t, config, viewport = { width: 1280, height: 860 }) => {
    const context = await browser.newContext({ viewport });
    t.after(() => context.close());
    await context.addInitScript((config) => localStorage.setItem('pore.ai.config.v1', JSON.stringify(config)), config);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await page.keyboard.press('Control+,');
    const screen = page.locator('.app-settings-modal');
    await screen.getByRole('button', { name: /^IA$/ }).click();
    const engines = screen.getByRole('radiogroup', { name: 'Provedor de IA' }).getByRole('radio');
    await engines.first().waitFor();
    return {
      context, page, screen, engines,
      choose: (name) => engines.filter({ hasText: name }).click(),
      getKey: screen.getByRole('link', { name: 'Pegar chave' }),
      key: screen.getByLabel(/^Chave da API/),
      address: screen.getByLabel(/^URL base/),
      tryIt: screen.getByRole('button', { name: 'Testar conexão' }),
      saved: () => page.evaluate(() => JSON.parse(localStorage.getItem('pore.ai.config.v1'))),
    };
  };

  /** The app's own server, and an AI behind it that says OK once it may. Tells who was asked, with which key. */
  const serveAi = async (context, may) => {
    const asked = [];
    await context.route('**/__pore_ping', (route) => route.fulfill({ status: 200, body: 'ok' }));
    await context.route('**/__pore_ai/stream', async (route) => {
      const { baseUrl, apiKey } = route.request().postDataJSON();
      asked.push([new URL(baseUrl).host, apiKey]);
      await may;
      await route.fulfill({ status: 200, contentType: 'application/x-ndjson', body: '{"t":"token","v":"OK"}\n{"t":"done"}\n' });
    });
    return asked;
  };

  await t.test('lead to a key, outside the app, until there is one', async (t) => {
    const { context, screen, getKey, key, tryIt } = await settings(t, { provider: 'gemini' });
    await context.route('https://aistudio.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: 'Chaves' }));
    const [keys] = await Promise.all([context.waitForEvent('page'), getKey.click()]);
    await keys.waitForURL('https://aistudio.google.com/apikey');
    await keys.close();

    const opacity = () => tryIt.evaluate((el) => Number(getComputedStyle(el).opacity));
    const studio = screen.getByRole('button', { name: 'Abrir Estúdio de IA' });
    assert.equal(await tryIt.isDisabled(), true);
    assert.ok(await opacity() < 0.7, 'a button that does nothing yet looks like it');
    assert.equal(await studio.count(), 0);
    await key.fill('AIza-uma-chave');
    await screen.getByRole('button', { name: 'Mostrar' }).waitFor();
    await studio.waitFor();
    assert.equal(await getKey.count(), 0);
    assert.equal(await tryIt.isDisabled(), false);
    await tryIt.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    assert.equal(await opacity(), 1);
  });

  await t.test('tell what each provider costs and does with the notes', async (t) => {
    const { screen, engines, choose, getKey, address } = await settings(t, { provider: 'gemini' });
    const terms = screen.locator('.ai-terms');
    const cost = Object.fromEntries((await engines.allInnerTexts()).map((text) => text.split(/\s*\n\s*/)));
    assert.deepEqual([cost.Gemini, cost.OpenAI, cost.Claude, cost.DeepSeek, cost.Groq], ['Grátis', 'Pago', 'Pago', 'Pago', 'Grátis']);
    await terms.getByText('Não mande nada pessoal').waitFor();
    await choose('OpenAI');
    await terms.getByText('gpt-6-luna').waitFor();
    await choose('DeepSeek');
    await terms.getByText('China').waitFor();
    assert.equal(await getKey.getAttribute('href'), 'https://platform.deepseek.com/api_keys');
    assert.equal(await address.count(), 0, 'the app knows where DeepSeek is');

    await choose('Outro');
    assert.equal(await address.inputValue(), '', 'nothing before what is pasted');
    await address.fill('https://ai.example.com/v1');
    assert.equal(await terms.count(), 0);
    assert.equal(await getKey.count(), 0, 'nobody knows where the keys of an address of one\'s own are');
    await address.fill('');
    assert.equal(await screen.getByRole('radio', { checked: true }).innerText(), 'Outro\nSua URL', 'an emptied field leads to no other');
  });

  await t.test('send a provider its own key, and no other', async (t) => {
    const { context, screen, choose, key, tryIt } = await settings(t, { provider: 'openai', openaiApiKey: 'sk-openai' });
    const asked = await serveAi(context);
    const confirmed = screen.getByText('Conexão confirmada!');
    await choose('Groq');
    assert.equal(await key.inputValue(), '');
    assert.equal(await tryIt.isDisabled(), true);
    await key.fill('gsk-groq');
    await tryIt.click();
    await confirmed.waitFor();
    await choose('OpenAI');
    assert.equal(await key.inputValue(), 'sk-openai');
    assert.equal(await confirmed.count(), 0);
    await tryIt.click();
    await confirmed.waitFor();
    assert.deepEqual(asked, [['api.groq.com', 'gsk-groq'], ['api.openai.com', 'sk-openai']]);
  });

  await t.test('say nothing of one provider that is about another', async (t) => {
    const { context, page, screen, choose, key, tryIt } = await settings(t, { provider: 'openai', openaiApiKey: 'sk-openai' });
    let answer;
    await serveAi(context, new Promise((resolve) => { answer = resolve; }));
    await screen.getByRole('button', { name: 'Mostrar' }).click();
    assert.equal(await key.getAttribute('type'), 'text');
    await Promise.all([page.waitForRequest('**/__pore_ai/stream'), tryIt.click()]);

    await choose('Groq');
    assert.equal(await key.getAttribute('type'), 'password', 'a key is seen only when asked for');
    await tryIt.waitFor({ timeout: 2000 });
    await Promise.all([page.waitForResponse('**/__pore_ai/stream'), answer()]);
    await page.waitForTimeout(300);
    assert.equal(await screen.getByText('Conexão confirmada!').count(), 0, 'it was OpenAI that answered');
  });

  await t.test('take a Gemini model that is not in the list', async (t) => {
    const { screen, saved } = await settings(t, { provider: 'gemini' });
    const id = screen.getByLabel(/^ID do modelo/);
    const models = screen.getByLabel('Modelo Gemini');
    assert.equal(await id.count(), 0, 'one field says the model');
    await models.selectOption({ label: 'Outro modelo…' });
    await id.fill('gemini-de-amanha');
    assert.equal((await saved()).geminiModel, 'gemini-de-amanha');
    await models.selectOption('gemini-3.5-flash-lite');
    await id.waitFor({ state: 'detached' });
    assert.equal((await saved()).geminiModel, 'gemini-3.5-flash-lite');
  });

  await t.test('fit a narrow phone', async (t) => {
    const { screen, engines, choose, tryIt } = await settings(t, { provider: 'gemini' }, { width: 340, height: 740 });
    const heights = await engines.evaluateAll((all) => all.map((el) => el.clientHeight));
    assert.equal(new Set(heights).size, 1, `every card takes two lines: ${heights}`);
    for (const name of ['Gemini', 'Claude', 'Outro']) {
      await choose(name);
      await tryIt.scrollIntoViewIfNeeded();
      const cut = await screen.locator('.page-settings-card :is(a, button, input, select, dd)').evaluateAll((all) => {
        const card = document.querySelector('.ai-providers').getBoundingClientRect();
        return all.filter((el) => el.scrollWidth > el.clientWidth + 1 && el.matches('a, button') || el.getBoundingClientRect().right > card.right + 1).map((el) => el.outerHTML.slice(0, 80));
      });
      assert.deepEqual(cut, [], name);
    }
  });
});
