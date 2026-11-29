import dns from 'node:dns/promises';
import net from 'node:net';

const MAX_WEB_BYTES = 6 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 10_000;
const GRAMMAR_TIMEOUT_MS = 8_000;

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const API_USER_AGENT = 'PoreNotes/1.0 (Desktop Knowledge Studio; local-first)';
const SEARCH_TIMEOUT_MS = 8_000;

export function isPrivateOrReservedIp(rawIp) {
  const ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;

  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice(7));
  }

  const ipv4Match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (ip === '::' || ip === '::1') return true;
  if (/^f[cd]/i.test(ip)) return true; // fc00::/7 ULA
  if (/^fe[89ab]/i.test(ip)) return true; // fe80::/10 link-local
  return false;
}

export async function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Error('URL inválida.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Apenas endereços HTTP ou HTTPS são permitidos.');
  }

  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new Error('Endereços locais ou internos não são permitidos.');
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error('IP privado ou reservado bloqueado.');
    }
    return parsed.href;
  }

  let resolved;
  try {
    resolved = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`Não foi possível resolver o domínio "${hostname}".`);
  }

  if (!Array.isArray(resolved) || resolved.length === 0) {
    throw new Error(`Domínio "${hostname}" sem endereço válido.`);
  }

  for (const entry of resolved) {
    if (isPrivateOrReservedIp(entry.address)) {
      throw new Error('Destino resolveu para endereço privado ou reservado.');
    }
  }

  return parsed.href;
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function decodeBasicEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function detectCharset(contentType, buf) {
  const ctMatch = String(contentType || '').match(/charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i);
  if (ctMatch?.[1]) {
    return ctMatch[1].toLowerCase();
  }
  const headSlice = buf.subarray(0, Math.min(buf.length, 4096)).toString('latin1');
  const metaMatch = headSlice.match(/<meta[^>]+charset\s*=\s*["']?([a-zA-Z0-9_-]+)/i);
  if (metaMatch?.[1]) {
    return metaMatch[1].toLowerCase();
  }
  return 'utf-8';
}

function decodeBufferWithCharset(buf, charset) {
  const normalized =
    charset === 'latin1' || charset === 'iso-8859-1'
      ? 'iso-8859-1'
      : charset === 'windows-1252' || charset === 'cp1252'
        ? 'windows-1252'
        : 'utf-8';
  try {
    return new TextDecoder(normalized).decode(buf);
  } catch {
    return new TextDecoder('utf-8').decode(buf);
  }
}

async function readStreamWithLimit(res, maxBytes) {
  if (!res.body) return Buffer.alloc(0);
  const reader = res.body.getReader();
  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel();
      } catch {
        // ignore cancel error
      }
      throw new Error('Página excedeu o limite de tamanho permitido (6 MB).');
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks);
}

export async function fetchSafePublicUrl(initialUrl, maxBytes = MAX_WEB_BYTES, timeoutMs = REQUEST_TIMEOUT_MS) {
  let currentUrl = await assertSafePublicUrl(initialUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const res = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': BROWSER_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8,*/*;q=0.5',
          'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
        },
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) {
          throw new Error('Redirecionamento sem destino.');
        }
        const nextUrl = new URL(location, currentUrl).href;
        currentUrl = await assertSafePublicUrl(nextUrl);
        continue;
      }

      const contentType = res.headers.get('content-type') || 'text/html; charset=utf-8';
      const buf = await readStreamWithLimit(res, maxBytes);
      const charset = detectCharset(contentType, buf);
      const text = decodeBufferWithCharset(buf, charset);

      return {
        finalUrl: currentUrl,
        status: res.status,
        contentType,
        text,
      };
    }
    throw new Error('Muitos redirecionamentos consecutivos.');
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new Error('Tempo limite esgotado ao carregar o site.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function extractMetaFallback(html, finalUrl) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const ogSiteMatch =
    html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:site_name["']/i);
  const descMatch =
    html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["']/i);

  let host = '';
  try {
    host = new URL(finalUrl).hostname.replace(/^www\./, '');
  } catch {
    host = '';
  }

  return {
    title: decodeBasicEntities(titleMatch?.[1]?.replace(/\s+/g, ' ').trim() || host),
    siteName: decodeBasicEntities(ogSiteMatch?.[1]?.trim() || host),
    description: decodeBasicEntities(descMatch?.[1]?.trim() || ''),
  };
}

function buildNavBridgeSnippet(finalUrl) {
  const safeBase = escapeHtmlAttr(finalUrl);
  return `<base href="${safeBase}" />
<style id="pore-proxy-scrollbar">::-webkit-scrollbar{width:8px;height:8px}::-webkit-scrollbar-thumb{background:rgba(128,128,128,.35);border-radius:99px}</style>
<script>
(function(){
  try { window.parent.postMessage({ type: 'pore-browser-loaded', url: ${JSON.stringify(finalUrl)}, title: document.title || '' }, '*'); } catch(e) {}
  document.addEventListener('DOMContentLoaded', function() {
    try { window.parent.postMessage({ type: 'pore-browser-loaded', url: ${JSON.stringify(finalUrl)}, title: document.title || '' }, '*'); } catch(e) {}
  });
  document.addEventListener('click', function(e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!a || a.hasAttribute('download')) return;
    var raw = a.getAttribute('href') || '';
    if (!raw || raw.charAt(0) === '#' || /^(javascript:|mailto:|tel:|data:|blob:)/i.test(raw)) return;
    try {
      var abs = new URL(raw, document.baseURI).href;
      if (!/^https?:\\/\\//i.test(abs)) return;
      e.preventDefault();
      window.parent.postMessage({ type: 'pore-browser-nav', url: abs }, '*');
      window.location.assign('/__pore_web/proxy?url=' + encodeURIComponent(abs));
    } catch(err) {}
  }, true);
  document.addEventListener('submit', function(e) {
    var form = e.target;
    if (!form || !form.tagName || form.tagName.toLowerCase() !== 'form') return;
    var method = (form.getAttribute('method') || 'get').toLowerCase();
    if (method !== 'get') return;
    try {
      var action = form.getAttribute('action') || document.baseURI;
      var target = new URL(action, document.baseURI);
      var fd = new FormData(form);
      fd.forEach(function(v, k) {
        if (typeof v === 'string') target.searchParams.set(k, v);
      });
      var abs = target.href;
      if (!/^https?:\\/\\//i.test(abs)) return;
      e.preventDefault();
      window.parent.postMessage({ type: 'pore-browser-nav', url: abs }, '*');
      window.location.assign('/__pore_web/proxy?url=' + encodeURIComponent(abs));
    } catch(err) {}
  }, true);
})();
</script>`;
}

function sendHtml(res, statusCode, html) {
  res.writeHead(statusCode, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(html);
}

export async function handleWebExtract(req, res, readJsonBody, sendJson) {
  try {
    const body = await readJsonBody(req);
    const url = typeof body?.url === 'string' ? body.url.trim() : '';
    if (!url) {
      sendJson(res, 400, { ok: false, error: 'URL vazia.' });
      return;
    }
    const fetched = await fetchSafePublicUrl(url);
    const meta = extractMetaFallback(fetched.text, fetched.finalUrl);
    sendJson(res, 200, {
      ok: true,
      finalUrl: fetched.finalUrl,
      status: fetched.status,
      contentType: fetched.contentType,
      title: meta.title,
      siteName: meta.siteName,
      description: meta.description,
      html: fetched.text,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível ler o site.';
    const code = /inválida|não são permitidos|privado|reservado/i.test(msg) ? 400 : 502;
    sendJson(res, code, { ok: false, error: msg });
  }
}

function isAntiBotResponse(status, htmlSlice) {
  const sample = String(htmlSlice || '').slice(0, 12_000).toLowerCase();
  const hasMarker =
    /cf-challenge|turnstile|anomaly-modal|g-recaptcha|hcaptcha|attention required|verify you are human|challenge-platform|are you a robot/i.test(
      sample,
    ) ||
    (/\bcloudflare\b/i.test(sample) && /\bcaptcha\b|\bchallenge\b|\bblocked\b/i.test(sample)) ||
    (/\bduckduckgo\b/i.test(sample) && /\bbots?\b|\bchallenge\b|\banomaly\b/i.test(sample));
  if (hasMarker) return true;
  if ((status === 403 || status === 429 || status === 503) && /\bcaptcha\b|\bbot\b|\bcloudflare\b|\bblocked\b/i.test(sample)) {
    return true;
  }
  return false;
}

export async function handleWebProxy(res, targetUrl) {
  try {
    if (!targetUrl) {
      sendHtml(
        res,
        400,
        '<!doctype html><html><body style="font-family:sans-serif;padding:24px;color:#555">Informe um endereço HTTP/HTTPS para abrir.</body></html>',
      );
      return;
    }

    const fetched = await fetchSafePublicUrl(targetUrl);
    const isHtml =
      /html|xhtml/i.test(fetched.contentType) || /<!doctype|<html|<body|<head/i.test(fetched.text.slice(0, 512));

    if (!isHtml) {
      const pre = `<!doctype html><html><head><meta charset="utf-8" /></head><body style="font-family:ui-monospace,monospace;padding:20px;white-space:pre-wrap;line-height:1.5">${escapeHtmlAttr(fetched.text)}</body></html>`;
      sendHtml(res, 200, pre);
      return;
    }

    if (isAntiBotResponse(fetched.status, fetched.text)) {
      const safeUrlAttr = escapeHtmlAttr(fetched.finalUrl);
      const safeUrlJson = JSON.stringify(fetched.finalUrl).replace(/</g, '\\u003c');
      sendHtml(
        res,
        200,
        `<!doctype html><html><head><meta charset="utf-8" /></head><body style="font-family:Inter,Segoe UI,sans-serif;padding:32px;color:#222;max-width:560px;margin:24px auto;line-height:1.6">
          <h2 style="margin:0 0 10px;font-size:17px">Site protegido contra leitura via proxy</h2>
          <p style="margin:0 0 14px;color:#555;font-size:14px">Este site solicitou verificação anti-robô (HTTP ${fetched.status}) ao ser carregado pelo proxy interno. O <strong>pore.</strong> não burla verificações.</p>
          <p style="margin:0 0 18px;color:#555;font-size:14px">Você pode abri-lo em uma janela real do navegador ou usar a busca integrada sem bloqueios na barra superior.</p>
          <div style="display:flex;gap:10px;flex-wrap:wrap">
            <button id="open-popup-btn" type="button" style="cursor:pointer;border:1px solid #222;background:#111;color:#fff;padding:9px 14px;border-radius:8px;font-size:13px;font-weight:600">Abrir em janela externa do navegador</button>
            <a href="${safeUrlAttr}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;border:1px solid #ccc;color:#222;text-decoration:none;padding:9px 14px;border-radius:8px;font-size:13px">Abrir no navegador padrão ↗</a>
          </div>
          <script>
            document.getElementById('open-popup-btn').addEventListener('click', function () {
              try {
                window.parent.postMessage({ type: 'pore-browser-open-popup', url: ${safeUrlJson} }, '*');
              } catch (e) {}
            });
          </script>
        </body></html>`,
      );
      return;
    }

    const snippet = buildNavBridgeSnippet(fetched.finalUrl);
    let html = fetched.text.replace(/<base\b[^>]*>/gi, '');
    if (/<head[^>]*>/i.test(html)) {
      html = html.replace(/<head[^>]*>/i, (m) => `${m}\n${snippet}`);
    } else if (/<html[^>]*>/i.test(html)) {
      html = html.replace(/<html[^>]*>/i, (m) => `${m}\n<head>${snippet}</head>`);
    } else {
      html = `<!doctype html><html><head>${snippet}</head><body>${html}</body></html>`;
    }

    sendHtml(res, 200, html);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Não foi possível carregar esta página.';
    sendHtml(
      res,
      502,
      `<!doctype html><html><body style="font-family:Inter,Segoe UI,sans-serif;padding:32px;color:#222;max-width:560px;margin:20px auto;line-height:1.6">
        <h2 style="margin:0 0 8px;font-size:17px">Não foi possível abrir o site no proxy</h2>
        <p style="margin:0 0 12px;color:#555;font-size:14px">${escapeHtmlAttr(msg)}</p>
        <p style="margin:0;color:#666;font-size:13px">Dica: experimente alternar para o modo <strong>Leitor</strong> na barra acima ou abrir no navegador externo.</p>
      </body></html>`,
    );
  }
}

export async function handleGrammarCheck(req, res, readJsonBody, sendJson) {
  try {
    const body = await readJsonBody(req);
    const rawText = typeof body?.text === 'string' ? body.text : '';
    const language = typeof body?.language === 'string' && body.language.trim() ? body.language.trim() : 'pt-BR';
    if (!rawText.trim()) {
      sendJson(res, 200, { ok: true, matches: [] });
      return;
    }
    const text = rawText.slice(0, 15_000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GRAMMAR_TIMEOUT_MS);
    try {
      const form = new URLSearchParams();
      form.set('text', text);
      form.set('language', language === 'auto' ? 'auto' : language);

      const upstream = await fetch('https://api.languagetool.org/v2/check', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8',
          Accept: 'application/json',
          'User-Agent': BROWSER_USER_AGENT,
        },
        body: form.toString(),
        signal: controller.signal,
      });
      if (!upstream.ok) {
        sendJson(res, 200, {
          ok: false,
          offline: true,
          error: `Serviço gramatical retornou HTTP ${upstream.status}. Usando revisão offline.`,
        });
        return;
      }
      const data = await upstream.json();
      sendJson(res, 200, {
        ok: true,
        matches: Array.isArray(data?.matches) ? data.matches : [],
      });
    } finally {
      clearTimeout(timer);
    }
  } catch {
    sendJson(res, 200, {
      ok: false,
      offline: true,
      error: 'Serviço gramatical online indisponível; usando revisão offline.',
    });
  }
}

function stripHtmlTags(raw) {
  return decodeBasicEntities(String(raw || '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

async function fetchJsonApi(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': API_USER_AGENT,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function searchWikipedia(query, lang = 'pt', limit = 6) {
  const endpoint = `https://${lang}.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query,
  )}&srlimit=${limit}&utf8=1&format=json`;
  const data = await fetchJsonApi(endpoint);
  const items = Array.isArray(data?.query?.search) ? data.query.search : [];
  return items
    .map((item) => {
      const title = String(item?.title || '').trim();
      if (!title) return null;
      const slug = encodeURIComponent(title.replace(/ /g, '_'));
      return {
        id: `wiki-${lang}-${item.pageid || slug}`,
        title,
        url: `https://${lang}.wikipedia.org/wiki/${slug}`,
        snippet: stripHtmlTags(item?.snippet || ''),
        source: lang === 'pt' ? 'Wikipedia PT' : 'Wikipedia EN',
      };
    })
    .filter(Boolean);
}

async function searchDdgInstant(query) {
  const endpoint = `https://api.duckduckgo.com/?q=${encodeURIComponent(
    query,
  )}&format=json&no_html=1&skip_disambig=1`;
  const data = await fetchJsonApi(endpoint);
  const instantAnswer =
    data?.AbstractText && String(data.AbstractText).trim()
      ? {
          heading: String(data.Heading || query).trim(),
          text: String(data.AbstractText).trim(),
          url: String(data.AbstractURL || '').trim(),
          source: String(data.AbstractSource || 'DuckDuckGo Instant Answer').trim(),
        }
      : null;

  const related = [];
  const pushTopic = (t) => {
    if (!t || typeof t !== 'object') return;
    if (Array.isArray(t.Topics)) {
      for (const sub of t.Topics) pushTopic(sub);
      return;
    }
    if (typeof t.FirstURL === 'string' && typeof t.Text === 'string' && t.FirstURL) {
      related.push({
        id: `ddg-${t.FirstURL}`,
        title: t.Text.split(' - ')[0].slice(0, 100),
        url: t.FirstURL,
        snippet: t.Text,
        source: 'DuckDuckGo Instant',
      });
    }
  };
  if (Array.isArray(data?.RelatedTopics)) {
    for (const item of data.RelatedTopics.slice(0, 6)) pushTopic(item);
  }
  return { instantAnswer, results: related.slice(0, 5) };
}

async function searchOpenAlex(query, perPage = 6) {
  const endpoint = `https://api.openalex.org/works?search=${encodeURIComponent(
    query,
  )}&per-page=${perPage}`;
  const data = await fetchJsonApi(endpoint);
  const works = Array.isArray(data?.results) ? data.results : [];
  return works
    .map((w) => {
      const title = String(w?.display_name || w?.title || '').trim();
      const targetUrl =
        w?.primary_location?.landing_page_url ||
        w?.open_access?.oa_url ||
        w?.doi ||
        w?.id ||
        '';
      if (!title || !targetUrl) return null;
      const year = w?.publication_year ? String(w.publication_year) : '';
      const authors = Array.isArray(w?.authorships)
        ? w.authorships
            .slice(0, 3)
            .map((a) => a?.author?.display_name)
            .filter(Boolean)
            .join(', ')
        : '';
      const venue = w?.primary_location?.source?.display_name || '';
      const cited = typeof w?.cited_by_count === 'number' ? ` · ${w.cited_by_count} citações` : '';
      const metaParts = [year, authors, venue].filter(Boolean).join(' · ');
      return {
        id: `oa-${w.id || title}`,
        title,
        url: String(targetUrl),
        snippet: `${metaParts}${cited}`.trim() || 'Publicação acadêmica indexada no OpenAlex.',
        source: 'OpenAlex',
      };
    })
    .filter(Boolean);
}

async function searchHackerNews(query, hits = 5) {
  const endpoint = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(
    query,
  )}&tags=story&hitsPerPage=${hits}`;
  const data = await fetchJsonApi(endpoint);
  const items = Array.isArray(data?.hits) ? data.hits : [];
  return items
    .map((hit) => {
      const url = hit?.url || (hit?.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : '');
      const title = String(hit?.title || '').trim();
      if (!title || !url) return null;
      const pts = typeof hit?.points === 'number' ? `${hit.points} pts` : '';
      const comments = typeof hit?.num_comments === 'number' ? `${hit.num_comments} comentários` : '';
      const author = hit?.author ? `por ${hit.author}` : '';
      return {
        id: `hn-${hit.objectID || url}`,
        title,
        url,
        snippet: [pts, comments, author].filter(Boolean).join(' · '),
        source: 'Hacker News',
      };
    })
    .filter(Boolean);
}

async function searchDevSources(query) {
  const soUrl = `https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&pagesize=5&q=${encodeURIComponent(
    query,
  )}`;
  const ghUrl = `https://api.github.com/search/repositories?q=${encodeURIComponent(
    query,
  )}&per_page=4`;
  const [soRes, ghRes, hnRes] = await Promise.allSettled([
    fetchJsonApi(soUrl),
    fetchJsonApi(ghUrl),
    searchHackerNews(query, 4),
  ]);

  const combined = [];
  if (soRes.status === 'fulfilled' && Array.isArray(soRes.value?.items)) {
    for (const q of soRes.value.items) {
      if (!q?.link || !q?.title) continue;
      const score = typeof q.score === 'number' ? `${q.score} votos` : '';
      const ans = typeof q.answer_count === 'number' ? `${q.answer_count} respostas` : '';
      const tags = Array.isArray(q.tags) ? q.tags.slice(0, 3).join(', ') : '';
      combined.push({
        id: `so-${q.question_id || q.link}`,
        title: decodeBasicEntities(q.title),
        url: q.link,
        snippet: [score, ans, tags].filter(Boolean).join(' · '),
        source: 'StackOverflow',
      });
    }
  }
  if (ghRes.status === 'fulfilled' && Array.isArray(ghRes.value?.items)) {
    for (const repo of ghRes.value.items) {
      if (!repo?.html_url || !repo?.full_name) continue;
      const stars = typeof repo.stargazers_count === 'number' ? `★ ${repo.stargazers_count}` : '';
      const lang = repo.language ? repo.language : '';
      const desc = repo.description ? String(repo.description).slice(0, 140) : '';
      combined.push({
        id: `gh-${repo.id || repo.html_url}`,
        title: repo.full_name,
        url: repo.html_url,
        snippet: [stars, lang, desc].filter(Boolean).join(' · '),
        source: 'GitHub',
      });
    }
  }
  if (hnRes.status === 'fulfilled') {
    combined.push(...hnRes.value);
  }
  return combined;
}

export async function handleWebSearch(req, res, readJsonBody, sendJson) {
  try {
    const body = await readJsonBody(req);
    const query = typeof body?.query === 'string' ? body.query.trim() : '';
    const engine = typeof body?.engine === 'string' ? body.engine.trim() : 'integrated';

    if (!query) {
      sendJson(res, 400, { ok: false, error: 'Informe um termo para pesquisar.' });
      return;
    }

    let instantAnswer = null;
    const results = [];
    const seenUrls = new Set();
    const errors = [];

    const pushUnique = (list) => {
      for (const item of list || []) {
        if (!item?.url || seenUrls.has(item.url)) continue;
        seenUrls.add(item.url);
        results.push(item);
      }
    };

    if (engine === 'wikipedia') {
      const [ptRes, enRes] = await Promise.allSettled([
        searchWikipedia(query, 'pt', 8),
        searchWikipedia(query, 'en', 5),
      ]);
      if (ptRes.status === 'fulfilled') pushUnique(ptRes.value);
      else errors.push('Wikipedia PT indisponível');
      if (enRes.status === 'fulfilled') pushUnique(enRes.value);
      else errors.push('Wikipedia EN indisponível');
    } else if (engine === 'academic') {
      const oaRes = await Promise.allSettled([searchOpenAlex(query, 10)]);
      if (oaRes[0].status === 'fulfilled') pushUnique(oaRes[0].value);
      else errors.push('OpenAlex indisponível');
    } else if (engine === 'dev') {
      const devItems = await searchDevSources(query);
      pushUnique(devItems);
    } else {
      const [ddgRes, wikiPtRes, oaRes, hnRes, wikiEnRes] = await Promise.allSettled([
        searchDdgInstant(query),
        searchWikipedia(query, 'pt', 5),
        searchOpenAlex(query, 4),
        searchHackerNews(query, 4),
        searchWikipedia(query, 'en', 3),
      ]);
      if (ddgRes.status === 'fulfilled') {
        instantAnswer = ddgRes.value.instantAnswer;
        pushUnique(ddgRes.value.results);
      } else {
        errors.push('DuckDuckGo Instant Answer indisponível');
      }
      if (wikiPtRes.status === 'fulfilled') pushUnique(wikiPtRes.value);
      else errors.push('Wikipedia PT indisponível');
      if (wikiEnRes.status === 'fulfilled') pushUnique(wikiEnRes.value);
      if (oaRes.status === 'fulfilled') pushUnique(oaRes.value);
      if (hnRes.status === 'fulfilled') pushUnique(hnRes.value);
    }

    sendJson(res, 200, {
      ok: true,
      engine,
      query,
      instantAnswer,
      results,
      errors,
    });
  } catch (err) {
    sendJson(res, 502, {
      ok: false,
      error: err instanceof Error ? err.message : 'Não foi possível concluir a pesquisa.',
    });
  }
}
