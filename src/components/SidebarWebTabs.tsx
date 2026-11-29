import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  addTabTags,
  addToGroup,
  AGORA_COLORS,
  createGroup,
  getAgora,
  patchGroup,
  pruneAgora,
  removeFromGroups,
  removeTabTag,
  subscribeAgora,
  ungroup,
  type AgoraGroup,
  type AgoraState,
} from '../lib/agoraStore';
import {
  getBrowserStore,
  subscribeBrowserStore,
  updateHubTabsState,
  type BrowserHubTab,
} from '../lib/browserStore';
import type { Note } from '../types/note';
import { CloseIcon, GlobeBrowserIcon, PinIcon, PlusIcon } from './Icons';

/** Comando que a barra lateral manda para o navegador do Início & Web. */
export interface SidebarWebTabCommand {
  action: 'select-tab' | 'close-tab-id' | 'new-tab' | 'open-tab-menu' | 'open-url';
  tabId?: string;
  url?: string;
  x?: number;
  y?: number;
}

interface SidebarWebTabsProps {
  open: boolean;
  webHubOpen: boolean;
  onCommand: (cmd: SidebarWebTabCommand) => void;
  /** pore. flow: notas abertas aparecem junto com as abas, em "Agora". */
  openNotes?: Note[];
  activeNoteId?: string | null;
  onSelectNote?: (id: string) => void;
  onCloseNote?: (id: string) => void;
  onTogglePinNote?: (id: string) => void;
  /** Tag numa nota = acrescenta "#tag" no texto (aparece no filtro de tags). */
  onTagNotes?: (ids: string[], tag: string) => void;
}

interface AgoraItem {
  key: string;
  kind: 'tab' | 'note';
  /** Nota de texto: a tag vai pro texto (#tag). Agenda/kanban etc. guardam à parte. */
  textNote?: boolean;
  id: string;
  title: string;
  icon: ReactNode;
  active: boolean;
  pinned: boolean;
  tags: string[];
  tab?: BrowserHubTab;
}

const NOTE_TAG = /(^|\s)#([\p{L}\p{N}_-]{2,})/gu;

function noteTags(content: string): string[] {
  const out: string[] = [];
  for (const m of content.matchAll(NOTE_TAG)) {
    const t = m[2].toLowerCase();
    if (!out.includes(t)) out.push(t);
    if (out.length >= 3) break;
  }
  return out;
}

/**
 * "Agora": abas do navegador + notas abertas numa lista só.
 * - Arraste um item sobre outro para formar um grupo (ou entrar no grupo dele).
 * - Arraste pela borda de cima/baixo de uma aba para só mudar a ordem.
 * - Ctrl+clique / Shift+clique seleciona vários; aparece uma barra de ações.
 */
export function SidebarWebTabs({
  open,
  webHubOpen,
  onCommand,
  openNotes = [],
  activeNoteId = null,
  onSelectNote,
  onCloseNote,
  onTogglePinNote,
  onTagNotes,
}: SidebarWebTabsProps) {
  const [tabs, setTabs] = useState<BrowserHubTab[]>(() => getBrowserStore().hubTabs);
  const [activeId, setActiveId] = useState(() => getBrowserStore().hubActiveTabId);
  const [agora, setAgora] = useState<AgoraState>(() => getAgora());
  const [dragKey, setDragKey] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{ key: string; mode: 'group' | 'before' | 'after' } | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tagDraft, setTagDraft] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const lastClicked = useRef<string | null>(null);

  useEffect(
    () =>
      subscribeBrowserStore((state) => {
        setTabs(state.hubTabs);
        setActiveId(state.hubActiveTabId);
      }),
    [],
  );
  useEffect(() => subscribeAgora(setAgora), []);

  // Só a "Nova guia" vazia de sempre não vale a pena listar.
  const onlyBlank = tabs.length === 1 && !tabs[0].url;
  const visibleTabs = onlyBlank ? [] : tabs;

  useEffect(() => {
    pruneAgora(new Set(tabs.map((t) => `tab:${t.id}`)));
  }, [tabs]);

  const items = useMemo(() => {
    const map = new Map<string, AgoraItem>();
    for (const tab of visibleTabs) {
      const key = `tab:${tab.id}`;
      map.set(key, {
        key,
        kind: 'tab',
        id: tab.id,
        title: tab.title || 'Nova guia',
        icon: tab.faviconUrl ? <img src={tab.faviconUrl} alt="" /> : <GlobeBrowserIcon size={12} />,
        active: webHubOpen && tab.id === activeId,
        pinned: Boolean(tab.pinned),
        tags: agora.tags[key] ?? [],
        tab,
      });
    }
    for (const n of openNotes) {
      const key = `note:${n.id}`;
      const textNote = (n.pageType ?? 'note') === 'note';
      map.set(key, {
        key,
        kind: 'note',
        textNote,
        id: n.id,
        title: n.title.trim() || 'Sem título',
        icon: n.icon || '📄',
        active: !webHubOpen && n.id === activeNoteId,
        pinned: Boolean(n.pinned),
        tags: textNote ? noteTags(n.content) : agora.tags[key] ?? [],
      });
    }
    return map;
  }, [activeId, activeNoteId, agora.tags, openNotes, visibleTabs, webHubOpen]);

  // Grupos com itens que existem agora + itens soltos (na ordem original).
  const groups: { group: AgoraGroup; members: AgoraItem[] }[] = agora.groups
    .map((group) => ({
      group,
      members: group.members.map((k) => items.get(k)).filter((x): x is AgoraItem => Boolean(x)),
    }))
    .filter((g) => g.members.length > 0);
  const grouped = new Set(groups.flatMap((g) => g.members.map((m) => m.key)));
  const loose = [...items.values()].filter((it) => !grouped.has(it.key));
  const groupOf = (key: string) => agora.groups.find((g) => g.members.includes(key));

  // Ordem "plana" visível, para Shift+clique.
  const flatOrder = [
    ...groups.flatMap((g) => (g.group.collapsed ? [] : g.members.map((m) => m.key))),
    ...loose.map((l) => l.key),
  ];

  const openItem = (it: AgoraItem) => {
    if (it.kind === 'tab') onCommand({ action: 'select-tab', tabId: it.id });
    else onSelectNote?.(it.id);
  };

  const closeItem = (it: AgoraItem) => {
    if (it.kind === 'tab') onCommand({ action: 'close-tab-id', tabId: it.id });
    else onCloseNote?.(it.id);
  };

  const handleClick = (e: MouseEvent, it: AgoraItem) => {
    if (e.ctrlKey || e.metaKey) {
      setSelected((prev) => {
        const next = new Set(prev);
        if (next.has(it.key)) next.delete(it.key);
        else next.add(it.key);
        return next;
      });
      lastClicked.current = it.key;
      return;
    }
    if (e.shiftKey && lastClicked.current) {
      const a = flatOrder.indexOf(lastClicked.current);
      const b = flatOrder.indexOf(it.key);
      if (a >= 0 && b >= 0) {
        const [lo, hi] = a < b ? [a, b] : [b, a];
        setSelected(new Set(flatOrder.slice(lo, hi + 1)));
        return;
      }
    }
    setSelected(new Set());
    lastClicked.current = it.key;
    openItem(it);
  };

  // ── Arrastar ──
  const handleDragOver = (e: DragEvent, it: AgoraItem) => {
    if (!dragKey || dragKey === it.key) return;
    e.preventDefault();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const y = (e.clientY - rect.top) / rect.height;
    const bothTabs = dragKey.startsWith('tab:') && it.kind === 'tab';
    const sameGroup = groupOf(dragKey)?.id === groupOf(it.key)?.id;
    const mode: 'group' | 'before' | 'after' =
      bothTabs && sameGroup && y < 0.28 ? 'before' : bothTabs && sameGroup && y > 0.72 ? 'after' : 'group';
    if (dropHint?.key !== it.key || dropHint.mode !== mode) setDropHint({ key: it.key, mode });
  };

  const handleDrop = (e: DragEvent, it: AgoraItem) => {
    e.preventDefault();
    const src = dragKey;
    const hint = dropHint;
    setDragKey(null);
    setDropHint(null);
    if (!src || src === it.key) return;
    const moving = selected.has(src) && selected.size > 1 ? [...selected] : [src];
    if (hint && hint.mode !== 'group' && src.startsWith('tab:') && it.kind === 'tab') {
      // Reordenar abas.
      const fromId = src.slice(4);
      const next = [...tabs];
      const from = next.findIndex((t) => t.id === fromId);
      if (from < 0) return;
      const [moved] = next.splice(from, 1);
      let to = next.findIndex((t) => t.id === it.id);
      if (hint.mode === 'after') to += 1;
      next.splice(to, 0, moved);
      updateHubTabsState([...next.filter((t) => t.pinned), ...next.filter((t) => !t.pinned)], activeId);
      return;
    }
    const target = groupOf(it.key);
    if (target) addToGroup(target.id, moving.filter((k) => k !== it.key));
    else createGroup([it.key, ...moving.filter((k) => k !== it.key)]);
    setSelected(new Set());
  };

  const dragProps = (it: AgoraItem) => ({
    draggable: true,
    onDragStart: (e: DragEvent) => {
      setDragKey(it.key);
      e.dataTransfer.effectAllowed = 'move';
    },
    onDragOver: (e: DragEvent) => handleDragOver(e, it),
    onDragLeave: () => setDropHint((h) => (h?.key === it.key ? null : h)),
    onDrop: (e: DragEvent) => handleDrop(e, it),
    onDragEnd: () => {
      setDragKey(null);
      setDropHint(null);
    },
  });

  // ── Ações em lote ──
  const selectedItems = [...selected].map((k) => items.get(k)).filter((x): x is AgoraItem => Boolean(x));

  const batchGroup = () => {
    if (selectedItems.length === 0) return;
    createGroup(selectedItems.map((i) => i.key));
    setSelected(new Set());
  };

  const batchPin = () => {
    const tabIds = new Set(selectedItems.filter((i) => i.kind === 'tab').map((i) => i.id));
    if (tabIds.size) {
      const allPinned = selectedItems.filter((i) => i.kind === 'tab').every((i) => i.pinned);
      const next = tabs.map((t) => (tabIds.has(t.id) ? { ...t, pinned: !allPinned } : t));
      updateHubTabsState([...next.filter((t) => t.pinned), ...next.filter((t) => !t.pinned)], activeId);
    }
    selectedItems.filter((i) => i.kind === 'note').forEach((i) => onTogglePinNote?.(i.id));
    setSelected(new Set());
  };

  const batchClose = () => {
    selectedItems.forEach(closeItem);
    setSelected(new Set());
  };

  const applyTag = () => {
    const tag = (tagDraft ?? '').replace(/^#/, '').trim();
    if (!tag) {
      setTagDraft(null);
      return;
    }
    // Abas e páginas especiais (agenda, kanban…) guardam a tag à parte;
    // notas de texto recebem "#tag" no próprio texto.
    const storeKeys = selectedItems.filter((i) => i.kind === 'tab' || !i.textNote).map((i) => i.key);
    if (storeKeys.length) addTabTags(storeKeys, tag);
    const noteIds = selectedItems.filter((i) => i.kind === 'note' && i.textNote).map((i) => i.id);
    if (noteIds.length) onTagNotes?.(noteIds, tag);
    setTagDraft(null);
    setSelected(new Set());
  };

  const renderItem = (it: AgoraItem) => {
    const isSel = selected.has(it.key);
    const hint = dropHint?.key === it.key ? dropHint.mode : null;
    return (
      <div
        key={it.key}
        role="tab"
        aria-selected={it.active}
        tabIndex={open ? 0 : -1}
        className={`sidebar-webtab${it.kind === 'note' ? ' sidebar-webtab--note' : ''}${
          it.active ? ' is-active' : ''
        }${isSel ? ' is-selected' : ''}${dragKey === it.key ? ' is-dragging' : ''}${
          hint ? ` is-drop-${hint}` : ''
        }`}
        title={it.tab?.url || it.title}
        onClick={(e) => handleClick(e, it)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openItem(it);
          }
        }}
        onAuxClick={(e: MouseEvent) => {
          if (e.button === 1) {
            e.preventDefault();
            closeItem(it);
          }
        }}
        onContextMenu={(e: MouseEvent) => {
          if (it.kind !== 'tab') return;
          e.preventDefault();
          onCommand({ action: 'open-tab-menu', tabId: it.id, x: e.clientX, y: e.clientY });
        }}
        {...dragProps(it)}
      >
        {it.tab?.groupColor && it.tab.groupColor !== 'none' && (
          <span className={`pore-tab-dot pore-tab-dot--${it.tab.groupColor}`} />
        )}
        <span className="sidebar-webtab-icon">{it.icon}</span>
        <span className="sidebar-webtab-title">{it.title}</span>
        {it.tags.slice(0, 2).map((t) => (
          <span
            key={t}
            className="agora-tag"
            title={it.kind === 'tab' || !it.textNote ? `#${t} (clique para remover)` : `#${t}`}
            onClick={(e) => {
              if (it.kind === 'note' && it.textNote) return;
              e.stopPropagation();
              removeTabTag(it.key, t);
            }}
          >
            #{t}
          </span>
        ))}
        {it.pinned ? (
          <span className="sidebar-webtab-pin" title="Fixada" aria-label="Fixada">
            <PinIcon size={10} filled />
          </span>
        ) : (
          <button
            type="button"
            className="sidebar-webtab-close"
            tabIndex={open ? 0 : -1}
            onClick={(e) => {
              e.stopPropagation();
              closeItem(it);
            }}
            title="Fechar"
            aria-label={`Fechar ${it.title}`}
          >
            <CloseIcon size={10} />
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="sidebar-webtabs" role="tablist" aria-label="Agora: abas e notas abertas">
      {groups.map(({ group, members }) => (
        <div key={group.id} className={`agora-group agora-group--${group.color}`}>
          <div
            className={`agora-group-head${dropHint?.key === group.id ? ' is-drop-group' : ''}`}
            onDragOver={(e) => {
              if (!dragKey) return;
              e.preventDefault();
              if (dropHint?.key !== group.id) setDropHint({ key: group.id, mode: 'group' });
            }}
            onDrop={(e) => {
              e.preventDefault();
              const src = dragKey;
              setDragKey(null);
              setDropHint(null);
              if (!src) return;
              const moving = selected.has(src) && selected.size > 1 ? [...selected] : [src];
              addToGroup(group.id, moving);
              setSelected(new Set());
            }}
          >
            <button
              type="button"
              className="agora-group-caret"
              onClick={() => patchGroup(group.id, { collapsed: !group.collapsed })}
              aria-label={group.collapsed ? 'Abrir grupo' : 'Recolher grupo'}
              tabIndex={open ? 0 : -1}
            >
              {group.collapsed ? '▸' : '▾'}
            </button>
            <button
              type="button"
              className="agora-group-dot"
              title="Trocar cor"
              aria-label="Trocar cor do grupo"
              tabIndex={open ? 0 : -1}
              onClick={() => {
                const i = AGORA_COLORS.indexOf(group.color);
                patchGroup(group.id, { color: AGORA_COLORS[(i + 1) % AGORA_COLORS.length] });
              }}
            />
            {renaming === group.id ? (
              <input
                className="agora-group-input"
                autoFocus
                defaultValue={group.name}
                onBlur={(e) => {
                  patchGroup(group.id, { name: e.target.value.trim() || 'Grupo' });
                  setRenaming(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                  if (e.key === 'Escape') setRenaming(null);
                }}
              />
            ) : (
              <span
                className="agora-group-name"
                onDoubleClick={() => setRenaming(group.id)}
                title="Dois cliques para renomear"
              >
                {group.name}
              </span>
            )}
            <span className="agora-group-count">{members.length}</span>
            <button
              type="button"
              className="agora-group-action"
              title="Renomear"
              aria-label="Renomear grupo"
              tabIndex={open ? 0 : -1}
              onClick={() => setRenaming(group.id)}
            >
              ✎
            </button>
            <button
              type="button"
              className="agora-group-action"
              title="Desfazer grupo"
              aria-label="Desfazer grupo"
              tabIndex={open ? 0 : -1}
              onClick={() => ungroup(group.id)}
            >
              ⊘
            </button>
          </div>
          {!group.collapsed && <div className="agora-group-body">{members.map(renderItem)}</div>}
        </div>
      ))}

      {loose.map(renderItem)}

      {dragKey && groupOf(dragKey) && (
        <div
          className={`agora-ungroup-zone${dropHint?.key === '__out' ? ' is-over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (dropHint?.key !== '__out') setDropHint({ key: '__out', mode: 'group' });
          }}
          onDrop={(e) => {
            e.preventDefault();
            const src = dragKey;
            setDragKey(null);
            setDropHint(null);
            if (src) removeFromGroups(selected.has(src) && selected.size > 1 ? [...selected] : [src]);
            setSelected(new Set());
          }}
        >
          Solte aqui para tirar do grupo
        </div>
      )}

      <button
        type="button"
        className="sidebar-webtab sidebar-webtab--new"
        tabIndex={open ? 0 : -1}
        onClick={() => onCommand({ action: 'new-tab' })}
        title="Nova aba (Ctrl+T)"
      >
        <span className="sidebar-webtab-icon">
          <PlusIcon size={12} />
        </span>
        <span className="sidebar-webtab-title">Nova aba</span>
      </button>

      {selected.size > 0 && (
        <div className="agora-batch" role="toolbar" aria-label="Ações para os itens selecionados">
          {tagDraft !== null ? (
            <form
              className="agora-batch-tag"
              onSubmit={(e) => {
                e.preventDefault();
                applyTag();
              }}
            >
              <span>#</span>
              <input
                autoFocus
                value={tagDraft}
                onChange={(e) => setTagDraft(e.target.value)}
                placeholder="tag"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') setTagDraft(null);
                }}
              />
              <button type="submit">OK</button>
            </form>
          ) : (
            <>
              <span className="agora-batch-count">{selected.size} selecionado{selected.size > 1 ? 's' : ''}</span>
              <button type="button" onClick={batchGroup} title="Agrupar">
                Agrupar
              </button>
              <button type="button" onClick={() => setTagDraft('')} title="Pôr tag">
                Tag
              </button>
              <button type="button" onClick={batchPin} title="Fixar / desafixar">
                Fixar
              </button>
              <button type="button" className="is-danger" onClick={batchClose} title="Fechar">
                Fechar
              </button>
              <button
                type="button"
                className="agora-batch-x"
                onClick={() => setSelected(new Set())}
                aria-label="Limpar seleção"
              >
                ×
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
