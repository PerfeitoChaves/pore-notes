// End-to-end verification of Pore's Embedded AI Studio:
// - Settings -> IA tab renders all 5 providers (Gemini, OpenAI, Ollama, LM Studio, WebGPU Offline)
// - Chat & Notas (RAG) streams responses via /__pore_ai/stream, cites note sources, and inserts into the page
// - Gerar Flashcards parses AI cards and adds them to an FSRS Flashcards deck
// - Ctrl+Shift+A toggles AI Studio and Escape closes it
// - Service Worker precache (dist/sw.js) excludes optional heavy AI runtimes (vendor-webllm / vendor-genai)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildApp, openApp, skip } from './app.mjs';
import { newPage } from './new-page.mjs';

test('AI Studio works end-to-end: Settings, RAG chat streaming, insert into note, and FSRS flashcards', { skip, timeout: 180000 }, async (t) => {
  // Verify heavy on-demand AI vendor chunks are NOT in the SW precache manifest.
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

  // Simulate desktop local proxy presence (`/__pore_ping`) and intercept `/__pore_ai/stream`
  // with deterministic NDJSON responses so E2E never depends on external APIs.
  await context.route('**/__pore_ping', (route) => route.fulfill({ status: 200, body: 'ok' }));
  const capturedPayloads = [];
  await context.route('**/__pore_ai/stream', async (route) => {
    const req = route.request();
    assert.equal(req.headers()['x-pore-client'], '1', 'AI proxy requests include X-Pore-Client');
    const body = req.postDataJSON();
    capturedPayloads.push(body);
    const joined = (body.messages || []).map((m) => m.content).join('\n');
    const isFlashcardReq = /flashcard|JSON/i.test(joined) && /front.*back/i.test(joined);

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
      : [
          { t: 'token', v: 'Resumo rápido: ' },
          { t: 'token', v: 'use prepared statements conforme [[Estudo OWASP]].' },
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

  // Create a note to use as RAG & Flashcard context.
  await newPage(page);
  await page.keyboard.type('Estudo OWASP');
  await page.keyboard.press('Enter');
  await page.keyboard.type('SQL Injection acontece quando entradas entram em queries SQL sem prepared statements.');

  // Open Settings (Ctrl+,) and switch to the IA tab.
  await page.keyboard.press('Control+,');
  const settingsDialog = page.locator('.app-settings-modal');
  await settingsDialog.waitFor();
  await settingsDialog.getByRole('button', { name: /^IA$/ }).click();

  const providerGroup = settingsDialog.getByRole('radiogroup', { name: 'Provedor de IA' });
  await providerGroup.waitFor();
  // Verify WebGPU Embutido panel exposes the verified catalog without crashing.
  await providerGroup.getByRole('radio', { name: /WebGPU Embutido/i }).click();
  await settingsDialog.getByText('Qwen 2.5 · 1.5B').waitFor();

  // Switch to Ollama (ready without API key, routes through /__pore_ai/stream).
  await providerGroup.getByRole('radio', { name: /Ollama/i }).click();
  await settingsDialog.getByRole('button', { name: 'Abrir Estúdio de IA' }).click();

  // AI Studio modal opens.
  const aiDialog = page.getByRole('dialog', { name: 'Estúdio de IA do pore.' });
  await aiDialog.waitFor();

  // Send a RAG chat question about SQL Injection.
  const chatInput = aiDialog.locator('textarea').first();
  await chatInput.fill('Como evitar SQL Injection?');
  await aiDialog.getByRole('button', { name: 'Enviar' }).click();

  // Verify streamed reply and RAG citation chip appear.
  await aiDialog.getByText('Resumo rápido: use prepared statements conforme [[Estudo OWASP]].').waitFor();
  await aiDialog.locator('.ai-source-chip', { hasText: 'Estudo OWASP' }).first().waitFor();

  // Insert AI response into the active note.
  await aiDialog.getByRole('button', { name: /Inserir na página/i }).first().click();

  // Switch to Gerar Flashcards tab, generate drafts, and save to an FSRS deck.
  await aiDialog.getByRole('tab', { name: /Flashcards/i }).click();
  await aiDialog.getByRole('button', { name: /Gerar flashcards com IA/i }).click();
  await aiDialog.getByText('2 de 2 flashcards selecionados').waitFor();
  await aiDialog.getByRole('button', { name: /Adicionar ao baralho FSRS/i }).click();

  // Modal closes and the newly created Flashcards deck opens with the cards.
  await aiDialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() => {
    const title = document.querySelector('.spec-title-input:not(.stage-ghost *)');
    return title && /Flashcards · Estudo OWASP/.test(title.value);
  }, { timeout: 10000 });
  await page.getByText('Como prevenir SQL Injection?').first().waitFor();

  // Verify Ctrl+Shift+A opens AI Studio and Escape closes it.
  await page.keyboard.press('Control+Shift+A');
  await aiDialog.waitFor();
  await page.keyboard.press('Escape');
  await aiDialog.waitFor({ state: 'detached' });

  assert.equal(capturedPayloads.length, 2, 'streamed once for RAG chat and once for flashcards');
  assert.deepEqual(errors, [], `zero runtime page errors (got: ${errors.join('; ')})`);
});
