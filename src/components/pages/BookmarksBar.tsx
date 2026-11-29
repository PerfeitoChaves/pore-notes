import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  moveGlobalBookmark,
  patchGlobalBookmark,
  removeGlobalBookmark,
  updateBrowserPreferences,
  type BookmarkChipStyle,
  type GlobalBrowserBookmark,
} from '../../lib/browserStore';

/**
 * Barra de favoritos.
 * - Clique abre; Ctrl+clique ou botão do meio abre em nova aba.
 * - Botão direito: abrir em nova aba, editar, como mostrar, remover.
 * - Segure e arraste para mudar a ordem.
 */

interface BookmarksBarProps {
  bookmarks: GlobalBrowserBookmark[];
  barStyle: BookmarkChipStyle;
  onOpen: (url: string, newTab: boolean) => void;
  onNotify: (msg: string) => void;
  /** "bar": pílulas dentro do cartão do site. "tiles": cartõezinhos na nova aba. */
  variant?: 'bar' | 'tiles';
}

const STYLE_LABELS: [BookmarkChipStyle, string][] = [
  ['both', 'Ícone e nome'],
  ['icon', 'Só ícone'],
  ['name', 'Só nome'],
];

function siteFavicon(url: string): string {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' ? `${u.origin}/favicon.ico` : '';
  } catch {
    return '';
  }
}

function hostInitial(url: string, title: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '').charAt(0).toUpperCase();
  } catch {
    return (title.charAt(0) || '•').toUpperCase();
  }
}

export function BookmarksBar({
  bookmarks,
  barStyle,
  onOpen,
  onNotify,
  variant = 'bar',
}: BookmarksBarProps) {
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftUrl, setDraftUrl] = useState('');
  const [dragId, setDragId] = useState<string | null>(null);
  // Favoritos sem ícone salvo: tenta o /favicon.ico do próprio site; se falhar, letra.
  const [iconFailed, setIconFailed] = useState<Set<string>>(new Set());
  const [overId, setOverId] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const target = menu ? bookmarks.find((b) => b.id === menu.id) ?? null : null;

  useEffect(() => {
    if (!menu) return;
    const onDown = (e: globalThis.MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const openMenu = (e: MouseEvent, bm: GlobalBrowserBookmark) => {
    e.preventDefault();
    setEditing(false);
    setDraftTitle(bm.title);
    setDraftUrl(bm.url);
    setMenu({
      id: bm.id,
      x: Math.min(e.clientX, Math.max(12, window.innerWidth - 260)),
      y: Math.min(e.clientY + 4, Math.max(12, window.innerHeight - 320)),
    });
  };

  const saveEdit = (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const url = draftUrl.trim();
    if (!/^https?:\/\//i.test(url)) {
      onNotify('O endereço precisa começar com http:// ou https://');
      return;
    }
    patchGlobalBookmark(target.id, { title: draftTitle, url });
    setMenu(null);
    onNotify('Favorito atualizado');
  };

  return (
    <div
      className={`pore-browser-bookmarks-bar pore-favs pore-favs--${variant}`}
      aria-label="Favoritos"
    >
      {bookmarks.map((bm) => {
        const style = bm.display ?? barStyle;
        const showIcon = style !== 'name';
        const showName = style !== 'icon';
        return (
          <button
            key={bm.id}
            type="button"
            draggable
            className={`pore-browser-bm-chip pore-bm-chip--${style}${
              dragId === bm.id ? ' is-dragging' : ''
            }${overId === bm.id && dragId && dragId !== bm.id ? ' is-drop-target' : ''}`}
            title={`${bm.title}\n${bm.url}\nBotão direito: opções · segure e arraste para reordenar`}
            onClick={(e) => onOpen(bm.url, e.ctrlKey || e.metaKey)}
            onAuxClick={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                onOpen(bm.url, true);
              }
            }}
            onContextMenu={(e) => openMenu(e, bm)}
            onDragStart={(e) => {
              setDragId(bm.id);
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/uri-list', bm.url);
            }}
            onDragOver={(e) => {
              if (!dragId) return;
              e.preventDefault();
              if (overId !== bm.id) setOverId(bm.id);
            }}
            onDragLeave={() => setOverId((cur) => (cur === bm.id ? null : cur))}
            onDrop={(e) => {
              e.preventDefault();
              if (dragId) moveGlobalBookmark(dragId, bm.id);
              setDragId(null);
              setOverId(null);
            }}
            onDragEnd={() => {
              setDragId(null);
              setOverId(null);
            }}
          >
            {(showIcon || variant === 'tiles') && (
              <span className="pore-fav-icon">
                {!iconFailed.has(bm.id) && (bm.faviconUrl || siteFavicon(bm.url)) ? (
                  <img
                    src={bm.faviconUrl || siteFavicon(bm.url)}
                    alt=""
                    draggable={false}
                    onError={() => setIconFailed((prev) => new Set(prev).add(bm.id))}
                  />
                ) : (
                  <span className="pore-bm-initial">{hostInitial(bm.url, bm.title)}</span>
                )}
              </span>
            )}
            {(showName || variant === 'tiles') && <span className="pore-fav-label">{bm.title}</span>}
          </button>
        );
      })}

      {menu && target && createPortal(
        <div
          ref={menuRef}
          className="context-menu pore-bm-menu"
          style={{ left: menu.x, top: menu.y }}
          role="menu"
          aria-label={`Opções de ${target.title}`}
        >
          {editing ? (
            <form className="pore-bm-edit" onSubmit={saveEdit}>
              <label>
                Nome
                <input
                  autoFocus
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  data-grammar-ignore="true"
                />
              </label>
              <label>
                Endereço
                <input
                  value={draftUrl}
                  onChange={(e) => setDraftUrl(e.target.value)}
                  data-grammar-ignore="true"
                />
              </label>
              <div className="pore-bm-edit-actions">
                <button type="button" onClick={() => setEditing(false)}>
                  Cancelar
                </button>
                <button type="submit" className="is-primary">
                  Salvar
                </button>
              </div>
            </form>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(null);
                  onOpen(target.url, true);
                }}
              >
                Abrir em nova aba
              </button>
              <button type="button" role="menuitem" onClick={() => setEditing(true)}>
                Editar nome e endereço…
              </button>

              <div className="pore-bar-menu-sep" role="separator" />
              <div className="pore-bm-menu-label">Mostrar este favorito</div>
              {STYLE_LABELS.map(([value, label]) => {
                const current = target.display ?? barStyle;
                return (
                  <button
                    key={value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={current === value}
                    onClick={() => {
                      // Igual ao estilo geral? Então não precisa de exceção.
                      patchGlobalBookmark(target.id, {
                        display: value === barStyle ? undefined : value,
                      });
                    }}
                  >
                    <span>{label}</span>
                    {current === value && <span>✓</span>}
                  </button>
                );
              })}

              <div className="pore-bar-menu-sep" role="separator" />
              <div className="pore-bm-menu-label">Todos os favoritos</div>
              {STYLE_LABELS.map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="menuitemradio"
                  aria-checked={barStyle === value}
                  onClick={() => {
                    updateBrowserPreferences({ bookmarksBarStyle: value });
                    // Ao escolher para todos, limpa as exceções individuais.
                    for (const b of bookmarks) {
                      if (b.display) patchGlobalBookmark(b.id, { display: undefined });
                    }
                  }}
                >
                  <span>{label}</span>
                  {barStyle === value && <span>✓</span>}
                </button>
              ))}

              <div className="pore-bar-menu-sep" role="separator" />
              <button
                type="button"
                role="menuitem"
                className="is-danger"
                onClick={() => {
                  removeGlobalBookmark(target.id);
                  setMenu(null);
                  onNotify('Removido dos favoritos');
                }}
              >
                Remover dos favoritos
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}
