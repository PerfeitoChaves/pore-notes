import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, describe, it } from 'node:test';
import { createDefaultAiConfig } from '../src/lib/aiSettings.ts';

// Stands in for the engine: it loads when told to, and counts the answers it was asked for.
const engine = { asked: 0, finishLoading: () => {} };
Object.assign(globalThis, { poreTestEngine: engine });
registerHooks({
  resolve: (name, context, next) => name === '@mlc-ai/web-llm'
    ? { url: `data:text/javascript,${encodeURIComponent(`
        const engine = globalThis.poreTestEngine;
        export const CreateMLCEngine = () => new Promise((resolve) => {
          engine.finishLoading = () => resolve({
            unload: async () => {},
            interruptGenerate() {},
            chat: { completions: { create: async () => {
              engine.asked += 1;
              return (async function* () { yield { choices: [{ delta: { content: 'da GPU' } }] }; })();
            } } },
          });
        });`)}`, shortCircuit: true }
    : next(name, context),
});
const { streamEmbeddedAiChat, unloadWebGpuModel } = await import('../src/lib/aiWebGpu.ts');

const messages = [{ role: 'system' as const, content: 'Seja breve.' }, { role: 'user' as const, content: 'Oi' }];
const withGpu = () => Object.defineProperty(globalThis, 'navigator', {
  configurable: true, value: { userAgent: 'test', gpu: { requestAdapter: async () => ({}) } },
});
const withChrome = (api: object) => Object.assign(globalThis, { LanguageModel: api });

describe('AI that runs inside the app', () => {
  afterEach(async () => {
    await unloadWebGpuModel();
    engine.asked = 0;
    Reflect.deleteProperty(globalThis, 'LanguageModel');
  });

  it('writes nothing when it was stopped while the model was loading', async () => {
    withGpu();
    const stop = new AbortController();
    let said = '';
    const answer = streamEmbeddedAiChat({
      messages, config: createDefaultAiConfig(), signal: stop.signal, onToken: (text) => { said += text; },
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    stop.abort();
    engine.finishLoading();
    assert.equal(await answer, '');
    assert.equal(said, '');
    assert.equal(engine.asked, 0);
  });

  it("lets Chrome fetch its own model the first time, and gives it the app's instructions", async () => {
    let options: { initialPrompts?: unknown } | undefined;
    withChrome({
      availability: async () => 'downloadable',
      create: async (given: typeof options) => {
        options = given;
        return { promptStreaming: async function* () { yield 'Olá'; } };
      },
    });
    const config = { ...createDefaultAiConfig(), webgpuPreferChromeBuiltin: true };
    assert.equal(await streamEmbeddedAiChat({ messages, config, onToken: () => {} }), 'Olá');
    assert.deepEqual(options?.initialPrompts, [{ role: 'system', content: 'Seja breve.' }]);
  });

  it("does not put a second answer after half of Chrome's", async () => {
    withGpu();
    withChrome({
      availability: async () => 'available',
      create: async () => ({ promptStreaming: async function* () { yield 'Metade'; throw new Error('caiu'); } }),
    });
    let said = '';
    const config = { ...createDefaultAiConfig(), webgpuPreferChromeBuiltin: true };
    const answer = streamEmbeddedAiChat({ messages, config, onToken: (text) => { said += text; } });
    const loaded = setInterval(() => engine.finishLoading(), 10);
    await assert.rejects(answer, /caiu/).finally(() => clearInterval(loaded));
    assert.equal(said, 'Metade');
  });
});
