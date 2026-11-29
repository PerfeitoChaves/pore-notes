import {
  useMemo,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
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
  history?: GlobalBrowserHistoryEntry[];
  /** Favoritos (cartõezinhos) mostrados embaixo dos "continuar". */
  favorites?: ReactNode;
  closedTabTitle?: string;
  onReopenClosedTab: () => void;
  onOpenUrl: (url: string) => void;
  onOpenNote?: (noteId: string) => void;
  onOpenBeside?: (noteId: string) => void;
  onQuickCapture?: (text: string) => void;
  onReadLaterDone?: (url: string) => void;
}

const MAX_NOTE_HITS = 5;

type CmdRow =
  | { kind: 'note'; note: Note }
  | { kind: 'web' }
  | { kind: 'url' }
  | { kind: 'capture' };

function greeting(): string {
  const h = new Date().getHours();
  if (h < 5) return 'Boa noite';
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

/**
 * pore. flow — nova aba = barra de comando.
 * Uma caixa só: Enter abre a linha marcada (a 1ª nota, se houver),
 * Ctrl+Enter pesquisa na web, Shift+Enter anota na Inbox.
 * Embaixo, cartões de "continuar".
 */
export function WebStartPage({
  inputRef,
  query,
  onQueryChange,
  onSubmitWeb,
  engineLabel,
  notes,
  sites,
  readLater,
  history = [],
  favorites,
  closedTabTitle,
  onReopenClosedTab,
  onOpenUrl,
  onOpenNote,
  onQuickCapture,
}: WebStartPageProps) {
  const [active, setActive] = useState(0);

  const usableNotes = useMemo(
    () => notes.filter((n) => !n.lock && (n.pageType ?? 'note') !== 'browser' && !n.trashedAt),
    [notes],
  );

  const trimmed = query.trim();
  const looksLikeUrl = isDirectUrlInput(trimmed);

  const noteHits = useMemo(() => {
    if (!onOpenNote || trimmed.length < 2 || looksLikeUrl) return [];
    return usableNotes
      .filter((n) =>
        matchesSearch(isTextNote(n) ? `${n.title}\n${n.content}` : n.title, trimmed),
      )
      .slice(0, MAX_NOTE_HITS);
  }, [looksLikeUrl, onOpenNote, trimmed, usableNotes]);

  const rows: CmdRow[] = useMemo(() => {
    if (!trimmed) return [];
    const list: CmdRow[] = noteHits.map((note) => ({ kind: 'note' as const, note }));
    list.push(looksLikeUrl ? { kind: 'url' } : { kind: 'web' });
    if (onQuickCapture && !looksLikeUrl) list.push({ kind: 'capture' });
    return list;
  }, [looksLikeUrl, noteHits, onQuickCapture, trimmed]);

  const activeIdx = Math.min(active, Math.max(0, rows.length - 1));

  const inbox = useMemo(
    () => usableNotes.find((n) => n.title.trim().toLowerCase() === 'inbox'),
    [usableNotes],
  );
  const inboxCount = inbox ? inbox.content.split('\n').filter((l) => /^\s*-\s+\S/.test(l)).length : 0;
  const pendingReadLater = readLater.filter((i) => !i.done);

  const recentNote = useMemo(
    () =>
      [...usableNotes]
        .filter((n) => n.id !== inbox?.id)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0],
    [inbox?.id, usableNotes],
  );
  const lastVisit = history[0];

  const runRow = (row: CmdRow | undefined, e?: FormEvent) => {
    if (!row) return;
    if (row.kind === 'note') {
      onOpenNote?.(row.note.id);
    } else if (row.kind === 'capture') {
      onQuickCapture?.(trimmed);
      onQueryChange('');
    } else if (e) {
      onSubmitWeb(e);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(rows.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      onSubmitWeb(e as unknown as FormEvent);
    } else if (e.key === 'Enter' && e.shiftKey && onQuickCapture && trimmed) {
      e.preventDefault();
      onQuickCapture(trimmed);
      onQueryChange('');
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    runRow(rows[activeIdx], e);
  };

  const notesGroup = rows.filter((r) => r.kind === 'note');
  const indexOf = (row: CmdRow) => rows.indexOf(row);

  const rowClass = (row: CmdRow) => `pf-cmd-row${indexOf(row) === activeIdx ? ' is-active' : ''}`;

  return (
    <div className="pore-startpage pf-start">
      <div className="pf-start-center">
        <div className="pf-start-hello">
          {greeting()}
          {inboxCount > 0 && ` · ${inboxCount} ${inboxCount === 1 ? 'item' : 'itens'} na Inbox`}
          {pendingReadLater.length > 0 && ` · ${pendingReadLater.length} em Ler depois`}
        </div>

        <form className={`pf-cmd${trimmed ? ' has-query' : ''}`} onSubmit={handleSubmit}>
          <div className="pf-cmd-input">
            <SearchIcon size={17} />
            <input
              ref={inputRef}
              type="text"
              data-grammar-ignore="true"
              value={query}
              onChange={(e) => {
                onQueryChange(e.target.value);
                setActive(0);
              }}
              onKeyDown={handleKeyDown}
              placeholder="Pesquisar, abrir ou anotar…"
              aria-label="Pesquisar nas notas, na web ou anotar"
              autoFocus
            />
            {!trimmed && <kbd>Ctrl K</kbd>}
          </div>

          {trimmed && (
            <div className="pf-cmd-results" role="listbox" aria-label="Resultados">
              {notesGroup.length > 0 && <div className="pf-cmd-group">Suas notas</div>}
              {notesGroup.map((row) => {
                if (row.kind !== 'note') return null;
                const n = row.note;
                const snip = isTextNote(n) ? getSearchSnippet(n.content, trimmed, 34) : null;
                return (
                  <button
                    key={n.id}
                    type="button"
                    role="option"
                    aria-selected={indexOf(row) === activeIdx}
                    className={rowClass(row)}
                    onMouseEnter={() => setActive(indexOf(row))}
                    onClick={() => runRow(row)}
                  >
                    <span className="pf-cmd-icon">{n.icon || '📄'}</span>
                    <span className="pf-cmd-text">
                      <strong>{n.title.trim() || 'Sem título'}</strong>
                      {snip ? (
                        <small>
                          {snip.before}
                          <mark>{snip.match}</mark>
                          {snip.after}
                        </small>
                      ) : (
                        <small>{noteSubtitle(n)}</small>
                      )}
                    </span>
                    {indexOf(row) === activeIdx && <kbd>Enter</kbd>}
                  </button>
                );
              })}

              {rows
                .filter((r) => r.kind === 'web' || r.kind === 'url')
                .map((row) => (
                  <div key="web">
                    <div className="pf-cmd-group">Web</div>
                    <button
                      type="button"
                      role="option"
                      aria-selected={indexOf(row) === activeIdx}
                      className={rowClass(row)}
                      onMouseEnter={() => setActive(indexOf(row))}
                      onClick={(e) => onSubmitWeb(e as unknown as FormEvent)}
                    >
                      <span className="pf-cmd-icon">
                        {row.kind === 'url' ? <ArrowRightIcon size={13} /> : <SearchIcon size={13} />}
                      </span>
                      <span className="pf-cmd-text">
                        <strong>
                          {row.kind === 'url' ? `Abrir ${trimmed}` : `Pesquisar “${trimmed}” no ${engineLabel}`}
                        </strong>
                      </span>
                      <kbd>{indexOf(row) === activeIdx ? 'Enter' : 'Ctrl Enter'}</kbd>
                    </button>
                  </div>
                ))}

              {rows
                .filter((r) => r.kind === 'capture')
                .map((row) => (
                  <div key="capture">
                    <div className="pf-cmd-group">Fazer</div>
                    <button
                      type="button"
                      role="option"
                      aria-selected={indexOf(row) === activeIdx}
                      className={rowClass(row)}
                      onMouseEnter={() => setActive(indexOf(row))}
                      onClick={() => runRow(row)}
                    >
                      <span className="pf-cmd-icon">＋</span>
                      <span className="pf-cmd-text">
                        <strong>Anotar “{trimmed}” na Inbox</strong>
                      </span>
                      <kbd>Shift Enter</kbd>
                    </button>
                  </div>
                ))}
            </div>
          )}
        </form>

        {!trimmed && (
          <div className="pf-tiles">
            {lastVisit && (
              <button type="button" className="pf-tile" onClick={() => onOpenUrl(lastVisit.url)}>
                <span>Continuar lendo</span>
                <strong>{lastVisit.title}</strong>
              </button>
            )}
            {recentNote && onOpenNote && (
              <button type="button" className="pf-tile" onClick={() => onOpenNote(recentNote.id)}>
                <span>Nota recente</span>
                <strong>
                  {recentNote.icon || '📄'} {recentNote.title.trim() || 'Sem título'}
                </strong>
              </button>
            )}
            {pendingReadLater[0] && (
              <button
                type="button"
                className="pf-tile"
                onClick={() => onOpenUrl(pendingReadLater[0].url)}
              >
                <span>Ler depois · {pendingReadLater.length}</span>
                <strong>{pendingReadLater[0].title}</strong>
              </button>
            )}
            {inbox && onOpenNote && (
              <button type="button" className="pf-tile" onClick={() => onOpenNote(inbox.id)}>
                <span>Inbox</span>
                <strong>
                  {inboxCount} {inboxCount === 1 ? 'anotação' : 'anotações'}
                </strong>
              </button>
            )}
          </div>
        )}

        {!trimmed && favorites && (
          <section className="pf-favs-section" aria-label="Favoritos">
            <h3>Favoritos</h3>
            {favorites}
          </section>
        )}

        {!trimmed && !favorites && (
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
                  {site.faviconUrl ? <img src={site.faviconUrl} alt="" /> : site.label.charAt(0)}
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
