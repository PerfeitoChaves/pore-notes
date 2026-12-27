import '../styles/ai-studio.css';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ReactNode,
} from 'react';
import { listProviderModels, testAiConnection } from '../lib/aiClient';
import {
  AI_CONFIG_CHANGED_EVENT,
  AI_MISSING,
  CLOUD_TERMS_CHECKED,
  DEFAULT_AI_SYSTEM_PROMPT,
  GEMINI_MODEL_OPTIONS,
  NO_ADDRESS,
  OLLAMA_SUGGESTED_MODELS,
  OPENAI_COMPAT_PRESETS,
  WEBGPU_MODEL_CATALOG,
  chooseCloud,
  chooseGemini,
  cloudPreset,
  cloudTerms,
  isLocalAi,
  loadAiConfig,
  missingAiSetting,
  saveAiConfig,
  typeCloudUrl,
  type AiConfig,
} from '../lib/aiSettings';
import type { WebGpuEngineStatus, WebGpuProbeResult } from '../lib/aiWebGpu';
import { ExternalLinkIcon } from './Icons';

interface AiSettingsTabProps {
  /** The setting the search has just led to. */
  searchHit: string | null;
  onNotify: (msg: string) => void;
  onOpenAiStudio?: () => void;
}

interface Engine {
  name: string;
  /** How the list calls it. */
  label: string;
  /** What it costs, where the app has no terms that say it. */
  cost?: string;
  isChosen: (config: AiConfig) => boolean;
  choose: (config: AiConfig) => AiConfig;
}

const ENGINE_GROUPS: Array<{ title: string; engines: Engine[] }> = [
  {
    title: 'Na nuvem, com uma chave',
    engines: [
      {
        name: 'Gemini',
        label: 'Gemini (grátis)',
        isChosen: (config) => config.provider === 'gemini' && !config.geminiEnterprise,
        choose: (config) => chooseGemini(config, false),
      },
      ...OPENAI_COMPAT_PRESETS.map((preset): Engine => ({
        name: preset.label,
        label: `${preset.label} (${preset.terms.free ? 'grátis' : 'pago'})`,
        isChosen: (config) => config.provider === 'openai' && cloudPreset(config.openaiBaseUrl) === preset,
        choose: (config) => chooseCloud(config, preset),
      })),
      {
        name: 'Google Cloud',
        label: 'Gemini (Google Cloud)',
        cost: 'O preço é o da sua conta no Google Cloud',
        isChosen: (config) => config.provider === 'gemini' && config.geminiEnterprise,
        choose: (config) => chooseGemini(config, true),
      },
      {
        name: 'Outro',
        label: 'Outro endereço',
        cost: 'Qualquer servidor no formato da API da OpenAI',
        isChosen: (config) => config.provider === 'openai' && !cloudPreset(config.openaiBaseUrl),
        choose: (config) => chooseCloud(config, null),
      },
    ],
  },
  {
    title: 'Sem nuvem e sem chave',
    engines: [
      {
        name: 'Ollama',
        label: 'Ollama (no PC)',
        cost: 'Grátis. Precisa do Ollama aberto no seu PC.',
        isChosen: (config) => config.provider === 'ollama',
        choose: (config) => ({ ...config, provider: 'ollama' }),
      },
      {
        name: 'LM Studio',
        label: 'LM Studio (no PC)',
        cost: 'Grátis. Precisa do LM Studio aberto no seu PC, com o servidor ligado.',
        isChosen: (config) => config.provider === 'lmstudio',
        choose: (config) => ({ ...config, provider: 'lmstudio' }),
      },
      {
        name: 'WebGPU',
        label: 'WebGPU (no app)',
        cost: 'Grátis, e sem internet depois de baixar o modelo',
        isChosen: (config) => config.provider === 'webgpu',
        choose: (config) => ({ ...config, provider: 'webgpu' }),
      },
    ],
  },
];
const ENGINES = ENGINE_GROUPS.flatMap((group) => group.engines);

/** What becomes of the notes, where the app has no terms that say it. */
function textUsageLabel(config: AiConfig): string {
  if (isLocalAi(config)) return 'Não sai deste aparelho';
  switch (config.provider) {
    case 'gemini':
      return 'Segue o contrato da sua conta no Google Cloud';
    case 'openai':
      return 'Vai para o endereço abaixo, com as regras de quem cuida dele';
    default:
      return 'Vai para o endereço abaixo, fora deste aparelho';
  }
}

interface Model {
  id: string;
  label: string;
  note?: string;
}
const named = (id: string): Model => ({ id, label: id });

/** Where the chosen provider has its model, those the app knows it has, and what to say of one it knows nothing about. */
function modelsOf(config: AiConfig): { field: keyof AiConfig; value: string; known: Model[]; hint: string } {
  switch (config.provider) {
    case 'gemini':
      return {
        field: 'geminiModel',
        value: config.geminiModel,
        known: GEMINI_MODEL_OPTIONS,
        hint: 'Cada um tem preço e limite próprios',
      };
    case 'openai': {
      const preset = cloudPreset(config.openaiBaseUrl);
      return {
        field: 'openaiModel',
        value: config.openaiModel,
        known: preset ? [{ id: preset.defaultModel, label: preset.modelLabel ?? preset.defaultModel }] : [],
        hint: preset ? 'Cada um tem preço e limite próprios' : 'O nome que o servidor dá a ele',
      };
    }
    case 'ollama':
      return {
        field: 'ollamaModel',
        value: config.ollamaModel,
        known: OLLAMA_SUGGESTED_MODELS.map(named),
        hint: 'Precisa já estar instalado no Ollama',
      };
    case 'lmstudio':
      return {
        field: 'lmstudioModel',
        value: config.lmstudioModel,
        known: [{ id: '', label: 'O que está aberto' }],
        hint: 'Um dos que estão no LM Studio',
      };
    case 'webgpu':
      return {
        field: 'webgpuModel',
        value: config.webgpuModel,
        known: WEBGPU_MODEL_CATALOG.map(({ id, label, note, memory }) => ({
          id,
          label,
          note: `${note}. Precisa de ${memory} de memória de vídeo.`,
        })),
        hint: '',
      };
  }
}

interface Said {
  kind: 'ok' | 'error' | 'info';
  text: string;
}

const SearchHit = createContext<string | null>(null);

/** A line as those of the other tabs: what it is on the left, what changes it on the right. */
function Row({ id, title, sub, said, stacked, children }: {
  /** What the search of the settings knows it by. */
  id?: string;
  title: string;
  sub: ReactNode;
  /** What came of what the line does, said in the place of `sub`. */
  said?: Said | null;
  stacked?: boolean;
  children?: ReactNode;
}) {
  const isHit = useContext(SearchHit) === id;
  return (
    <div
      className={`page-settings-row${stacked ? ' page-settings-row--stacked' : ''}${isHit ? ' is-search-hit' : ''}`}
      data-setting-id={id}
    >
      <div className="page-settings-row-info">
        <span className="page-settings-row-title">{title}</span>
        <span
          className={`page-settings-row-sub${said ? ` ai-said is-${said.kind}` : ''}`}
          role={said === undefined ? undefined : 'status'}
        >
          {said?.text ?? sub}
        </span>
      </div>
      {children}
    </div>
  );
}

/** What is typed is saved as it goes, and an empty field stays empty until it is left: only then is the default back in it. */
function SettingInput({ label, value, onValue, rows, ...field }: {
  label: string;
  value: string;
  onValue: (value: string) => void;
  type?: 'text' | 'url';
  rows?: number;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const props = {
    ...field,
    'aria-label': label,
    value: draft ?? value,
    onChange: (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setDraft(e.target.value);
      onValue(e.target.value);
    },
    onBlur: () => setDraft(null),
  };
  return rows
    ? <textarea className="page-settings-textarea" rows={rows} {...props} />
    : <input className="page-settings-select-inline" {...props} />;
}

function Switch({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      className={`pore-switch${on ? ' is-on' : ''}`}
      onClick={() => onChange(!on)}
    >
      <span className="pore-switch-thumb" />
    </button>
  );
}

/** The key of a provider in the cloud and, while there is none, the way to where it is made. */
function KeyRow({ value, onValue, keyUrl }: {
  value: string;
  onValue: (value: string) => void;
  keyUrl?: string;
}) {
  const [shown, setShown] = useState(false);
  return (
    <Row id="aiKey" title="Chave da API" sub="Fica só neste aparelho">
      <div className="page-settings-control">
        <input
          className="page-settings-select-inline"
          type={shown ? 'text' : 'password'}
          aria-label="Chave da API"
          autoComplete="off"
          placeholder="Cole aqui"
          value={value}
          onChange={(e) => onValue(e.target.value)}
        />
        {keyUrl && !value.trim() ? (
          <a className="spec-ghost-btn" href={keyUrl} target="_blank" rel="noopener noreferrer">
            <span>Pegar chave</span>
            <ExternalLinkIcon size={14} />
          </a>
        ) : (
          <button type="button" className="spec-ghost-btn" disabled={!value} onClick={() => setShown((prev) => !prev)}>
            {shown ? 'Ocultar' : 'Mostrar'}
          </button>
        )}
      </div>
    </Row>
  );
}

/** Something asked of the provider, and what came of it. An answer about what has changed since is not said. */
function useAsk() {
  const [said, setSaid] = useState<Said | null>(null);
  const [busy, setBusy] = useState(false);
  const turn = useRef(0);
  useEffect(() => () => {
    turn.current += 1;
  }, []);

  const forget = () => {
    turn.current += 1;
    setSaid(null);
    setBusy(false);
  };
  /** Has `tell` say what came of `work`, which may say how it goes. Without `tell`, only a failure is said. */
  const ask = async <T,>(work: (say: (text: string) => void) => Promise<T>, tell?: (result: T) => Said) => {
    forget();
    const mine = turn.current;
    setBusy(true);
    try {
      const result = await work((text) => {
        if (turn.current === mine) setSaid({ kind: 'info', text });
      });
      if (turn.current === mine) setSaid(tell?.(result) ?? null);
    } catch (err) {
      if (turn.current === mine) setSaid({ kind: 'error', text: err instanceof Error ? err.message : 'Não deu certo. Tente de novo.' });
    } finally {
      if (turn.current === mine) setBusy(false);
    }
  };
  return { said, busy, ask, forget };
}

const OTHER_MODEL = '…';

interface PanelProps {
  config: AiConfig;
  update: (patch: Partial<AiConfig>) => void;
  onNotify: (msg: string) => void;
}

/** The lines of the chosen provider. Each provider has its own: what one still has to answer is not said of the next. */
function EngineRows({ config, update, onNotify, onOpenAiStudio }: PanelProps & Pick<AiSettingsTabProps, 'onOpenAiStudio'>) {
  const list = useAsk();
  const test = useAsk();
  const [found, setFound] = useState<string[]>([]);
  const [typesModel, setTypesModel] = useState(false);
  /** Changes a setting. What was said of how it was before no longer holds. */
  const change = (patch: Partial<AiConfig>) => {
    list.forget();
    test.forget();
    update(patch);
  };

  const { provider } = config;
  const terms = cloudTerms(config);
  const missing = missingAiSetting(config);
  const canList = provider !== 'webgpu' && (!missing || missing === 'model');
  const { field, value, known, hint } = modelsOf(config);
  const setModel = (id: string) => change({ [field]: id });

  // What Ollama has takes the place of what it might have.
  const models = [
    ...(provider === 'ollama' && found.length > 0 ? [] : known),
    ...found.filter((id) => !known.some((model) => model.id === id) || provider === 'ollama').map(named),
  ];
  const listed = models.length > 0;
  if (!typesModel && !models.some((model) => model.id === value)) {
    models.unshift(value ? named(value) : { id: '', label: 'Escolha um' });
  }

  const listModels = () => list.ask(() => listProviderModels(config), (all) => {
    setFound(all);
    if (all.length === 0) return { kind: 'info', text: 'A IA respondeu, mas não tem nenhum modelo.' };
    if ((provider === 'ollama' && !all.includes(value)) || (provider === 'lmstudio' && !value)) {
      update({ [field]: all[0] });
    }
    return { kind: 'ok', text: all.length === 1 ? '1 modelo encontrado.' : `${all.length} modelos encontrados.` };
  });
  const tryIt = () => test.ask(async (say) => {
    say('Esperando a resposta…');
    await testAiConnection(config, (progress) => say(`Preparando o modelo: ${Math.round(progress * 100)}%`));
  }, () => ({ kind: 'ok', text: 'Conexão confirmada! A IA respondeu.' }));

  const picker = listed ? (
    <select
      className="page-settings-select-inline"
      aria-label="Modelo"
      value={typesModel ? OTHER_MODEL : value}
      onChange={(e) => {
        const other = e.target.value === OTHER_MODEL;
        setTypesModel(other);
        if (!other) setModel(e.target.value);
      }}
    >
      {models.map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
      {provider !== 'webgpu' && <option value={OTHER_MODEL}>Outro modelo…</option>}
    </select>
  ) : (
    <SettingInput label="Modelo" placeholder="meu-modelo" value={value} onValue={setModel} />
  );
  const modelRow = (
    <Row
      id="aiModel"
      title="Modelo"
      sub={models.find((model) => model.id === value)?.note ?? hint}
      said={list.said}
    >
      {canList ? (
        <div className="page-settings-control">
          {picker}
          <button
            type="button"
            className="spec-ghost-btn"
            aria-label="Atualizar lista de modelos"
            disabled={list.busy}
            onClick={() => void listModels()}
          >
            {list.busy ? 'Buscando…' : 'Atualizar lista'}
          </button>
        </div>
      ) : picker}
    </Row>
  );

  return (
    <>
      {provider === 'openai' && !cloudPreset(config.openaiBaseUrl) && (
        <Row title="Endereço" sub="Precisa começar com https://">
          <SettingInput
            label="Endereço"
            type="url"
            placeholder="https://ai.example.com/v1"
            value={config.openaiBaseUrl === NO_ADDRESS ? '' : config.openaiBaseUrl}
            onValue={(url) => change(typeCloudUrl(config, url))}
          />
        </Row>
      )}
      {provider === 'ollama' && (
        <Row title="Endereço" sub="Onde o Ollama responde">
          <SettingInput
            label="Endereço"
            type="url"
            placeholder="http://127.0.0.1:11434"
            value={config.ollamaBaseUrl}
            onValue={(ollamaBaseUrl) => change({ ollamaBaseUrl })}
          />
        </Row>
      )}
      {provider === 'lmstudio' && (
        <Row title="Endereço" sub="Onde o LM Studio responde">
          <SettingInput
            label="Endereço"
            type="url"
            placeholder="http://127.0.0.1:1234/v1"
            value={config.lmstudioBaseUrl}
            onValue={(lmstudioBaseUrl) => change({ lmstudioBaseUrl })}
          />
        </Row>
      )}

      {provider === 'gemini' && (
        <KeyRow value={config.geminiApiKey} onValue={(geminiApiKey) => change({ geminiApiKey })} keyUrl={terms?.keyUrl} />
      )}
      {provider === 'openai' && (
        <KeyRow value={config.openaiApiKey} onValue={(openaiApiKey) => change({ openaiApiKey })} keyUrl={terms?.keyUrl} />
      )}

      {provider === 'webgpu'
        ? <OfflineRows config={config} update={change} onNotify={onNotify}>{modelRow}</OfflineRows>
        : modelRow}
      {listed && typesModel && (
        <Row title="ID do modelo" sub="Como o provedor o chama">
          <SettingInput label="ID do modelo" autoFocus value={value} onValue={setModel} />
        </Row>
      )}

      <Row
        id="aiTest"
        title="Testar a IA"
        sub={missing ? AI_MISSING[missing] : 'Faz uma pergunta curta e espera a resposta'}
        said={test.said}
      >
        <button
          type="button"
          className="spec-ghost-btn"
          aria-label="Testar a IA"
          disabled={Boolean(missing) || test.busy}
          onClick={() => void tryIt()}
        >
          {test.busy ? 'Testando…' : 'Testar'}
        </button>
      </Row>
      {onOpenAiStudio && !missing && (
        <Row title="Estúdio de IA" sub="Converse com as suas notas, resuma e crie flashcards">
          <button type="button" className="spec-ghost-btn" aria-label="Abrir Estúdio de IA" onClick={onOpenAiStudio}>
            Abrir
          </button>
        </Row>
      )}
    </>
  );
}

/** What there is to know and do about a model that runs in the app itself, around where it is chosen. */
function OfflineRows({ config, update, onNotify, children }: PanelProps & { children: ReactNode }) {
  const [probe, setProbe] = useState<WebGpuProbeResult | null>(null);

  // The engine is heavy: it is loaded only for who chose it.
  useEffect(() => {
    let active = true;
    void import('../lib/aiWebGpu').then((engine) => engine.probeEmbeddedAiSupport()).then((result) => {
      if (active) setProbe(result);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      <Row
        title="Placa de vídeo"
        sub={probe
          ? `${probe.adapterName}. ${probe.isMobileWarning ? 'No celular, prefira o modelo mais leve.' : 'Roda os modelos do app.'}`
          : 'Procurando…'}
        said={probe && !probe.webgpuSupported
          ? { kind: 'error', text: 'Este aparelho não roda modelos no app. Escolha um provedor na nuvem, ou o Ollama no PC.' }
          : null}
      />
      {probe?.chromeBuiltinAvailable && (
        <Row title="Preferir a IA do Chrome" sub="Já vem no navegador, sem baixar nada">
          <Switch
            label="Preferir a IA do Chrome"
            on={config.webgpuPreferChromeBuiltin}
            onChange={(webgpuPreferChromeBuiltin) => update({ webgpuPreferChromeBuiltin })}
          />
        </Row>
      )}
      {children}
      <DownloadRow
        key={config.webgpuModel}
        model={config.webgpuModel}
        canRun={Boolean(probe?.webgpuSupported)}
        onNotify={onNotify}
      />
    </>
  );
}

/** Where a model that runs in the app is, and the one step there is to take from there. */
function DownloadRow({ model, canRun, onNotify }: { model: string; canRun: boolean; onNotify: (msg: string) => void }) {
  const { said, busy, ask } = useAsk();
  const [status, setStatus] = useState<WebGpuEngineStatus | null>(null);
  const [isHere, setIsHere] = useState(false);
  const isLoading = status?.phase === 'loading';
  const isLoaded = status?.loadedModelId === model;

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void import('../lib/aiWebGpu').then((engine) => {
      if (active) unsubscribe = engine.subscribeWebGpuStatus(setStatus);
    });
    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);
  useEffect(() => {
    let active = true;
    void import('../lib/aiWebGpu').then((engine) => engine.isWebGpuModelCached(model)).then((cached) => {
      if (active) setIsHere(cached);
    });
    return () => {
      active = false;
    };
  }, [model, isLoading]);

  /** Asks this of the engine. What comes of it is seen in where the model is then: only a failure has to be said. */
  const step = (work: (engine: typeof import('../lib/aiWebGpu')) => Promise<unknown>, done: string) => () => ask(async () => {
    await work(await import('../lib/aiWebGpu'));
    onNotify(done);
  });
  const size = WEBGPU_MODEL_CATALOG.find((spec) => spec.id === model)?.sizeLabel;
  let state = `Baixa uma vez (${size}) e depois funciona sem internet`;
  let label = 'Baixar';
  let run = canRun ? step((engine) => engine.loadWebGpuModel(model), 'Modelo offline carregado e pronto para uso') : null;
  if (isLoading) {
    state = `${isHere ? 'Carregando' : 'Baixando'}: ${Math.round(status.progress * 100)}%`;
    label = 'Aguarde…';
    run = null;
  } else if (isLoaded) {
    state = 'Pronto para usar, sem internet';
    label = 'Liberar memória';
    run = step((engine) => engine.unloadWebGpuModel(), 'Modelo descarregado da memória');
  } else if (isHere) {
    state = `Já está neste aparelho (${size})`;
    label = busy ? 'Apagando…' : 'Apagar';
    run = step((engine) => engine.clearWebGpuModelCache(model).then(() => setIsHere(false)), 'Modelo apagado deste aparelho');
  }

  return (
    <Row title="Download do modelo" sub={state} said={isLoading || isLoaded ? null : said}>
      <button type="button" className="spec-ghost-btn" disabled={busy || !run} onClick={() => void run?.()}>{label}</button>
    </Row>
  );
}

export function AiSettingsTab({ searchHit, onNotify, onOpenAiStudio }: AiSettingsTabProps) {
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

  const engine = ENGINES.find((one) => one.isChosen(config))!;
  const terms = cloudTerms(config);
  const source = (url: string, text: string) => (
    <a className="page-settings-inline-link" href={url} target="_blank" rel="noopener noreferrer">
      {text} em {CLOUD_TERMS_CHECKED}
    </a>
  );

  return (
    <SearchHit value={searchHit}>
      <div className="page-settings-body">
        <div className="page-settings-card">
          <Row
            id="aiProvider"
            title="Provedor"
            sub={terms ? <>{terms.cost} {source(terms.pricesUrl, 'Preços')}</> : engine.cost}
          >
            <select
              className="page-settings-select-inline"
              aria-label="Provedor"
              value={engine.name}
              onChange={(e) => update(ENGINES.find((one) => one.name === e.target.value)!.choose(config))}
            >
              {ENGINE_GROUPS.map((group) => (
                <optgroup key={group.title} label={group.title}>
                  {group.engines.map((one) => <option key={one.name} value={one.name}>{one.label}</option>)}
                </optgroup>
              ))}
            </select>
          </Row>
          <Row
            id="aiUse"
            title="Uso do seu texto"
            sub={terms ? (
              <>
                {terms.privacy} {terms.usesText && <strong>Não mande nada pessoal. </strong>}
                {source(terms.privacyUrl, 'Regras')}
              </>
            ) : textUsageLabel(config)}
          />
          <EngineRows
            key={engine.name}
            config={config}
            update={update}
            onNotify={onNotify}
            onOpenAiStudio={onOpenAiStudio}
          />
        </div>

        <div className="page-settings-card">
          <Row id="aiTemperature" title="Criatividade" sub="Baixa segue o texto à risca, alta inventa mais">
            <div className="app-settings-slider-group">
              <input
                type="range"
                min={0}
                max={1.2}
                step={0.1}
                value={config.temperature}
                aria-label="Criatividade"
                className="pore-range"
                onChange={(e) => update({ temperature: Number(e.target.value) })}
              />
              <span className="app-settings-readout">{config.temperature.toFixed(1).replace('.', ',')}</span>
            </div>
          </Row>
          <Row
            id="aiPrompt"
            title="Instruções do assistente"
            stacked
            sub={(
              <>
                Vão junto com toda pergunta{' '}
                {config.systemPrompt !== DEFAULT_AI_SYSTEM_PROMPT && (
                  <button
                    type="button"
                    className="page-settings-inline-link"
                    onClick={() => update({ systemPrompt: DEFAULT_AI_SYSTEM_PROMPT })}
                  >
                    Restaurar padrão
                  </button>
                )}
              </>
            )}
          >
            <SettingInput
              label="Instruções do assistente"
              rows={4}
              value={config.systemPrompt}
              onValue={(systemPrompt) => update({ systemPrompt })}
            />
          </Row>
          <Row id="aiLockedNotes" title="Enviar páginas com PIN" sub="Desligado, elas nunca saem deste aparelho">
            <Switch
              label="Enviar páginas com PIN"
              on={config.allowLockedNotesOnCloud}
              onChange={(allowLockedNotesOnCloud) => update({ allowLockedNotesOnCloud })}
            />
          </Row>
        </div>
      </div>
    </SearchHit>
  );
}
