import type { BrowserSearchEngine } from './pageTypes';

export interface WebArticleResult {
  finalUrl: string;
  title: string;
  siteName: string;
  description: string;
  markdown: string;
  wordCount: number;
  readingMinutes: number;
}

export interface SearchEngineOption {
  id: BrowserSearchEngine;
  label: string;
  shortLabel: string;
  mode: 'in-app' | 'popup';
  description: string;
  buildUrl?: (query: string) => string;
}

export const SEARCH_ENGINE_OPTIONS: SearchEngineOption[] = [
  {
    id: 'duckduckgo',
    label: 'DuckDuckGo (Janela externa ↗)',
    shortLabel: 'DuckDuckGo',
    mode: 'popup',
    description: 'Buscador padrão com privacidade e atalhos (!g, !yt, !w) direto no navegador.',
    buildUrl: (q) => `https://duckduckgo.com/?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'google',
    label: 'Google (Janela externa ↗)',
    shortLabel: 'Google',
    mode: 'popup',
    description: 'Pesquisa Google completa.',
    buildUrl: (q) => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'bing',
    label: 'Bing (Janela externa ↗)',
    shortLabel: 'Bing',
    mode: 'popup',
    description: 'Pesquisa Microsoft Bing.',
    buildUrl: (q) => `https://www.bing.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'brave',
    label: 'Brave Search (Janela externa ↗)',
    shortLabel: 'Brave Search',
    mode: 'popup',
    description: 'Busca independente do Brave Search.',
    buildUrl: (q) => `https://search.brave.com/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'startpage',
    label: 'Startpage (Janela externa ↗)',
    shortLabel: 'Startpage',
    mode: 'popup',
    description: 'Resultados privados do Startpage.',
    buildUrl: (q) => `https://www.startpage.com/do/search?query=${encodeURIComponent(q)}`,
  },
  {
    id: 'ecosia',
    label: 'Ecosia (Janela externa ↗)',
    shortLabel: 'Ecosia',
    mode: 'popup',
    description: 'Buscador ecológico Ecosia.',
    buildUrl: (q) => `https://www.ecosia.org/search?q=${encodeURIComponent(q)}`,
  },
  {
    id: 'integrated',
    label: 'Busca Integrada (Sem CAPTCHA)',
    shortLabel: 'Integrada',
    mode: 'in-app',
    description: 'Combina Wikipedia PT/EN, DuckDuckGo Instant, OpenAlex e Hacker News via APIs oficiais.',
  },
  {
    id: 'wikipedia',
    label: 'Wikipedia PT/EN (No App)',
    shortLabel: 'Wikipedia',
    mode: 'in-app',
    description: 'Pesquisa direta na API oficial da Wikipedia em português e inglês.',
  },
  {
    id: 'academic',
    label: 'Acadêmico · OpenAlex (No App)',
    shortLabel: 'OpenAlex',
    mode: 'in-app',
    description: 'Artigos científicos, citações e publicações acadêmicas abertas no OpenAlex.',
  },
  {
    id: 'dev',
    label: 'Dev · SO, GitHub & HN (No App)',
    shortLabel: 'Dev & Código',
    mode: 'in-app',
    description: 'StackOverflow, repositórios do GitHub e Hacker News em tempo real.',
  },
];

export interface SearchResultItem {
  id: string;
  title: string;
  url: string;
  snippet: string;
  source: string;
}

export interface InstantAnswerData {
  heading: string;
  text: string;
  url: string;
  source: string;
}

export interface WebSearchResponse {
  ok: boolean;
  engine: string;
  query: string;
  instantAnswer: InstantAnswerData | null;
  results: SearchResultItem[];
  errors?: string[];
  error?: string;
}

export function getSearchEngineOption(id?: BrowserSearchEngine): SearchEngineOption {
  return SEARCH_ENGINE_OPTIONS.find((opt) => opt.id === id) || SEARCH_ENGINE_OPTIONS[0];
}

export function isDirectUrlInput(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (/^https?:\/\//i.test(trimmed)) return true;
  return !/\s/.test(trimmed) && /^[a-z0-9-]+(\.[a-z0-9-]+)+([/?#].*)?$/i.test(trimmed);
}

export function normalizeDirectUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (isDirectUrlInput(trimmed)) return `https://${trimmed}`;
  return '';
}

export function normalizeAddressInput(raw: string): string {
  return normalizeDirectUrl(raw);
}

export function openPopupBrowserWindow(url: string): boolean {
  if (!url) return false;
  const popup = window.open(url, '_blank', 'popup=yes,width=1120,height=780,noopener,noreferrer');
  if (!popup) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  return Boolean(popup);
}

export function buildRealEngineSearchUrl(
  query: string,
  engine: BrowserSearchEngine,
): string | null {
  const opt = getSearchEngineOption(engine);
  return opt.mode === 'popup' && opt.buildUrl ? opt.buildUrl(query) : null;
}

export function getEffectiveEngineLabel(
  opt: SearchEngineOption,
  isNativeHost: boolean,
): string {
  if (!isNativeHost || opt.mode !== 'popup') return opt.label;
  return `${opt.shortLabel} (Navegador integrado)`;
}

function resolveAbsoluteUrl(raw: string, baseUrl: string): string {
  const cleaned = raw.trim();
  if (!cleaned || /^(javascript:|data:|mailto:|tel:|#)/i.test(cleaned)) return '';
  try {
    const abs = new URL(cleaned, baseUrl).href;
    return /^https?:\/\//i.test(abs) ? abs : '';
  } catch {
    return '';
  }
}

function cleanText(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim();
}

function inlineChildrenToMarkdown(node: Node, baseUrl: string): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return (node.textContent ?? '').replace(/\s+/g, ' ');
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') return '\n';
  if (tag === 'img') {
    const src = resolveAbsoluteUrl(el.getAttribute('src') ?? '', baseUrl);
    if (!src) return '';
    const alt = cleanText(el.getAttribute('alt') || 'Imagem');
    return `![${alt}](${src})`;
  }
  if (tag === 'code' && el.parentElement?.tagName.toLowerCase() !== 'pre') {
    const txt = cleanText(el.textContent);
    return txt ? `\`${txt}\`` : '';
  }

  const inner = Array.from(el.childNodes)
    .map((c) => inlineChildrenToMarkdown(c, baseUrl))
    .join('');

  if (tag === 'strong' || tag === 'b') {
    const t = inner.trim();
    return t ? `**${t}**` : '';
  }
  if (tag === 'em' || tag === 'i') {
    const t = inner.trim();
    return t ? `*${t}*` : '';
  }
  if (tag === 'a') {
    const href = resolveAbsoluteUrl(el.getAttribute('href') ?? '', baseUrl);
    const label = inner.trim() || href;
    return href ? `[${label}](${href})` : label;
  }
  return inner;
}

/**
 * Extracts clean article Markdown from fetched raw HTML using DOMParser.
 */
export function extractReadableFromHtml(
  html: string,
  baseUrl: string,
  meta?: { title?: string; siteName?: string; description?: string },
): WebArticleResult {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  const docTitle =
    cleanText(doc.querySelector('meta[property="og:title"]')?.getAttribute('content')) ||
    cleanText(doc.querySelector('h1')?.textContent) ||
    cleanText(doc.title) ||
    meta?.title ||
    'Página Web';

  let fallbackHost = '';
  try {
    fallbackHost = new URL(baseUrl).hostname.replace(/^www\./, '');
  } catch {
    fallbackHost = '';
  }

  const siteName =
    cleanText(doc.querySelector('meta[property="og:site_name"]')?.getAttribute('content')) ||
    meta?.siteName ||
    fallbackHost;

  const description =
    cleanText(doc.querySelector('meta[name="description"]')?.getAttribute('content')) ||
    meta?.description ||
    '';

  const stripSelectors = [
    'script',
    'style',
    'noscript',
    'svg',
    'iframe',
    'nav',
    'footer',
    'header',
    'aside',
    'form',
    'button',
    '[aria-hidden="true"]',
    '.sidebar',
    '.nav',
    '.navbar',
    '.footer',
    '.cookie',
    '.ads',
  ];
  for (const sel of stripSelectors) {
    doc.querySelectorAll(sel).forEach((el) => el.remove());
  }

  const container =
    doc.querySelector('article') ||
    doc.querySelector('main') ||
    doc.querySelector('[role="main"]') ||
    doc.body;

  const blocks: string[] = [];
  const seenLines = new Set<string>();

  const pushBlock = (line: string) => {
    const trimmed = line.replace(/[ \t]+\n/g, '\n').trim();
    if (!trimmed) return;
    if (seenLines.has(trimmed) && trimmed.length < 180) return;
    seenLines.add(trimmed);
    blocks.push(trimmed);
  };

  if (container) {
    const nodes = container.querySelectorAll('h1, h2, h3, h4, p, blockquote, pre, ul, ol');
    nodes.forEach((el) => {
      const tag = el.tagName.toLowerCase();
      // Skip nested blocks inside blockquote/list already processed
      if ((tag === 'p' || tag === 'ul' || tag === 'ol') && el.closest('li, blockquote')) {
        return;
      }

      if (tag === 'h1' || tag === 'h2' || tag === 'h3' || tag === 'h4') {
        const txt = cleanText(el.textContent);
        if (!txt || (tag === 'h1' && txt === docTitle && blocks.length === 0)) return;
        const level = tag === 'h1' ? '#' : tag === 'h2' ? '##' : tag === 'h3' ? '###' : '####';
        pushBlock(`${level} ${txt}`);
        return;
      }

      if (tag === 'pre') {
        const codeText = (el.textContent ?? '').replace(/\n{3,}/g, '\n\n').trimEnd();
        if (codeText.trim()) {
          pushBlock(`\`\`\`\n${codeText}\n\`\`\``);
        }
        return;
      }

      if (tag === 'blockquote') {
        const quoteText = cleanText(el.textContent);
        if (quoteText) {
          pushBlock(`> ${quoteText}`);
        }
        return;
      }

      if (tag === 'ul' || tag === 'ol') {
        const items = Array.from(el.children)
          .filter((child) => child.tagName.toLowerCase() === 'li')
          .map((li, idx) => {
            const text = inlineChildrenToMarkdown(li, baseUrl).replace(/\s+/g, ' ').trim();
            if (!text) return '';
            return tag === 'ol' ? `${idx + 1}. ${text}` : `- ${text}`;
          })
          .filter(Boolean);
        if (items.length > 0) {
          pushBlock(items.join('\n'));
        }
        return;
      }

      if (tag === 'p') {
        const md = inlineChildrenToMarkdown(el, baseUrl).replace(/[ \t]{2,}/g, ' ').trim();
        if (md.length >= 2) {
          pushBlock(md);
        }
      }
    });
  }

  if (blocks.length === 0 && container) {
    const rawFallback = cleanText(container.textContent);
    if (rawFallback) {
      blocks.push(rawFallback);
    } else if (description) {
      blocks.push(description);
    }
  }

  const markdown = blocks.join('\n\n');
  const words = markdown.trim() ? markdown.trim().split(/\s+/).filter(Boolean).length : 0;
  const readingMinutes = Math.max(1, Math.round(words / 200));

  return {
    finalUrl: baseUrl,
    title: docTitle,
    siteName,
    description,
    markdown,
    wordCount: words,
    readingMinutes,
  };
}

export async function fetchWebArticle(url: string): Promise<WebArticleResult> {
  const res = await fetch('/__pore_web/extract', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Pore-Client': '1',
    },
    body: JSON.stringify({ url }),
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Reinicie o Pore.exe pela bandeja do sistema para ativar o servidor de leitura web local.',
    );
  }

  const json = (await res.json()) as {
    ok?: boolean;
    error?: string;
    finalUrl?: string;
    title?: string;
    siteName?: string;
    description?: string;
    html?: string;
  };

  if (!res.ok || !json.ok || typeof json.html !== 'string') {
    throw new Error(json.error || 'Não foi possível carregar este endereço.');
  }

  return extractReadableFromHtml(json.html, json.finalUrl || url, {
    title: json.title,
    siteName: json.siteName,
    description: json.description,
  });
}

export async function runInAppSearch(
  query: string,
  engine: BrowserSearchEngine = 'integrated',
): Promise<WebSearchResponse> {
  const res = await fetch('/__pore_web/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Pore-Client': '1',
    },
    body: JSON.stringify({ query, engine }),
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Reinicie o Pore.exe pela bandeja do sistema para ativar a busca web local.',
    );
  }

  const json = (await res.json()) as WebSearchResponse;
  if (!res.ok || !json.ok) {
    throw new Error(json.error || 'Não foi possível concluir a busca.');
  }
  return json;
}
