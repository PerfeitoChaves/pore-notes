// End-to-end verification of Pore's subtle text-integrated AI:
// - Selecting text -> "IA" popover -> 1-click "Reescrever" auto-runs inline and replaces the text in place
// - Selecting a block -> group bar "IA" popover exposes "Reescrever", "Resumir", "Explicar"
// - Top-of-page sparkle icon opens subtle PageAiPopover ("Resumir página", "Explicar página", "Gerar flashcards")
//   streaming results directly inside the compact popover without opening a modal or sidebar
// - Service Worker precache (sw.js) excludes heavy optional AI runtimes (vendor-webllm / vendor-genai)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildApp, openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

test('Subtle inline AI selection menu and top-of-page AI popover work end-to-end', { skip, timeout: 180000 }, async (t) => {
  const builtDir = await buildApp();
  const swSource = readFileSync(join(builtDir, 'sw.js'), 'utf8');
  assert.ok(!swSource.includes('vendor-webllm'), 'sw.js must not precache vendor-webllm');
  assert.ok(!swSource.includes('vendor-genai'), 'sw.js must not precache vendor-genai');

  const { browser, url } = await openApp(t);
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();

  const errors = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await context.route('**/__pore_ping', (route) => route.fulfill({ status: 200, body: 'ok' }));
  const capturedPayloads = [];
  await context.route('**/__pore_ai/stream', async (route) => {
    const req = route.request();
    assert.equal(req.headers()['x-pore-client'], '1', 'AI proxy requests include X-Pore-Client');
    const body = req.postDataJSON();
    capturedPayloads.push(body);
    const joined = (body.messages || []).map((m) => m.content).join('\n');
    const isFlashcardReq = /flashcard|JSON/i.test(joined) && /front.*back/i.test(joined);
    const isInlineEditReq = /Trecho selecionado para transformar/i.test(joined);

    const chunks = isFlashcardReq
      ? [
          {
            t: 'token',
            v: JSON.stringify([
              {
                front: 'Como prevenir SQL Injection?',
                back: 'Usar prepared statements (consultas parametrizadas).',
                tags: ['owasp', 'sql'],
              },
              {
                front: 'O que é XSS?',
                back: 'Execução de scripts maliciosos injetados no navegador da vítima.',
                tags: ['web'],
              },
            ]),
          },
          { t: 'done' },
        ]
      : isInlineEditReq
        ? [
            { t: 'token', v: 'SQL Injection ocorre quando entradas não validadas alteram queries SQL; ' },
            { t: 'token', v: 'previna sempre com prepared statements.' },
            { t: 'done' },
          ]
        : [
            { t: 'token', v: '- SQL Injection compromete consultas não parametrizadas.\n' },
            { t: 'token', v: '- Mitigação principal: prepared statements.' },
            { t: 'done' },
          ];

    await route.fulfill({
      status: 200,
      contentType: 'application/x-ndjson; charset=utf-8',
      body: chunks.map((c) => JSON.stringify(c)).join('\n') + '\n',
    });
  });

  await page.goto(url, { waitUntil: 'networkidle' });
  const live = (selector) => page.locator(`${selector}:not(.stage-ghost *)`);

  // Create a note with a draft sentence.
  await newPage(page);
  await page.keyboard.type('Estudo OWASP');
  await page.keyboard.press('Enter');
  await page.keyboard.type('sql injection da ruim sem prepared statement');

  // Switch provider to Ollama in Settings -> IA (ready without API key).
  await page.keyboard.press('Control+,');
  const settingsDialog = page.locator('.app-settings-modal');
  await settingsDialog.waitFor();
  await settingsDialog.getByRole('button', { name: /^IA$/ }).click();
  const providerGroup = settingsDialog.getByRole('radiogroup', { name: 'Provedor de IA' });
  await providerGroup.waitFor();
  await providerGroup.getByRole('radio', { name: /WebGPU Embutido/i }).click();
  await settingsDialog.getByText('Qwen 2.5 · 7B').waitFor();
  await providerGroup.getByRole('radio', { name: /Ollama/i }).click();
  await page.keyboard.press('Escape');
  await settingsDialog.waitFor({ state: 'detached' });

  // 1. Select text -> floating toolbar "IA" -> subtle submenu -> 1-click "Reescrever" auto-runs inline!
  const firstLine = live('.block-row').first();
  await firstLine.click();
  const richLine = live('[data-rich-line]').first();
  await richLine.waitFor();
  await richLine.evaluate((el) => {
    el.focus();
    el.setSelectionRange(0, el.value.length);
    el.dispatchEvent(new Event('select', { bubbles: true }));
  });

  await live('.selection-toolbar-ai').click();
  const selMenu = live('.selection-popover[aria-label="Ações de IA"]');
  await selMenu.waitFor();
  await selMenu.getByRole('menuitem', { name: 'Reescrever' }).click();

  // InlineAiBar auto-runs "Reescrever" directly without extra clicks.
  const inlineBar = live('.ai-inline-bar');
  await inlineBar.waitFor();
  await inlineBar.getByText(/previna sempre com prepared statements/).waitFor();
  await inlineBar.getByRole('button', { name: 'Substituir trecho' }).click();
  await inlineBar.waitFor({ state: 'detached' });

  await page.waitForFunction(() => {
    const row = document.querySelector('.block-row:not(.stage-ghost *)');
    return row && /previna sempre com prepared statements/.test(row.textContent || '');
  });

  // 2. Select block via gutter dot -> group bar "IA" opens subtle menu ("Reescrever", "Resumir", "Explicar").
  await firstLine.hover();
  await firstLine.locator('.block-select-dot').click();
  const groupBar = live('.group-action-bar');
  await groupBar.waitFor();
  await groupBar.locator('.group-action-ai').click();
  const groupPopover = groupBar.locator('.group-ai-popover');
  await groupPopover.waitFor();
  await groupPopover.getByRole('menuitem', { name: 'Resumir' }).waitFor();
  await groupPopover.getByRole('menuitem', { name: 'Explicar' }).waitFor();
  // Drop block selection cleanly.
  await page.keyboard.press('Escape');

  // 3. Top-of-page sparkle button opens subtle PageAiPopover -> "Resumir página" streams right in place!
  const topAiBtn = page.locator('[data-page-ai-trigger]');
  await topAiBtn.waitFor();
  await topAiBtn.click();

  const pagePopover = page.locator('.ai-page-popover');
  await pagePopover.waitFor();
  await pagePopover.getByRole('menuitem', { name: /Explicar página/i }).waitFor();
  await pagePopover.getByRole('menuitem', { name: /Resumir página/i }).click();

  await pagePopover.getByText(/Mitigação principal: prepared statements/).waitFor();
  await pagePopover.getByRole('button', { name: /Inserir na página/i }).click();
  await pagePopover.waitFor({ state: 'detached' });

  // 4. Generate flashcards directly from the top-of-page popover and save into FSRS deck!
  await topAiBtn.click();
  await pagePopover.waitFor();
  await pagePopover.getByRole('menuitem', { name: /Gerar flashcards/i }).click();
  await pagePopover.getByText('Como prevenir SQL Injection?').waitFor();
  await pagePopover.getByRole('button', { name: /Adicionar 2 ao baralho/i }).click();
  await pagePopover.waitFor({ state: 'detached' });

  await page.waitForFunction(() => {
    const title = document.querySelector('.spec-title-input:not(.stage-ghost *)');
    return title && /Flashcards · Estudo OWASP/.test(title.value);
  }, { timeout: 10000 });

  assert.equal(capturedPayloads.length, 3, 'streamed for 1-click inline rewrite, page summary, and flashcards');
  assert.deepEqual(errors, [], `zero runtime page errors (got: ${errors.join('; ')})`);
});
