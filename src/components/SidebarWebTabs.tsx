import { useEffect, useState, type DragEvent, type MouseEvent } from 'react';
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
}

/**
 * Abas do navegador, em pé, na barra lateral (logo abaixo de "Início & Web").
 * Lê direto do browserStore, que é compartilhado com a página do navegador.
 */
export function SidebarWebTabs({
  open,
  webHubOpen,
  onCommand,
  openNotes = [],
  activeNoteId = null,
  onSelectNote,
  onCloseNote,
}: SidebarWebTabsProps) {
  const [tabs, setTabs] = useState<BrowserHubTab[]>(() => getBrowserStore().hubTabs);
  const [activeId, setActiveId] = useState(() => getBrowserStore().hubActiveTabId);
  const [dragId, setDragId] = useState<string | null>(null);

  useEffect(
    () =>
      subscribeBrowserStore((state) => {
        setTabs(state.hubTabs);
        setActiveId(state.hubActiveTabId);
      }),
    [],
  );

  // Só a "Nova guia" vazia de sempre não vale a pena listar.
  const onlyBlank = tabs.length === 1 && !tabs[0].url;
  const visibleTabs = onlyBlank ? [] : tabs;

  const handleDrop = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const next = [...tabs];
    const from = next.findIndex((t) => t.id === dragId);
    const to = next.findIndex((t) => t.id === targetId);
    if (from < 0 || to < 0) return;
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    // Abas fixadas continuam no topo.
    const ordered = [...next.filter((t) => t.pinned), ...next.filter((t) => !t.pinned)];
    updateHubTabsState(ordered, activeId);
    setDragId(null);
  };

  return (
    <div className="sidebar-webtabs" role="tablist" aria-label="Abas do navegador">
      {visibleTabs.map((tab) => {
        const isActive = webHubOpen && tab.id === activeId;
        return (
          <div
            key={tab.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={open ? 0 : -1}
            draggable
            className={`sidebar-webtab${isActive ? ' is-active' : ''}${
              dragId === tab.id ? ' is-dragging' : ''
            }`}
            title={tab.url || 'Nova guia'}
            onClick={() => onCommand({ action: 'select-tab', tabId: tab.id })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onCommand({ action: 'select-tab', tabId: tab.id });
              }
            }}
            onAuxClick={(e: MouseEvent) => {
              if (e.button === 1) {
                e.preventDefault();
                onCommand({ action: 'close-tab-id', tabId: tab.id });
              }
            }}
            onContextMenu={(e: MouseEvent) => {
              e.preventDefault();
              onCommand({ action: 'open-tab-menu', tabId: tab.id, x: e.clientX, y: e.clientY });
            }}
            onDragStart={(e: DragEvent) => {
              setDragId(tab.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(e: DragEvent) => e.preventDefault()}
            onDrop={(e: DragEvent) => {
              e.preventDefault();
              handleDrop(tab.id);
            }}
            onDragEnd={() => setDragId(null)}
          >
            {tab.groupColor && tab.groupColor !== 'none' && (
              <span className={`pore-tab-dot pore-tab-dot--${tab.groupColor}`} />
            )}
            <span className="sidebar-webtab-icon">
              {tab.faviconUrl ? (
                <img src={tab.faviconUrl} alt="" />
              ) : (
                <GlobeBrowserIcon size={12} />
              )}
            </span>
            <span className="sidebar-webtab-title">{tab.title || 'Nova guia'}</span>
            {tab.pinned ? (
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
                  onCommand({ action: 'close-tab-id', tabId: tab.id });
                }}
                title="Fechar aba (Ctrl+W)"
                aria-label={`Fechar aba ${tab.title || 'Nova guia'}`}
              >
                <CloseIcon size={10} />
              </button>
            )}
          </div>
        );
      })}
      {openNotes.map((n) => {
        const isActive = !webHubOpen && n.id === activeNoteId;
        return (
          <div
            key={n.id}
            role="tab"
            aria-selected={isActive}
            tabIndex={open ? 0 : -1}
            className={`sidebar-webtab sidebar-webtab--note${isActive ? ' is-active' : ''}`}
            title={n.title || 'Sem título'}
            onClick={() => onSelectNote?.(n.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onSelectNote?.(n.id);
              }
            }}
            onAuxClick={(e: MouseEvent) => {
              if (e.button === 1) {
                e.preventDefault();
                onCloseNote?.(n.id);
              }
            }}
          >
            <span className="sidebar-webtab-icon">{n.icon || '📄'}</span>
            <span className="sidebar-webtab-title">{n.title.trim() || 'Sem título'}</span>
            {onCloseNote && (
              <button
                type="button"
                className="sidebar-webtab-close"
                tabIndex={open ? 0 : -1}
                onClick={(e) => {
                  e.stopPropagation();
                  onCloseNote(n.id);
                }}
                title="Fechar"
                aria-label={`Fechar ${n.title || 'nota'}`}
              >
                <CloseIcon size={10} />
              </button>
            )}
          </div>
        );
      })}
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
    </div>
  );
}
