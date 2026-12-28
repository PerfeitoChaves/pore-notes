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
  /** Whether the key is of Google Cloud, and not of AI Studio. */
  geminiEnterprise: boolean;
  /** The key of the other of the two: see chooseGemini. */
  otherGeminiKey: string;
  // OpenAI-compatible (OpenAI, OpenRouter, Groq, DeepSeek, custom HTTPS)
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  /** The others of these, as they were left: see chooseCloud. */
  otherClouds: Array<{ url: string; key: string; model: string }>;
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
  /** How much memory of the graphics card it takes. */
  memory: string;
  note: string;
}

/** What a provider in the cloud asks for, and does with the text it is sent. */
export interface CloudTerms {
  /** Where its keys are made. */
  keyUrl: string;
  /** Whether it can be used without paying. */
  free: boolean;
  cost: string;
  privacy: string;
  /** Whether it may use the text for itself. */
  usesText?: boolean;
  pricesUrl: string;
  privacyUrl: string;
}

export interface OpenAiCompatPreset {
  label: string;
  baseUrl: string;
  defaultModel: string;
  /** What to call that model, where its id is no name. */
  modelLabel?: string;
  terms: CloudTerms;
}

export const AI_CONFIG_STORAGE_KEY = 'pore.ai.config.v1';
export const AI_CONFIG_CHANGED_EVENT = 'pore-ai-config-changed';
/** Said when a model ran out of room before the end of its answer. */
export const AI_CUT_SHORT = 'A resposta parou antes do fim: chegou ao limite do modelo.';

/** Said of an answer that stopped coming with nobody telling it was over. */
export const AI_INTERRUPTED = 'A resposta da IA foi interrompida. Tente de novo.';

export const GEMINI_MODEL_OPTIONS = [
  { id: 'gemini-helium', label: 'Gemini Helium', note: 'Rápido e equilibrado' },
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite', note: 'O mais rápido e econômico' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon (pago)', note: 'Para raciocínio e código' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon (pago)', note: 'Para raciocínio profundo' },
];

/**
 * When the terms below were read on the providers' own pages, which the screen links to: they change.
 * How many questions US$ 5 pay for is worked out for a page of 4,000 letters and 4,000 tokens back,
 * thinking included, or 1,500 from Claude, which thinks only when told to.
 */
export const CLOUD_TERMS_CHECKED = '25/12/2026';

const GEMINI_TERMS: CloudTerms = {
  keyUrl: 'https://aistudio.google.com/apikey',
  free: true,
  cost: 'Grátis, com limite de uso, no Helium e no Flash-Lite. Neon e Carbon são pagos.',
  privacy: 'No grátis, o Google usa para melhorar os produtos dele, e pessoas podem ler.',
  usesText: true,
  pricesUrl: 'https://aistudio.google.com/docs/pricing',
  privacyUrl: 'https://aistudio.google.com/docs/terms',
};

export const OPENAI_COMPAT_PRESETS: OpenAiCompatPreset[] = [
  {
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-6-luna',
    terms: {
      keyUrl: 'https://platform.openai.com/api-keys',
      free: false,
      cost: 'Pago por uso, com crédito mínimo de US$ 5. No gpt-6-luna, dá mais de mil perguntas.',
      privacy: 'Não é usado para treinar. Fica guardado por até 30 dias.',
      pricesUrl: 'https://developers.openai.com/api/docs/pricing',
      privacyUrl: 'https://developers.openai.com/api/docs/guides/your-data',
    },
  },
  {
    label: 'Claude',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: '~anthropic/claude-sonnet-latest',
    modelLabel: 'Claude Sonnet',
    terms: {
      keyUrl: 'https://openrouter.ai/settings/keys',
      free: false,
      cost: 'Pago por uso, pelo OpenRouter. US$ 5 de crédito saem por US$ 5,80 e dão umas 200 perguntas.',
      privacy: 'O OpenRouter não guarda, e a Anthropic não usa para treinar.',
      pricesUrl: 'https://openrouter.ai/~anthropic/claude-sonnet-latest',
      privacyUrl: 'https://openrouter.ai/docs/guides/privacy/logging',
    },
  },
  {
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-flash',
    terms: {
      keyUrl: 'https://platform.deepseek.com/api_keys',
      free: false,
      cost: 'Pago por uso. No deepseek-flash, US$ 5 dão perto de mil perguntas.',
      privacy: 'Fica guardado na China e pode ser usado para treinar.',
      usesText: true,
      pricesUrl: 'https://api-docs.deepseek.com/quick_start/pricing',
      privacyUrl: 'https://cdn.deepseek.com/policies/en-US/deepseek-privacy-policy.html',
    },
  },
  {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'openai/gpt-oss-120b',
    terms: {
      keyUrl: 'https://console.groq.com/keys',
      free: true,
      cost: 'Grátis, com limite baixo: uma página longa já passa do que ele aceita por minuto.',
      privacy: 'Não é usado para treinar. Só fica guardado para apurar erro ou abuso, por até 30 dias.',
      pricesUrl: 'https://console.groq.com/docs/rate-limits',
      privacyUrl: 'https://console.groq.com/docs/your-data',
    },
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
    label: 'Qwen 2.5 · 3B (ideal)',
    sizeLabel: '~1,9 GB',
    memory: '3,5 GB',
    note: 'Boa escrita em português e velocidade confortável em notebooks',
  },
  {
    id: 'Qwen2.5-7B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 · 7B (forte)',
    sizeLabel: '~4,3 GB',
    memory: '6 GB',
    note: 'Melhor em português, resumos e código',
  },
  {
    id: 'Llama-3.1-8B-Instruct-q4f16_1-MLC',
    label: 'Llama 3.1 · 8B (forte)',
    sizeLabel: '~4,8 GB',
    memory: '6,5 GB',
    note: 'Para reescrever, revisar e estudar a fundo',
  },
  {
    id: 'DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC',
    label: 'DeepSeek-R1 · 7B (lógica)',
    sizeLabel: '~4,3 GB',
    memory: '6 GB',
    note: 'Pensa passo a passo: lógica, matemática e programação',
  },
  {
    id: 'gemma-2-2b-it-q4f16_1-MLC',
    label: 'Gemma 2 · 2B (compacto)',
    sizeLabel: '~1,4 GB',
    memory: '2,5 GB',
    note: 'Explica bem e usa pouca memória',
  },
  {
    id: 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC',
    label: 'Qwen 2.5 · 1.5B (leve)',
    sizeLabel: '~1,0 GB',
    memory: '2 GB',
    note: 'Roda em placa de vídeo integrada',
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
    otherGeminiKey: '',
    openaiBaseUrl: 'https://api.openai.com/v1',
    openaiApiKey: '',
    openaiModel: 'gpt-6-luna',
    otherClouds: [],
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

  const openaiBaseUrl =
    typeof src.openaiBaseUrl === 'string' && src.openaiBaseUrl.trim()
      ? src.openaiBaseUrl.trim()
      : def.openaiBaseUrl;

  return {
    provider,
    geminiApiKey: typeof src.geminiApiKey === 'string' ? src.geminiApiKey : def.geminiApiKey,
    geminiModel:
      typeof src.geminiModel === 'string' && src.geminiModel.trim()
        ? src.geminiModel.trim()
        : def.geminiModel,
    geminiEnterprise: Boolean(src.geminiEnterprise),
    otherGeminiKey: typeof src.otherGeminiKey === 'string' ? src.otherGeminiKey : def.otherGeminiKey,
    openaiBaseUrl,
    openaiApiKey: typeof src.openaiApiKey === 'string' ? src.openaiApiKey : def.openaiApiKey,
    // The app cannot tell what models there are at an address it does not know.
    openaiModel:
      typeof src.openaiModel === 'string' && src.openaiModel.trim()
        ? src.openaiModel.trim()
        : cloudPreset(openaiBaseUrl)?.defaultModel ?? '',
    otherClouds: (Array.isArray(src.otherClouds) ? src.otherClouds : def.otherClouds).filter((other) =>
      [other?.url, other?.key, other?.model].every((text) => typeof text === 'string'),
    ),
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

const AI_MASK_STORAGE_KEY = 'pore.ai.mask.v1';
const SECRET_ENCODING_PREFIX = 'enc1:';
const FALLBACK_MASK_BYTES = new Uint8Array([
  0x50, 0x6f, 0x72, 0x65, 0x41, 0x49, 0x4d, 0x61,
  0x73, 0x6b, 0x32, 0x30, 0x32, 0x36, 0x76, 0x31,
  0x9a, 0x4c, 0x1e, 0x73, 0x2d, 0x8f, 0x55, 0xb1,
  0x6e, 0x37, 0xc4, 0x08, 0xdf, 0x22, 0xa9, 0x41,
]);

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getDeviceSecretMask(): Uint8Array {
  try {
    if (typeof localStorage !== 'undefined') {
      const existing = localStorage.getItem(AI_MASK_STORAGE_KEY);
      if (existing) {
        const decoded = base64ToBytes(existing);
        if (decoded.length === 32) return decoded;
      }
      const fresh = new Uint8Array(32);
      globalThis.crypto.getRandomValues(fresh);
      localStorage.setItem(AI_MASK_STORAGE_KEY, bytesToBase64(fresh));
      return fresh;
    }
  } catch {
    // Fall back to static mask when storage is unavailable
  }
  return FALLBACK_MASK_BYTES;
}

/**
 * Encodes an API key with a per-record nonce and per-device random mask so
 * raw plaintext credentials are not written directly into localStorage.
 */
function encodeStoredSecret(plain: string): string {
  if (!plain) return '';
  const data = new TextEncoder().encode(plain);
  const nonce = new Uint8Array(8);
  globalThis.crypto.getRandomValues(nonce);
  const mask = getDeviceSecretMask();
  const out = new Uint8Array(nonce.length + data.length);
  out.set(nonce, 0);
  for (let i = 0; i < data.length; i += 1) {
    const n = nonce[i & 7];
    out[nonce.length + i] = data[i] ^ mask[(i + n) & 31] ^ n;
  }
  return `${SECRET_ENCODING_PREFIX}${bytesToBase64(out)}`;
}

function decodeStoredSecret(raw: string): string {
  if (!raw) return '';
  if (!raw.startsWith(SECRET_ENCODING_PREFIX)) return raw;
  try {
    const bytes = base64ToBytes(raw.slice(SECRET_ENCODING_PREFIX.length));
    if (bytes.length < 8) return '';
    const nonce = bytes.subarray(0, 8);
    const body = bytes.subarray(8);
    const mask = getDeviceSecretMask();
    const out = new Uint8Array(body.length);
    for (let i = 0; i < body.length; i += 1) {
      const n = nonce[i & 7];
      out[i] = body[i] ^ mask[(i + n) & 31] ^ n;
    }
    return new TextDecoder().decode(out);
  } catch {
    return '';
  }
}

function encodeAiConfigForStorage(cfg: AiConfig): Record<string, unknown> {
  return {
    provider: cfg.provider,
    geminiApiKeyEnc: encodeStoredSecret(cfg.geminiApiKey),
    geminiModel: cfg.geminiModel,
    geminiEnterprise: cfg.geminiEnterprise,
    otherGeminiKeyEnc: encodeStoredSecret(cfg.otherGeminiKey),
    openaiBaseUrl: cfg.openaiBaseUrl,
    openaiApiKeyEnc: encodeStoredSecret(cfg.openaiApiKey),
    openaiModel: cfg.openaiModel,
    otherClouds: cfg.otherClouds.map((other) => ({
      url: other.url,
      model: other.model,
      keyEnc: encodeStoredSecret(other.key),
    })),
    ollamaBaseUrl: cfg.ollamaBaseUrl,
    ollamaModel: cfg.ollamaModel,
    lmstudioBaseUrl: cfg.lmstudioBaseUrl,
    lmstudioModel: cfg.lmstudioModel,
    webgpuModel: cfg.webgpuModel,
    webgpuPreferChromeBuiltin: cfg.webgpuPreferChromeBuiltin,
    temperature: cfg.temperature,
    systemPrompt: cfg.systemPrompt,
    allowLockedNotesOnCloud: cfg.allowLockedNotesOnCloud,
  };
}

function decodeAiConfigFromStorage(raw: unknown): AiConfig {
  if (!raw || typeof raw !== 'object') return createDefaultAiConfig();
  const src = raw as Record<string, unknown>;
  const readSecret = (encField: string, legacyField: string): string => {
    const enc = src[encField];
    if (typeof enc === 'string') return decodeStoredSecret(enc);
    const legacy = src[legacyField];
    return typeof legacy === 'string' ? legacy : '';
  };
  const decodedClouds = Array.isArray(src.otherClouds)
    ? src.otherClouds
        .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
        .map((entry) => ({
          url: typeof entry.url === 'string' ? entry.url : '',
          model: typeof entry.model === 'string' ? entry.model : '',
          key:
            typeof entry.keyEnc === 'string'
              ? decodeStoredSecret(entry.keyEnc)
              : typeof entry.key === 'string'
                ? entry.key
                : '',
        }))
    : [];
  return normalizeAiConfig({
    ...src,
    geminiApiKey: readSecret('geminiApiKeyEnc', 'geminiApiKey'),
    otherGeminiKey: readSecret('otherGeminiKeyEnc', 'otherGeminiKey'),
    openaiApiKey: readSecret('openaiApiKeyEnc', 'openaiApiKey'),
    otherClouds: decodedClouds,
  });
}

export function loadAiConfig(): AiConfig {
  try {
    if (typeof localStorage === 'undefined') return createDefaultAiConfig();
    const raw = localStorage.getItem(AI_CONFIG_STORAGE_KEY);
    if (!raw) return createDefaultAiConfig();
    return decodeAiConfigFromStorage(JSON.parse(raw));
  } catch {
    return createDefaultAiConfig();
  }
}

export function saveAiConfig(next: AiConfig): AiConfig {
  const normalized = normalizeAiConfig(next);
  try {
    if (typeof localStorage !== 'undefined') {
      const encodedPayload = encodeAiConfigForStorage(normalized);
      localStorage.setItem(AI_CONFIG_STORAGE_KEY, JSON.stringify(encodedPayload));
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

/** Which of the providers the app knows is at the address, or null for an address of the user's own. */
export function cloudPreset(url: string): OpenAiCompatPreset | null {
  const plain = url.trim().replace(/\/+$/, '');
  return OPENAI_COMPAT_PRESETS.find((preset) => preset.baseUrl === plain) ?? null;
}

/** An address of the user's own that is still to be typed: an empty one would be OpenAI's. */
export const NO_ADDRESS = 'https://';

/** Goes to Gemini, with a key of AI Studio or of Google Cloud. Each keeps its own. */
export function chooseGemini(config: AiConfig, enterprise: boolean): AiConfig {
  if (config.geminiEnterprise === enterprise) return config.provider === 'gemini' ? config : { ...config, provider: 'gemini' };
  return {
    ...config,
    provider: 'gemini',
    geminiEnterprise: enterprise,
    geminiApiKey: config.otherGeminiKey,
    otherGeminiKey: config.geminiApiKey,
  };
}

/** Goes to another provider in the cloud, or (null) to an address of the user's own. Each is as it was left, and none gets the key of another. */
export function chooseCloud(config: AiConfig, preset: OpenAiCompatPreset | null): AiConfig {
  const chosen = { ...config, provider: 'openai' as const };
  const current = cloudPreset(config.openaiBaseUrl);
  if (current === preset) return chosen;
  const back = config.otherClouds.find((other) => cloudPreset(other.url) === preset);
  return normalizeAiConfig({
    ...chosen,
    openaiBaseUrl: back?.url ?? preset?.baseUrl ?? NO_ADDRESS,
    openaiApiKey: back?.key ?? '',
    openaiModel: back?.model,
    otherClouds: [
      ...config.otherClouds.filter((other) => ![current, preset].includes(cloudPreset(other.url))),
      { url: config.openaiBaseUrl, key: config.openaiApiKey, model: config.openaiModel },
    ],
  });
}

/** An address of the user's own, as far as it is typed. The address of a provider the app knows is that provider. */
export function typeCloudUrl(config: AiConfig, url: string): AiConfig {
  const known = cloudPreset(url);
  return known ? chooseCloud(config, known) : { ...config, openaiBaseUrl: url.trim() || NO_ADDRESS };
}

/** The terms of the chosen provider, or null when it is not in the cloud, or the app does not know them. */
export function cloudTerms(config: AiConfig): CloudTerms | null {
  // With a key of Google Cloud the terms are others.
  if (config.provider === 'gemini') return config.geminiEnterprise ? null : GEMINI_TERMS;
  return (config.provider === 'openai' && cloudPreset(config.openaiBaseUrl)?.terms) || null;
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

export function getAiProviderLabel(config: AiConfig): string {
  switch (config.provider) {
    case 'gemini':
      return 'Google Gemini';
    case 'openai':
      return cloudPreset(config.openaiBaseUrl)?.label ?? parseUrl(config.openaiBaseUrl)?.host ?? 'API própria';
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
    case 'openai': {
      const preset = cloudPreset(config.openaiBaseUrl);
      return (config.openaiModel === preset?.defaultModel && preset.modelLabel) || config.openaiModel;
    }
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

export const AI_MISSING = {
  address: 'Informe o endereço',
  key: 'Informe a chave da API',
  model: 'Informe o modelo',
};

/** What the chosen provider still has to be told, or null when it can be asked. */
export function missingAiSetting(config: AiConfig): keyof typeof AI_MISSING | null {
  switch (config.provider) {
    case 'gemini':
      return config.geminiApiKey.trim() ? null : 'key';
    case 'openai':
      if (config.openaiBaseUrl === NO_ADDRESS) return 'address';
      if (!config.openaiApiKey.trim()) return 'key';
      return config.openaiModel.trim() ? null : 'model';
    case 'ollama':
      if (!config.ollamaBaseUrl.trim()) return 'address';
      return config.ollamaModel.trim() ? null : 'model';
    case 'lmstudio':
      return config.lmstudioBaseUrl.trim() ? null : 'address';
    case 'webgpu':
      return null;
  }
}

export function isAiProviderConfigured(config: AiConfig): { ready: boolean; reason?: string } {
  const missing = missingAiSetting(config);
  return missing ? { ready: false, reason: `${AI_MISSING[missing]} em Configurações → IA.` } : { ready: true };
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
