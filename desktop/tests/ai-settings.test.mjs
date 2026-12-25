// The AI's settings: the way to a key, what each provider costs and does with the notes, and a key to each.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

test('the AI settings', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);

  const settings = async (t, config, viewport = { width: 1280, height: 860 }) => {
    const context = await browser.newContext({ viewport, serviceWorkers: 'block' });
    t.after(() => context.close());
    await context.addInitScript((config) => localStorage.setItem('pore.ai.config.v1', JSON.stringify(config)), config);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await page.keyboard.press('Control+,');
    const screen = page.locator('.app-settings-modal');
    await screen.getByRole('button', { name: /^IA$/ }).click();
    const provider = screen.getByLabel('Provedor', { exact: true });
    await provider.waitFor();
    return {
      context, page, screen, provider,
      choose: (name) => provider.selectOption(name),
      /** A line of the screen, by its title. */
      line: (title) => screen.locator('.page-settings-row').filter({ has: page.getByText(title, { exact: true }) }),
      getKey: screen.getByRole('link', { name: 'Pegar chave' }),
      key: screen.getByLabel('Chave da API'),
      address: screen.getByLabel('Endereço', { exact: true }),
      model: screen.getByLabel('Modelo', { exact: true }),
      tryIt: screen.getByRole('button', { name: 'Testar a IA' }),
      saved: () => page.evaluate(() => JSON.parse(localStorage.getItem('pore.ai.config.v1'))),
    };
  };

  const MODELS = Array.from({ length: 40 }, (_, i) => `modelo-${i + 1}`);

  /** The app's own server, and an AI behind it that has these models and says OK once it may. Tells who was asked, with which key. */
  const serveAi = async (context, may) => {
    const asked = [];
    await context.route('**/__pore_ping', (route) => route.fulfill({ status: 200, body: 'ok' }));
    await context.route('**/__pore_ai/models', (route) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, models: MODELS }),
    }));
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
    const { screen, provider, line, choose, getKey, address } = await settings(t, { provider: 'gemini' });
    const use = line('Uso do seu texto');
    const names = await provider.locator('option').allTextContents();
    for (const name of ['Gemini (grátis)', 'OpenAI (pago)', 'Claude (pago)', 'DeepSeek (pago)', 'Groq (grátis)']) assert.ok(names.includes(name), name);
    await use.getByText('Não mande nada pessoal').waitFor();
    await choose('OpenAI');
    await line('Provedor').getByText('mais de mil perguntas').waitFor();
    assert.equal(await line('Provedor').getByRole('link').getAttribute('href'), 'https://developers.openai.com/api/docs/pricing');
    await choose('DeepSeek');
    await use.getByText('China').waitFor();
    assert.equal(await getKey.getAttribute('href'), 'https://platform.deepseek.com/api_keys');
    assert.equal(await address.count(), 0, 'the app knows where DeepSeek is');

    await choose('Outro');
    assert.equal(await address.inputValue(), '', 'nothing before what is pasted');
    await address.fill('https://ai.example.com/v1');
    assert.equal(await screen.getByRole('link').count(), 0, 'nobody knows what an address of one\'s own costs, nor where its keys are');
    await address.fill('');
    assert.equal(await provider.inputValue(), 'Outro', 'an emptied field leads to no other');

    await choose('Ollama');
    await use.getByText('Não sai deste aparelho').waitFor();
    await address.fill('http://192.168.0.10:11434');
    await use.getByText('fora deste aparelho').waitFor();
  });

  await t.test('say what an address of one\'s own still needs', async (t) => {
    const { line, choose, address, key, model, tryIt } = await settings(t, { provider: 'gemini' });
    const needs = (what) => line('Testar a IA').getByText(what, { exact: true }).waitFor();
    await choose('Outro');
    await needs('Informe o endereço');
    await address.fill('https://ai.example.com/v1');
    await needs('Informe a chave da API');
    await key.fill('minha-chave');
    await needs('Informe o modelo');
    assert.equal(await model.inputValue(), '', 'OpenAI\'s is not there');
    assert.equal(await tryIt.isDisabled(), true);
    await model.pressSequentially('meu-modelo');
    assert.equal(await model.inputValue(), 'meu-modelo');
    assert.equal(await tryIt.isDisabled(), false);
  });

  await t.test('send a provider its own key, and no other', async (t) => {
    const { context, line, choose, key, tryIt } = await settings(t, { provider: 'openai', openaiApiKey: 'sk-openai' });
    const asked = await serveAi(context);
    const confirmed = line('Testar a IA').getByText('Conexão confirmada!');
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

  await t.test('say nothing of a key that is about the one before it', async (t) => {
    const { context, page, screen, key, tryIt } = await settings(t, { provider: 'openai', openaiApiKey: 'sk-openai' });
    let answer;
    await serveAi(context, new Promise((resolve) => { answer = resolve; }));
    await Promise.all([page.waitForRequest('**/__pore_ai/stream'), tryIt.click()]);
    await key.fill('sk-outra');
    assert.equal(await tryIt.isDisabled(), false, 'the other key can be tried');
    await Promise.all([page.waitForResponse('**/__pore_ai/stream'), answer()]);
    await page.waitForTimeout(300);
    assert.equal(await screen.getByText('Conexão confirmada!').count(), 0);
  });

  await t.test('offer every model the provider has', async (t) => {
    const { context, line, model, saved } = await settings(t, { provider: 'openai', openaiApiKey: 'sk-openai' });
    await serveAi(context);
    await line('Modelo').getByRole('button', { name: 'Atualizar lista' }).click();
    await line('Modelo').getByText('40 modelos encontrados.').waitFor();
    assert.equal(await model.inputValue(), 'gpt-6-luna', 'the one in use stays');
    await model.selectOption(MODELS.at(-1));
    assert.equal((await saved()).openaiModel, MODELS.at(-1));
  });

  await t.test('take a Gemini model that is not in the list', async (t) => {
    const { screen, choose, model, saved } = await settings(t, { provider: 'gemini' });
    const id = screen.getByLabel('ID do modelo');
    assert.equal(await id.count(), 0, 'one field says the model');
    await model.selectOption({ label: 'Outro modelo…' });
    await id.fill('gemini-de-amanha');
    assert.equal((await saved()).geminiModel, 'gemini-de-amanha');
    await choose('Ollama');
    await choose('Gemini');
    assert.equal(await model.inputValue(), 'gemini-de-amanha', 'it is in the list from then on');
    await model.selectOption('gemini-3.5-flash-lite');
    await id.waitFor({ state: 'detached' });
    assert.equal((await saved()).geminiModel, 'gemini-3.5-flash-lite');
  });

  await t.test('tell how the model that runs in the app is, at each step', async (t) => {
    const { context, page, choose, line, model, tryIt } = await settings(t, { provider: 'gemini' });
    // The engine and the graphics card are stand-ins, which go one step at a time.
    await context.route('**/vendor-webllm-*.js', (route) => route.fulfill({ contentType: 'text/javascript', body: `
      const stored = new Set();
      const step = (name) => new Promise((resolve, reject) => {
        globalThis[name] = resolve;
        globalThis.offline = () => reject(new TypeError('Failed to fetch'));
      });
      export const hasModelInCache = async (id) => stored.has(id);
      export const deleteModelAllInfoInCache = async (id) => { await step('erased'); stored.delete(id); };
      export const CreateMLCEngine = async (id, { initProgressCallback }) => {
        initProgressCallback({ progress: 0.37, text: 'Fetching param cache[14/38]: 702MB fetched.' });
        await step('fetched');
        stored.add(id);
        const create = async () => (async function* () { yield { choices: [{ delta: { content: 'OK' } }] }; })();
        return { chat: { completions: { create } }, interruptGenerate() {}, async unload() {} };
      };` }));
    await page.evaluate(() => Object.defineProperty(navigator, 'gpu', {
      value: { requestAdapter: async () => ({ info: { description: 'Placa de teste' } }) },
    }));
    await choose('WebGPU');

    const row = line('Download do modelo');
    const button = row.getByRole('button');
    /** Lets the engine go on from where it has stopped. */
    const go = async (step) => (await page.waitForFunction((step) => globalThis[step], step)).evaluate((go) => go());
    /** Waits for the line to say this, with this one button. */
    const says = async (state, name) => {
      await row.getByText(state).waitFor();
      assert.equal(await button.innerText(), name);
    };
    await says(/^Baixa uma vez \(.+\) e depois funciona sem internet$/, 'Baixar');
    await button.click();
    await says('Baixando: 37%', 'Aguarde…');
    await go('offline');
    await says(/^Não foi possível baixar o modelo offline/, 'Baixar');
    const [first, second] = await model.locator('option').evaluateAll((all) => all.map((one) => one.value));
    await model.selectOption(await model.inputValue() === first ? second : first);
    await says(/^Baixa uma vez/, 'Baixar');

    await tryIt.click();
    await line('Testar a IA').getByText('Preparando o modelo: 37%', { exact: true }).waitFor();
    await go('fetched');
    await line('Testar a IA').getByText('Conexão confirmada! A IA respondeu.').waitFor();
    await says('Pronto para usar, sem internet', 'Liberar memória');
    await button.click();
    await says(/^Já está neste aparelho/, 'Apagar');
    await button.click();
    await row.getByRole('button', { name: 'Apagando…' }).waitFor();
    assert.equal(await button.isDisabled(), true);
    await go('erased');
    await says(/^Baixa uma vez/, 'Baixar');
  });

  await t.test('turn back to the instructions the app came with', async (t) => {
    const { line, screen, saved } = await settings(t, { provider: 'gemini' });
    const written = screen.getByLabel('Instruções do assistente');
    const restore = line('Instruções do assistente').getByRole('button', { name: 'Restaurar padrão' });
    const own = await written.inputValue();
    assert.equal(await restore.count(), 0, 'there is nothing to turn back');
    await written.fill('Fale como um pirata.');
    assert.equal((await saved()).systemPrompt, 'Fale como um pirata.');
    await restore.click();
    assert.equal(await written.inputValue(), own);
  });

  await t.test('lead from the provider to its key with no scrolling on a phone', async (t) => {
    const { screen, choose, getKey } = await settings(t, { provider: 'gemini' }, { width: 387, height: 861 });
    for (const name of ['Gemini', 'OpenAI', 'Claude', 'DeepSeek', 'Groq']) {
      await choose(name);
      const [button, pane] = await Promise.all([getKey, screen.locator('.app-settings-content')].map((el) => el.boundingBox()));
      assert.ok(button.y + button.height <= pane.y + pane.height, `${name}: the key is ${Math.round(button.y + button.height - pane.y - pane.height)}px below`);
    }
  });
});
