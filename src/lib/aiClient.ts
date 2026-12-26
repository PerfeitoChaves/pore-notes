import { Capacitor } from '@capacitor/core';
import { answerText } from './aiAnswer';
import {
  AI_CUT_SHORT,
  AI_INTERRUPTED,
  aiAddressProblem,
  aiConnectionProblem,
  isAiProviderConfigured,
  lmStudioUrl,
  type AiChatMessage,
  type AiConfig,
} from './aiSettings';

export interface AiQuickAction {
  id: string;
  label: string;
  description: string;
  instruction: string;
}

export const AI_QUICK_ACTIONS: AiQuickAction[] = [
  {
    id: 'summarize',
    label: 'Resumir',
    description: 'Síntese objetiva em tópicos principais',
    instruction:
      'Resuma o conteúdo abaixo em tópicos claros e concisos em Markdown, destacando apenas ideias-chave e decisões.',
  },
  {
    id: 'improve',
    label: 'Melhorar escrita',
    description: 'Mais clareza, fluidez e correção gramatical',
    instruction:
      'Reescreva o texto abaixo melhorando clareza, coesão e gramática em português do Brasil, mantendo o sentido original e a formatação Markdown.',
  },
  {
    id: 'explain',
    label: 'Explicar simples',
    description: 'Didático, como para iniciantes',
    instruction:
      'Explique os conceitos do conteúdo abaixo de forma didática e acessível para iniciantes, usando analogias práticas e exemplos curtos.',
  },
  {
    id: 'checklist',
    label: 'Virar checklist',
    description: 'Extrair ações práticas `- [ ]`',
    instruction:
      'Transforme o conteúdo abaixo em uma lista prática de tarefas em Markdown (`- [ ] ...`) organizada por prioridade ou ordem lógica de execução.',
  },
  {
    id: 'table',
    label: 'Organizar em tabela',
    description: 'Estruturar conceitos/comparações em tabela Markdown',
    instruction:
      'Organize as informações abaixo em uma tabela Markdown clara e bem estruturada, com colunas concisas.',
  },
  {
    id: 'translate',
    label: 'Traduzir PT ↔ EN',
    description: 'Traduz automaticamente entre português e inglês',
    instruction:
      'Se o texto abaixo estiver majoritariamente em português, traduza-o naturalmente para inglês. Se estiver em inglês (ou outro idioma), traduza-o naturalmente para português do Brasil. Preserve a formatação Markdown.',
  },
];

let proxySupportCache: boolean | null = null;

async function hasLocalAiProxy(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  // On Android the app is at localhost too, and Capacitor answers 200 with the app's page to any path.
  if (Capacitor.isNativePlatform()) return false;
  const host = window.location.hostname;
  if (host !== '127.0.0.1' && host !== 'localhost') return false;
  if (proxySupportCache !== null) return proxySupportCache;
  try {
    const res = await fetch('/__pore_ping', { method: 'HEAD' });
    if (res.ok) {
      proxySupportCache = true;
      return true;
    }
    // Vite dev server exposes /__pore_ai/* even without /__pore_ping
    if (import.meta.env.DEV) {
      proxySupportCache = true;
      return true;
    }
  } catch {
    // Fallback to direct fetch
  }
  proxySupportCache = false;
  return false;
}

function buildProxyPayload(config: AiConfig, messages: AiChatMessage[]) {
  switch (config.provider) {
    case 'openai':
      return {
        provider: 'openai',
        baseUrl: config.openaiBaseUrl.trim(),
        apiKey: config.openaiApiKey.trim(),
        model: config.openaiModel.trim(),
        temperature: config.temperature,
        messages,
      };
    case 'ollama':
      return {
        provider: 'ollama',
        baseUrl: config.ollamaBaseUrl.trim(),
        model: config.ollamaModel.trim(),
        temperature: config.temperature,
        messages,
      };
    case 'lmstudio':
      return {
        provider: 'lmstudio',
        baseUrl: lmStudioUrl(config),
        model: config.lmstudioModel.trim() || 'local-model',
        temperature: config.temperature,
        messages,
      };
    default:
      return null;
  }
}

const AI_CONNECT_TIMEOUT_MS = 35_000;
const AI_IDLE_TIMEOUT_MS = 90_000;
const AI_MODELS_TIMEOUT_MS = 20_000;

function createTimedAbort(
  external: AbortSignal | undefined,
  initialMs: number,
  idleMs = AI_IDLE_TIMEOUT_MS,
) {
  const controller = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = (ms: number) => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, ms);
  };
  const onExternalAbort = () => controller.abort();
  if (external) {
    if (external.aborted) controller.abort();
    else external.addEventListener('abort', onExternalAbort, { once: true });
  }
  if (!controller.signal.aborted) arm(initialMs);
  return {
    signal: controller.signal,
    touch: () => {
      if (!controller.signal.aborted) arm(idleMs);
    },
    wasTimedOut: () => timedOut,
    cleanup: () => {
      if (timer !== null) {
        clearTimeout(timer);
        timer = null;
      }
      external?.removeEventListener('abort', onExternalAbort);
    },
  };
}

async function streamViaLocalProxy(
  config: AiConfig,
  messages: AiChatMessage[],
  signal: AbortSignal | undefined,
  onToken: (delta: string) => void,
): Promise<string> {
  const payload = buildProxyPayload(config, messages);
  if (!payload) throw new Error('Provedor inválido.');

  const timed = createTimedAbort(signal, AI_CONNECT_TIMEOUT_MS);
  try {
    const res = await fetch('/__pore_ai/stream', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Pore-Client': '1',
      },
      body: JSON.stringify(payload),
      signal: timed.signal,
    });

    if (!res.ok || !res.body) {
      const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
      throw new Error(errJson?.error || `Falha no proxy local de IA (HTTP ${res.status}).`);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    let finished = false;
    let cut = false;

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      let parsed: { t?: string; v?: string; cut?: boolean };
      try {
        parsed = JSON.parse(line) as typeof parsed;
      } catch {
        return;
      }
      if (parsed.t === 'error') {
        throw new Error(parsed.v || 'Erro no provedor de IA.');
      }
      if (parsed.t === 'done') {
        finished = true;
        cut = parsed.cut === true;
      }
      if (parsed.t === 'token' && typeof parsed.v === 'string') {
        full += parsed.v;
        onToken(parsed.v);
      }
    };

    try {
      timed.touch();
      while (true) {
        const { done, value } = await reader.read();
        if (done || timed.signal.aborted) break;
        timed.touch();
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          handleLine(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
        }
      }
      if (!timed.signal.aborted) {
        buf += decoder.decode();
        for (const rem of buf.split('\n')) handleLine(rem);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    if (!finished && !signal?.aborted) throw new Error(AI_INTERRUPTED);
    if (cut) throw new Error(AI_CUT_SHORT);
    return full;
  } catch (err) {
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    throw err;
  } finally {
    timed.cleanup();
  }
}

/** The SDK's error is Google's JSON, at times inside more JSON: this is the sentence in it. */
function geminiError(err: unknown): Error {
  let text = err instanceof Error ? err.message : String(err);
  for (;;) {
    try {
      const inner = (JSON.parse(text) as { error?: { message?: unknown } }).error?.message;
      if (typeof inner !== 'string') return new Error(text);
      text = inner;
    } catch {
      return new Error(text);
    }
  }
}

async function streamDirectGemini(
  config: AiConfig,
  messages: AiChatMessage[],
  signal: AbortSignal | undefined,
  onToken: (delta: string) => void,
): Promise<string> {
  const { GoogleGenAI } = await import('@google/genai');
  const apiKey = config.geminiApiKey.trim();
  const ai = config.geminiEnterprise
    ? new GoogleGenAI({ vertexai: true, apiKey })
    : new GoogleGenAI({ apiKey });

  const systemParts = messages.filter((m) => m.role === 'system').map((m) => m.content);
  const contents = messages
    .filter((m) => m.role !== 'system')
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  const timed = createTimedAbort(signal, AI_CONNECT_TIMEOUT_MS);
  try {
    const stream = await ai.models.generateContentStream({
      model: config.geminiModel.trim() || 'gemini-helium',
      contents,
      config: {
        ...(systemParts.length > 0 ? { systemInstruction: systemParts.join('\n\n') } : {}),
        temperature: config.temperature,
        abortSignal: timed.signal,
      },
    });

    let full = '';
    let cut = false;
    timed.touch();
    for await (const chunk of stream) {
      if (timed.signal.aborted) break;
      timed.touch();
      const delta = typeof chunk?.text === 'string' ? chunk.text : '';
      if (delta) {
        full += delta;
        onToken(delta);
      }
      if (chunk?.candidates?.[0]?.finishReason === 'MAX_TOKENS') cut = true;
    }
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    if (cut) throw new Error(AI_CUT_SHORT);
    return full;
  } catch (err) {
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    throw err;
  } finally {
    timed.cleanup();
  }
}

/** What a provider says went wrong: a sentence, or an object with one in it. */
const errorSaid = (error?: string | { message?: string }) => (typeof error === 'string' ? error : error?.message);

async function streamDirectOpenAiCompat(
  baseUrl: string,
  apiKey: string,
  model: string,
  temperature: number,
  messages: AiChatMessage[],
  signal: AbortSignal | undefined,
  onToken: (delta: string) => void,
): Promise<string> {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const endpoint = cleanBase.endsWith('/chat/completions')
    ? cleanBase
    : `${cleanBase}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey.trim()) headers.Authorization = `Bearer ${apiKey.trim()}`;

  const timed = createTimedAbort(signal, AI_CONNECT_TIMEOUT_MS);
  try {
    const ask = (settings: { temperature?: number }) => fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({ model: model.trim(), messages, stream: true, ...settings }),
      signal: timed.signal,
    });
    let res = await ask({ temperature });
    let refusal = res.ok ? '' : await res.text().catch(() => '');
    // Models that reason, as OpenAI's now do, refuse any temperature but their own.
    if (res.status === 400 && refusal.includes('temperature')) {
      timed.touch();
      res = await ask({});
      refusal = res.ok ? '' : await res.text().catch(() => '');
    }

    if (!res.ok || !res.body) {
      let said: string | undefined;
      try {
        said = errorSaid((JSON.parse(refusal) as { error?: string }).error);
      } catch {
        // Not in the usual form: shown as it came
      }
      throw new Error(said || `Erro HTTP ${res.status}. ${refusal.slice(0, 220)}`.trim());
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    let finished = false;
    let cut = false;

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const data = line.slice(5).trim();
      if (data === '[DONE]') finished = true;
      if (!data || data === '[DONE]') return;
      let json: {
        error?: string | { message?: string };
        choices?: Array<{ delta?: { content?: string }; message?: { content?: string }; finish_reason?: string | null }>;
      };
      try {
        json = JSON.parse(data) as typeof json;
      } catch {
        // Ignore keepalive
        return;
      }
      if (json.error) throw new Error(errorSaid(json.error) || 'Erro no provedor de IA.');
      const delta = json.choices?.[0]?.delta?.content ?? json.choices?.[0]?.message?.content;
      if (delta) {
        full += delta;
        onToken(delta);
      }
      const reason = json.choices?.[0]?.finish_reason;
      if (reason) finished = true;
      if (reason === 'length') cut = true;
    };

    try {
      timed.touch();
      while (true) {
        const { done, value } = await reader.read();
        if (done || timed.signal.aborted) break;
        timed.touch();
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          handleLine(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
        }
      }
      if (!timed.signal.aborted) {
        buf += decoder.decode();
        for (const rem of buf.split('\n')) handleLine(rem);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    if (!finished && !signal?.aborted) throw new Error(AI_INTERRUPTED);
    if (cut) throw new Error(AI_CUT_SHORT);
    return full;
  } catch (err) {
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    throw err;
  } finally {
    timed.cleanup();
  }
}

async function streamDirectOllama(
  config: AiConfig,
  messages: AiChatMessage[],
  signal: AbortSignal | undefined,
  onToken: (delta: string) => void,
): Promise<string> {
  const cleanBase = config.ollamaBaseUrl.trim().replace(/\/+$/, '');
  const timed = createTimedAbort(signal, AI_CONNECT_TIMEOUT_MS);
  try {
    const res = await fetch(`${cleanBase}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.ollamaModel.trim() || 'llama3.2',
        messages,
        stream: true,
        options: { temperature: config.temperature },
      }),
      signal: timed.signal,
    });
    if (!res.ok || !res.body) {
      throw new Error(`Não foi possível conectar ao Ollama em ${cleanBase} (HTTP ${res.status}).`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    let finished = false;
    let cut = false;

    const handleLine = (rawLine: string) => {
      const line = rawLine.trim();
      if (!line) return;
      try {
        const json = JSON.parse(line) as { error?: string; message?: { content?: string }; done?: boolean; done_reason?: string };
        if (json.error) throw new Error(json.error);
        if (json.message?.content) {
          full += json.message.content;
          onToken(json.message.content);
        }
        if (json.done) finished = true;
        if (json.done_reason === 'length') cut = true;
      } catch (err) {
        if (err instanceof Error && err.message && !line.startsWith('{')) return;
        if (err instanceof Error && line.includes('"error"')) throw err;
      }
    };

    try {
      timed.touch();
      while (true) {
        const { done, value } = await reader.read();
        if (done || timed.signal.aborted) break;
        timed.touch();
        buf += decoder.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) !== -1) {
          handleLine(buf.slice(0, nl));
          buf = buf.slice(nl + 1);
        }
      }
      if (!timed.signal.aborted) {
        buf += decoder.decode();
        for (const rem of buf.split('\n')) handleLine(rem);
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    if (!finished && !signal?.aborted) throw new Error(AI_INTERRUPTED);
    if (cut) throw new Error(AI_CUT_SHORT);
    return full;
  } catch (err) {
    if (timed.wasTimedOut()) {
      throw new Error('A IA demorou demais para responder. Tente novamente.');
    }
    throw err;
  } finally {
    timed.cleanup();
  }
}

interface AiChatRequest {
  messages: AiChatMessage[];
  config: AiConfig;
  signal?: AbortSignal;
  onToken: (delta: string) => void;
  onProgress?: (progress: number, text: string) => void;
}

/** Fails as `err` does, in words that tell the person what to do when it is the connection. */
function failPlainly(config: AiConfig, err: unknown): never {
  const problem = aiConnectionProblem(config, err instanceof Error ? err.message : '');
  throw problem ? new Error(problem) : err;
}

export async function streamAiChat(request: AiChatRequest): Promise<string> {
  const full = await askProvider(request).catch((err) => failPlainly(request.config, err));
  if (!answerText(full) && !request.signal?.aborted) throw new Error('A IA não respondeu nada. Tente de novo.');
  return full;
}

async function askProvider({ messages, config, signal, onToken, onProgress }: AiChatRequest): Promise<string> {
  const check = isAiProviderConfigured(config);
  if (!check.ready) {
    throw new Error(check.reason || 'Configure um provedor de IA primeiro.');
  }

  const problem = aiAddressProblem(config, { android: Capacitor.isNativePlatform() });
  if (problem) throw new Error(problem);

  if (config.provider === 'webgpu') {
    const mod = await import('./aiWebGpu');
    return mod.streamEmbeddedAiChat({ messages, config, signal, onToken, onProgress });
  }

  if (config.provider !== 'gemini' && await hasLocalAiProxy()) {
    return streamViaLocalProxy(config, messages, signal, onToken);
  }

  if (config.provider === 'gemini') {
    return streamDirectGemini(config, messages, signal, onToken).catch((err) => {
      throw geminiError(err);
    });
  }
  if (config.provider === 'ollama') {
    return streamDirectOllama(config, messages, signal, onToken);
  }
  if (config.provider === 'lmstudio') {
    return streamDirectOpenAiCompat(
      lmStudioUrl(config),
      '',
      config.lmstudioModel || 'local-model',
      config.temperature,
      messages,
      signal,
      onToken,
    );
  }
  return streamDirectOpenAiCompat(
    config.openaiBaseUrl,
    config.openaiApiKey,
    config.openaiModel,
    config.temperature,
    messages,
    signal,
    onToken,
  );
}

export function listProviderModels(config: AiConfig): Promise<string[]> {
  return askForModels(config).catch((err) => failPlainly(config, err));
}

async function askForModels(config: AiConfig): Promise<string[]> {
  if (config.provider === 'webgpu') {
    return [config.webgpuModel];
  }
  const problem = aiAddressProblem(config, { android: Capacitor.isNativePlatform() });
  if (problem) throw new Error(problem);

  if (config.provider !== 'gemini' && await hasLocalAiProxy()) {
    const payload = buildProxyPayload(config, []);
    const timed = createTimedAbort(undefined, AI_MODELS_TIMEOUT_MS, AI_MODELS_TIMEOUT_MS);
    try {
      const res = await fetch('/__pore_ai/models', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Pore-Client': '1',
        },
        body: JSON.stringify(payload),
        signal: timed.signal,
      });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; models?: string[]; error?: string } | null;
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Falha ao listar modelos (HTTP ${res.status}).`);
      }
      return data.models ?? [];
    } finally {
      timed.cleanup();
    }
  }

  if (config.provider === 'ollama') {
    const clean = config.ollamaBaseUrl.trim().replace(/\/+$/, '');
    const timed = createTimedAbort(undefined, AI_MODELS_TIMEOUT_MS, AI_MODELS_TIMEOUT_MS);
    try {
      const res = await fetch(`${clean}/api/tags`, { signal: timed.signal });
      if (!res.ok) throw new Error(`Ollama retornou HTTP ${res.status}.`);
      const data = (await res.json()) as { models?: Array<{ name?: string }> };
      return (data.models ?? []).map((m) => m.name || '').filter(Boolean);
    } finally {
      timed.cleanup();
    }
  }

  if (config.provider === 'lmstudio' || config.provider === 'openai') {
    const base = config.provider === 'lmstudio' ? lmStudioUrl(config) : config.openaiBaseUrl.trim().replace(/\/+$/, '');
    const headers: Record<string, string> = {};
    if (config.provider === 'openai' && config.openaiApiKey.trim()) {
      headers.Authorization = `Bearer ${config.openaiApiKey.trim()}`;
    }
    const timed = createTimedAbort(undefined, AI_MODELS_TIMEOUT_MS, AI_MODELS_TIMEOUT_MS);
    try {
      const res = await fetch(base.endsWith('/models') ? base : `${base}/models`, {
        headers,
        signal: timed.signal,
      });
      if (!res.ok) throw new Error(`Servidor retornou HTTP ${res.status}.`);
      const data = (await res.json()) as { data?: Array<{ id?: string }> };
      return (data.data ?? []).map((m) => m.id || '').filter(Boolean).slice(0, 80);
    } finally {
      timed.cleanup();
    }
  }

  // Direct Gemini test via SDK
  const { GoogleGenAI } = await import('@google/genai');
  const apiKey = config.geminiApiKey.trim();
  const ai = config.geminiEnterprise
    ? new GoogleGenAI({ vertexai: true, apiKey })
    : new GoogleGenAI({ apiKey });
  const pager = await ai.models.list({ config: { pageSize: 20 } }).catch((err) => {
    throw geminiError(err);
  });
  const out: string[] = [];
  for await (const m of pager) {
    const name = String(m?.name || '').replace(/^models\//, '');
    if (name && /gemini/i.test(name)) out.push(name);
    if (out.length >= 25) break;
  }
  return out;
}

/** Fails unless the AI answers. Its first word is enough: a model that reasons may take minutes over the rest. */
export async function testAiConnection(
  config: AiConfig,
  onProgress?: (progress: number, text: string) => void,
): Promise<void> {
  const ac = new AbortController();
  let timer = 0;
  const waitMore = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => ac.abort(), 45_000);
  };
  waitMore();
  let answered = false;
  try {
    await streamAiChat({
      config,
      messages: [{ role: 'user', content: 'Responda apenas com "OK".' }],
      signal: ac.signal,
      onToken: () => {
        answered = true;
        ac.abort();
      },
      onProgress: (progress, text) => {
        waitMore();
        onProgress?.(progress, text);
      },
    });
  } catch (err) {
    if (!ac.signal.aborted) throw err;
  } finally {
    window.clearTimeout(timer);
  }
  if (!answered) throw new Error('A IA não respondeu em 45 segundos. Se o modelo é local, ele pode estar carregando: tente de novo.');
}

/** `sourceText` is what the engine has room for: see readPageForAi. */
export function buildQuickActionMessages(
  action: AiQuickAction,
  noteTitle: string,
  sourceText: string,
  systemPrompt: string,
): AiChatMessage[] {
  return [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `${action.instruction}\n\nPágina: ${noteTitle || 'Sem título'}\n\n---\n${sourceText}`,
    },
  ];
}

export interface InlineAiPreset {
  id: string;
  label: string;
  instruction: string;
}

export const INLINE_SELECTION_ACTIONS: InlineAiPreset[] = [
  {
    id: 'improve',
    label: 'Melhorar escrita',
    instruction:
      'Reescreva o trecho selecionado com mais clareza, naturalidade e fluidez em português do Brasil, mantendo o mesmo significado e tom.',
  },
  {
    id: 'fix',
    label: 'Corrigir',
    instruction:
      'Corrija ortografia, pontuação e gramática do trecho selecionado fazendo apenas as alterações necessárias, preservando o estilo original.',
  },
  {
    id: 'simplify',
    label: 'Simplificar',
    instruction:
      'Torne o trecho selecionado mais simples, direto e fácil de entender, eliminando jargões desnecessários.',
  },
  {
    id: 'expand',
    label: 'Expandir',
    instruction:
      'Aprofunde e expanda o trecho selecionado acrescentando detalhes úteis, exemplos concretos ou explicações complementares coerentes com o restante da nota.',
  },
  {
    id: 'summarize',
    label: 'Resumir',
    instruction:
      'Condense o trecho selecionado em uma versão bem mais curta e direta, mantendo só o essencial.',
  },
  {
    id: 'bullets',
    label: 'Em tópicos',
    instruction:
      'Transforme o trecho selecionado em uma lista clara de tópicos Markdown (`- ...`).',
  },
  {
    id: 'translate',
    label: 'Traduzir PT↔EN',
    instruction:
      'Se o trecho estiver em português, traduza naturalmente para inglês; se estiver em inglês ou outro idioma, traduza naturalmente para português do Brasil.',
  },
];

export const INLINE_DRAFT_ACTIONS: InlineAiPreset[] = [
  {
    id: 'continue',
    label: 'Continuar escrevendo',
    instruction:
      'Continue o texto naturalmente a partir do ponto atual da nota, mantendo o mesmo tom, estrutura e nível técnico, sem repetir o que já foi escrito.',
  },
  {
    id: 'summarize-note',
    label: 'Resumir nota',
    instruction:
      'Escreva um resumo objetivo da nota em tópicos curtos em Markdown para inserir neste ponto.',
  },
  {
    id: 'checklist',
    label: 'Criar checklist',
    instruction:
      'Extraia ou proponha próximos passos práticos relacionados a esta nota como checklist Markdown (`- [ ] ...`).',
  },
  {
    id: 'table',
    label: 'Criar tabela',
    instruction:
      'Organize os conceitos principais da nota (ou do contexto ao redor) em uma tabela Markdown clara e concisa.',
  },
  {
    id: 'explain',
    label: 'Explicar com exemplo',
    instruction:
      'Adicione uma explicação didática com um exemplo prático curto sobre o tema tratado imediatamente acima.',
  },
];

export const INLINE_REFINE_CHIPS = [
  { label: 'Mais curto', instruction: 'Deixe a resposta anterior mais concisa e direta.' },
  { label: 'Mais detalhado', instruction: 'Expanda a resposta anterior com mais profundidade e um exemplo prático.' },
  { label: 'Em tópicos', instruction: 'Reorganize a resposta anterior como lista de tópicos Markdown.' },
  { label: 'Tom mais técnico', instruction: 'Reescreva a resposta anterior com linguagem técnica mais precisa.' },
] as const;

/**
 * Builds messages for inline text editing inside BlockEditor.
 * Explicitly instructs the model to output ONLY the final Markdown with zero conversational wrapper
 * so 1-click Replace / Insert Below drops cleanly into the document.
 */
export function buildInlineEditMessages(opts: {
  instruction: string;
  selectedText?: string;
  noteTitle: string;
  surroundingBefore?: string;
  surroundingAfter?: string;
  previousOutput?: string;
  systemPrompt?: string;
  /** How much of the page the engine takes: see aiRoom. */
  room: number;
}): AiChatMessage[] {
  const {
    instruction,
    selectedText,
    noteTitle,
    surroundingBefore,
    surroundingAfter,
    previousOutput,
    systemPrompt,
    room,
  } = opts;
  const draft = previousOutput?.trim() ?? '';
  const selected = selectedText?.trim() ?? '';
  // An adjustment is made on the draft: the passage goes along when there is room for both.
  const passage = selected.length + draft.length <= room ? selected : '';
  const left = Math.max(0, room - passage.length - draft.length);

  const baseSystem = [
    systemPrompt?.trim() ||
      'Você é um editor de texto embutido no pore. Escreva em português do Brasil com alta precisão.',
    'REGRA ESTRITA DE SAÍDA: Retorne EXCLUSIVAMENTE o texto/Markdown final pronto para ser inserido ou substituir o trecho na nota. NÃO inclua saudações, comentários, explicações antes/depois, nem cercas ```markdown envolvendo tudo.',
  ].join('\n\n');

  const parts: string[] = [];
  if (noteTitle.trim()) {
    parts.push(`Título da nota: ${noteTitle.trim()}`);
  }
  const before = left ? surroundingBefore?.trim().slice(-Math.min(2400, Math.ceil(left * 0.6))) : '';
  const after = surroundingAfter?.trim().slice(0, Math.min(1400, Math.floor(left * 0.4)));
  if (before) {
    parts.push(`Contexto anterior:\n${before}`);
  }
  if (passage) {
    parts.push(`Trecho selecionado para transformar:\n"""\n${passage}\n"""`);
  }
  if (after) {
    parts.push(`Contexto seguinte:\n${after}`);
  }
  if (draft) {
    parts.push(`Rascunho anterior da IA:\n"""\n${draft}\n"""`);
  }
  parts.push(`Instrução: ${instruction.trim()}`);

  return [
    { role: 'system', content: baseSystem },
    { role: 'user', content: parts.join('\n\n') },
  ];
}

export function buildFlashcardGeneratorMessages(opts: {
  sourceLabel: string;
  sourceText: string;
  count: number;
  extraGuidance?: string;
}): AiChatMessage[] {
  const { sourceLabel, sourceText, count, extraGuidance } = opts;
  const clamped = Math.max(3, Math.min(20, count));
  return [
    {
      role: 'system',
      content:
        'Você cria flashcards de alta qualidade para revisão espaçada (FSRS) em português do Brasil. Retorne EXCLUSIVAMENTE um array JSON válido no formato [{"front":"pergunta direta","back":"resposta clara e objetiva","tags":["tema"]}], sem texto fora do JSON.',
    },
    {
      role: 'user',
      content: [
        `Gere ${clamped} flashcards focados nos conceitos mais importantes do material abaixo (${sourceLabel}).`,
        'Cada frente deve fazer uma pergunta específica (ou cloze/definição) e cada verso deve ter resposta concisa e memorável.',
        extraGuidance?.trim() ? `Instrução extra: ${extraGuidance.trim()}` : '',
        '',
        '---',
        sourceText,
      ]
        .filter(Boolean)
        .join('\n'),
    },
  ];
}
