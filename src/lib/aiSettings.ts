export type AiProviderId = 'gemini' | 'openai' | 'ollama' | 'lmstudio' | 'webgpu';

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface AiConfig {
  provider: AiProviderId;
  // Google Gemini (@google/genai)
  geminiApiKey: string;
  geminiModel: string;
  geminiEnterprise: boolean;
  // OpenAI-compatible (OpenAI, OpenRouter, Groq, DeepSeek, custom HTTPS)
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  // Local Ollama
  ollamaBaseUrl: string;
  ollamaModel: string;
  // Local LM Studio (OpenAI-compatible loopback/LAN)
  lmstudioBaseUrl: string;
  lmstudioModel: string;
  // Embedded browser WebGPU (@mlc-ai/web-llm) or Chrome Built-in AI
  webgpuModel: string;
  webgpuPreferChromeBuiltin: boolean;
  // Shared generation & privacy preferences
  temperature: number;
  systemPrompt: string;
  allowLockedNotesOnCloud: boolean;
}

export interface WebGpuModelSpec {
  id: string;
  label: string;
  sizeLabel: string;
  vramHint: string;
  note: string;
}

export interface OpenAiCompatPreset {
  id: string;
  label: string;
  baseUrl: string;
  defaultModel: string;
}

export const AI_CONFIG_STORAGE_KEY = 'pore.ai.config.v1';
export const AI_CONFIG_CHANGED_EVENT = 'pore-ai-config-changed';
/** Said when a model ran out of room before the end of its answer. */
export const AI_CUT_SHORT = 'A resposta parou antes do fim: chegou ao limite do modelo.';

/** Said of an answer that stopped coming with nobody telling it was over. */
export const AI_INTERRUPTED = 'A resposta da IA foi interrompida. Tente de novo.';

export const GEMINI_MODEL_OPTIONS = [
  { id: 'gemini-helium', label: 'Gemini Helium (padrão, rápido e equilibrado)' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (ultrarrápido e econômico)' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (raciocínio complexo e código)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (raciocínio profundo e segurança)' },
] as const;

export const OPENAI_COMPAT_PRESETS: OpenAiCompatPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
  },
  {
    id: 'claude-openrouter',
    label: 'Claude (OpenRouter)',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: '~anthropic/claude-sonnet-latest',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
  },
  {
    id: 'groq',
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
  },
];

export const OLLAMA_SUGGESTED_MODELS = [
  'qwen2.5:7b',
  'llama3.1:8b',
  'deepseek-r1:8b',
  'gemma3:4b',
  'qwen2.5-coder:7b',
] as const;

export const WEBGPU_MODEL_CATALOG: WebGpuModelSpec[] = [
  {
    id: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 · 3B (Recomendado)',
    sizeLabel: '~1,9 GB',
    vramHint: '≥ 3,5 GB VRAM',
    note: 'Equilibrado — boa escrita em PT-BR e velocidade confortável em notebooks',
  },
  {
    id: 'Qwen2.5-7B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 · 7B (Forte)',
    sizeLabel: '~4,3 GB',
    vramHint: '≥ 6 GB VRAM',
    note: 'Alta qualidade em português, síntese de notas e código (GPU dedicada / Apple Silicon)',
  },
  {
    id: 'Llama-3.1-8B-Instruct-q4f16_1-MLC',
    label: 'Llama 3.1 · 8B (Forte)',
    sizeLabel: '~4,8 GB',
    vramHint: '≥ 6,5 GB VRAM',
    note: 'Modelo robusto da Meta para reescrita, revisão técnica e estudo profundo',
  },
  {
    id: 'DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC',
    label: 'DeepSeek-R1 · 7B (Raciocínio)',
    sizeLabel: '~4,3 GB',
    vramHint: '≥ 6 GB VRAM',
    note: 'Focado em raciocínio passo a passo, lógica, matemática e programação',
  },
  {
    id: 'gemma-2-2b-it-q4f16_1-MLC',
    label: 'Gemma 2 · 2B (Compacto)',
    sizeLabel: '~1,4 GB',
    vramHint: '≥ 2,5 GB VRAM',
    note: 'Boa clareza didática com menor uso de memória',
  },
  {
    id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 · 1.5B (Leve)',
    sizeLabel: '~1,0 GB',
    vramHint: '≥ 2 GB VRAM',
    note: 'Opção leve para GPUs integradas básicas',
  },
];

export const DEFAULT_AI_SYSTEM_PROMPT =
  'Você é o assistente de escrita e estudos integrado ao pore. Responda em português do Brasil de forma clara, direta e bem formatada em Markdown, preservando precisão técnica.';

export function createDefaultAiConfig(): AiConfig {
  return {
    provider: 'gemini',
    geminiApiKey: '',
    geminiModel: 'gemini-helium',
    geminiEnterprise: false,
    openaiBaseUrl: 'https://api.openai.com/v1',
    openaiApiKey: '',
    openaiModel: 'gpt-6-luna',
    ollamaBaseUrl: 'http://127.0.0.1:11434',
    ollamaModel: 'qwen2.5:7b',
    lmstudioBaseUrl: 'http://127.0.0.1:1234/v1',
    lmstudioModel: '',
    webgpuModel: 'Qwen2.5-3B-Instruct-q4f16_1-MLC',
    webgpuPreferChromeBuiltin: false,
    temperature: 0.4,
    systemPrompt: DEFAULT_AI_SYSTEM_PROMPT,
    allowLockedNotesOnCloud: false,
  };
}

export function normalizeAiConfig(raw: unknown): AiConfig {
  const def = createDefaultAiConfig();
  if (!raw || typeof raw !== 'object') return def;
  const src = raw as Partial<AiConfig>;
  const provider: AiProviderId =
    src.provider === 'gemini' ||
    src.provider === 'openai' ||
    src.provider === 'ollama' ||
    src.provider === 'lmstudio' ||
    src.provider === 'webgpu'
      ? src.provider
      : def.provider;
  const temp =
    typeof src.temperature === 'number' && Number.isFinite(src.temperature)
      ? Math.max(0, Math.min(1.5, Math.round(src.temperature * 10) / 10))
      : def.temperature;

  return {
    provider,
    geminiApiKey: typeof src.geminiApiKey === 'string' ? src.geminiApiKey : def.geminiApiKey,
    geminiModel:
      typeof src.geminiModel === 'string' && src.geminiModel.trim()
        ? src.geminiModel.trim()
        : def.geminiModel,
    geminiEnterprise: Boolean(src.geminiEnterprise),
    openaiBaseUrl:
      typeof src.openaiBaseUrl === 'string' && src.openaiBaseUrl.trim()
        ? src.openaiBaseUrl.trim()
        : def.openaiBaseUrl,
    openaiApiKey: typeof src.openaiApiKey === 'string' ? src.openaiApiKey : def.openaiApiKey,
    openaiModel:
      typeof src.openaiModel === 'string' && src.openaiModel.trim()
        ? src.openaiModel.trim()
        : def.openaiModel,
    ollamaBaseUrl:
      typeof src.ollamaBaseUrl === 'string' && src.ollamaBaseUrl.trim()
        ? src.ollamaBaseUrl.trim()
        : def.ollamaBaseUrl,
    ollamaModel:
      typeof src.ollamaModel === 'string' && src.ollamaModel.trim()
        ? src.ollamaModel.trim()
        : def.ollamaModel,
    lmstudioBaseUrl:
      typeof src.lmstudioBaseUrl === 'string' && src.lmstudioBaseUrl.trim()
        ? src.lmstudioBaseUrl.trim()
        : def.lmstudioBaseUrl,
    lmstudioModel: typeof src.lmstudioModel === 'string' ? src.lmstudioModel.trim() : def.lmstudioModel,
    webgpuModel:
      typeof src.webgpuModel === 'string' && src.webgpuModel.trim()
        ? src.webgpuModel.trim()
        : def.webgpuModel,
    webgpuPreferChromeBuiltin: Boolean(src.webgpuPreferChromeBuiltin),
    temperature: temp,
    systemPrompt:
      typeof src.systemPrompt === 'string' && src.systemPrompt.trim()
        ? src.systemPrompt
        : def.systemPrompt,
    allowLockedNotesOnCloud: Boolean(src.allowLockedNotesOnCloud),
  };
}

export function loadAiConfig(): AiConfig {
  try {
    if (typeof localStorage === 'undefined') return createDefaultAiConfig();
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return createDefaultAiConfig();
    return normalizeAiConfig(JSON.parse(raw));
  } catch {
    return createDefaultAiConfig();
  }
}

export function saveAiConfig(next: AiConfig): AiConfig {
  const normalized = normalizeAiConfig(next);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<AiConfig>(AI_CONFIG_CHANGED_EVENT, { detail: normalized }));
    }
  } catch {
    // Ignore storage quota errors
  }
  return normalized;
}

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw.trim());
  } catch {
    return null;
  }
}

/** Where the notes go, or null when the provider has no address to set. */
function getAiBaseUrl(config: AiConfig): string | null {
  switch (config.provider) {
    case 'openai':
      return config.openaiBaseUrl;
    case 'ollama':
      return config.ollamaBaseUrl;
    case 'lmstudio':
      return config.lmstudioBaseUrl;
    default:
      return null;
  }
}

/** Where LM Studio answers: the address its own screen shows comes without the `/v1`. */
export function lmStudioUrl(config: AiConfig): string {
  const base = config.lmstudioBaseUrl.trim().replace(/\/+$/, '');
  return parseUrl(base)?.pathname === '/' ? `${base}/v1` : base;
}

/** Whether the notes stay on this device. An Ollama on another machine is not local. */
export function isLocalAi(config: AiConfig): boolean {
  if (config.provider === 'webgpu') return true;
  if (config.provider !== 'ollama' && config.provider !== 'lmstudio') return false;
  const host = parseUrl(getAiBaseUrl(config) ?? '')?.hostname ?? '';
  return ['localhost', '127.0.0.1', '[::1]'].includes(host);
}

/**
 * How much an engine takes at once, in characters: of a page, with room left for an answer as long
 * as it, and of the talk so far. The offline models hold 4096 tokens, answer included, which is
 * 10,000 to 14,000 characters of Portuguese. Ollama and LM Studio start with as much, and drop
 * what goes over it without a word.
 */
export function aiRoom(config: AiConfig): { page: number; talk: number } {
  return config.provider === 'gemini' || config.provider === 'openai'
    ? { page: 40_000, talk: Infinity }
    : { page: 4_500, talk: 2_500 };
}

/** What keeps the provider's address from being used, in words for the person. */
export function aiAddressProblem(config: AiConfig, { android }: { android: boolean }): string | null {
  const raw = getAiBaseUrl(config);
  if (raw === null) return null;
  const protocol = parseUrl(raw)?.protocol;
  if (protocol === 'https:') return null;
  if (protocol !== 'http:') return 'Endereço do servidor de IA inválido. Confira em Configurações → IA.';
  if (config.provider === 'openai') return 'Use um endereço https://: em http:// a sua chave viajaria aberta pela rede.';
  if (android) {
    return 'O Android não deixa o app usar endereços http://. Use um endereço https:// para o seu servidor ou um provedor na nuvem.';
  }
  return null;
}

/**
 * What to do about a connection that failed, or null when `said` is something else. These words are
 * the browser's and those of Node, in the PC's server: they tell the person nothing.
 */
export function aiConnectionProblem(config: AiConfig, said: string): string | null {
  if (said === 'terminated' || said === 'network error') return AI_INTERRUPTED;
  if (!['fetch failed', 'Failed to fetch', 'The operation was aborted due to timeout'].includes(said)) return null;
  switch (config.provider) {
    case 'ollama':
      return `O Ollama não respondeu em ${config.ollamaBaseUrl}. Abra o Ollama e tente de novo.`;
    case 'lmstudio':
      return `O LM Studio não respondeu em ${config.lmstudioBaseUrl}. Abra o LM Studio, ligue o servidor local e tente de novo.`;
    default: {
      const host = parseUrl(getAiBaseUrl(config) ?? '')?.host ?? 'o Google';
      return `Não foi possível falar com ${host}. Confira a sua internet e tente de novo.`;
    }
  }
}

export function getAiProviderLabel(provider: AiProviderId): string {
  switch (provider) {
    case 'gemini':
      return 'Google Gemini';
    case 'openai':
      return 'OpenAI / Compatível';
    case 'ollama':
      return 'Ollama (Local)';
    case 'lmstudio':
      return 'LM Studio (Local)';
    case 'webgpu':
      return 'WebGPU Embutido (Offline)';
  }
}

export function getActiveAiModelName(config: AiConfig): string {
  switch (config.provider) {
    case 'gemini':
      return config.geminiModel;
    case 'openai':
      return config.openaiModel;
    case 'ollama':
      return config.ollamaModel;
    case 'lmstudio':
      return config.lmstudioModel || 'modelo-carregado';
    case 'webgpu': {
      if (config.webgpuPreferChromeBuiltin) return 'Chrome Built-in AI';
      const found = WEBGPU_MODEL_CATALOG.find((m) => m.id === config.webgpuModel);
      return found ? found.label : config.webgpuModel;
    }
  }
}

export function isAiProviderConfigured(config: AiConfig): { ready: boolean; reason?: string } {
  switch (config.provider) {
    case 'gemini':
      if (!config.geminiApiKey.trim()) {
        return { ready: false, reason: 'Informe sua chave da API Gemini em Configurações → IA.' };
      }
      return { ready: true };
    case 'openai':
      if (!config.openaiApiKey.trim()) {
        return { ready: false, reason: 'Informe a chave da API em Configurações → IA.' };
      }
      return { ready: true };
    case 'ollama':
      if (!config.ollamaBaseUrl.trim() || !config.ollamaModel.trim()) {
        return { ready: false, reason: 'Configure o endereço e o modelo do Ollama em Configurações → IA.' };
      }
      return { ready: true };
    case 'lmstudio':
      if (!config.lmstudioBaseUrl.trim()) {
        return { ready: false, reason: 'Configure o endereço do LM Studio em Configurações → IA.' };
      }
      return { ready: true };
    case 'webgpu':
      return { ready: true };
  }
}

/**
 * Privacy guard: PIN-protected notes stay strictly local unless the user
 * explicitly enabled cloud processing for protected notes.
 */
export function canSendNoteToAi(
  note: { lock?: unknown } | null | undefined,
  config: AiConfig,
): { allowed: boolean; reason?: string } {
  if (!note?.lock) return { allowed: true };
  if (isLocalAi(config) || config.allowLockedNotesOnCloud) {
    return { allowed: true };
  }
  return {
    allowed: false,
    reason:
      'Esta página tem proteção por PIN. Use um motor neste aparelho (WebGPU, Ollama ou LM Studio) ou libere notas protegidas em Configurações → IA.',
  };
}
