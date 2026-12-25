import '../styles/ai-studio.css';
import { useCallback, useEffect, useId, useState, type ChangeEvent } from 'react';
import { listProviderModels, testAiConnection } from '../lib/aiClient';
import {
  AI_CONFIG_CHANGED_EVENT,
  CLOUD_TERMS_CHECKED,
  DEFAULT_AI_SYSTEM_PROMPT,
  GEMINI_MODEL_OPTIONS,
  NO_ADDRESS,
  OLLAMA_SUGGESTED_MODELS,
  OPENAI_COMPAT_PRESETS,
  WEBGPU_MODEL_CATALOG,
  chooseCloud,
  cloudPreset,
  cloudTerms,
  isAiProviderConfigured,
  isLocalAi,
  loadAiConfig,
  saveAiConfig,
  typeCloudUrl,
  type AiConfig,
  type AiProviderId,
  type CloudTerms,
  type OpenAiCompatPreset,
} from '../lib/aiSettings';
import type { WebGpuEngineStatus, WebGpuProbeResult } from '../lib/aiWebGpu';
import {
  CheckIcon,
  DownloadIcon,
  ExternalLinkIcon,
  LockIcon,
  RefreshCwIcon,
  SparklesIcon,
  TrashIcon,
} from './Icons';

interface AiSettingsTabProps {
  onNotify: (msg: string) => void;
  onOpenAiStudio?: () => void;
}

interface EngineCard {
  title: string;
  desc: string;
  isChosen: (config: AiConfig) => boolean;
  choose: (config: AiConfig) => AiConfig;
}

const engine = (provider: AiProviderId, title: string, desc: string): EngineCard => ({
  title,
  desc,
  isChosen: (config) => config.provider === provider,
  choose: (config) => ({ ...config, provider }),
});

/** One of those that speak as OpenAI does: a provider the app knows, or (null) an address of the user's own. */
const cloud = (preset: OpenAiCompatPreset | null, title: string, desc: string): EngineCard => ({
  title,
  desc,
  isChosen: (config) => config.provider === 'openai' && cloudPreset(config.openaiBaseUrl) === preset,
  choose: (config) => chooseCloud(config, preset),
});

const ENGINE_GROUPS = [
  {
    title: 'Na nuvem, com uma chave',
    engines: [
      engine('gemini', 'Gemini', 'Grátis'),
      ...OPENAI_COMPAT_PRESETS.map((preset) => cloud(preset, preset.label, preset.terms.free ? 'Grátis' : 'Pago')),
      cloud(null, 'Outro', 'Sua URL'),
    ],
  },
  {
    title: 'Sem nuvem e sem chave',
    engines: [
      engine('ollama', 'Ollama', 'No seu PC'),
      engine('lmstudio', 'LM Studio', 'No seu PC'),
      engine('webgpu', 'WebGPU', 'Embutido'),
    ],
  },
];

const OTHER_MODEL = 'outro';

/** What is typed is saved as it goes, and an empty field stays empty until it is left: only then is the default back in it. */
function SettingInput({ value, onValue, type, rows, placeholder }: {
  value: string;
  onValue: (value: string) => void;
  type?: 'text' | 'url';
  rows?: number;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const field = {
    value: draft ?? value,
    placeholder,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(e.target.value);
      onValue(e.target.value);
    },
    onBlur: () => setDraft(null),
  };
  return rows ? <textarea rows={rows} {...field} /> : <input type={type} {...field} />;
}

/** The key of a provider in the cloud and, while there is none, the way to where it is made. */
function KeyField({ value, onValue, placeholder, keyUrl }: {
  value: string;
  onValue: (value: string) => void;
  placeholder: string;
  keyUrl?: string;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  return (
    <div className="ai-field">
      <label htmlFor={id}>Chave da API (salva somente neste dispositivo)</label>
      <div className="ai-input-row">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          autoComplete="off"
          placeholder={placeholder}
          value={value}
          onChange={(e) => onValue(e.target.value)}
        />
        {keyUrl && !value.trim() ? (
          <a className="primary-mono-btn" href={keyUrl} target="_blank" rel="noopener noreferrer">
            <span>Pegar chave</span>
            <ExternalLinkIcon size={14} />
          </a>
        ) : (
          <button type="button" className="spec-chip" onClick={() => setShown((prev) => !prev)}>
            {shown ? 'Ocultar' : 'Mostrar'}
          </button>
        )}
      </div>
    </div>
  );
}

function TermsNote({ terms }: { terms: CloudTerms }) {
  const link = (url: string, text: string) => (
    <a href={url} target="_blank" rel="noopener noreferrer">{text}</a>
  );
  return (
    <div className="ai-terms">
      <dl>
        <dt>Custo</dt>
        <dd>{terms.cost}</dd>
        <dt>Seu texto</dt>
        <dd>
          {terms.privacy}
          {terms.usesText && <strong> Não mande nada pessoal.</strong>}
        </dd>
      </dl>
      <p>
        Conferido em {CLOUD_TERMS_CHECKED}: {link(terms.pricesUrl, 'custo')} e {link(terms.privacyUrl, 'privacidade')}.
      </p>
    </div>
  );
}

interface EnginePanelProps extends AiSettingsTabProps {
  config: AiConfig;
  update: (patch: Partial<AiConfig>) => void;
}

/** The settings of the chosen engine. Each engine has a panel of its own: what one still has to answer is not said of the next. */
function EnginePanel({ config, update, onNotify, onOpenAiStudio }: EnginePanelProps) {
  const [testing, setTesting] = useState(false);
  const [listing, setListing] = useState(false);
  const [detectedModels, setDetectedModels] = useState<string[]>([]);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(
    null,
  );

  // WebGPU embedded engine state (loaded lazily only when user opens WebGPU panel)
  const [probe, setProbe] = useState<WebGpuProbeResult | null>(null);
  const [webgpuStatus, setWebgpuStatus] = useState<WebGpuEngineStatus | null>(null);
  const [cachedModels, setCachedModels] = useState<Record<string, boolean>>({});
  const [cacheBusyId, setCacheBusyId] = useState<string | null>(null);

  const terms = cloudTerms(config);
  const preset = cloudPreset(config.openaiBaseUrl);

  const [typesModel, setTypesModel] = useState(false);
  const otherModel = typesModel || !GEMINI_MODEL_OPTIONS.some((option) => option.id === config.geminiModel);

  const refreshWebGpuCache = useCallback(async () => {
    try {
      const mod = await import('../lib/aiWebGpu');
      const entries = await Promise.all(
        WEBGPU_MODEL_CATALOG.map(async (m) => [m.id, await mod.isWebGpuModelCached(m.id)] as const),
      );
      setCachedModels(Object.fromEntries(entries));
    } catch {
      // Ignore cache probe failure
    }
  }, []);

  useEffect(() => {
    if (config.provider !== 'webgpu') return;
    let active = true;
    let unsub: (() => void) | null = null;
    void import('../lib/aiWebGpu').then(async (mod) => {
      if (!active) return;
      unsub = mod.subscribeWebGpuStatus((st) => {
        if (active) setWebgpuStatus(st);
      });
      const res = await mod.probeEmbeddedAiSupport();
      if (active) setProbe(res);
      await refreshWebGpuCache();
    });
    return () => {
      active = false;
      unsub?.();
    };
  }, [config.provider, refreshWebGpuCache]);

  const handleDetectModels = async () => {
    setListing(true);
    setStatusMsg(null);
    try {
      const list = await listProviderModels(config);
      setDetectedModels(list);
      if (list.length === 0) {
        setStatusMsg({ kind: 'info', text: 'Conexão OK, mas nenhum modelo foi retornado.' });
      } else {
        setStatusMsg({
          kind: 'ok',
          text: `${list.length} ${list.length === 1 ? 'modelo encontrado' : 'modelos encontrados'}.`,
        });
        if (config.provider === 'ollama' && !list.includes(config.ollamaModel)) {
          update({ ollamaModel: list[0] });
        } else if (config.provider === 'lmstudio' && !config.lmstudioModel) {
          update({ lmstudioModel: list[0] });
        }
      }
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível consultar os modelos.',
      });
    } finally {
      setListing(false);
    }
  };

  const handleTest = async () => {
    setTesting(true);
    setStatusMsg({ kind: 'info', text: 'Testando conexão com a IA…' });
    try {
      await testAiConnection(config, (pct, text) => {
        setStatusMsg({ kind: 'info', text: `${Math.round(pct * 100)}% · ${text}` });
      });
      setStatusMsg({ kind: 'ok', text: 'Conexão confirmada! A IA respondeu.' });
      if (config.provider === 'webgpu') {
        await refreshWebGpuCache();
      }
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Falha ao testar conexão com a IA.',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleLoadWebGpu = async () => {
    setStatusMsg(null);
    try {
      const mod = await import('../lib/aiWebGpu');
      await mod.loadWebGpuModel(config.webgpuModel);
      await refreshWebGpuCache();
      onNotify('Modelo offline carregado e pronto para uso');
    } catch (err) {
      setStatusMsg({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Não foi possível carregar o modelo WebGPU.',
      });
    }
  };

  const handleUnloadWebGpu = async () => {
    const mod = await import('../lib/aiWebGpu');
    await mod.unloadWebGpuModel();
    onNotify('Modelo WebGPU descarregado da memória');
  };

  const handleDeleteWebGpuCache = async (modelId: string) => {
    setCacheBusyId(modelId);
    try {
      const mod = await import('../lib/aiWebGpu');
      await mod.clearWebGpuModelCache(modelId);
      await refreshWebGpuCache();
      onNotify('Cache do modelo removido');
    } catch {
      onNotify('Não foi possível limpar o cache');
    } finally {
      setCacheBusyId(null);
    }
  };

  return (
    <div className="page-settings-card ai-card">
      {config.provider === 'gemini' && (
        <div className="ai-field-stack">
          {terms && <TermsNote terms={terms} />}
          <KeyField
            value={config.geminiApiKey}
            onValue={(value) => update({ geminiApiKey: value })}
            placeholder="AIza..."
            keyUrl={terms?.keyUrl}
          />

          <label className="ai-field">
            <span>Modelo Gemini</span>
            <select
              value={otherModel ? OTHER_MODEL : config.geminiModel}
              onChange={(e) => {
                const other = e.target.value === OTHER_MODEL;
                setTypesModel(other);
                if (!other) update({ geminiModel: e.target.value });
              }}
            >
              {GEMINI_MODEL_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
              <option value={OTHER_MODEL}>Outro modelo…</option>
            </select>
          </label>

          {otherModel && (
            <label className="ai-field">
              <span>ID do modelo</span>
              <SettingInput
                type="text"
                value={config.geminiModel}
                placeholder="gemini-helium"
                onValue={(value) => update({ geminiModel: value })}
              />
            </label>
          )}

          <label className="ai-check">
            <input
              type="checkbox"
              checked={config.geminiEnterprise}
              onChange={(e) => update({ geminiEnterprise: e.target.checked })}
            />
            <span>Usar chave no modo Gemini Platform Express (Vertex/Enterprise)</span>
          </label>

          <div className="ai-actions-row">
            <button
              type="button"
              className="primary-mono-btn"
              disabled={testing || !config.geminiApiKey.trim()}
              onClick={() => void handleTest()}
            >
              <CheckIcon size={14} />
              <span>{testing ? 'Testando…' : 'Testar conexão'}</span>
            </button>
            <button
              type="button"
              className="spec-chip"
              disabled={listing || !config.geminiApiKey.trim()}
              onClick={() => void handleDetectModels()}
            >
              <RefreshCwIcon size={12} />
              <span>{listing ? 'Listando…' : 'Listar modelos'}</span>
            </button>
          </div>
        </div>
      )}

      {config.provider === 'openai' && (
        <div className="ai-field-stack">
          {terms && <TermsNote terms={terms} />}
          {!preset && (
            <label className="ai-field">
              <span>URL base (HTTPS), no formato da API da OpenAI</span>
              <SettingInput
                type="url"
                value={config.openaiBaseUrl === NO_ADDRESS ? '' : config.openaiBaseUrl}
                placeholder="https://ai.example.com/v1"
                onValue={(value) => update(typeCloudUrl(config, value))}
              />
            </label>
          )}

          <KeyField
            value={config.openaiApiKey}
            onValue={(value) => update({ openaiApiKey: value })}
            placeholder="sk-..."
            keyUrl={terms?.keyUrl}
          />

          <label className="ai-field">
            <span>Modelo</span>
            <SettingInput
              type="text"
              value={config.openaiModel}
              placeholder="gpt-6-luna"
              onValue={(value) => update({ openaiModel: value })}
            />
          </label>

          <div className="ai-actions-row">
            <button
              type="button"
              className="primary-mono-btn"
              disabled={testing || !config.openaiApiKey.trim()}
              onClick={() => void handleTest()}
            >
              <CheckIcon size={14} />
              <span>{testing ? 'Testando…' : 'Testar conexão'}</span>
            </button>
            <button
              type="button"
              className="spec-chip"
              disabled={listing || !config.openaiApiKey.trim()}
              onClick={() => void handleDetectModels()}
            >
              <RefreshCwIcon size={12} />
              <span>{listing ? 'Consultando…' : 'Listar modelos'}</span>
            </button>
          </div>
        </div>
      )}

      {config.provider === 'ollama' && (
        <div className="ai-field-stack">
          <div className="cascade-section-label">Ollama Local (100% privado e offline)</div>
          <label className="ai-field">
            <span>Endereço do Ollama</span>
            <SettingInput
              type="url"
              value={config.ollamaBaseUrl}
              placeholder="http://127.0.0.1:11434"
              onValue={(value) => update({ ollamaBaseUrl: value })}
            />
          </label>

          <label className="ai-field">
            <span>Modelo instalado (ex.: qwen2.5:7b, llama3.1:8b, deepseek-r1:8b)</span>
            <SettingInput
              type="text"
              value={config.ollamaModel}
              placeholder="qwen2.5:7b"
              onValue={(value) => update({ ollamaModel: value })}
            />
          </label>

          <div className="ai-preset-row">
            {OLLAMA_SUGGESTED_MODELS.map((m) => (
              <button
                key={m}
                type="button"
                className={`spec-chip${config.ollamaModel === m ? ' is-active' : ''}`}
                onClick={() => update({ ollamaModel: m })}
              >
                {m}
              </button>
            ))}
          </div>

          <div className="ai-actions-row">
            <button
              type="button"
              className="spec-chip"
              disabled={listing}
              onClick={() => void handleDetectModels()}
            >
              <RefreshCwIcon size={12} />
              <span>{listing ? 'Detectando…' : 'Detectar modelos instalados'}</span>
            </button>
            <button
              type="button"
              className="primary-mono-btn"
              disabled={testing}
              onClick={() => void handleTest()}
            >
              <CheckIcon size={14} />
              <span>{testing ? 'Testando…' : 'Testar conexão'}</span>
            </button>
          </div>

          <p className="desktop-sync-hint">
            No app desktop (<code>Pore.exe</code>), a conexão passa pelo proxy local automaticamente — sem precisar configurar CORS no Ollama.
          </p>
        </div>
      )}

      {config.provider === 'lmstudio' && (
        <div className="ai-field-stack">
          <div className="cascade-section-label">LM Studio / Servidor Local OpenAI-compatível</div>
          <label className="ai-field">
            <span>Endereço da API local</span>
            <SettingInput
              type="url"
              value={config.lmstudioBaseUrl}
              placeholder="http://127.0.0.1:1234/v1"
              onValue={(value) => update({ lmstudioBaseUrl: value })}
            />
          </label>

          <label className="ai-field">
            <span>ID do modelo (opcional — detectado automaticamente)</span>
            <SettingInput
              type="text"
              value={config.lmstudioModel}
              placeholder="Deixe vazio ou clique em Detectar"
              onValue={(value) => update({ lmstudioModel: value })}
            />
          </label>

          <div className="ai-actions-row">
            <button
              type="button"
              className="spec-chip"
              disabled={listing}
              onClick={() => void handleDetectModels()}
            >
              <RefreshCwIcon size={12} />
              <span>{listing ? 'Detectando…' : 'Detectar modelos'}</span>
            </button>
            <button
              type="button"
              className="primary-mono-btn"
              disabled={testing}
              onClick={() => void handleTest()}
            >
              <CheckIcon size={14} />
              <span>{testing ? 'Testando…' : 'Testar conexão'}</span>
            </button>
          </div>
        </div>
      )}

      {config.provider === 'webgpu' && (
        <div className="ai-field-stack">
          <div className="cascade-section-label">IA Embutida no Navegador (WebGPU · 100% Offline)</div>

          {probe && (
            <div className={`ai-status-banner ${probe.webgpuSupported ? 'is-ok' : 'is-error'}`}>
              {probe.webgpuSupported
                ? `WebGPU detectado: ${probe.adapterName || 'GPU pronta'}. Após o primeiro download, o modelo fica em cache local no navegador e roda sem internet.`
                : 'WebGPU não está disponível neste navegador/dispositivo. Use Chrome/Edge atualizado no desktop ou escolha Ollama/Gemini.'}
              {probe.isMobileWarning && (
                <>
                  <br />
                  <strong>Aviso em celular:</strong> modelos WebGPU usam bastante RAM; prefira o Qwen 2.5 de 1.5B ou um provedor na nuvem no Android.
                </>
              )}
            </div>
          )}

          {probe?.chromeBuiltinAvailable && (
            <label className="ai-check">
              <input
                type="checkbox"
                checked={config.webgpuPreferChromeBuiltin}
                onChange={(e) => update({ webgpuPreferChromeBuiltin: e.target.checked })}
              />
              <span>Preferir IA nativa integrada do Chrome (sem download adicional)</span>
            </label>
          )}

          <div className="ai-webgpu-list">
            {WEBGPU_MODEL_CATALOG.map((model) => {
              const selected = config.webgpuModel === model.id;
              const cached = Boolean(cachedModels[model.id]);
              const loaded = webgpuStatus?.loadedModelId === model.id;
              return (
                <div
                  key={model.id}
                  className={`ai-webgpu-model${selected ? ' is-active' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => update({ webgpuModel: model.id })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      update({ webgpuModel: model.id });
                    }
                  }}
                >
                  <div className="ai-webgpu-model-info">
                    <strong>{model.label}</strong>
                    <span>{model.note}</span>
                  </div>
                  <div className="ai-webgpu-model-meta">
                    <span>{model.sizeLabel}</span>
                    <span>·</span>
                    <span>{model.vramHint}</span>
                    {loaded ? (
                      <span className="ai-pill ai-pill--local">Ativo</span>
                    ) : cached ? (
                      <span className="ai-pill">Em cache</span>
                    ) : null}
                    {cached && (
                      <button
                        type="button"
                        className="icon-btn"
                        title="Remover modelo do cache"
                        aria-label={`Remover ${model.label} do cache`}
                        disabled={cacheBusyId === model.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteWebGpuCache(model.id);
                        }}
                      >
                        <TrashIcon size={12} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {webgpuStatus && (webgpuStatus.phase === 'loading' || webgpuStatus.phase === 'ready') && (
            <div className="ai-progress-wrap" role="status">
              <div className="ai-progress-track">
                <span style={{ width: `${Math.round(webgpuStatus.progress * 100)}%` }} />
              </div>
              <div className="ai-progress-label">
                <span>{webgpuStatus.statusText || 'Carregando…'}</span>
                <strong>{Math.round(webgpuStatus.progress * 100)}%</strong>
              </div>
            </div>
          )}

          <div className="ai-actions-row">
            <button
              type="button"
              className="primary-mono-btn"
              disabled={webgpuStatus?.phase === 'loading' || (probe !== null && !probe.webgpuSupported)}
              onClick={() => void handleLoadWebGpu()}
            >
              <DownloadIcon size={14} />
              <span>
                {webgpuStatus?.phase === 'loading'
                  ? 'Baixando / compilando…'
                  : webgpuStatus?.loadedModelId === config.webgpuModel
                    ? 'Modelo já carregado'
                    : 'Baixar e carregar modelo'}
              </span>
            </button>
            {webgpuStatus?.loadedModelId && (
              <button
                type="button"
                className="spec-chip"
                onClick={() => void handleUnloadWebGpu()}
              >
                Descarregar da memória
              </button>
            )}
            <button
              type="button"
              className="spec-chip"
              disabled={testing || (probe !== null && !probe.webgpuSupported)}
              onClick={() => void handleTest()}
            >
              {testing ? 'Testando…' : 'Testar resposta'}
            </button>
          </div>
        </div>
      )}

      {detectedModels.length > 0 && (
        <div className="ai-field">
          <span>Modelos detectados (clique para selecionar)</span>
          <div className="ai-preset-row">
            {detectedModels.slice(0, 16).map((name) => (
              <button
                key={name}
                type="button"
                className="spec-chip"
                onClick={() => {
                  if (config.provider === 'gemini') update({ geminiModel: name });
                  else if (config.provider === 'openai') update({ openaiModel: name });
                  else if (config.provider === 'ollama') update({ ollamaModel: name });
                  else if (config.provider === 'lmstudio') update({ lmstudioModel: name });
                }}
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      )}

      {statusMsg && (
        <div
          className={`ai-status-banner${statusMsg.kind === 'ok' ? ' is-ok' : statusMsg.kind === 'error' ? ' is-error' : ''}`}
          role="status"
        >
          {statusMsg.text}
        </div>
      )}

      {onOpenAiStudio && isAiProviderConfigured(config).ready && (
        <button type="button" className="spec-chip ai-open-studio" onClick={onOpenAiStudio}>
          <SparklesIcon size={14} />
          <span>Abrir Estúdio de IA</span>
        </button>
      )}
    </div>
  );
}

export function AiSettingsTab({ onNotify, onOpenAiStudio }: AiSettingsTabProps) {
  const [config, setConfig] = useState<AiConfig>(() => loadAiConfig());

  useEffect(() => {
    const onChanged = (e: Event) => {
      const next = (e as CustomEvent<AiConfig>).detail;
      if (next) setConfig(next);
    };
    window.addEventListener(AI_CONFIG_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(AI_CONFIG_CHANGED_EVENT, onChanged);
  }, []);

  const update = useCallback((patch: Partial<AiConfig>) => {
    setConfig((prev) => saveAiConfig({ ...prev, ...patch }));
  }, []);

  const chosen = ENGINE_GROUPS.flatMap((group) => group.engines).find((card) => card.isChosen(config));

  return (
    <div className="page-settings-body">
      <div className="page-settings-card">
        <div className="ai-providers" role="radiogroup" aria-label="Provedor de IA">
          {ENGINE_GROUPS.map((group) => (
            <div key={group.title} role="group" aria-label={group.title}>
              <span aria-hidden="true">{group.title}</span>
              <div className="ai-provider-grid">
                {group.engines.map((card) => (
                  <button
                    key={card.title}
                    type="button"
                    role="radio"
                    aria-checked={card === chosen}
                    className={`ai-provider-card${card === chosen ? ' is-active' : ''}`}
                    onClick={() => update(card.choose(config))}
                  >
                    <strong>{card.title}</strong>
                    <span>{card.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      <EnginePanel
        key={chosen?.title}
        config={config}
        update={update}
        onNotify={onNotify}
        onOpenAiStudio={onOpenAiStudio}
      />

      {/* Behavior & Privacy */}
      <div className="page-settings-card ai-card">
        <div className="ai-field-stack">
          <div className="cascade-section-label">Comportamento & Privacidade</div>
          <label className="ai-field">
            <span>Criatividade / Temperatura: {config.temperature.toFixed(1)}</span>
            <input
              type="range"
              min={0}
              max={1.2}
              step={0.1}
              value={config.temperature}
              onChange={(e) => update({ temperature: Number(e.target.value) })}
            />
          </label>

          <label className="ai-field">
            <span>Instruções padrão do assistente</span>
            <SettingInput
              rows={4}
              value={config.systemPrompt}
              onValue={(value) => update({ systemPrompt: value })}
            />
          </label>

          <div className="page-settings-row">
            <div className="page-settings-row-info">
              <span className="page-settings-row-title">
                <LockIcon size={12} /> Proteção de notas com PIN
              </span>
              <span className="page-settings-row-sub">
                {isLocalAi(config)
                  ? 'Motor atual é 100% local — suas notas não saem do dispositivo.'
                  : 'Por padrão, notas protegidas por PIN nunca são enviadas para fora deste aparelho.'}
              </span>
            </div>
            <label className="ai-check">
              <input
                type="checkbox"
                checked={config.allowLockedNotesOnCloud}
                onChange={(e) => update({ allowLockedNotesOnCloud: e.target.checked })}
              />
              <span>Permitir fora do aparelho</span>
            </label>
          </div>

          <div className="ai-actions-row">
            <button
              type="button"
              className="spec-chip"
              onClick={() => {
                update({ systemPrompt: DEFAULT_AI_SYSTEM_PROMPT, temperature: 0.4 });
                onNotify('Prompt padrão restaurado');
              }}
            >
              Restaurar prompt padrão
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
