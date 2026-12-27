import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { validateAiBaseUrl } from '../desktop/ai-bridge.mjs';
import { answerText, passageStart } from '../src/lib/aiAnswer.ts';
import {
  buildWorkspaceRagContext,
  chatHistory,
  extractNotePlainTextForAi,
  fitTalk,
  parseGeneratedFlashcards,
  readPageForAi,
} from '../src/lib/aiRag.ts';
import {
  aiAddressProblem,
  aiConnectionProblem,
  aiRoom,
  canSendNoteToAi,
  chooseCloud,
  chooseGemini,
  cloudTerms,
  createDefaultAiConfig,
  isAiProviderConfigured,
  isLocalAi,
  lmStudioUrl,
  normalizeAiConfig,
  OPENAI_COMPAT_PRESETS,
  typeCloudUrl,
  WEBGPU_MODEL_CATALOG,
} from '../src/lib/aiSettings.ts';
import type { AiConfig } from '../src/lib/aiSettings.ts';
import type { Note, WorkspaceCategory, WorkspaceFolder } from '../src/types/note.ts';

function makeNote(partial: Partial<Note> & { id: string }): Note {
  const now = Date.now();
  return {
    title: 'Nota',
    content: '',
    createdAt: now,
    updatedAt: now,
    pinned: false,
    folderId: null,
    categoryId: null,
    parentId: null,
    ...partial,
  };
}

describe('AI settings & privacy model', () => {
  it('normalizes partial/invalid configs and clamps temperature safely', () => {
    const def = createDefaultAiConfig();
    assert.equal(def.provider, 'gemini');
    assert.equal(def.geminiModel, 'gemini-helium');
    assert.equal(def.allowLockedNotesOnCloud, false);

    const normalized = normalizeAiConfig({
      provider: 'invalid-provider',
      temperature: 99,
      ollamaModel: '   ',
      allowLockedNotesOnCloud: true,
    });
    assert.equal(normalized.provider, 'gemini');
    assert.equal(normalized.temperature, 1.5);
    assert.equal(normalized.ollamaModel, def.ollamaModel);
    assert.equal(normalized.allowLockedNotesOnCloud, true);

    const lowTemp = normalizeAiConfig({ provider: 'webgpu', temperature: -5 });
    assert.equal(lowTemp.provider, 'webgpu');
    assert.equal(lowTemp.temperature, 0);
  });

  it('classifies local vs cloud providers and validates readiness', () => {
    const def = createDefaultAiConfig();
    assert.equal(isLocalAi({ ...def, provider: 'webgpu' }), true);
    assert.equal(isLocalAi({ ...def, provider: 'ollama' }), true);
    assert.equal(isLocalAi({ ...def, provider: 'lmstudio' }), true);
    assert.equal(isLocalAi({ ...def, provider: 'gemini' }), false);
    assert.equal(isLocalAi({ ...def, provider: 'openai' }), false);

    assert.equal(isAiProviderConfigured(def).ready, false);
    assert.equal(isAiProviderConfigured({ ...def, geminiApiKey: 'AIza-test' }).ready, true);
    assert.equal(isAiProviderConfigured({ ...def, provider: 'webgpu' }).ready, true);
    assert.equal(isAiProviderConfigured({ ...def, provider: 'ollama' }).ready, true);
    assert.equal(isAiProviderConfigured({ ...def, provider: 'openai', openaiApiKey: '' }).ready, false);
    assert.equal(isAiProviderConfigured({ ...def, provider: 'openai', openaiApiKey: 'sk-test' }).ready, true);
  });

  it('takes an Ollama or LM Studio on another machine for what it is: not this device', () => {
    const def = createDefaultAiConfig();
    const locked = { lock: {} };
    for (const url of ['http://192.168.0.10:11434', 'https://pc.example.ts.net', 'http://127.0.0.1.evil.example', 'nada']) {
      const ollama = { ...def, provider: 'ollama' as const, ollamaBaseUrl: url };
      const lmstudio = { ...def, provider: 'lmstudio' as const, lmstudioBaseUrl: url };
      for (const config of [ollama, lmstudio]) {
        assert.equal(isLocalAi(config), false, url);
        assert.equal(canSendNoteToAi(locked, config).allowed, false, url);
        assert.equal(canSendNoteToAi(locked, { ...config, allowLockedNotesOnCloud: true }).allowed, true, url);
      }
    }
    for (const url of ['http://localhost:11434', 'http://127.0.0.1:11434/', 'http://[::1]:11434']) {
      assert.equal(isLocalAi({ ...def, provider: 'ollama', ollamaBaseUrl: url }), true, url);
    }
  });

  it('says what is wrong with an address before anything is sent to it', () => {
    const def = createDefaultAiConfig();
    const pc = { android: false };
    const phone = { android: true };
    const openai = { ...def, provider: 'openai' as const, openaiApiKey: 'sk-test' };
    assert.equal(aiAddressProblem(openai, pc), null);
    // The key would travel in the open.
    assert.match(aiAddressProblem({ ...openai, openaiBaseUrl: 'http://api.example.com/v1' }, pc)!, /https/);
    const ollama = { ...def, provider: 'ollama' as const };
    assert.equal(aiAddressProblem(ollama, pc), null);
    // Android refuses http:// to the whole app.
    assert.match(aiAddressProblem({ ...ollama, ollamaBaseUrl: 'http://192.168.0.10:11434' }, phone)!, /Android.*https/);
    assert.equal(aiAddressProblem({ ...ollama, ollamaBaseUrl: 'https://pc.example.ts.net' }, phone), null);
    assert.match(aiAddressProblem({ ...ollama, ollamaBaseUrl: 'nada' }, pc)!, /inválido/);
    assert.equal(aiAddressProblem(def, phone), null);
  });

  it('says what to do about a connection that failed, whoever put it in words', () => {
    const def = createDefaultAiConfig();
    const ollama = { ...def, provider: 'ollama' as const };
    // Node's words, from the PC's server, then the browser's.
    for (const said of ['fetch failed', 'The operation was aborted due to timeout', 'Failed to fetch']) {
      assert.match(aiConnectionProblem(ollama, said)!, /^O Ollama não respondeu em http:\/\/127\.0\.0\.1:11434\. Abra/);
      assert.match(aiConnectionProblem({ ...def, provider: 'lmstudio' }, said)!, /^O LM Studio não respondeu em .*:1234.*servidor/);
      assert.equal(
        aiConnectionProblem({ ...def, provider: 'openai' }, said),
        'Não foi possível falar com api.openai.com. Confira a sua internet e tente de novo.',
      );
      assert.match(aiConnectionProblem(def, said)!, /Google.*internet/);
    }
    for (const said of ['terminated', 'network error']) {
      assert.equal(aiConnectionProblem(ollama, said), 'A resposta da IA foi interrompida. Tente de novo.');
    }
    assert.equal(aiConnectionProblem(ollama, 'model "x" not found'), null, 'what the engine says stays as it is');
  });

  it('finds LM Studio at the address its own screen shows', () => {
    const at = (lmstudioBaseUrl: string) => lmStudioUrl({ ...createDefaultAiConfig(), lmstudioBaseUrl });
    assert.equal(at('http://127.0.0.1:1234'), 'http://127.0.0.1:1234/v1');
    assert.equal(at(' http://127.0.0.1:1234/ '), 'http://127.0.0.1:1234/v1');
    assert.equal(at('http://127.0.0.1:1234/v1'), 'http://127.0.0.1:1234/v1');
    assert.equal(at('https://pc.example.com/lm/v1/'), 'https://pc.example.com/lm/v1');
  });

  it('has each cloud provider as it was left, and gives the key of one to no other', () => {
    const [openai, groq] = ['OpenAI', 'Groq'].map((label) => OPENAI_COMPAT_PRESETS.find((p) => p.label === label)!);
    const of = (config: AiConfig) => [config.openaiBaseUrl, config.openaiApiKey, config.openaiModel];
    const stored = (config: AiConfig) => normalizeAiConfig(JSON.parse(JSON.stringify(config)));

    const first = { ...createDefaultAiConfig(), openaiApiKey: 'sk-openai', openaiModel: 'outro-modelo' };
    const second = chooseCloud(first, groq);
    assert.equal(second.provider, 'openai');
    assert.deepEqual(of(second), [groq.baseUrl, '', groq.defaultModel]);

    const own = chooseCloud({ ...second, openaiApiKey: 'gsk-groq' }, null);
    assert.equal(own.openaiApiKey, '');
    assert.ok(aiAddressProblem(own, { android: false }), 'nothing is sent before there is an address');
    const mine = ['https://ai.example.com/v1', 'minha-chave', 'meu-modelo'];
    const typed = stored({ ...own, openaiBaseUrl: mine[0], openaiApiKey: mine[1], openaiModel: mine[2] });

    const back = chooseCloud(typed, openai);
    assert.deepEqual(of(back), [openai.baseUrl, 'sk-openai', 'outro-modelo']);
    assert.deepEqual(of(chooseCloud(back, groq)), [groq.baseUrl, 'gsk-groq', groq.defaultModel]);
    assert.deepEqual(of(chooseCloud(stored(back), null)), mine);
    assert.deepEqual(chooseCloud(back, openai), back, 'the one that is chosen stays as it is');
    const erased = chooseCloud(chooseCloud({ ...back, openaiApiKey: '' }, groq), openai);
    assert.equal(erased.openaiApiKey, '', 'a key that was erased is gone');

    const emptied = typeCloudUrl(typed, ' ');
    assert.ok(aiAddressProblem(emptied, { android: false }), 'an emptied address is nobody\'s');
    assert.deepEqual(of(typeCloudUrl(emptied, mine[0])), mine);
    assert.deepEqual(of(typeCloudUrl(typed, `${openai.baseUrl}/`)), of(back), 'the address of one the app knows is that one, with its key');
  });

  it('gives each provider in the cloud a model of its own, and none to an address it does not know', () => {
    const def = createDefaultAiConfig();
    for (const { baseUrl, defaultModel } of OPENAI_COMPAT_PRESETS) {
      assert.equal(normalizeAiConfig({ ...def, openaiBaseUrl: baseUrl, openaiModel: ' ' }).openaiModel, defaultModel);
    }
    const own = chooseCloud(def, null);
    assert.equal(own.openaiModel, '');
    const need = (patch: object) => isAiProviderConfigured({ ...own, ...patch }).reason;
    const openaiBaseUrl = 'https://ai.example.com/v1';
    assert.equal(need({}), 'Informe o endereço em Configurações → IA.');
    assert.equal(need({ openaiBaseUrl }), 'Informe a chave da API em Configurações → IA.');
    assert.equal(need({ openaiBaseUrl, openaiApiKey: 'x' }), 'Informe o modelo em Configurações → IA.');
    assert.equal(need({ openaiBaseUrl, openaiApiKey: 'x', openaiModel: 'y' }), undefined);
  });

  it('has Gemini with a key of AI Studio and with one of Google Cloud, each with its own', () => {
    const free = { ...createDefaultAiConfig(), geminiApiKey: 'da-ai-studio' };
    const cloud = chooseGemini(free, true);
    assert.deepEqual([cloud.provider, cloud.geminiEnterprise, cloud.geminiApiKey], ['gemini', true, '']);
    assert.equal(chooseGemini(cloud, true), cloud, 'the one that is chosen stays as it is');
    const other = chooseGemini(normalizeAiConfig({ ...cloud, geminiApiKey: 'do-google-cloud', provider: 'ollama' }), false);
    assert.deepEqual([other.provider, other.geminiEnterprise, other.geminiApiKey], ['gemini', false, 'da-ai-studio']);
    assert.equal(chooseGemini(other, true).geminiApiKey, 'do-google-cloud');
  });

  it('tells what a cloud provider costs and does with the notes, and makes nothing up about one it does not know', () => {
    const def = createDefaultAiConfig();
    const at = (openaiBaseUrl: string) => cloudTerms({ ...def, provider: 'openai', openaiBaseUrl });
    const company = (url: string) => new URL(url).hostname.split('.').slice(-2).join('.');
    assert.equal(company(cloudTerms(def)!.keyUrl), 'google.com');
    for (const { label, baseUrl } of OPENAI_COMPAT_PRESETS) {
      const terms = at(`${baseUrl}/`);
      assert.ok(terms, label);
      assert.equal(company(terms.keyUrl), company(baseUrl), `${label}: a key comes from who will take it`);
      for (const url of [terms.keyUrl, terms.pricesUrl, terms.privacyUrl]) assert.match(url, /^https:/);
    }
    assert.notEqual(at('https://api.groq.com/openai/v1'), at('https://api.deepseek.com/v1'));
    assert.equal(at('https://ai.example.com/api.openai.com/v1'), null);
    assert.equal(at('https://api.openai.com'), null, 'half an address is not the provider yet');
    assert.equal(cloudTerms({ ...def, provider: 'ollama' }), null);
    assert.equal(cloudTerms({ ...def, geminiEnterprise: true }), null, 'a key of Google Cloud comes from elsewhere, on other terms');
  });

  it('blocks PIN-protected notes on cloud providers unless explicitly allowed, while permitting local engines', () => {
    const protectedNote = { lock: { salt: 'x', hash: 'y', iv: 'z', cipher: 'c' } };
    const plainNote = {};

    const cloudDefault = createDefaultAiConfig();
    assert.equal(canSendNoteToAi(plainNote, cloudDefault).allowed, true);
    assert.equal(canSendNoteToAi(protectedNote, cloudDefault).allowed, false);

    const cloudOptIn = { ...cloudDefault, allowLockedNotesOnCloud: true };
    assert.equal(canSendNoteToAi(protectedNote, cloudOptIn).allowed, true);

    const localWebGpu = { ...cloudDefault, provider: 'webgpu' as const };
    const localOllama = { ...cloudDefault, provider: 'ollama' as const };
    assert.equal(canSendNoteToAi(protectedNote, localWebGpu).allowed, true);
    assert.equal(canSendNoteToAi(protectedNote, localOllama).allowed, true);
  });

  it('keeps verified MLC 1.5B–8B model IDs in the WebGPU catalog (no uppercase Gemma typo)', () => {
    const gemma = WEBGPU_MODEL_CATALOG.find((m) => m.id.toLowerCase().includes('gemma'));
    assert.ok(gemma);
    assert.equal(gemma.id, 'gemma-2-2b-it-q4f16_1-MLC');
    assert.ok(WEBGPU_MODEL_CATALOG.some((m) => m.id === 'Qwen2.5-7B-Instruct-q4f16_1-MLC'));
    assert.ok(WEBGPU_MODEL_CATALOG.some((m) => m.id === 'Llama-3.1-8B-Instruct-q4f16_1-MLC'));
    assert.ok(WEBGPU_MODEL_CATALOG.some((m) => m.id === 'DeepSeek-R1-Distill-Qwen-7B-q4f16_1-MLC'));
    assert.ok(WEBGPU_MODEL_CATALOG.length >= 5);
  });
});

describe('AI RAG retriever & structured page extraction', () => {
  const folders: WorkspaceFolder[] = [
    { id: 'f-sec', name: 'Cybersegurança', createdAt: 1, parentId: null },
    { id: 'f-sec-web', name: 'Web AppSec', createdAt: 2, parentId: 'f-sec' },
    { id: 'f-cook', name: 'Receitas', createdAt: 3, parentId: null },
  ];
  const categories: WorkspaceCategory[] = [
    { id: 'c-labs', name: 'Labs', folderId: 'f-sec-web', createdAt: 1 },
  ];

  const notes: Note[] = [
    makeNote({
      id: 'n-owasp',
      title: 'OWASP Top 10 e SQL Injection',
      folderId: 'f-sec-web',
      content: 'SQL Injection ocorre quando dados não sanitizados entram em queries SQL. Use prepared statements.',
    }),
    makeNote({
      id: 'n-net',
      title: 'Redes TCP/IP',
      folderId: 'f-sec',
      content: 'Handshake TCP em três vias: SYN, SYN-ACK e ACK. Portas bem conhecidas vão de 0 a 1023.',
    }),
    makeNote({
      id: 'n-secret',
      title: 'Senhas e PIN privado',
      folderId: 'f-sec',
      content: 'Segredo confidencial sobre SQL Injection que jamais deve vazar para a nuvem.',
      lock: { algorithm: 'AES-GCM', iterations: 100000, salt: 's', iv: 'i', ciphertext: 'c' } as unknown as Note['lock'],
    }),
    makeNote({
      id: 'n-cake',
      title: 'Bolo de Cenoura',
      folderId: 'f-cook',
      content: 'Ingredientes: cenoura, ovos, açúcar e cobertura de chocolate.',
    }),
    makeNote({
      id: 'n-check',
      title: 'Checklist de Pentest',
      pageType: 'checklist',
      categoryId: 'c-labs',
      content: JSON.stringify({
        items: [
          { id: '1', text: 'Enumerar subdomínios com DNS', done: true },
          { id: '2', text: 'Testar SQL Injection no login', done: false },
        ],
      }),
    }),
  ];

  it('extracts plain text cleanly from checklist and flashcards JSON pages', () => {
    const checkText = extractNotePlainTextForAi(notes[4]);
    assert.match(checkText, /Enumerar subdomínios com DNS/);
    assert.match(checkText, /Testar SQL Injection no login/);

    const fcNote = makeNote({
      id: 'n-fc',
      title: 'Deck Redes',
      pageType: 'flashcards',
      content: JSON.stringify({
        cards: [{ id: 'c1', front: 'Porta HTTPS?', back: '443 TCP' }],
      }),
    });
    const fcText = extractNotePlainTextForAi(fcNote);
    assert.match(fcText, /Porta HTTPS\?/);
    assert.match(fcText, /443 TCP/);
  });

  it('ranks relevant notes inside folder subtree and respects PIN privacy', () => {
    const res = buildWorkspaceRagContext({
      query: 'como prevenir sql injection em queries',
      scope: 'folder',
      activeNote: null,
      activeFolderId: 'f-sec',
      notes,
      folders,
      categories,
      unlockedIds: new Set(['n-secret']),
      allowLockedNotes: false,
    });

    assert.equal(res.skippedLockedCount, 1);
    assert.ok(res.sources.length >= 2);
    assert.equal(res.sources[0].noteId, 'n-owasp');
    assert.ok(res.sources.some((s) => s.noteId === 'n-check'));
    assert.ok(!res.sources.some((s) => s.noteId === 'n-secret'));
    assert.ok(!res.sources.some((s) => s.noteId === 'n-cake'));
    assert.doesNotMatch(res.contextPrompt, /Segredo confidencial/);
  });

  it('finds what is written far into a long paragraph', () => {
    const long = `${'palavra comum '.repeat(150)}o segredo se chama jabuticaba`;
    const result = buildWorkspaceRagContext({
      query: 'jabuticaba',
      scope: 'workspace',
      activeNote: null,
      activeFolderId: null,
      notes: [makeNote({ id: 'long', title: 'Longa', content: `Começo.\n\n${long}\n\nFim.` })],
      folders: [],
      categories: [],
      unlockedIds: new Set(),
      allowLockedNotes: false,
    });
    assert.match(result.contextPrompt, /jabuticaba/);
  });

  describe('the open page', () => {
    const about = (content: string, query: string, maxChars: number, asked: string[] = []) => buildWorkspaceRagContext({
      query,
      asked,
      scope: 'note',
      activeNote: makeNote({ id: 'garden', title: 'Horta', content }),
      activeFolderId: null,
      notes: [],
      folders: [],
      categories: [],
      unlockedIds: new Set(),
      allowLockedNotes: false,
      maxChars,
    });
    const lines = Array.from({ length: 60 }, (_, i) => `Linha ${i}: as mudas são regadas cedo, antes de o sol esquentar a terra.`);

    it('goes whole when it fits', () => {
      const content = lines.join('\n\n');
      const res = about(content, 'quando regar?', content.length);
      assert.ok(res.contextPrompt.endsWith(content));
      assert.equal(res.partial, false);
    });

    it('goes in the parts that bear on the question when it does not, in the order they are read', () => {
      const content = [...lines, 'A jabuticabeira veio de Minas.', ...lines, 'Em 1987 plantaram a jabuticabeira.'].join('\n\n');
      const res = about(content, 'de onde veio a jabuticabeira, e em que ano?', 2000);
      assert.equal(res.partial, true);
      assert.ok(res.contextPrompt.length < 2400, `${res.contextPrompt.length} is over what fits`);
      const [from, year] = [res.contextPrompt.indexOf('veio de Minas'), res.contextPrompt.indexOf('Em 1987')];
      assert.ok(from > 0 && year > from, `${from} ${year}`);
      assert.deepEqual(res.sources.map((s) => s.noteId), ['garden']);
    });

    it('goes in the parts the talk is about when a question does not name them again', () => {
      const content = [...lines, 'A jabuticabeira veio com a tia Olga.', ...lines, 'A mangueira veio com o tio Rui.'].join('\n\n');
      const sent = (query: string, ...asked: string[]) => about(content, query, 950, asked).contextPrompt;
      assert.match(sent('e quem trouxe?', 'em que ano veio a jabuticabeira?'), /tia Olga/);
      assert.match(sent('tem certeza?', 'e quem trouxe?', 'em que ano veio a jabuticabeira?'), /tia Olga/);
      assert.match(sent('e a mangueira?', 'em que ano veio a jabuticabeira?'), /tio Rui/, 'what is asked now weighs more');
    });

    it('starts from its beginning when the question names nothing in it', () => {
      const res = about(lines.join('\n\n'), 'me faz um apanhado geral', 1500);
      assert.match(res.contextPrompt, /Linha 0:/);
      assert.doesNotMatch(res.contextPrompt, /Linha 59:/);
    });
  });

  it('includes unlocked protected notes only when allowLockedNotes is true', () => {
    const res = buildWorkspaceRagContext({
      query: 'segredo confidencial',
      scope: 'workspace',
      activeNote: null,
      activeFolderId: null,
      notes,
      folders,
      categories,
      unlockedIds: new Set(['n-secret']),
      allowLockedNotes: true,
    });
    assert.equal(res.skippedLockedCount, 0);
    assert.ok(res.sources.some((s) => s.noteId === 'n-secret'));

    // Still excluded if not unlocked in unlockedIds
    const lockedRes = buildWorkspaceRagContext({
      query: 'segredo confidencial',
      scope: 'workspace',
      activeNote: null,
      activeFolderId: null,
      notes,
      folders,
      categories,
      unlockedIds: new Set(),
      allowLockedNotes: true,
    });
    assert.equal(lockedRes.skippedLockedCount, 1);
    assert.ok(!lockedRes.sources.some((s) => s.noteId === 'n-secret'));
  });

  it('returns empty context for free scope', () => {
    const res = buildWorkspaceRagContext({
      query: 'qualquer pergunta',
      scope: 'free',
      activeNote: notes[0],
      activeFolderId: 'f-sec',
      notes,
      folders,
      categories,
      unlockedIds: new Set(),
      allowLockedNotes: false,
    });
    assert.equal(res.contextPrompt, '');
    assert.deepEqual(res.sources, []);
  });
});

describe('How much an engine takes at once', () => {
  it('fits the 4096 tokens of the engines at home, with an answer as long as the page', () => {
    // Portuguese takes a token for every 2.4 characters in the hungriest tokenizer of the catalogue.
    const tokens = (chars: number) => chars / 2.4;
    for (const provider of ['webgpu', 'ollama', 'lmstudio'] as const) {
      const room = aiRoom(normalizeAiConfig({ provider }));
      assert.ok(tokens(room.page * 2) < 3900, `${provider}: rewriting a page`);
      assert.ok(tokens(room.page + room.talk) < 3000, `${provider}: talking about one`);
    }
    for (const provider of ['gemini', 'openai'] as const) {
      assert.ok(aiRoom(normalizeAiConfig({ provider })).page >= 40_000);
    }
  });
});

describe('What an action on a page reads of it', () => {
  const read = (content: string, room = 100, pageType?: Note['pageType']) =>
    readPageForAi(makeNote({ id: 'p', content, pageType }), room);

  it('is all of it when it fits', () => {
    assert.deepEqual(read('Um texto.\n\n\n\nE outro.\n'), { text: 'Um texto.\n\nE outro.', share: 1, asWritten: true });
  });

  it('is as much as fits, and tells how much', () => {
    const { text, share, asWritten } = read('palavra '.repeat(50));
    assert.ok(text.length <= 100 && text.endsWith('palavra'), text);
    assert.ok(share > 0.2 && share <= 0.25, String(share));
    assert.equal(asWritten, false);
  });

  it('has the code and the cards of a page to the last one', () => {
    const code = `\`\`\`\n${'x = 1\n'.repeat(200)}\`\`\``;
    assert.deepEqual(read(code, 5000), { text: code, share: 1, asWritten: true });
    const cards = Array.from({ length: 200 }, (_, i) => ({ front: `Frente ${i}`, back: `Verso ${i}` }));
    assert.match(read(JSON.stringify({ cards }), 50_000, 'flashcards').text, /Verso 199$/);
  });

  it('tells when something of the page is not in the text', () => {
    assert.equal(read('Uma foto ![rim](media:abc) no meio').asWritten, false);
    assert.equal(read('Um link para [[Outra página]]').asWritten, false);
    assert.equal(read('{"columns":[{"title":"A fazer","cards":[]}]}', 100, 'kanban').asWritten, false);
  });
});

describe('What an engine is told of the chat so far', () => {
  const notes = [{ id: 'open' }, { id: 'shut', lock: { v: 1 } }] as unknown as Note[];
  const turn = (content: string, ...pages: string[]) => ({ role: 'user' as const, content, pages });
  const told = (turns: ReturnType<typeof turn>[], allowLockedNotes: boolean) =>
    chatHistory(turns, notes, allowLockedNotes).map((t) => t.content);

  it('leaves out what may come from a protected page, unless the engine may read one', () => {
    const turns = [turn('a', 'open'), turn('b', 'shut'), turn('c', 'open', 'shut'), turn('d')];
    assert.deepEqual(told(turns, false), ['a', 'd']);
    assert.deepEqual(told(turns, true), ['a', 'b', 'c', 'd']);
  });

  it('takes a page that is no longer there for a protected one: nobody can tell any more', () => {
    assert.deepEqual(told([turn('a', 'gone'), turn('b')], false), ['b']);
  });

  it('keeps to the last ones', () => {
    assert.deepEqual(told([...'0123456789'].map((n) => turn(n)), false), [...'23456789']);
  });

  it('is the newest of it that fits, from a question on', () => {
    const talk = (...said: string[]) => said.map((content, i) => ({ role: i % 2 ? 'assistant' as const : 'user' as const, content }));
    const fit = (room: number, ...said: string[]) => fitTalk(talk(...said), 'e agora?', room).map((t) => t.content).slice(0, -1);
    assert.deepEqual(fit(Infinity, 'um', 'dois', 'três', 'quatro'), ['um', 'dois', 'três', 'quatro']);
    assert.deepEqual(fit(12, 'um', 'dois', 'três', 'quatro'), ['três', 'quatro']);
    assert.deepEqual(fit(15, 'um', 'dois', 'três', 'quatro'), ['três', 'quatro'], 'an answer without its question stays out');
    assert.deepEqual(fit(20, 'resuma', 'uma resposta bem comprida'), ['resuma', 'uma respos']);
    assert.deepEqual(fit(20, 'resuma', '<think>uma resposta bem comprida</think>feito'), ['resuma', 'feito'], 'what the model thought stays out');
  });

  it('joins a question that got no answer to the next one: some models refuse two in a row', () => {
    const asked = (content: string) => ({ role: 'user' as const, content });
    assert.deepEqual(fitTalk([asked('Quem plantou?')], 'Tente de novo.', 100), [asked('Quem plantou?\n\nTente de novo.')]);
  });
});

describe('the passage an answer is about', () => {
  const at = (line: string, passage: string, now: string) => {
    const start = line.lastIndexOf(passage);
    return passageStart(line, now, start, start + passage.length);
  };

  it('is followed when the line is written in around it', () => {
    assert.equal(at('a casa e a casa', 'casa', 'a casa e a casa'), 11);
    assert.equal(at('a casa e a casa', 'casa', 'a casa e a casa nova'), 11);
    assert.equal(at('a casa e a casa', 'casa', 'Hoje, a casa e a casa'), 17);
    assert.equal(at('o sol e a casa', 'casa', 'Hoje, o sol e a casa nova'), 16);
  });

  it('is given up when it changed, or could be another alike', () => {
    assert.equal(at('o sol e a casa', 'casa', 'o sol e a cabana'), null);
    assert.equal(at('a casa e a casa', 'casa', 'Hoje, a casa e a casa nova'), null);
    assert.equal(at('a casa', 'casa', ''), null);
  });
});

describe('an answer that goes into a page', () => {
  const FENCE = '```';

  it('comes out of the code block some models wrap it in', () => {
    assert.equal(answerText(`${FENCE}markdown\n## Horta\n\n- alface\n${FENCE}\n`), '## Horta\n\n- alface');
    assert.equal(answerText(`${FENCE}md\r\nAlface.\r\n${FENCE}`), 'Alface.');
    const code = `Veja:\n\n${FENCE}js\nregar();\n${FENCE}\n\nFim.`;
    assert.equal(answerText(`${FENCE}markdown\n${code}\n${FENCE}`), code);
  });

  it('does so while it is still being written, or when it stopped half way', () => {
    assert.equal(answerText(`${FENCE}markdown\n## Horta\n\n- alf`), '## Horta\n\n- alf');
  });

  it('leaves out what the model thought before it, as Groq and LM Studio send it', () => {
    assert.equal(answerText('<think>\nHmm, uma horta.\n</think>\n\n## Horta'), '## Horta');
    assert.equal(answerText(`<think>\n\n</think>\n\n${FENCE}markdown\nAlface.\n${FENCE}`), 'Alface.');
    assert.equal(answerText('<think>\nHmm, uma'), '', 'it is still thinking');
    assert.equal(answerText('Use a tag <think> assim.'), 'Use a tag <think> assim.');
  });

  it('stays as it is when only a part of it is in a block, or when it is code', () => {
    for (const text of [
      '## Horta',
      `${FENCE}js\nregar();\n${FENCE}`,
      `${FENCE}\nregar();\n${FENCE}`,
      `Veja:\n${FENCE}markdown\n## Horta\n${FENCE}`,
      `${FENCE}markdown\n## Horta\n${FENCE}\n\nOu então:\n\n${FENCE}markdown\n# Horta\n${FENCE}`,
    ]) assert.equal(answerText(text), text);
  });
});

describe('Flashcards parser resilience', () => {
  it('takes no card from what the model thought first', () => {
    const cards = parseGeneratedFlashcards('<think>\nTalvez [{"front": "Rascunho?", "back": "Não."}]\n</think>\n[{"front": "O que rega a horta?", "back": "Água."}]');
    assert.deepEqual(cards.map((c) => c.front), ['O que rega a horta?']);
  });

  it('parses fenced JSON arrays with surrounding prose and deduplicates', () => {
    const raw = `Aqui estão os cartões solicitados:
\`\`\`json
[
  {"front": "O que é XSS?", "back": "Injeção de scripts maliciosos no navegador.", "tags": ["#web", "OWASP"]},
  {"front": "O que é  XSS?", "back": "Duplicado que deve ser ignorado."},
  {"pergunta": "Porta padrão SSH?", "resposta": "22/TCP", "tags": ["redes"]}
]
\`\`\`
Bons estudos!`;
    const cards = parseGeneratedFlashcards(raw);
    assert.equal(cards.length, 2);
    assert.equal(cards[0].front, 'O que é XSS?');
    assert.deepEqual(cards[0].tags, ['web', 'owasp']);
    assert.equal(cards[1].front, 'Porta padrão SSH?');
    assert.equal(cards[1].back, '22/TCP');
  });

  it('falls back to P:/R: and :: formats when LLM omits JSON', () => {
    const qa = `
**P:** O que significa CIA em segurança?
**R:** Confidencialidade, Integridade e Disponibilidade.

P: Qual protocolo traduz domínios em IPs?
R: DNS.
`;
    const parsedQa = parseGeneratedFlashcards(qa);
    assert.equal(parsedQa.length, 2);
    assert.match(parsedQa[0].back, /Confidencialidade/);

    const colon = `
- TLS :: Transport Layer Security
- CSRF :: Cross-Site Request Forgery
`;
    const parsedColon = parseGeneratedFlashcards(colon);
    assert.equal(parsedColon.length, 2);
    assert.equal(parsedColon[0].front, 'TLS');
    assert.equal(parsedColon[1].back, 'Cross-Site Request Forgery');
  });
});

describe('AI proxy SSRF & URL guard (desktop/ai-bridge.mjs)', () => {
  it('allows HTTPS for cloud and local/LAN HTTP only when allowLocalHttp is true', () => {
    assert.equal(validateAiBaseUrl('https://api.openai.com/v1/', false).ok, true);
    assert.equal(validateAiBaseUrl('http://api.openai.com/v1', false).ok, false);
    assert.equal(validateAiBaseUrl('http://127.0.0.1:11434/', true).ok, true);
    assert.equal(validateAiBaseUrl('http://localhost:1234/v1', true).ok, true);
    assert.equal(validateAiBaseUrl('http://192.168.1.50:11434', true).ok, true);
    assert.equal(validateAiBaseUrl('http://127.0.0.1:11434', false).ok, false);
  });

  it('blocks cloud metadata endpoints, link-local ranges, and non-HTTP schemes', () => {
    for (const bad of [
      'http://169.254.169.254/latest/meta-data',
      'https://169.254.169.254/computeMetadata/v1',
      'http://metadata.google.internal/computeMetadata/v1',
      'http://100.100.100.200/latest/meta-data',
      'file:///etc/passwd',
      'ftp://127.0.0.1/data',
      'not a url',
    ]) {
      assert.equal(validateAiBaseUrl(bad, true).ok, false, `should block ${bad}`);
    }
  });
});
