import { AI_CUT_SHORT, type AiChatMessage, type AiConfig } from './aiSettings.ts';

export interface WebGpuProbeResult {
  webgpuSupported: boolean;
  adapterName: string | null;
  chromeBuiltinAvailable: boolean;
  isMobileWarning: boolean;
}

export interface WebGpuEngineStatus {
  phase: 'idle' | 'loading' | 'ready' | 'generating' | 'error';
  loadedModelId: string | null;
  progress: number;
  statusText: string;
  error: string | null;
}

type WebLlmModule = typeof import('@mlc-ai/web-llm');
type MlcEngineInstance = Awaited<ReturnType<WebLlmModule['CreateMLCEngine']>>;

interface ChromeLanguageModelSession {
  promptStreaming: (input: string, opts?: { signal?: AbortSignal }) => AsyncIterable<string>;
  destroy?: () => void;
}

interface ChromeLanguageModelApi {
  availability?: () => Promise<string>;
  create?: (opts?: {
    initialPrompts?: Array<{ role: 'system'; content: string }>;
    temperature?: number;
    signal?: AbortSignal;
  }) => Promise<ChromeLanguageModelSession>;
}

let engine: MlcEngineInstance | null = null;
let loadedModel: string | null = null;
let loadingPromise: Promise<MlcEngineInstance> | null = null;
let loadingModelId: string | null = null;
let loadGeneration = 0;
let activeGeneration: Promise<unknown> | null = null;

let currentStatus: WebGpuEngineStatus = {
  phase: 'idle',
  loadedModelId: null,
  progress: 0,
  statusText: '',
  error: null,
};

const listeners = new Set<(status: WebGpuEngineStatus) => void>();

function emitStatus(patch: Partial<WebGpuEngineStatus>): void {
  currentStatus = { ...currentStatus, ...patch };
  for (const fn of listeners) fn(currentStatus);
}

export function getWebGpuStatus(): WebGpuEngineStatus {
  return currentStatus;
}

export function subscribeWebGpuStatus(listener: (status: WebGpuEngineStatus) => void): () => void {
  listeners.add(listener);
  listener(currentStatus);
  return () => listeners.delete(listener);
}

function getChromeLanguageModelApi(): ChromeLanguageModelApi | null {
  const g = globalThis as unknown as {
    LanguageModel?: ChromeLanguageModelApi;
    ai?: { languageModel?: ChromeLanguageModelApi };
  };
  return g.LanguageModel ?? g.ai?.languageModel ?? null;
}

export async function probeEmbeddedAiSupport(): Promise<WebGpuProbeResult> {
  const isMobileWarning =
    typeof navigator !== 'undefined' && /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);

  let webgpuSupported = false;
  let adapterName: string | null = null;
  try {
    const gpu = (navigator as unknown as { gpu?: { requestAdapter: () => Promise<{ info?: { description?: string; vendor?: string; architecture?: string } } | null> } }).gpu;
    if (gpu && typeof gpu.requestAdapter === 'function') {
      const adapter = await gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const info = adapter.info;
        adapterName =
          info?.description ||
          [info?.vendor, info?.architecture].filter(Boolean).join(' ') ||
          'GPU compatível com WebGPU';
      }
    }
  } catch {
    webgpuSupported = false;
  }

  let chromeBuiltinAvailable = false;
  try {
    const api = getChromeLanguageModelApi();
    if (api && typeof api.availability === 'function') {
      const status = await api.availability();
      chromeBuiltinAvailable = status === 'available' || status === 'readily' || status === 'downloadable';
    }
  } catch {
    chromeBuiltinAvailable = false;
  }

  return {
    webgpuSupported,
    adapterName,
    chromeBuiltinAvailable,
    isMobileWarning,
  };
}

async function importWebLlm(): Promise<WebLlmModule> {
  return import('@mlc-ai/web-llm');
}

export async function isWebGpuModelCached(modelId: string): Promise<boolean> {
  try {
    const webllm = await importWebLlm();
    return await webllm.hasModelInCache(modelId);
  } catch {
    return false;
  }
}

export async function clearWebGpuModelCache(modelId: string): Promise<void> {
  if (loadedModel === modelId || loadingModelId === modelId) {
    await unloadWebGpuModel();
  }
  const webllm = await importWebLlm();
  await webllm.deleteModelAllInfoInCache(modelId);
}

export async function unloadWebGpuModel(): Promise<void> {
  loadGeneration += 1;
  const previous = engine;
  engine = null;
  loadedModel = null;
  loadingPromise = null;
  loadingModelId = null;
  try {
    if (previous) {
      try {
        previous.interruptGenerate();
      } catch {
        // Ignore interrupt errors during unload
      }
      await previous.unload();
    }
  } catch {
    // Ignore unload errors
  } finally {
    emitStatus({
      phase: 'idle',
      loadedModelId: null,
      progress: 0,
      statusText: '',
      error: null,
    });
  }
}

export async function loadWebGpuModel(
  modelId: string,
  onProgress?: (progress: number, text: string) => void,
): Promise<MlcEngineInstance> {
  if (engine && loadedModel === modelId) {
    emitStatus({ phase: 'ready', loadedModelId: modelId, progress: 1, error: null });
    onProgress?.(1, 'Modelo pronto na memória');
    return engine;
  }

  if (loadingPromise && loadingModelId === modelId) {
    return loadingPromise;
  }

  const probe = await probeEmbeddedAiSupport();
  if (!probe.webgpuSupported) {
    const msg =
      'Este navegador ou dispositivo não expõe WebGPU. Use Ollama/LM Studio no PC ou um provedor na nuvem (Gemini/OpenAI).';
    emitStatus({ phase: 'error', error: msg });
    throw new Error(msg);
  }

  if (engine && loadedModel !== modelId) {
    await unloadWebGpuModel();
  }

  const myGen = ++loadGeneration;
  loadingModelId = modelId;
  emitStatus({
    phase: 'loading',
    loadedModelId: null,
    progress: 0.02,
    statusText: 'Preparando motor WebGPU…',
    error: null,
  });

  const promise = (async () => {
    try {
      const webllm = await importWebLlm();
      const created = await webllm.CreateMLCEngine(modelId, {
        initProgressCallback: (report) => {
          if (myGen !== loadGeneration) return;
          const pct =
            typeof report.progress === 'number' && Number.isFinite(report.progress)
              ? Math.max(0, Math.min(1, report.progress))
              : currentStatus.progress;
          const text = report.text || 'Carregando pesos do modelo…';
          emitStatus({ phase: 'loading', progress: pct, statusText: text, error: null });
          onProgress?.(pct, text);
        },
      });
      if (myGen !== loadGeneration) {
        void created.unload().catch(() => {});
        throw new Error('Carregamento do modelo cancelado.');
      }
      engine = created;
      loadedModel = modelId;
      emitStatus({
        phase: 'ready',
        loadedModelId: modelId,
        progress: 1,
        statusText: 'Modelo pronto offline',
        error: null,
      });
      return created;
    } catch (err) {
      if (myGen !== loadGeneration) {
        throw err instanceof Error ? err : new Error('Carregamento do modelo cancelado.');
      }
      const said = err instanceof Error ? err.message : 'Falha ao carregar modelo WebGPU.';
      const msg = said === 'Failed to fetch'
        ? 'Não foi possível baixar o modelo offline. Confira a sua internet e tente de novo.'
        : said;
      emitStatus({ phase: 'error', loadedModelId: null, error: msg });
      throw new Error(msg);
    } finally {
      if (myGen === loadGeneration) {
        loadingPromise = null;
        loadingModelId = null;
      }
    }
  })();

  loadingPromise = promise;
  return promise;
}

async function tryStreamChromeBuiltin(
  messages: AiChatMessage[],
  temperature: number,
  signal: AbortSignal | undefined,
  onToken: (chunk: string) => void,
): Promise<boolean> {
  const api = getChromeLanguageModelApi();
  if (!api || typeof api.create !== 'function') return false;
  if (typeof api.availability === 'function') {
    const avail = await api.availability().catch(() => 'no');
    // 'downloadable': create() is what makes Chrome fetch its model.
    if (!['available', 'readily', 'downloadable', 'downloading'].includes(avail)) return false;
  }

  const systemParts = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const transcript = messages
    .filter((m) => m.role !== 'system')
    .map((m) => (m.role === 'assistant' ? `Assistente: ${m.content}` : `Usuário: ${m.content}`))
    .join('\n\n');

  const session = await api.create({
    ...(systemParts.length > 0
      ? { initialPrompts: [{ role: 'system' as const, content: systemParts.join('\n\n') }] }
      : {}),
    temperature,
    signal,
  });

  try {
    const stream = session.promptStreaming(transcript, { signal });
    let emitted = '';
    for await (const chunk of stream) {
      if (signal?.aborted) break;
      const text = String(chunk || '');
      // Older Chrome Prompt API builds yield cumulative text; newer builds yield deltas.
      if (text.startsWith(emitted) && emitted.length > 0) {
        const delta = text.slice(emitted.length);
        if (delta) onToken(delta);
        emitted = text;
      } else {
        onToken(text);
        emitted += text;
      }
    }
    return true;
  } finally {
    session.destroy?.();
  }
}

export async function streamEmbeddedAiChat(opts: {
  messages: AiChatMessage[];
  config: AiConfig;
  signal?: AbortSignal;
  onToken: (chunk: string) => void;
  onProgress?: (progress: number, text: string) => void;
}): Promise<string> {
  const { messages, config, signal, onToken, onProgress } = opts;

  if (config.webgpuPreferChromeBuiltin) {
    let acc = '';
    const used = await tryStreamChromeBuiltin(messages, config.temperature, signal, (delta) => {
      acc += delta;
      onToken(delta);
    }).catch((err) => {
      // What it already wrote is on the screen: another engine's answer would go right after it.
      if (acc && !signal?.aborted) throw err;
      return false;
    });
    if (used || signal?.aborted) return acc;
  }

  // Serialize WebGPU generations so concurrent calls never corrupt the shared MLC engine state.
  while (activeGeneration) {
    await activeGeneration.catch(() => {});
    if (signal?.aborted) return '';
  }

  const run = (async () => {
    const mlc = await loadWebGpuModel(config.webgpuModel, onProgress);
    if (signal?.aborted) return '';
    emitStatus({ phase: 'generating', statusText: 'Gerando resposta offline…' });

    const onAbort = () => {
      try {
        mlc.interruptGenerate();
      } catch {
        // Ignore interrupt errors
      }
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    let fullText = '';
    let cut = false;
    try {
      const chunks = await mlc.chat.completions.create({
        messages: messages.map((m) => ({ role: m.role, content: m.content })),
        temperature: config.temperature,
        stream: true,
      });
      for await (const chunk of chunks) {
        if (signal?.aborted) break;
        const delta = chunk.choices?.[0]?.delta?.content ?? '';
        if (delta) {
          fullText += delta;
          onToken(delta);
        }
        if (chunk.choices?.[0]?.finish_reason === 'length') cut = true;
      }
      if (engine === mlc) {
        emitStatus({ phase: 'ready', statusText: 'Modelo pronto offline' });
      }
    } catch (err) {
      if (signal?.aborted) {
        if (engine === mlc) {
          emitStatus({ phase: 'ready', statusText: 'Geração interrompida' });
        }
        return fullText;
      }
      if (err instanceof Error && err.name === 'ContextWindowSizeExceededError') {
        // The model is as ready as before: it only refused what was too long for it.
        if (engine === mlc) {
          emitStatus({ phase: 'ready', statusText: 'Modelo pronto offline' });
        }
        throw new Error('É texto demais para o modelo offline. Mande um pedaço menor ou limpe a conversa.');
      }
      // Fatal runtime / WebGPU device-lost failure: clear and unload so the next call reinitializes cleanly.
      if (engine === mlc) {
        engine = null;
        loadedModel = null;
      }
      void mlc.unload().catch(() => {});
      const msg = err instanceof Error ? err.message : 'Erro ao gerar resposta no motor WebGPU.';
      emitStatus({ phase: 'error', loadedModelId: null, error: msg });
      throw new Error(msg);
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
    if (cut && !signal?.aborted) throw new Error(AI_CUT_SHORT);
    return fullText;
  })();

  activeGeneration = run;
  try {
    return await run;
  } finally {
    if (activeGeneration === run) activeGeneration = null;
  }
}
