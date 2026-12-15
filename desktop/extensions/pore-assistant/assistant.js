(function () {
  if (window.__poreAssistantLoaded) return;
  window.__poreAssistantLoaded = true;

  const PT_MAP = {
    nao: 'não', voce: 'você', voces: 'vocês', tambem: 'também', entao: 'então',
    alem: 'além', porem: 'porém', alguem: 'alguém', ninguem: 'ninguém', amanha: 'amanhã',
    ate: 'até', ja: 'já', apos: 'após', atras: 'atrás', atraves: 'através',
    sera: 'será', otimo: 'ótimo', otima: 'ótima', pessimo: 'péssimo', possivel: 'possível',
    impossivel: 'impossível', necessario: 'necessário', codigo: 'código', historico: 'histórico',
    informacao: 'informação', anotacao: 'anotação', versao: 'versão', conexao: 'conexão',
    opcao: 'opção', opcoes: 'opções', funcao: 'função', acao: 'ação', solucao: 'solução',
    atencao: 'atenção', decisao: 'decisão', questao: 'questão', revisao: 'revisão',
    correcao: 'correção', sugestao: 'sugestão', sugestoes: 'sugestões', opiniao: 'opinião',
    estao: 'estão', sao: 'são', rapido: 'rápido', facil: 'fácil', dificil: 'difícil',
    util: 'útil', unico: 'único', ultimo: 'último', proximo: 'próximo', numero: 'número',
    titulo: 'título', conteudo: 'conteúdo', espaco: 'espaço', nivel: 'nível',
    basico: 'básico', publico: 'público', seguranca: 'segurança', protecao: 'proteção',
    horario: 'horário', reuniao: 'reunião', video: 'vídeo', audio: 'áudio',
    familia: 'família', duvida: 'dúvida', musica: 'música', coracao: 'coração',
    situacao: 'situação', relacao: 'relação', condicao: 'condição', obvio: 'óbvio',
    comeco: 'começo', diferenca: 'diferença', experiencia: 'experiência', ciencia: 'ciência',
    excecao: 'exceção', excessao: 'exceção', menas: 'menos', seje: 'seja', esteje: 'esteja',
    quizer: 'quiser', pesquiza: 'pesquisa', analizar: 'analisar', whatzap: 'WhatsApp',
    concerteza: 'com certeza', derrepente: 'de repente', porisso: 'por isso', apartir: 'a partir',
    bassicamente: 'basicamente', perimte: 'permite', cromium: 'Chromium', oque: 'o que'
  };

  const sessionIgnored = new Set();
  const grammarCache = new Map();
  const MAX_GRAMMAR_CACHE = 100;
  let shadowHost = null;
  let shadowRoot = null;
  let layer = null;
  let activeEl = null;
  let lastTypedAt = 0;
  let openKey = null;
  let closeTimer = null;
  let apiTimer = null;
  let rafId = null;
  let menuOpen = false;

  const SHADOW_CSS = `
    .pore-ext-layer {
      position: fixed;
      inset: 0;
      pointer-events: none;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    }
    .pore-ext-underline {
      position: fixed;
      height: 6px;
      padding: 0;
      margin: 0;
      border: none;
      background: transparent;
      pointer-events: auto;
      cursor: pointer;
      border-bottom: 2px solid #ef4444;
      border-radius: 1px;
    }
    .pore-ext-underline.is-grammar { border-bottom-color: #f59e0b; }
    .pore-ext-underline.is-style { border-bottom-color: #3b82f6; }
    .pore-ext-badge {
      position: fixed;
      min-width: 22px;
      height: 22px;
      padding: 0 6px;
      border-radius: 999px;
      border: 1px solid rgba(0, 0, 0, 0.16);
      background: #ffffff;
      color: #111827;
      font-size: 11px;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.18);
      pointer-events: auto;
      cursor: pointer;
    }
    .pore-ext-badge.is-clean { background: #10b981; color: #ffffff; border-color: #059669; }
    .pore-ext-badge.has-issues { background: #ef4444; color: #ffffff; border-color: #dc2626; }
    .pore-ext-popover {
      position: fixed;
      width: 260px;
      padding: 10px 12px;
      border-radius: 10px;
      border: 1px solid rgba(17, 24, 39, 0.14);
      background: #141416;
      color: #f4f4f5;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.35);
      pointer-events: auto;
      display: flex;
      flex-direction: column;
      gap: 8px;
      font-size: 12.5px;
    }
    .pore-ext-pop-head { display: flex; align-items: center; gap: 6px; font-size: 11px; }
    .pore-ext-cat {
      padding: 2px 6px;
      border-radius: 999px;
      font-weight: 600;
      background: rgba(239, 68, 68, 0.18);
      color: #fca5a5;
    }
    .pore-ext-cat.is-grammar { background: rgba(245, 158, 11, 0.18); color: #fcd34d; }
    .pore-ext-orig {
      color: #a1a1aa;
      text-decoration: line-through;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .pore-ext-msg { margin: 0; font-size: 12px; line-height: 1.4; color: #d4d4d8; }
    .pore-ext-fixes { display: flex; flex-wrap: wrap; gap: 6px; }
    .pore-ext-fix-btn {
      border: 1px solid rgba(16, 185, 129, 0.45);
      background: rgba(16, 185, 129, 0.16);
      color: #6ee7b7;
      padding: 4px 9px;
      border-radius: 7px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .pore-ext-fix-btn:hover { background: rgba(16, 185, 129, 0.28); }
    .pore-ext-foot {
      display: flex;
      align-items: center;
      gap: 10px;
      padding-top: 4px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
    }
    .pore-ext-link {
      border: none;
      background: transparent;
      padding: 0;
      color: #a1a1aa;
      font-size: 11px;
      cursor: pointer;
    }
    .pore-ext-link:hover { color: #ffffff; }
  `;

  // Privacy: the online check sends the field's text to api.languagetool.org.
  // It is OFF by default and only runs on sites the person explicitly enabled
  // (stored in the extension's own storage, never in the page's localStorage).
  const ONLINE_SITES_KEY = 'poreAssistantOnlineSites';
  const siteKey = location.hostname.toLowerCase();
  let onlineAllowedHere = false;
  const extStorage =
    typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local ? chrome.storage.local : null;

  if (extStorage) {
    try {
      extStorage.get(ONLINE_SITES_KEY, (data) => {
        const sites = (data && data[ONLINE_SITES_KEY]) || {};
        onlineAllowedHere = sites[siteKey] === true;
        if (onlineAllowedHere && activeEl) scheduleDeepCheck(activeEl);
      });
    } catch {}
  }

  function setOnlineAllowedHere(allowed) {
    onlineAllowedHere = allowed;
    if (!allowed) grammarCache.clear();
    if (!extStorage) return;
    try {
      extStorage.get(ONLINE_SITES_KEY, (data) => {
        const sites = Object.assign({}, (data && data[ONLINE_SITES_KEY]) || {});
        if (allowed) sites[siteKey] = true;
        else delete sites[siteKey];
        const next = {};
        next[ONLINE_SITES_KEY] = sites;
        extStorage.set(next);
      });
    } catch {}
  }

  const SENSITIVE_AUTOCOMPLETE = /\b(cc-|one-time-code|current-password|new-password|username|email|tel)/i;
  const SENSITIVE_NAME = /(senha|password|passwd|token|otp|cvv|cvc|card|cartao|cartão|cpf|cnpj|iban|pin\b)/i;

  function isSensitiveField(el) {
    const ac = el.getAttribute('autocomplete') || '';
    if (SENSITIVE_AUTOCOMPLETE.test(ac)) return true;
    const hint = [el.getAttribute('name'), el.id, el.getAttribute('aria-label'), el.getAttribute('placeholder')]
      .filter(Boolean)
      .join(' ');
    return SENSITIVE_NAME.test(hint);
  }

  function buildOnlineToggle() {
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'pore-ext-link';
    if (!extStorage) {
      toggle.textContent = 'Revisão online indisponível';
      toggle.disabled = true;
      return toggle;
    }
    toggle.textContent = onlineAllowedHere
      ? 'Desligar revisão online neste site'
      : 'Ligar revisão online neste site';
    toggle.title = onlineAllowedHere
      ? 'O texto deixa de ser enviado ao LanguageTool neste site.'
      : 'Envia o texto digitado neste site para api.languagetool.org para uma revisão mais completa.';
    toggle.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      setOnlineAllowedHere(!onlineAllowedHere);
      menuOpen = false;
      if (onlineAllowedHere && activeEl) scheduleDeepCheck(activeEl);
      render();
    });
    return toggle;
  }

  function ensureLayer() {
    if (layer && layer.isConnected && shadowHost && shadowHost.isConnected) return layer;
    shadowHost = document.createElement('div');
    Object.assign(shadowHost.style, {
      all: 'initial',
      position: 'fixed',
      inset: '0',
      pointerEvents: 'none',
      zIndex: '2147483640',
    });
    shadowRoot = shadowHost.attachShadow({ mode: 'closed' });
    const styleEl = document.createElement('style');
    styleEl.textContent = SHADOW_CSS;
    layer = document.createElement('div');
    layer.className = 'pore-ext-layer';
    shadowRoot.append(styleEl, layer);
    document.documentElement.appendChild(shadowHost);
    return layer;
  }

  function isEditableTarget(el) {
    if (!el || !(el instanceof HTMLElement)) return false;
    if (el === shadowHost || el.closest('.pore-ext-layer')) return false;
    if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled;
    if (el instanceof HTMLInputElement) {
      const t = (el.type || 'text').toLowerCase();
      return !el.readOnly && !el.disabled && (t === 'text' || t === 'search');
    }
    return el.isContentEditable && el.getAttribute('role') !== 'combobox';
  }

  function preserveCase(orig, target) {
    if (!orig) return target;
    if (orig === orig.toUpperCase() && orig.length > 1) return target.toUpperCase();
    const f = orig.charAt(0);
    if (f === f.toUpperCase() && f !== f.toLowerCase()) {
      return target.charAt(0).toUpperCase() + target.slice(1);
    }
    return target;
  }

  function analyzeOffline(text) {
    if (!text || !text.trim()) return [];
    const issues = [];
    const wordRe = /\b([a-zA-ZÀ-ÿ]{2,})\b/g;
    let m;
    while ((m = wordRe.exec(text)) !== null) {
      const orig = m[1];
      const lower = orig.toLowerCase();
      if (sessionIgnored.has(lower)) continue;
      const fix = PT_MAP[lower];
      if (fix && fix !== lower) {
        issues.push({
          id: 'ext-' + m.index + '-' + orig,
          offset: m.index,
          length: orig.length,
          original: orig,
          message: 'Sugestão de ortografia/acentuação',
          category: 'spelling',
          suggestions: [preserveCase(orig, fix)],
        });
      }
    }
    const repRe = /\b([a-zA-ZÀ-ÿ]{2,})([ \t]+)\1\b/gi;
    while ((m = repRe.exec(text)) !== null) {
      if (sessionIgnored.has(m[1].toLowerCase())) continue;
      issues.push({
        id: 'extrep-' + m.index,
        offset: m.index,
        length: m[0].length,
        original: m[0],
        message: 'Palavra repetida "' + m[1] + '"',
        category: 'grammar',
        suggestions: [m[1]],
      });
    }
    return issues;
  }

  function collectDomText(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const nodes = [];
    let text = '';
    let n;
    while ((n = walker.nextNode())) {
      const val = n.nodeValue || '';
      if (!val) continue;
      const start = text.length;
      text += val;
      nodes.push({ node: n, start: start, end: text.length });
    }
    return { text: text, nodes: nodes };
  }

  function getSpanRectsForEditable(root, nodes, offset, length) {
    const startEntry = nodes.find((x) => x.end > offset && x.start <= offset);
    const endEntry = nodes.find((x) => x.end >= offset + length && x.start < offset + length);
    if (!startEntry || !endEntry) return [];
    try {
      const range = document.createRange();
      range.setStart(startEntry.node, Math.max(0, offset - startEntry.start));
      range.setEnd(endEntry.node, Math.max(0, offset + length - endEntry.start));
      const box = root.getBoundingClientRect();
      return Array.from(range.getClientRects()).filter(
        (r) => r.width >= 2 && r.height >= 2 && r.bottom >= box.top && r.top <= box.bottom,
      );
    } catch {
      return [];
    }
  }

  let spanMirror = null;
  function getSpanRectsForControl(el, offset, length) {
    if (!spanMirror) {
      const div = document.createElement('div');
      Object.assign(div.style, {
        position: 'fixed', top: '-9999px', left: '-9999px', visibility: 'hidden',
        pointerEvents: 'none', boxSizing: 'border-box', border: '0', margin: '0',
      });
      const before = document.createTextNode('');
      const mark = document.createElement('span');
      const markTxt = document.createTextNode('');
      mark.appendChild(markTxt);
      div.append(before, mark);
      document.documentElement.appendChild(div);
      spanMirror = { div: div, before: before, mark: mark, markTxt: markTxt };
    }
    const cs = window.getComputedStyle(el);
    [
      'fontFamily', 'fontSize', 'fontWeight', 'letterSpacing', 'lineHeight',
      'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'textAlign',
    ].forEach((p) => { spanMirror.div.style[p] = cs[p]; });
    spanMirror.div.style.whiteSpace = el instanceof HTMLInputElement ? 'pre' : 'pre-wrap';
    spanMirror.div.style.wordBreak = cs.wordBreak || 'normal';
    spanMirror.div.style.overflowWrap = cs.overflowWrap || 'break-word';
    spanMirror.div.style.width = el.clientWidth + 'px';

    spanMirror.before.nodeValue = el.value.slice(0, offset);
    spanMirror.markTxt.nodeValue = el.value.slice(offset, offset + length);

    const mRect = spanMirror.div.getBoundingClientRect();
    const box = el.getBoundingClientRect();
    const vl = box.left + el.clientLeft;
    const vt = box.top + el.clientTop;
    return Array.from(spanMirror.mark.getClientRects())
      .map((r) => ({
        left: vl + (r.left - mRect.left) - el.scrollLeft,
        top: vt + (r.top - mRect.top) - el.scrollTop,
        width: r.width,
        height: r.height,
      }))
      .filter((r) => r.width >= 2 && r.top + r.height >= vt && r.top <= vt + el.clientHeight);
  }

  function applyReplacement(el, nodes, issue, replacement) {
    if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const next = el.value.slice(0, issue.offset) + replacement + el.value.slice(issue.offset + issue.length);
      if (setter) setter.call(el, next);
      else el.value = next;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      const pos = issue.offset + replacement.length;
      try { el.focus(); el.setSelectionRange(pos, pos); } catch {}
      return;
    }

    const startEntry = nodes.find((x) => x.end > issue.offset && x.start <= issue.offset);
    const endEntry = nodes.find((x) => x.end >= issue.offset + issue.length && x.start < issue.offset + issue.length);
    if (!startEntry || !endEntry) return;
    try {
      const range = document.createRange();
      range.setStart(startEntry.node, Math.max(0, issue.offset - startEntry.start));
      range.setEnd(endEntry.node, Math.max(0, issue.offset + issue.length - endEntry.start));
      const sel = window.getSelection();
      if (!sel) return;
      el.focus();
      sel.removeAllRanges();
      sel.addRange(range);
      if (!document.execCommand('insertText', false, replacement)) {
        range.deleteContents();
        range.insertNode(document.createTextNode(replacement));
      }
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } catch {}
  }

  function render() {
    const host = ensureLayer();
    host.textContent = '';
    if (!activeEl || !isEditableTarget(activeEl) || !activeEl.isConnected) return;

    const isControl = activeEl instanceof HTMLTextAreaElement || activeEl instanceof HTMLInputElement;
    const domCollected = isControl ? null : collectDomText(activeEl);
    const text = isControl ? activeEl.value : domCollected.text;
    const offline = analyzeOffline(text);
    const online = (grammarCache.get(text) || []).filter(
      (gm) => !sessionIgnored.has(gm.original.toLowerCase()) &&
        !offline.some((o) => gm.offset < o.offset + o.length && gm.offset + gm.length > o.offset),
    );
    const issues = offline.concat(online).sort((a, b) => a.offset - b.offset);

    const box = activeEl.getBoundingClientRect();
    if (box.width < 40 || box.height < 18) return;

    const recentlyTyped = Date.now() - lastTypedAt < 650;
    const selStart = isControl && activeEl.selectionStart === activeEl.selectionEnd ? activeEl.selectionStart : -1;

    let openIssueObj = null;

    issues.forEach((issue) => {
      if (isControl && recentlyTyped && selStart >= issue.offset && selStart <= issue.offset + issue.length) {
        return;
      }
      const rects = isControl
        ? getSpanRectsForControl(activeEl, issue.offset, issue.length)
        : getSpanRectsForEditable(activeEl, domCollected.nodes, issue.offset, issue.length);
      if (!rects.length) return;

      const key = issue.id;
      rects.forEach((r) => {
        const u = document.createElement('button');
        u.type = 'button';
        u.className = 'pore-ext-underline is-' + issue.category;
        u.style.left = r.left + 'px';
        u.style.top = (r.top + r.height - 3) + 'px';
        u.style.width = Math.max(8, r.width) + 'px';
        u.addEventListener('mousedown', (e) => e.preventDefault());
        u.addEventListener('mouseenter', () => {
          if (closeTimer) clearTimeout(closeTimer);
          openKey = key;
          render();
        });
        u.addEventListener('mouseleave', () => {
          closeTimer = setTimeout(() => { openKey = null; render(); }, 250);
        });
        u.addEventListener('click', (e) => {
          if (!e.isTrusted) return;
          e.stopPropagation();
          if (closeTimer) clearTimeout(closeTimer);
          openKey = key;
          render();
        });
        host.appendChild(u);
      });

      if (openKey === key) {
        openIssueObj = { issue: issue, anchor: rects[0] };
      }
    });

    if (text.trim().length > 0) {
      const badge = document.createElement('button');
      badge.type = 'button';
      badge.className = 'pore-ext-badge ' + (issues.length ? 'has-issues' : 'is-clean');
      badge.style.left = Math.min(window.innerWidth - 36, box.right - 28) + 'px';
      badge.style.top = Math.min(window.innerHeight - 32, Math.max(8, box.bottom - 24)) + 'px';
      badge.textContent = issues.length ? String(issues.length) : '✓';
      badge.addEventListener('mousedown', (e) => e.preventDefault());
      badge.addEventListener('click', (e) => {
        if (!e.isTrusted) return;
        if (issues.length) {
          menuOpen = false;
          openKey = openKey === issues[0].id ? null : issues[0].id;
        } else {
          openKey = null;
          menuOpen = !menuOpen;
        }
        render();
      });
      host.appendChild(badge);

      if (menuOpen && !openIssueObj) {
        const menu = document.createElement('div');
        menu.className = 'pore-ext-popover';
        menu.style.left = Math.max(10, Math.min(window.innerWidth - 270, box.right - 260)) + 'px';
        const menuBelow = box.bottom + 90 < window.innerHeight;
        menu.style.top = (menuBelow ? box.bottom + 6 : Math.max(10, box.bottom - 110)) + 'px';
        menu.addEventListener('mousedown', (e) => e.preventDefault());
        const status = document.createElement('p');
        status.className = 'pore-ext-msg';
        status.textContent = onlineAllowedHere
          ? 'Revisão online ligada neste site (LanguageTool).'
          : 'Só revisão local neste site. Nada é enviado para fora.';
        const menuFoot = document.createElement('div');
        menuFoot.className = 'pore-ext-foot';
        menuFoot.appendChild(buildOnlineToggle());
        menu.append(status, menuFoot);
        host.appendChild(menu);
      }
    }

    if (openIssueObj) {
      const pop = document.createElement('div');
      pop.className = 'pore-ext-popover';
      const a = openIssueObj.anchor;
      pop.style.left = Math.max(10, Math.min(window.innerWidth - 270, a.left)) + 'px';
      const preferBelow = a.top + a.height + 140 < window.innerHeight;
      pop.style.top = (preferBelow ? a.top + a.height + 6 : Math.max(10, a.top - 125)) + 'px';
      pop.addEventListener('mousedown', (e) => e.preventDefault());
      pop.addEventListener('mouseenter', () => { if (closeTimer) clearTimeout(closeTimer); });
      pop.addEventListener('mouseleave', () => {
        closeTimer = setTimeout(() => { openKey = null; render(); }, 250);
      });

      const head = document.createElement('div');
      head.className = 'pore-ext-pop-head';
      const cat = document.createElement('span');
      cat.className = 'pore-ext-cat is-' + openIssueObj.issue.category;
      cat.textContent = openIssueObj.issue.category === 'grammar' ? 'Gramática' : 'Ortografia';
      const orig = document.createElement('span');
      orig.className = 'pore-ext-orig';
      orig.textContent = openIssueObj.issue.original;
      head.append(cat, orig);

      const msg = document.createElement('p');
      msg.className = 'pore-ext-msg';
      msg.textContent = openIssueObj.issue.message;

      const fixes = document.createElement('div');
      fixes.className = 'pore-ext-fixes';
      openIssueObj.issue.suggestions.slice(0, 4).forEach((s) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'pore-ext-fix-btn';
        b.textContent = s;
        b.addEventListener('click', (e) => {
          if (!e.isTrusted) return;
          openKey = null;
          applyReplacement(activeEl, domCollected ? domCollected.nodes : [], openIssueObj.issue, s);
          scheduleRender();
        });
        fixes.appendChild(b);
      });

      const foot = document.createElement('div');
      foot.className = 'pore-ext-foot';
      const ign = document.createElement('button');
      ign.type = 'button';
      ign.className = 'pore-ext-link';
      ign.textContent = 'Ignorar';
      ign.addEventListener('click', (e) => {
        if (!e.isTrusted) return;
        sessionIgnored.add(openIssueObj.issue.original.toLowerCase());
        openKey = null;
        render();
      });
      foot.appendChild(ign);
      foot.appendChild(buildOnlineToggle());

      pop.append(head, msg, fixes, foot);
      host.appendChild(pop);
    }
  }

  function scheduleRender() {
    if (rafId) cancelAnimationFrame(rafId);
    rafId = requestAnimationFrame(() => {
      rafId = null;
      render();
    });
  }

  function scheduleDeepCheck(el) {
    if (!onlineAllowedHere || isSensitiveField(el)) return;
    const text = (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement)
      ? el.value
      : (el.innerText || '');
    if (!text || text.trim().length < 5 || grammarCache.has(text)) return;
    if (apiTimer) clearTimeout(apiTimer);
    apiTimer = setTimeout(() => {
      // The person may have switched the online review off while this was pending.
      if (!onlineAllowedHere || isSensitiveField(el)) return;
      const form = new URLSearchParams();
      form.set('text', text.slice(0, 6000));
      form.set('language', 'pt-BR');
      fetch('https://api.languagetool.org/v2/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
        body: form.toString(),
      })
        .then((r) => r.ok ? r.json() : null)
        .then((data) => {
          if (!data || !Array.isArray(data.matches)) return;
          const mapped = data.matches
            .filter((m) => typeof m.offset === 'number' && typeof m.length === 'number' && m.length > 0)
            .map((m, idx) => ({
              id: 'lt-' + m.offset + '-' + idx,
              offset: m.offset,
              length: m.length,
              original: text.slice(m.offset, m.offset + m.length),
              message: m.shortMessage || m.message || 'Sugestão gramatical',
              category: (m.rule && m.rule.issueType === 'misspelling') ? 'spelling' : 'grammar',
              suggestions: (m.replacements || []).map((x) => x.value).filter(Boolean).slice(0, 4),
            }))
            .filter((x) => x.original && x.suggestions.length > 0);
          if (grammarCache.size >= MAX_GRAMMAR_CACHE) {
            grammarCache.delete(grammarCache.keys().next().value);
          }
          grammarCache.set(text, mapped);
          scheduleRender();
        })
        .catch(() => {});
    }, 850);
  }

  document.addEventListener('focusin', (e) => {
    if (!e.isTrusted) return;
    if (isEditableTarget(e.target)) {
      if (activeEl !== e.target) menuOpen = false;
      activeEl = e.target;
      scheduleRender();
      scheduleDeepCheck(activeEl);
    }
  }, true);

  document.addEventListener('input', (e) => {
    if (!e.isTrusted) return;
    if (isEditableTarget(e.target)) {
      activeEl = e.target;
      lastTypedAt = Date.now();
      scheduleRender();
      setTimeout(scheduleRender, 680);
      scheduleDeepCheck(activeEl);
    }
  }, true);

  window.addEventListener('scroll', scheduleRender, true);
  window.addEventListener('resize', scheduleRender);
})();
