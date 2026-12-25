// The settings: every tab is made of the same lines, with what is said on the left and what changes it on the right.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openApp, skip } from './app.mjs';

const CLOUD = { provider: 'openai', openaiApiKey: 'sk-test' };
const ENGINES = [
  { provider: 'gemini' },
  { provider: 'gemini', geminiApiKey: 'AIza-test', geminiEnterprise: true },
  CLOUD,
  { ...CLOUD, openaiBaseUrl: 'https://openrouter.ai/api/v1', openaiModel: '~anthropic/claude-sonnet-latest' },
  { ...CLOUD, openaiBaseUrl: 'https://api.deepseek.com/v1' },
  { ...CLOUD, openaiBaseUrl: 'https://ai.example.com/v1' },
  { provider: 'ollama' },
  { provider: 'lmstudio' },
  { provider: 'webgpu' },
];

/** What of the open tab is not in a line as the others are. `beside` is what never goes under its text. */
function outOfLine(beside) {
  const said = (el) => `${el.tagName.toLowerCase()} "${(el.getAttribute('aria-label') || el.textContent || el.type).trim().slice(0, 40)}"`;
  const found = [];
  for (const el of document.querySelectorAll('.app-settings-content .page-settings-card :is(button, a, input, select, textarea)')) {
    const box = el.getBoundingClientRect();
    if (!box.width || el.closest('.app-settings-preview')) continue;
    const row = el.closest('.page-settings-row');
    if (!row?.querySelector('.page-settings-row-title')) {
      found.push(`${said(el)} has no line of its own`);
      continue;
    }
    if (/checkbox|radio/.test(el.type)) found.push(`${said(el)} is not a switch`);
    const right = row.getBoundingClientRect().right;
    if (box.right > right + 1) found.push(`${said(el)} is cut`);
    if (el.matches('select')) {
      const whole = el.cloneNode();
      whole.append(new Option(el.selectedOptions[0].text));
      whole.style.cssText = 'position: absolute; width: auto; max-width: none';
      el.after(whole);
      if (whole.offsetWidth > el.offsetWidth) found.push(`"${el.selectedOptions[0].text}" is cut`);
      whole.remove();
    }
    const beforeIt = el.previousElementSibling;
    if (beforeIt?.matches('input, select') && beforeIt.offsetHeight !== el.offsetHeight) {
      found.push(`${said(el)} has ${el.offsetHeight}px, and the field beside it ${beforeIt.offsetHeight}px`);
    }
    const last = row.lastElementChild;
    if (!last.contains(el) || !last.matches(beside)) continue;
    const text = row.firstElementChild.getBoundingClientRect();
    const middle = (box.top + box.bottom) / 2;
    if (Math.abs(last.getBoundingClientRect().right - right) > 1) found.push(`${said(el)} is not at the right edge`);
    if (text.right > box.left || middle < text.top || middle > text.bottom) found.push(`${said(el)} is not beside its text`);
  }
  for (const group of document.querySelectorAll('.app-settings-content .page-settings-row:not(.page-settings-row--stacked) > :is([role=tablist], [class*=pills])')) {
    const options = [...group.querySelectorAll('button')];
    if (new Set(options.map((el) => el.getBoundingClientRect().top)).size > 1) found.push(`${options.map((el) => el.textContent)} take more than one line`);
    for (const el of options) if (el.scrollHeight > el.clientHeight + 1) found.push(`${said(el)} does not fit`);
  }
  return [...new Set(found)];
}

test('the settings', { skip, timeout: 90000 }, async (t) => {
  const { browser, url } = await openApp(t);

  /** Goes through the tabs, and tells what is out of line in each. */
  const walk = async (t, { config, viewport, tabs, beside }) => {
    const context = await browser.newContext({ viewport });
    t.after(() => context.close());
    await context.addInitScript((config) => localStorage.setItem('pore.ai.config.v1', JSON.stringify(config)), config);
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await page.keyboard.press('Control+,');
    const problems = [];
    for (const tab of tabs) {
      await page.locator('.app-settings-nav-btn').filter({ hasText: new RegExp(`^${tab}$`) }).click();
      await page.locator('.app-settings-content .page-settings-row').first().waitFor();
      problems.push(...(await page.evaluate(outOfLine, beside)).map((what) => `${tab}: ${what}`));
    }
    return problems;
  };
  const TABS = ['Aparência', 'Navegação', 'Escrita', 'Movimento e som', 'Meu Dia', 'Privacidade'];

  await t.test('have the same lines in every tab, whatever the AI', async (t) => {
    const viewport = { width: 1280, height: 860 };
    const beside = ':not(.page-settings-row--stacked > *, .page-settings-row-info)';
    assert.deepEqual(await walk(t, { config: ENGINES[0], viewport, tabs: TABS, beside }), []);
    for (const config of ENGINES) {
      assert.deepEqual(await walk(t, { config, viewport, tabs: ['IA'], beside }), [], JSON.stringify(config));
    }
  });

  await t.test('keep what is small beside its text on a phone, and nothing cut', async (t) => {
    const beside = '.pore-switch, .app-settings-slider-group, .spec-ghost-btn';
    assert.deepEqual(await walk(t, { config: ENGINES[0], viewport: { width: 387, height: 861 }, tabs: TABS, beside }), []);
    for (const config of ENGINES) {
      assert.deepEqual(await walk(t, { config, viewport: { width: 340, height: 700 }, tabs: ['IA'], beside }), [], JSON.stringify(config));
    }
  });

  await t.test('find each setting by its name, and show the tab it is in', async (t) => {
    const context = await browser.newContext({ viewport: { width: 387, height: 861 } });
    t.after(() => context.close());
    const page = await context.newPage();
    page.setDefaultTimeout(10_000);
    await page.goto(url, { waitUntil: 'load' });
    await page.locator('.title-input').first().waitFor();
    await page.keyboard.press('Control+,');
    const screen = page.locator('.app-settings-modal');
    for (const [typed, title, tab] of [
      ['temperatura', 'Criatividade', 'IA'],
      ['diagnóstico', 'Diagnóstico', 'Dados & nuvem'],
      ['prompt', 'Instruções do assistente', 'IA'],
      ['gemini', 'Provedor', 'IA'],
      ['tema do', 'Tema do aplicativo', 'Aparência'],
      ['chave', 'Chave da API', 'IA'],
    ]) {
      await screen.getByPlaceholder('Buscar configuração…').fill(typed);
      await screen.locator('.app-settings-content').getByRole('button', { name: title }).first().click();
      await screen.locator('.is-search-hit .page-settings-row-title', { hasText: title }).waitFor();
      await page.waitForFunction((tab) => {
        const open = document.querySelector('.app-settings-nav .is-active');
        const [box, nav] = [open, open.parentElement].map((el) => el.getBoundingClientRect());
        return open.textContent === tab && box.left >= nav.left && box.right <= nav.right;
      }, tab);
    }
  });
});
