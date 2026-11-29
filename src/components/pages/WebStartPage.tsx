import { useMemo, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import type { GlobalBrowserHistoryEntry } from '../../lib/browserStore';
import { PAGE_TYPE_LIST } from '../../lib/pageTypes';
import { getPlainExcerpt } from '../../lib/plainExcerpt';
import { getSearchSnippet, matchesSearch } from '../../lib/search';
import { isDirectUrlInput } from '../../lib/webReader';
import type { ReadLaterItem } from '../../lib/webNotes';
import type { Note } from '../../types/note';
import { ArrowRightIcon, SearchIcon } from '../Icons';

/**
 * Nova guia "notas primeiro": uma busca só (notas + web), captura rápida,
 * suas notas, a fila "Ler depois" e os sites que você mais abre.
 */

interface StartSite {
  key: string;
  label: string;
  url: string;
  faviconUrl?: string;
}

const SEARCH_HOSTS = /(^|\.)(duckduckgo\.com|google\.[a-z.]+|bing\.com|search\.brave\.com|startpage\.com|ecosia\.org)$/i;

const FALLBACK_SITES: StartSite[] = [
  { key: 'youtube.com', label: 'YouTube', url: 'https://www.youtube.com' },
  {
    key: 'pt.wikipedia.org',
    label: 'Wikipedia',
    url: 'https://pt.wikipedia.org/wiki/Wikip%C3%A9dia:P%C3%A1gina_principal',
  },
  { key: 'github.com', label: 'GitHub', url: 'https://github.com' },
  { key: 'web.whatsapp.com', label: 'WhatsApp', url: 'https://web.whatsapp.com' },
  { key: 'discord.com', label: 'Discord', url: 'https://discord.com/app' },
  { key: 'x.com', label: 'X', url: 'https://x.com' },
];

const MAX_SITES = 8;

function siteLabel(host: string): string {
  const base = host.replace(/^www\./, '').split('.');
  const name = base.length > 2 ? base[base.length - 2] : base[0];
  return name ? name.charAt(0).toUpperCase() + name.slice(1) : host;
}

/** Páginas especiais (agenda, kanban…) guardam JSON: mostra o tipo, não o JSON. */
function isTextNote(n: Note): boolean {
  return (n.pageType ?? 'note') === 'note';
}

function noteSubtitle(n: Note): string {
  if (!isTextNote(n)) {
    return PAGE_TYPE_LIST.find((t) => t.type === n.pageType)?.label ?? 'Página';
  }
  return getPlainExcerpt(n.content, 60) || 'Vazia';
}

function hostKey(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Sites mais visitados (por domínio), sem buscadores; completa com padrões.
 * `hideUrls`: o que já aparece na barra de favoritos, pra não repetir.
 */
export function computeTopSites(
  history: GlobalBrowserHistoryEntry[],
  hideUrls: string[] = [],
): StartSite[] {
  const hidden = new Set(hideUrls.map(hostKey).filter(Boolean));
  const byHost = new Map<string, { count: number; site: StartSite }>();
  for (const entry of history) {
    let u: URL;
    try {
      u = new URL(entry.url);
    } catch {
      continue;
    }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') continue;
    const host = u.hostname.toLowerCase();
    if (SEARCH_HOSTS.test(host) || host === 'localhost') continue;
    const key = host.replace(/^www\./, '');
    if (hidden.has(key)) continue;
    const prev = byHost.get(key);
    if (prev) {
      prev.count += 1;
      if (!prev.site.faviconUrl && entry.faviconUrl) prev.site.faviconUrl = entry.faviconUrl;
    } else {
      byHost.set(key, {
        count: 1,
        site: { key, label: siteLabel(host), url: `${u.origin}/`, faviconUrl: entry.faviconUrl },
      });
    }
  }
  const top = [...byHost.values()]
    .filter((v) => v.count >= 2)
    .sort((a, b) => b.count - a.count)
    .slice(0, MAX_SITES)
    .map((v) => v.site);
  for (const site of FALLBACK_SITES) {
    if (top.length >= 6) break;
    if (!top.some((s) => s.key === site.key) && !hidden.has(site.key)) top.push(site);
  }
  return top;
}

interface WebStartPageProps {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  onQueryChange: (q: string) => void;
  onSubmitWeb: (e: FormEvent) => void;
  engineLabel: string;
  notes: Note[];
  sites: StartSite[];
  readLater: ReadLaterItem[];
  closedTabTitle?: string;
  onReopenClosedTab: () => void;
  onOpenUrl: (url: string) => void;
  onOpenNote?: (noteId: string) => void;
  onOpenBeside?: (noteId: string) => void;
  onQuickCapture?: (text: string) => void;
  onReadLaterDone?: (url: string) => void;
}

const MAX_NOTE_HITS = 5;

export function WebStartPage({
  inputRef,
  query,
  onQueryChange,
  onSubmitWeb,
  engineLabel,
  notes,
  sites,
  readLater,
  closedTabTitle,
  onReopenClosedTab,
  onOpenUrl,
  onOpenNote,
  onOpenBeside,
  onQuickCapture,
  onReadLaterDone,
}: WebStartPageProps) {
  const [activeHit, setActiveHit] = useState(-1);
  const [capture, setCapture] = useState('');

  const usableNotes = useMemo(
    () => notes.filter((n) => !n.lock && (n.pageType ?? 'note') !== 'browser' && !n.trashedAt),
    [notes],
  );

  const trimmed = query.trim();
  const searchingNotes = Boolean(onOpenNote) && trimmed.length >= 2 && !isDirectUrlInput(trimmed);

  const noteHits = useMemo(() => {
    if (!searchingNotes) return [];
    return usableNotes
      .filter((n) =>
        matchesSearch(isTextNote(n) ? `${n.title}\n${n.content}` : n.title, trimmed),
      )
      .slice(0, MAX_NOTE_HITS);
  }, [searchingNotes, trimmed, usableNotes]);

  const recentNotes = useMemo(() => {
    const pinned = usableNotes.filter((n) => n.pinned);
    const rest = usableNotes
      .filter((n) => !n.pinned)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return [...pinned, ...rest].slice(0, 6);
  }, [usableNotes]);

  const pendingReadLater = readLater.filter((i) => !i.done).slice(0, 5);

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (noteHits.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveHit((i) => Math.min(noteHits.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveHit((i) => Math.max(-1, i - 1));
    }
  };

  const handleSubmit = (e: FormEvent) => {
    const hit = activeHit >= 0 ? noteHits[activeHit] : undefined;
    if (hit && onOpenNote) {
      e.preventDefault();
      onOpenNote(hit.id);
      return;
    }
    onSubmitWeb(e);
  };

  const submitCapture = (e: FormEvent) => {
    e.preventDefault();
    const text = capture.trim();
    if (!text || !onQuickCapture) return;
    onQuickCapture(text);
    setCapture('');
  };

  return (
    <div className="pore-startpage">
      <div className="pore-startpage-center">
        <div className="pore-startpage-brand">
          <span className="pore-startpage-dot" />
          <span className="pore-startpage-wordmark">pore.</span>
        </div>

        <div className="pore-startpage-searchwrap">
          <form className="pore-startpage-search" onSubmit={handleSubmit}>
            <SearchIcon size={16} />
            <input
              ref={inputRef}
              type="text"
              data-grammar-ignore="true"
              value={query}
              onChange={(e) => {
                onQueryChange(e.target.value);
                setActiveHit(-1);
              }}
              onKeyDown={handleKeyDown}
              placeholder={
                onOpenNote ? 'Buscar nas notas ou na web…' : `Pesquisar no ${engineLabel}…`
              }
              aria-label="Buscar nas notas ou na web"
              autoFocus
            />
            <button type="submit" className="pore-startpage-submit" aria-label="Buscar">
              <ArrowRightIcon size={15} />
            </button>
          </form>

          {searchingNotes && (
            <div className="pore-startpage-hits" role="listbox" aria-label="Resultados nas notas">
              {noteHits.map((n, idx) => {
                const snip = isTextNote(n) ? getSearchSnippet(n.content, trimmed, 36) : null;
                return (
                  <button
                    key={n.id}
                    type="button"
                    role="option"
                    aria-selected={idx === activeHit}
                    className={`pore-startpage-hit${idx === activeHit ? ' is-active' : ''}`}
                    onMouseEnter={() => setActiveHit(idx)}
                    onClick={() => onOpenNote?.(n.id)}
                  >
                    <span className="pore-startpage-hit-icon">{n.icon || '📄'}</span>
                    <span className="pore-startpage-hit-text">
                      <strong>{n.title.trim() || 'Sem título'}</strong>
                      {snip && (
                        <small>
                          {snip.before}
                          <mark>{snip.match}</mark>
                          {snip.after}
                        </small>
                      )}
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                className={`pore-startpage-hit pore-startpage-hit--web${activeHit === -1 ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveHit(-1)}
                onClick={(e) => onSubmitWeb(e as unknown as FormEvent)}
              >
                <span className="pore-startpage-hit-icon">
                  <SearchIcon size={13} />
                </span>
                <span className="pore-startpage-hit-text">
                  <strong>Pesquisar “{trimmed}” no {engineLabel}</strong>
                  {noteHits.length === 0 && <small>Nenhuma nota com esse texto</small>}
                </span>
                <kbd>Enter</kbd>
              </button>
            </div>
          )}
        </div>

        {onQuickCapture && !searchingNotes && (
          <form className="pore-startpage-capture" onSubmit={submitCapture}>
            <span aria-hidden="true">+</span>
            <input
              type="text"
              value={capture}
              onChange={(e) => setCapture(e.target.value)}
              placeholder="Anotar algo rápido… (vai pra Inbox)"
              aria-label="Anotação rápida para a Inbox"
            />
            {capture.trim() && <kbd>Enter</kbd>}
          </form>
        )}

        {!searchingNotes && onOpenNote && recentNotes.length > 0 && (
          <section className="pore-startpage-section" aria-label="Suas notas">
            <h3>Suas notas</h3>
            <div className="pore-startpage-notes-grid">
              {recentNotes.map((n) => (
                <div key={n.id} className="pore-startpage-note-card">
                  <button
                    type="button"
                    className="pore-startpage-note-main"
                    onClick={() => onOpenNote(n.id)}
                  >
                    <span className="pore-startpage-note-icon">{n.icon || '📄'}</span>
                    <span className="pore-startpage-note-text">
                      <strong>{n.title.trim() || 'Sem título'}</strong>
                      <small>{noteSubtitle(n)}</small>
                    </span>
                  </button>
                  {onOpenBeside && (
                    <button
                      type="button"
                      className="pore-startpage-note-side"
                      onClick={() => onOpenBeside(n.id)}
                      title="Abrir ao lado do navegador"
                      aria-label={`Abrir ${n.title || 'nota'} ao lado`}
                    >
                      ⇥
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {!searchingNotes && pendingReadLater.length > 0 && (
          <section className="pore-startpage-section" aria-label="Ler depois">
            <h3>Ler depois</h3>
            <ul className="pore-startpage-readlater">
              {pendingReadLater.map((item) => (
                <li key={item.url}>
                  <button type="button" onClick={() => onOpenUrl(item.url)} title={item.url}>
                    {item.title}
                  </button>
                  {onReadLaterDone && (
                    <button
                      type="button"
                      className="pore-startpage-readlater-done"
                      onClick={() => onReadLaterDone(item.url)}
                      title="Marcar como lido"
                      aria-label={`Marcar ${item.title} como lido`}
                    >
                      ✓
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {!searchingNotes && (
          <div className="pore-startpage-sites" aria-label="Sites">
            {closedTabTitle && (
              <button
                type="button"
                className="pore-startpage-site pore-startpage-site--reopen"
                onClick={onReopenClosedTab}
                title={`Reabrir: ${closedTabTitle}`}
              >
                <span className="pore-startpage-site-icon">↺</span>
                <span>Reabrir aba</span>
              </button>
            )}
            {sites.map((site) => (
              <button
                key={site.key}
                type="button"
                className="pore-startpage-site"
                onClick={() => onOpenUrl(site.url)}
                title={site.url}
              >
                <span className="pore-startpage-site-icon">
                  {site.faviconUrl ? (
                    <img src={site.faviconUrl} alt="" />
                  ) : (
                    site.label.charAt(0)
                  )}
                </span>
                <span>{site.label}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
