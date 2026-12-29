const DICTIONARY_STORAGE_KEY = 'pore.dictionary.v1';

export type WritingIssueCategory = 'spelling' | 'grammar' | 'style';

export interface WritingIssue {
  id: string;
  offset: number;
  length: number;
  original: string;
  message: string;
  category: WritingIssueCategory;
  suggestions: string[];
  source: 'offline' | 'grammar';
}

export function loadPersonalDictionary(): string[] {
  try {
    const raw = localStorage.getItem(DICTIONARY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
      .map((w) => w.trim().toLowerCase());
  } catch {
    return [];
  }
}

export function savePersonalDictionary(words: string[]): void {
  try {
    const unique = Array.from(
      new Set(words.map((w) => w.trim().toLowerCase()).filter(Boolean)),
    ).sort();
    localStorage.setItem(DICTIONARY_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    // ignore storage quota errors
  }
}

export function addWordToPersonalDictionary(word: string): string[] {
  const clean = word.trim().toLowerCase();
  if (!clean) return loadPersonalDictionary();
  const next = Array.from(new Set([...loadPersonalDictionary(), clean])).sort();
  savePersonalDictionary(next);
  return next;
}

export function removeWordFromPersonalDictionary(word: string): string[] {
  const clean = word.trim().toLowerCase();
  const next = loadPersonalDictionary().filter((w) => w !== clean);
  savePersonalDictionary(next);
  return next;
}

/**
 * Replaces code blocks, inline code, URLs, media: refs, Markdown directives, and formatting tags
 * with spaces of the exact same length so character offsets remain 1:1 with the source string.
 */
export function maskMarkdownProtectedSpans(content: string): string {
  const chars = content.split('');
  const blankRange = (start: number, end: number) => {
    for (let i = start; i < end; i += 1) {
      if (chars[i] !== '\n') chars[i] = ' ';
    }
  };

  const patterns = [
    /```[\s\S]*?```/g,
    /`[^`\n]+`/g,
    /\]\([^)\n]+\)/g,
    /https?:\/\/[^\s)>\]]+/gi,
    /media:media_[a-zA-Z0-9_]+/g,
    /:::[a-z0-9[\]-]*/gi,
    /\{\/?(?:cor|hl|sub|fonte|tam|sup|subscr|kbd|caps)(?::[^}\n]*)?\}/gi,
  ];

  for (const re of patterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(content)) !== null) {
      blankRange(m.index, m.index + m[0].length);
    }
  }

  return chars.join('');
}

const PT_SPELLING_MAP: Record<string, string> = {
  nao: 'não',
  voce: 'você',
  voces: 'vocês',
  tambem: 'também',
  entao: 'então',
  alem: 'além',
  porem: 'porém',
  alguem: 'alguém',
  ninguem: 'ninguém',
  amanha: 'amanhã',
  hoje_err: 'hoje',
  ate: 'até',
  ja: 'já',
  so: 'só',
  apos: 'após',
  atras: 'atrás',
  atraves: 'através',
  ortografico: 'ortográfico',
  ortografica: 'ortográfica',
  gramatica: 'gramática',
  gramaticais: 'gramaticais',
  configuracao: 'configuração',
  configuracoes: 'configurações',
  extensao: 'extensão',
  extensoes: 'extensões',
  extensçoes: 'extensões',
  pagina: 'página',
  paginas: 'páginas',
  subpagina: 'subpágina',
  subpaginas: 'subpáginas',
  otimo: 'ótimo',
  otima: 'ótima',
  pessimo: 'péssimo',
  pessima: 'péssima',
  possivel: 'possível',
  impossivel: 'impossível',
  necessario: 'necessário',
  necessaria: 'necessária',
  codigo: 'código',
  codigos: 'códigos',
  historico: 'histórico',
  historicos: 'históricos',
  memoria: 'memória',
  memorias: 'memórias',
  informacao: 'informação',
  informacoes: 'informações',
  anotacao: 'anotação',
  anotacoes: 'anotações',
  versao: 'versão',
  versoes: 'versões',
  conexao: 'conexão',
  conexoes: 'conexões',
  opcao: 'opção',
  opcoes: 'opções',
  funcao: 'função',
  funcoes: 'funções',
  acao: 'ação',
  acoes: 'ações',
  solucao: 'solução',
  solucoes: 'soluções',
  atencao: 'atenção',
  decisao: 'decisão',
  decisoes: 'decisões',
  questao: 'questão',
  questoes: 'questões',
  revisao: 'revisão',
  correcao: 'correção',
  correcoes: 'correções',
  sugestao: 'sugestão',
  sugestoes: 'sugestões',
  suggestoes: 'sugestões',
  opiniao: 'opinião',
  opinão: 'opinião',
  estao: 'estão',
  sao: 'são',
  serao: 'serão',
  farao: 'farão',
  terao: 'terão',
  rapido: 'rápido',
  rapida: 'rápida',
  facil: 'fácil',
  dificil: 'difícil',
  util: 'útil',
  inutil: 'inútil',
  unico: 'único',
  unica: 'única',
  ultimo: 'último',
  ultima: 'última',
  proximo: 'próximo',
  proxima: 'próxima',
  numero: 'número',
  numeros: 'números',
  titulo: 'título',
  titulos: 'títulos',
  texto_sem: 'texto',
  conteudo: 'conteúdo',
  conteudos: 'conteúdos',
  espaco: 'espaço',
  espacos: 'espaços',
  sessao_err: 'sessão',
  nivel: 'nível',
  niveis: 'níveis',
  automatico: 'automático',
  automatica: 'automática',
  especifico: 'específico',
  especifica: 'específica',
  pratico: 'prático',
  pratica: 'prática',
  basico: 'básico',
  basica: 'básica',
  publico: 'público',
  publica: 'pública',
  privacidade_ok: 'privacidade',
  seguranca: 'segurança',
  protecao: 'proteção',
  edicao: 'edição',
  criacao: 'criação',
  selecao: 'seleção',
  navegacao: 'navegação',
  busca_err: 'busca',
  organizacao: 'organização',
  sincronizacao: 'sincronização',
  criptografia_ok: 'criptografia',
  calculo: 'cálculo',
  calculos: 'cálculos',
  modulo: 'módulo',
  modulos: 'módulos',
  metodo: 'método',
  metodos: 'métodos',
  area: 'área',
  areas: 'áreas',
  serie: 'série',
  series: 'séries',
  horario: 'horário',
  horarios: 'horários',
  calendario: 'calendário',
  diario: 'diário',
  diaria: 'diária',
  padrao: 'padrão',
  padroes: 'padrões',
  cartao: 'cartão',
  cartoes: 'cartões',
  botão: 'botão',
  botoes: 'botões',
  midia: 'mídia',
  midias: 'mídias',
  audio: 'áudio',
  audios: 'áudios',
  video: 'vídeo',
  videos: 'vídeos',
  imagem_ok: 'imagem',
  exercicio: 'exercício',
  exercicios: 'exercícios',
  analise: 'análise',
  sintaxe_ok: 'sintaxe',
  variavel: 'variável',
  variaveis: 'variáveis',
  disponivel: 'disponível',
  indisponivel: 'indisponível',
  compativel: 'compatível',
  incompativel: 'incompatível',
  conseguis_ok: 'consegue',
  aplicarr: 'aplicar',
  fazer_err: 'fazer',
  entender_err: 'entender',
  poruqe: 'porque',
  porqe: 'porque',
  oque: 'o que',
  agentee: 'a gente',
  comigo_err: 'comigo',
  concordo_ok: 'concordo',
  sera: 'será',
  estao_ok: 'estão',
  familia: 'família',
  duvida: 'dúvida',
  duvidas: 'dúvidas',
  musica: 'música',
  musicas: 'músicas',
  coracao: 'coração',
  coracoes: 'corações',
  situacao: 'situação',
  situacoes: 'situações',
  relacao: 'relação',
  relacoes: 'relações',
  condicao: 'condição',
  condicoes: 'condições',
  direcao: 'direção',
  comunicacao: 'comunicação',
  producao: 'produção',
  educacao: 'educação',
  obrigatorio: 'obrigatório',
  obrigatoria: 'obrigatória',
  excecao: 'exceção',
  excessao: 'exceção',
  advinhar: 'adivinhar',
  previlegio: 'privilégio',
  impecilho: 'empecilho',
  sombrancelha: 'sobrancelha',
  beneficiente: 'beneficente',
  menas: 'menos',
  seje: 'seja',
  esteje: 'esteja',
  quizer: 'quiser',
  pesquiza: 'pesquisa',
  analizar: 'analisar',
  paralizar: 'paralisar',
  whatzap: 'WhatsApp',
  wazap: 'WhatsApp',
  bassicamente: 'basicamente',
  perimte: 'permite',
  cromium: 'Chromium',
  reletaiva: 'relativa',
  usabilidade_err: 'usabilidade',
  obrigado_err: 'obrigado',
  alguem_err: 'alguém',
  horario_err: 'horário',
  reuniao: 'reunião',
  decisoes_err: 'decisões',
  ideias_ok: 'ideias',
  sabado: 'sábado',
  terca: 'terça',
  quarta_err: 'quarta',
  obvio: 'óbvio',
  propio: 'próprio',
  proprio: 'próprio',
  talvez_err: 'talvez',
  comeco: 'começo',
  diferenca: 'diferença',
  experienca: 'experiência',
  experiencia: 'experiência',
  referencia: 'referência',
  consequencia: 'consequência',
  frequencia: 'frequência',
  importancia: 'importância',
  paciencia: 'paciência',
  presenca: 'presença',
  ausencia: 'ausência',
  ciencia: 'ciência',
  consciencia: 'consciência',
  emergencia: 'emergência',
  eficiencia: 'eficiência',
  inteligencia: 'inteligência',
  pendencia: 'pendência',
  preferencia: 'preferência',
  ocorrencia: 'ocorrência',
  sequencia: 'sequência',
};

const EN_SPELLING_MAP: Record<string, string> = {
  teh: 'the',
  recieve: 'receive',
  seperate: 'separate',
  definately: 'definitely',
  occured: 'occurred',
  untill: 'until',
  wich: 'which',
  becuase: 'because',
  beacuse: 'because',
  adress: 'address',
  langauge: 'language',
  speling: 'spelling',
  grammer: 'grammar',
  documnet: 'document',
};

function preserveCasing(original: string, target: string): string {
  if (!original || !target) return target;
  if (original === original.toUpperCase() && original.length > 1) {
    return target.toUpperCase();
  }
  const first = original.charAt(0);
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return target.charAt(0).toUpperCase() + target.slice(1);
  }
  return target;
}

export function analyzeTextOffline(
  content: string,
  lang: string,
  sessionIgnored: Set<string> = new Set(),
  personalDict?: readonly string[],
): WritingIssue[] {
  if (!content.trim()) return [];
  const masked = maskMarkdownProtectedSpans(content);
  const dict = new Set(personalDict ?? loadPersonalDictionary());
  const issues: WritingIssue[] = [];
  const seenOffsets = new Set<number>();

  const isEn = lang.toLowerCase().startsWith('en');
  const map = isEn ? EN_SPELLING_MAP : PT_SPELLING_MAP;

  // 1. Word-level spelling & accent checks
  const wordRegex = /\b([a-zA-ZÀ-ÿ]{2,})\b/g;
  let m: RegExpExecArray | null;
  while ((m = wordRegex.exec(masked)) !== null) {
    const original = m[1];
    const lower = original.toLowerCase();
    if (dict.has(lower) || sessionIgnored.has(lower)) continue;

    const mapped = map[lower];
    if (mapped && mapped !== lower) {
      seenOffsets.add(m.index);
      issues.push({
        id: `off-${m.index}-${original}`,
        offset: m.index,
        length: original.length,
        original,
        message: isEn ? `Possível erro de digitação: "${original}"` : `Ortografia/acentuação: "${original}"`,
        category: 'spelling',
        suggestions: [preserveCasing(original, mapped)],
        source: 'offline',
      });
      continue;
    }

    // Double final consonant typo in Portuguese (e.g., "aplicarr" -> "aplicar")
    if (!isEn && lower.length >= 4) {
      const dblMatch = lower.match(/^([a-záàâãéêíóôõúç]{2,})([bcdfghjklmnpqrstvwxz])\2$/i);
      if (dblMatch && dblMatch[2] !== 's') {
        const candidate = `${dblMatch[1]}${dblMatch[2]}`;
        seenOffsets.add(m.index);
        issues.push({
          id: `dbl-${m.index}-${original}`,
          offset: m.index,
          length: original.length,
          original,
          message: `Letra final duplicada em "${original}"`,
          category: 'spelling',
          suggestions: [preserveCasing(original, candidate)],
          source: 'offline',
        });
      }
    }
  }

  // 2. Repeated consecutive words ("de de", "o o")
  const repeatRegex = /\b([a-zA-ZÀ-ÿ]{2,})([ \t]+)\1\b/gi;
  while ((m = repeatRegex.exec(masked)) !== null) {
    if (seenOffsets.has(m.index)) continue;
    const whole = m[0];
    const word = m[1];
    if (dict.has(word.toLowerCase())) continue;
    issues.push({
      id: `rep-${m.index}`,
      offset: m.index,
      length: whole.length,
      original: whole,
      message: `Palavra repetida "${word}"`,
      category: 'grammar',
      suggestions: [word],
      source: 'offline',
    });
  }

  // 3. Space before punctuation ("palavra ,")
  const spacePunctRegex = /([a-zA-ZÀ-ÿ0-9])[ \t]+([,.;:!?])(?=\s|$)/g;
  while ((m = spacePunctRegex.exec(masked)) !== null) {
    const start = m.index + m[1].length;
    const len = m[0].length - m[1].length;
    issues.push({
      id: `sppunct-${start}`,
      offset: start,
      length: len,
      original: m[0].slice(m[1].length),
      message: 'Espaço extra antes da pontuação',
      category: 'style',
      suggestions: [m[2]],
      source: 'offline',
    });
  }

  // 4. Multiple consecutive spaces mid-sentence
  const multiSpaceRegex = /([^\s])[ \t]{2,}([^\s\n])/g;
  while ((m = multiSpaceRegex.exec(masked)) !== null) {
    const start = m.index + m[1].length;
    const len = m[0].length - m[1].length - m[2].length;
    issues.push({
      id: `ms-${start}`,
      offset: start,
      length: len,
      original: m[0].slice(m[1].length, m[0].length - m[2].length),
      message: 'Espaços duplicados entre palavras',
      category: 'style',
      suggestions: [' '],
      source: 'offline',
    });
  }

  // 5. Common Portuguese multi-word & agreement slips (instant offline rules)
  if (!isEn) {
    const ptPhrases: Array<{
      re: RegExp;
      message: string;
      category: WritingIssueCategory;
      suggest: (match: RegExpExecArray) => string;
    }> = [
      {
        re: /\b(concerteza)\b/gi,
        message: 'Escreve-se separado: "com certeza"',
        category: 'spelling',
        suggest: (mm) => preserveCasing(mm[1], 'com certeza'),
      },
      {
        re: /\b(derrepente)\b/gi,
        message: 'Escreve-se separado: "de repente"',
        category: 'spelling',
        suggest: (mm) => preserveCasing(mm[1], 'de repente'),
      },
      {
        re: /\b(porisso)\b/gi,
        message: 'Escreve-se separado: "por isso"',
        category: 'spelling',
        suggest: (mm) => preserveCasing(mm[1], 'por isso'),
      },
      {
        re: /\b(apartir)\b/gi,
        message: 'Escreve-se separado: "a partir"',
        category: 'spelling',
        suggest: (mm) => preserveCasing(mm[1], 'a partir'),
      },
      {
        re: /\b(a\s+n[ií]vel\s+de)\b/gi,
        message: 'Prefira "em nível de" ou "no âmbito de"',
        category: 'style',
        suggest: (mm) => preserveCasing(mm[1], 'em nível de'),
      },
      {
        re: /\b(agente)\s+(vai|foi|pode|tem|precisa|quer|fez|estava|esta|está|ia|era)\b/gi,
        message: 'Para sujeito coletivo, usa-se "a gente"',
        category: 'grammar',
        suggest: (mm) => `${preserveCasing(mm[1], 'a gente')} ${mm[2]}`,
      },
      {
        re: /\b(fazem)\s+(\d+|dois|duas|três|tres|quatro|cinco|muitos|vários|varios)\s+(anos|meses|dias|horas|semanas)\b/gi,
        message: 'O verbo "fazer" indicando tempo decorrido fica no singular ("faz")',
        category: 'grammar',
        suggest: (mm) => `${preserveCasing(mm[1], 'faz')} ${mm[2]} ${mm[3]}`,
      },
    ];

    for (const rule of ptPhrases) {
      let pm: RegExpExecArray | null;
      while ((pm = rule.re.exec(masked)) !== null) {
        const lowerFull = pm[0].trim().toLowerCase();
        if (dict.has(lowerFull) || sessionIgnored.has(lowerFull)) continue;
        if (issues.some((it) => pm!.index < it.offset + it.length && pm!.index + pm![0].length > it.offset)) {
          continue;
        }
        issues.push({
          id: `ptrule-${pm.index}`,
          offset: pm.index,
          length: pm[0].length,
          original: pm[0],
          message: rule.message,
          category: rule.category,
          suggestions: [rule.suggest(pm)],
          source: 'offline',
        });
      }
    }
  }

  return issues.sort((a, b) => a.offset - b.offset);
}

interface RawLtMatch {
  offset?: number;
  length?: number;
  message?: string;
  shortMessage?: string;
  replacements?: { value?: string }[];
  rule?: {
    id?: string;
    issueType?: string;
    category?: { id?: string; name?: string };
  };
}

export async function analyzeTextOnlineGrammar(
  content: string,
  lang: string,
  sessionIgnored: Set<string> = new Set(),
): Promise<{ ok: boolean; issues: WritingIssue[]; warning?: string }> {
  if (!content.trim()) return { ok: true, issues: [] };
  const masked = maskMarkdownProtectedSpans(content);
  const dict = new Set(loadPersonalDictionary());

  const res = await fetch('/__pore_web/grammar', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Pore-Client': '1',
    },
    body: JSON.stringify({
      text: masked,
      language: lang === 'auto' ? 'pt-BR' : lang,
    }),
  });

  const ctype = (res.headers.get('content-type') || '').toLowerCase();
  if (!ctype.includes('application/json')) {
    return {
      ok: false,
      issues: [],
      warning: 'A análise gramatical avançada precisa do servidor local do pore., que não respondeu.',
    };
  }

  const json = (await res.json()) as {
    ok?: boolean;
    error?: string;
    matches?: RawLtMatch[];
  };

  if (!json.ok || !Array.isArray(json.matches)) {
    return {
      ok: false,
      issues: [],
      warning: json.error || 'Análise gramatical online indisponível.',
    };
  }

  const issues: WritingIssue[] = [];
  for (let i = 0; i < json.matches.length; i += 1) {
    const match = json.matches[i];
    if (typeof match.offset !== 'number' || typeof match.length !== 'number' || match.length <= 0) {
      continue;
    }
    const original = content.slice(match.offset, match.offset + match.length);
    if (!original || /[`\n]/.test(original)) continue;
    const lower = original.trim().toLowerCase();
    if (dict.has(lower) || sessionIgnored.has(lower)) continue;

    const issueType = (match.rule?.issueType || '').toLowerCase();
    const catId = (match.rule?.category?.id || '').toLowerCase();
    const category: WritingIssueCategory =
      issueType === 'misspelling' || catId.includes('typo')
        ? 'spelling'
        : issueType === 'style' || catId.includes('style')
          ? 'style'
          : 'grammar';

    const suggestions = (match.replacements ?? [])
      .map((r) => (typeof r.value === 'string' ? r.value : ''))
      .filter(Boolean)
      .slice(0, 5);

    issues.push({
      id: `lt-${match.offset}-${i}`,
      offset: match.offset,
      length: match.length,
      original,
      message: match.shortMessage || match.message || 'Sugestão de gramática',
      category,
      suggestions,
      source: 'grammar',
    });
  }

  return { ok: true, issues };
}

export function applyIssueReplacement(
  content: string,
  issue: WritingIssue,
  replacement: string,
): string {
  if (
    issue.offset < 0 ||
    issue.offset + issue.length > content.length ||
    content.slice(issue.offset, issue.offset + issue.length) !== issue.original
  ) {
    return content;
  }
  return (
    content.slice(0, issue.offset) +
    replacement +
    content.slice(issue.offset + issue.length)
  );
}

export function applyAllUnambiguousIssues(
  content: string,
  issues: WritingIssue[],
): { content: string; appliedCount: number } {
  const sorted = [...issues]
    .filter((it) => it.suggestions.length > 0)
    .sort((a, b) => b.offset - a.offset);

  let next = content;
  let lastAppliedStart = Number.POSITIVE_INFINITY;
  let appliedCount = 0;

  for (const issue of sorted) {
    if (issue.offset + issue.length > lastAppliedStart) continue;
    const updated = applyIssueReplacement(next, issue, issue.suggestions[0]);
    if (updated !== next) {
      next = updated;
      lastAppliedStart = issue.offset;
      appliedCount += 1;
    }
  }

  return { content: next, appliedCount };
}

const proactiveGrammarCache = new Map<string, WritingIssue[]>();

export async function analyzeTextProactiveCached(
  content: string,
  lang: string,
  sessionIgnored: Set<string> = new Set(),
  allowOnline = true,
): Promise<WritingIssue[]> {
  const offline = analyzeTextOffline(content, lang, sessionIgnored);
  if (!allowOnline || !content.trim() || content.trim().length < 4) {
    return offline;
  }

  const normalizedKey = `${lang}::${content.slice(0, 6000)}`;
  let online = proactiveGrammarCache.get(normalizedKey);
  if (!online) {
    try {
      const res = await analyzeTextOnlineGrammar(content, lang, new Set());
      if (res.ok) {
        online = res.issues;
        if (proactiveGrammarCache.size >= 40) {
          const oldestKey = proactiveGrammarCache.keys().next().value;
          if (oldestKey) proactiveGrammarCache.delete(oldestKey);
        }
        proactiveGrammarCache.set(normalizedKey, online);
      } else {
        online = [];
      }
    } catch {
      online = [];
    }
  }

  const dict = new Set(loadPersonalDictionary());
  const merged = [...offline];
  for (const gm of online) {
    const key = gm.original.trim().toLowerCase();
    if (!key || dict.has(key) || sessionIgnored.has(key)) continue;
    const overlaps = merged.some(
      (it) => gm.offset < it.offset + it.length && gm.offset + gm.length > it.offset,
    );
    if (!overlaps) merged.push(gm);
  }
  return merged.sort((a, b) => a.offset - b.offset);
}
