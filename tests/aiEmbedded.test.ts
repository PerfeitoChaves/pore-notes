import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { afterEach, describe, it, type TestContext } from 'node:test';
import { AI_CUT_SHORT, createDefaultAiConfig } from '../src/lib/aiSettings.ts';

// Stands in for the engine: it loads, or fails to, when told to, and counts the answers it was asked for.
const engine = {
  asked: 0,
  finishLoading: () => {},
  failLoading: (_error: Error) => {},
  async *answer(): AsyncGenerator<object> {
    yield { choices: [{ delta: { content: 'da GPU' } }] };
  },
};
Object.assign(globalThis, { poreTestEngine: engine });
registerHooks({
  resolve: (name, context, next) => name === '@mlc-ai/web-llm'
    ? { url: `data:text/javascript,${encodeURIComponent(`
        const engine = globalThis.poreTestEngine;
        export const CreateMLCEngine = () => new Promise((resolve, reject) => {
          engine.failLoading = reject;
          engine.finishLoading = () => resolve({
            unload: async () => {},
            interruptGenerate() {},
            chat: { completions: { create: async () => {
              engine.asked += 1;
              return engine.answer();
            } } },
          });
        });`)}`, shortCircuit: true }
    : next(name, context),
});
const { getWebGpuStatus, loadWebGpuModel, streamEmbeddedAiChat, unloadWebGpuModel } = await import('../src/lib/aiWebGpu.ts');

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

  it('says what to do when its model could not be fetched', async () => {
    withGpu();
    const loading = loadWebGpuModel(createDefaultAiConfig().webgpuModel);
    setTimeout(() => engine.failLoading(new TypeError('Failed to fetch')), 50);
    const said = 'Não foi possível baixar o modelo offline. Confira a sua internet e tente de novo.';
    await assert.rejects(loading, new Error(said));
    assert.equal(getWebGpuStatus().error, said);
  });

  /** Asks the engine for an answer that goes as `answer` says. */
  const ask = async (t: TestContext, answer: typeof engine.answer) => {
    withGpu();
    t.mock.method(engine, 'answer', answer);
    let said = '';
    const reply = streamEmbeddedAiChat({ messages, config: createDefaultAiConfig(), onToken: (text) => { said += text; } });
    setTimeout(() => engine.finishLoading(), 50);
    return { said: () => said, reply };
  };

  it('tells when it ran out of room before the end of the answer', async (t) => {
    const { reply, said } = await ask(t, async function* () {
      yield { choices: [{ delta: { content: 'Era uma' } }] };
      yield { choices: [{ delta: {}, finish_reason: 'length' }] };
    });
    await assert.rejects(reply, new Error(AI_CUT_SHORT));
    assert.equal(said(), 'Era uma');
  });

  it('tells in Portuguese that a text is too long for it, and stays ready for the next one', async (t) => {
    const { reply } = await ask(t, async function* () {
      throw Object.assign(new Error('Prompt tokens exceed context window size'), { name: 'ContextWindowSizeExceededError' });
    });
    await assert.rejects(reply, /texto demais para o modelo offline/);
    assert.equal(getWebGpuStatus().phase, 'ready');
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
