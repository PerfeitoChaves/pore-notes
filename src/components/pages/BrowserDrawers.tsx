import { useMemo, useState, type FormEvent } from 'react';
import {
  clearAllBrowserHistory,
  clearClosedBrowserTabs,
  deleteHistoryEntry,
  groupHistoryEntries,
  removeGlobalBookmark,
  updateBrowserPreferences,
  upsertGlobalBookmark,
  type BookmarksBarDisplay,
  type BrowserHubTab,
  type BrowserStoreState,
  type BrowserTabGroupColor,
  type TrackingPreventionMode,
  type WebColorSchemeMode,
} from '../../lib/browserStore';
import {
  sendNativeWebViewMessage,
  type DiscoverableBrowserExtension,
  type InstalledBrowserExtension,
} from '../../lib/nativeWebViewBridge';
import type { BrowserSearchEngine } from '../../lib/pageTypes';
import { SEARCH_ENGINE_OPTIONS, getEffectiveEngineLabel } from '../../lib/webReader';
import { CloseIcon, SearchIcon } from '../Icons';

export type BrowserDrawerTab = 'tabs' | 'bookmarks' | 'history' | 'extensions' | 'settings';

export interface DrawerTabRuntime {
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isMuted: boolean;
  isPlayingAudio: boolean;
}

interface BrowserDrawersProps {
  activeDrawer: BrowserDrawerTab;
  store: BrowserStoreState;
  isNativeWv2: boolean;
  tabs: BrowserHubTab[];
  activeTabId: string;
  tabStates: Record<string, DrawerTabRuntime>;
  currentUrl: string;
  currentTitle: string;
  currentFavicon?: string;
  installedExtensions: InstalledBrowserExtension[];
  builtinExtensions: DiscoverableBrowserExtension[];
  discoveredExtensions: DiscoverableBrowserExtension[];
  loadingExtensions: boolean;
  onClose: () => void;
  onSwitchDrawer: (tab: BrowserDrawerTab) => void;
  onOpenUrl: (url: string, newTab: boolean) => void;
  onSelectTab: (tabId: string) => void;
  onCloseTab: (tabId: string) => void;
  onTogglePinTab: (tabId: string) => void;
  onSetTabColor: (tabId: string, color: BrowserTabGroupColor) => void;
  onToggleMuteTab: (tabId: string) => void;
  onDuplicateTab: (tabId: string) => void;
  onCloseOtherTabs: (tabId: string) => void;
  onCloseDuplicateTabs: () => void;
  onSaveSessionToNote: () => void;
  onReopenClosedTab: (id?: string) => void;
  onNewTab: (url?: string) => void;
  onRefreshExtensions: () => void;
  onInspectDevTools: () => void;
  onNotify: (msg: string) => void;
}

const DRAWER_TABS: Array<{ id: BrowserDrawerTab; label: string }> = [
  { id: 'tabs', label: 'Abas' },
  { id: 'bookmarks', label: 'Favoritos' },
  { id: 'history', label: 'Histórico' },
  { id: 'extensions', label: 'Extensões' },
  { id: 'settings', label: 'Ajustes' },
];

const TAB_GROUP_COLORS: Array<{ id: BrowserTabGroupColor; label: string }> = [
  { id: 'none', label: 'Sem cor' },
  { id: 'blue', label: 'Azul' },
  { id: 'violet', label: 'Roxo' },
  { id: 'emerald', label: 'Verde' },
  { id: 'amber', label: 'Âmbar' },
  { id: 'rose', label: 'Rosa' },
];

export function BrowserDrawers({
  activeDrawer,
  store,
  isNativeWv2,
  tabs,
  activeTabId,
  tabStates,
  currentUrl,
  currentTitle,
  currentFavicon,
  installedExtensions,
  builtinExtensions,
  discoveredExtensions,
  loadingExtensions,
  onClose,
  onSwitchDrawer,
  onOpenUrl,
  onSelectTab,
  onCloseTab,
  onTogglePinTab,
  onSetTabColor,
  onToggleMuteTab,
  onDuplicateTab,
  onCloseOtherTabs,
  onCloseDuplicateTabs,
  onSaveSessionToNote,
  onReopenClosedTab,
  onNewTab,
  onRefreshExtensions,
  onInspectDevTools,
  onNotify,
}: BrowserDrawersProps) {
  const [tabQuery, setTabQuery] = useState('');
  const [tabFilter, setTabFilter] = useState<'all' | 'pinned' | 'audio'>('all');
  const [bmQuery, setBmQuery] = useState('');
  const [bmFolderFilter, setBmFolderFilter] = useState('Todas');
  const [newBmTitle, setNewBmTitle] = useState(currentTitle || '');
  const [newBmUrl, setNewBmUrl] = useState(currentUrl || '');
  const [newBmFolder, setNewBmFolder] = useState('Geral');
  const [editingBmId, setEditingBmId] = useState<string | null>(null);
  const [showBmForm, setShowBmForm] = useState(false);

  const [histQuery, setHistQuery] = useState('');
  const [homeDraft, setHomeDraft] = useState(store.settings.homePageUrl);

  const folders = useMemo(() => {
    const set = new Set<string>(['Todas', 'Geral', 'Pesquisa', 'Mídia', 'Dev']);
    for (const bm of store.bookmarks) {
      if (bm.folder) set.add(bm.folder);
    }
    return Array.from(set);
  }, [store.bookmarks]);

  const filteredBookmarks = useMemo(() => {
    const q = bmQuery.trim().toLowerCase();
    return store.bookmarks.filter((bm) => {
      if (bmFolderFilter !== 'Todas' && bm.folder !== bmFolderFilter) return false;
      if (!q) return true;
      return bm.title.toLowerCase().includes(q) || bm.url.toLowerCase().includes(q);
    });
  }, [bmFolderFilter, bmQuery, store.bookmarks]);

  const filteredTabs = useMemo(() => {
    const q = tabQuery.trim().toLowerCase();
    return tabs.filter((tab) => {
      const rt = tabStates[tab.id];
      if (tabFilter === 'pinned' && !tab.pinned) return false;
      if (tabFilter === 'audio' && !rt?.isPlayingAudio && !rt?.isMuted) return false;
      if (!q) return true;
      return tab.title.toLowerCase().includes(q) || tab.url.toLowerCase().includes(q);
    });
  }, [tabFilter, tabQuery, tabStates, tabs]);

  const filteredClosedTabs = useMemo(() => {
    const q = tabQuery.trim().toLowerCase();
    if (!q) return store.closedTabs;
    return store.closedTabs.filter(
      (c) => c.title.toLowerCase().includes(q) || c.url.toLowerCase().includes(q),
    );
  }, [store.closedTabs, tabQuery]);

  const groupedHistory = useMemo(() => {
    const q = histQuery.trim().toLowerCase();
    const list = q
      ? store.history.filter(
          (h) => h.title.toLowerCase().includes(q) || h.url.toLowerCase().includes(q),
        )
      : store.history;
    return groupHistoryEntries(list);
  }, [histQuery, store.history]);

  const handleSaveBookmark = (e: FormEvent) => {
    e.preventDefault();
    const rawUrl = newBmUrl.trim();
    if (!rawUrl) return;
    const normalized = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
    upsertGlobalBookmark({
      id: editingBmId ?? undefined,
      title: newBmTitle.trim() || normalized,
      url: normalized,
      folder: newBmFolder.trim() || 'Geral',
      faviconUrl: editingBmId ? undefined : currentFavicon,
    });
    setEditingBmId(null);
    setNewBmTitle('');
    setNewBmUrl('');
    setShowBmForm(false);
    onNotify(editingBmId ? 'Favorito atualizado' : 'Favorito salvo');
  };

  return (
    <aside className="pore-browser-sidepanel" aria-label="Painel lateral do navegador">
      <div className="pore-sidepanel-head">
        <div className="pore-sidepanel-tabs" role="tablist">
          {DRAWER_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeDrawer === tab.id}
              className={`pore-sidepanel-tab${activeDrawer === tab.id ? ' is-active' : ''}`}
              onClick={() => onSwitchDrawer(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-btn"
          onClick={onClose}
          title="Fechar painel"
          aria-label="Fechar painel lateral"
        >
          <CloseIcon size={13} />
        </button>
      </div>

      <div className="pore-sidepanel-scroll">
        {activeDrawer === 'tabs' && (
          <div className="pore-sidepanel-section">
            <div className="pore-sidepanel-row-top">
              <div className="pore-browser-mini-search">
                <SearchIcon size={12} />
                <input
                  type="text"
                  data-grammar-ignore="true"
                  value={tabQuery}
                  onChange={(e) => setTabQuery(e.target.value)}
                  placeholder="Buscar aba aberta ou fechada…"
                  aria-label="Buscar abas"
                />
              </div>
              <button
                type="button"
                className="spec-primary-btn"
                onClick={() => onNewTab('')}
                title="Nova busca web (Ctrl+T)"
              >
                + Nova
              </button>
            </div>

            <div className="pore-sidepanel-pills">
              <button
                type="button"
                className={`pore-sidepanel-pill${tabFilter === 'all' ? ' is-active' : ''}`}
                onClick={() => setTabFilter('all')}
              >
                Todas ({tabs.length})
              </button>
              <button
                type="button"
                className={`pore-sidepanel-pill${tabFilter === 'pinned' ? ' is-active' : ''}`}
                onClick={() => setTabFilter('pinned')}
              >
                Fixadas ({tabs.filter((t) => t.pinned).length})
              </button>
              <button
                type="button"
                className={`pore-sidepanel-pill${tabFilter === 'audio' ? ' is-active' : ''}`}
                onClick={() => setTabFilter('audio')}
              >
                Áudio
              </button>
            </div>

            <div className="pore-sidepanel-pills">
              {store.closedTabs.length > 0 && (
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => onReopenClosedTab()}
                  title="Ctrl+Shift+T"
                >
                  ↺ Reabrir fechada (Ctrl+Shift+T)
                </button>
              )}
              <button
                type="button"
                className="spec-ghost-btn"
                onClick={onCloseDuplicateTabs}
                title="Remover abas com a mesma URL"
              >
                Limpar duplicadas
              </button>
              <button
                type="button"
                className="spec-ghost-btn"
                onClick={onSaveSessionToNote}
                title="Salvar todas as abas abertas em uma nota Markdown"
              >
                Salvar sessão
              </button>
            </div>

            <div className="pore-sidepanel-group-title">
              Abas abertas ({filteredTabs.length})
            </div>

            {filteredTabs.length === 0 ? (
              <div className="pore-sidepanel-empty">Nenhuma aba corresponde ao filtro.</div>
            ) : (
              <div className="pore-sidepanel-list">
                {filteredTabs.map((tab) => {
                  const isActive = tab.id === activeTabId;
                  const rt = tabStates[tab.id];
                  const color = tab.groupColor || 'none';
                  return (
                    <div
                      key={tab.id}
                      className={`pore-sidepanel-item${isActive ? ' is-active-tab' : ''}`}
                    >
                      <button
                        type="button"
                        className="pore-sidepanel-item-btn"
                        onClick={() => onSelectTab(tab.id)}
                        title={tab.url || 'Nova guia'}
                      >
                        {color !== 'none' && (
                          <span className={`pore-tab-dot pore-tab-dot--${color}`} />
                        )}
                        {tab.faviconUrl && (
                          <img
                            src={tab.faviconUrl}
                            alt=""
                            className="pore-browser-favicon"
                            loading="lazy"
                          />
                        )}
                        <div className="pore-sidepanel-item-text">
                          <strong>
                            {tab.pinned ? '📌 ' : ''}
                            {tab.title || 'Nova guia'}
                          </strong>
                          <span>{tab.url || 'Início Web'}</span>
                        </div>
                      </button>
                      <div className="pore-sidepanel-item-actions">
                        {(rt?.isPlayingAudio || rt?.isMuted) && (
                          <button
                            type="button"
                            onClick={() => onToggleMuteTab(tab.id)}
                            title={rt.isMuted ? 'Ativar áudio' : 'Silenciar aba'}
                          >
                            {rt.isMuted ? '🔇' : '🔊'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onTogglePinTab(tab.id)}
                          title={tab.pinned ? 'Desafixar aba' : 'Fixar aba'}
                        >
                          {tab.pinned ? 'Soltar' : 'Fixar'}
                        </button>
                        <select
                          className="pore-tab-color-mini"
                          value={color}
                          aria-label={`Grupo de cor da aba ${tab.title}`}
                          onChange={(e) =>
                            onSetTabColor(tab.id, e.target.value as BrowserTabGroupColor)
                          }
                        >
                          {TAB_GROUP_COLORS.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => onDuplicateTab(tab.id)}
                          title="Duplicar aba"
                        >
                          Dup
                        </button>
                        {tabs.length > 1 && (
                          <button
                            type="button"
                            onClick={() => onCloseOtherTabs(tab.id)}
                            title="Fechar outras abas"
                          >
                            Outras
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onCloseTab(tab.id)}
                          title="Fechar aba (Ctrl+W)"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="pore-sidepanel-row-top">
              <div className="pore-sidepanel-group-title">
                Fechadas recentemente ({filteredClosedTabs.length})
              </div>
              {store.closedTabs.length > 0 && (
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => clearClosedBrowserTabs()}
                >
                  Limpar
                </button>
              )}
            </div>

            {filteredClosedTabs.length === 0 ? (
              <div className="pore-sidepanel-empty">
                Abas fechadas aparecerão aqui para reabrir com Ctrl+Shift+T.
              </div>
            ) : (
              <div className="pore-sidepanel-list">
                {filteredClosedTabs.map((closed) => (
                  <div key={`${closed.id}_${closed.closedAt}`} className="pore-sidepanel-item">
                    <button
                      type="button"
                      className="pore-sidepanel-item-btn"
                      onClick={() => onReopenClosedTab(closed.id)}
                      title={`Reabrir ${closed.url}`}
                    >
                      {closed.faviconUrl && (
                        <img
                          src={closed.faviconUrl}
                          alt=""
                          className="pore-browser-favicon"
                          loading="lazy"
                        />
                      )}
                      <div className="pore-sidepanel-item-text">
                        <strong>{closed.title || closed.url}</strong>
                        <span>
                          {new Date(closed.closedAt).toLocaleTimeString('pt-BR', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}{' '}
                          · {closed.url}
                        </span>
                      </div>
                    </button>
                    <div className="pore-sidepanel-item-actions">
                      <button type="button" onClick={() => onReopenClosedTab(closed.id)}>
                        Reabrir
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeDrawer === 'bookmarks' && (
          <div className="pore-sidepanel-section">
            <div className="pore-sidepanel-row-top">
              <div className="pore-browser-mini-search">
                <SearchIcon size={12} />
                <input
                  type="text"
                  data-grammar-ignore="true"
                  value={bmQuery}
                  onChange={(e) => setBmQuery(e.target.value)}
                  placeholder="Buscar favorito…"
                  aria-label="Buscar favorito"
                />
              </div>
              <button
                type="button"
                className="spec-ghost-btn"
                onClick={() => {
                  setEditingBmId(null);
                  setNewBmTitle(currentTitle || '');
                  setNewBmUrl(currentUrl || '');
                  setShowBmForm((v) => !v);
                }}
              >
                {showBmForm ? 'Fechar' : '+ Novo'}
              </button>
            </div>

            <div className="pore-sidepanel-pills">
              {folders.map((folder) => (
                <button
                  key={folder}
                  type="button"
                  className={`pore-sidepanel-pill${bmFolderFilter === folder ? ' is-active' : ''}`}
                  onClick={() => setBmFolderFilter(folder)}
                >
                  {folder}
                </button>
              ))}
            </div>

            {showBmForm && (
              <form className="pore-sidepanel-form" onSubmit={handleSaveBookmark}>
                <input
                  type="text"
                  data-grammar-ignore="true"
                  value={newBmTitle}
                  onChange={(e) => setNewBmTitle(e.target.value)}
                  placeholder="Nome"
                  aria-label="Nome do favorito"
                />
                <input
                  type="text"
                  data-grammar-ignore="true"
                  value={newBmUrl}
                  onChange={(e) => setNewBmUrl(e.target.value)}
                  placeholder="https://..."
                  aria-label="URL do favorito"
                />
                <div className="pore-sidepanel-form-foot">
                  <input
                    type="text"
                    data-grammar-ignore="true"
                    value={newBmFolder}
                    onChange={(e) => setNewBmFolder(e.target.value)}
                    placeholder="Pasta"
                    aria-label="Pasta do favorito"
                  />
                  <button type="submit" className="spec-primary-btn">
                    {editingBmId ? 'Salvar' : 'Adicionar'}
                  </button>
                </div>
              </form>
            )}

            {filteredBookmarks.length === 0 ? (
              <div className="pore-sidepanel-empty">Nenhum favorito nesta pasta.</div>
            ) : (
              <div className="pore-sidepanel-list">
                {filteredBookmarks.map((bm) => (
                  <div key={bm.id} className="pore-sidepanel-item">
                    <button
                      type="button"
                      className="pore-sidepanel-item-btn"
                      onClick={() => onOpenUrl(bm.url, false)}
                      title={bm.url}
                    >
                      {bm.faviconUrl && (
                        <img
                          src={bm.faviconUrl}
                          alt=""
                          className="pore-browser-favicon"
                          loading="lazy"
                        />
                      )}
                      <div className="pore-sidepanel-item-text">
                        <strong>{bm.title}</strong>
                        <span>{bm.url}</span>
                      </div>
                    </button>
                    <div className="pore-sidepanel-item-actions">
                      <button
                        type="button"
                        onClick={() => onOpenUrl(bm.url, true)}
                        title="Abrir em nova aba"
                      >
                        +Aba
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingBmId(bm.id);
                          setNewBmTitle(bm.title);
                          setNewBmUrl(bm.url);
                          setNewBmFolder(bm.folder);
                          setShowBmForm(true);
                        }}
                      >
                        Editar
                      </button>
                      <button type="button" onClick={() => removeGlobalBookmark(bm.id)}>
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeDrawer === 'history' && (
          <div className="pore-sidepanel-section">
            <div className="pore-sidepanel-row-top">
              <div className="pore-browser-mini-search">
                <SearchIcon size={12} />
                <input
                  type="text"
                  data-grammar-ignore="true"
                  value={histQuery}
                  onChange={(e) => setHistQuery(e.target.value)}
                  placeholder="Filtrar histórico…"
                  aria-label="Filtrar histórico"
                />
              </div>
              {store.history.length > 0 && (
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => {
                    clearAllBrowserHistory();
                    onNotify('Histórico limpo');
                  }}
                >
                  Limpar
                </button>
              )}
            </div>

            <label className="pore-sidepanel-switch">
              <input
                type="checkbox"
                checked={store.settings.privateMode}
                onChange={(e) => updateBrowserPreferences({ privateMode: e.target.checked })}
              />
              <span>Modo Privado (não gravar histórico)</span>
            </label>

            {groupedHistory.length === 0 ? (
              <div className="pore-sidepanel-empty">
                {store.settings.privateMode
                  ? 'Modo Privado ativo.'
                  : 'Nenhuma visita recente registrada.'}
              </div>
            ) : (
              groupedHistory.map((group) => (
                <div key={group.label} className="pore-sidepanel-group">
                  <div className="pore-sidepanel-group-title">{group.label}</div>
                  <div className="pore-sidepanel-list">
                    {group.items.map((entry) => (
                      <div key={entry.id} className="pore-sidepanel-item">
                        <button
                          type="button"
                          className="pore-sidepanel-item-btn"
                          onClick={() => onOpenUrl(entry.url, false)}
                          title={entry.url}
                        >
                          {entry.faviconUrl && (
                            <img
                              src={entry.faviconUrl}
                              alt=""
                              className="pore-browser-favicon"
                              loading="lazy"
                            />
                          )}
                          <div className="pore-sidepanel-item-text">
                            <strong>{entry.title}</strong>
                            <span>
                              {new Date(entry.visitedAt).toLocaleTimeString('pt-BR', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}{' '}
                              · {entry.url}
                            </span>
                          </div>
                        </button>
                        <div className="pore-sidepanel-item-actions">
                          <button type="button" onClick={() => onOpenUrl(entry.url, true)}>
                            +Aba
                          </button>
                          <button type="button" onClick={() => deleteHistoryEntry(entry.id)}>
                            ×
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeDrawer === 'extensions' && (
          <div className="pore-sidepanel-section">
            <div className="pore-sidepanel-group-title">Gerenciador de Extensões</div>
            {isNativeWv2 ? (
              <div className="pore-sidepanel-pills">
                <button type="button" className="spec-ghost-btn" onClick={onRefreshExtensions}>
                  {loadingExtensions ? 'Atualizando…' : 'Atualizar'}
                </button>
                <button
                  type="button"
                  className="spec-primary-btn"
                  onClick={() => sendNativeWebViewMessage({ type: 'wv2-pick-extension-folder' })}
                >
                  + Pasta local
                </button>
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => sendNativeWebViewMessage({ type: 'wv2-open-webstore' })}
                >
                  Web Store ↗
                </button>
              </div>
            ) : (
              <div className="pore-sidepanel-empty">
                Abra pelo Pore.exe para ativar extensões Chromium dentro do navegador.
              </div>
            )}

            <div className="pore-sidepanel-group">
              <div className="pore-sidepanel-group-title">
                Instaladas ({installedExtensions.length})
              </div>
              {installedExtensions.length === 0 ? (
                <div className="pore-sidepanel-empty">Nenhuma extensão instalada ainda.</div>
              ) : (
                <div className="pore-sidepanel-list">
                  {installedExtensions.map((ext) => (
                    <div key={ext.id} className="pore-sidepanel-item">
                      <div className="pore-sidepanel-item-text">
                        <strong>{ext.name}</strong>
                        <span>{ext.isEnabled ? 'Ativa nos sites' : 'Pausada'}</span>
                      </div>
                      <div className="pore-sidepanel-item-actions">
                        <button
                          type="button"
                          onClick={() =>
                            sendNativeWebViewMessage({
                              type: 'wv2-toggle-extension',
                              id: ext.id,
                              enabled: !ext.isEnabled,
                            })
                          }
                        >
                          {ext.isEnabled ? 'Pausar' : 'Ativar'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            sendNativeWebViewMessage({ type: 'wv2-remove-extension', id: ext.id })
                          }
                        >
                          Remover
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {builtinExtensions.length > 0 && (
              <div className="pore-sidepanel-group">
                <div className="pore-sidepanel-group-title">Nativas do pore.</div>
                <div className="pore-sidepanel-list">
                  {builtinExtensions.map((ext) => {
                    const installed = installedExtensions.some(
                      (i) => i.name.toLowerCase() === ext.name.toLowerCase(),
                    );
                    return (
                      <div key={ext.path} className="pore-sidepanel-item">
                        <div className="pore-sidepanel-item-text">
                          <strong>{ext.name}</strong>
                          <span>{ext.description}</span>
                        </div>
                        <button
                          type="button"
                          className="spec-ghost-btn"
                          disabled={!isNativeWv2 || installed}
                          onClick={() =>
                            sendNativeWebViewMessage({
                              type: 'wv2-install-extension',
                              sourcePath: ext.path,
                            })
                          }
                        >
                          {installed ? 'Ativa' : 'Instalar'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {discoveredExtensions.length > 0 && (
              <div className="pore-sidepanel-group">
                <div className="pore-sidepanel-group-title">Detectadas no PC</div>
                <div className="pore-sidepanel-list">
                  {discoveredExtensions.map((ext) => {
                    const installed = installedExtensions.some(
                      (i) => i.name.toLowerCase() === ext.name.toLowerCase(),
                    );
                    return (
                      <div key={ext.path} className="pore-sidepanel-item">
                        <div className="pore-sidepanel-item-text">
                          <strong>{ext.name}</strong>
                          <span>{ext.source}</span>
                        </div>
                        <button
                          type="button"
                          className="spec-ghost-btn"
                          disabled={!isNativeWv2 || installed}
                          onClick={() =>
                            sendNativeWebViewMessage({
                              type: 'wv2-install-extension',
                              sourcePath: ext.path,
                            })
                          }
                        >
                          {installed ? 'Instalada' : 'Importar'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {activeDrawer === 'settings' && (
          <div className="pore-sidepanel-section">
            <label className="pore-sidepanel-field">
              <span>Buscador padrão</span>
              <select
                value={store.settings.defaultEngine}
                onChange={(e) => {
                  updateBrowserPreferences({
                    defaultEngine: e.target.value as BrowserSearchEngine,
                  });
                  onNotify('Buscador padrão atualizado');
                }}
              >
                {SEARCH_ENGINE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {getEffectiveEngineLabel(opt, isNativeWv2)}
                  </option>
                ))}
              </select>
            </label>

            <label className="pore-sidepanel-field">
              <span>Barra de Favoritos</span>
              <select
                value={store.settings.bookmarksBarMode}
                onChange={(e) =>
                  updateBrowserPreferences({
                    bookmarksBarMode: e.target.value as BookmarksBarDisplay,
                  })
                }
              >
                <option value="newtab">Só na barra lateral (Fixados)</option>
                <option value="always">Mostrar sempre</option>
                <option value="never">Ocultar</option>
              </select>
            </label>

            <label className="pore-sidepanel-field">
              <span>Prevenção de Rastreamento</span>
              <select
                value={store.settings.trackingPrevention}
                onChange={(e) =>
                  updateBrowserPreferences({
                    trackingPrevention: e.target.value as TrackingPreventionMode,
                  })
                }
              >
                <option value="Strict">Estrita</option>
                <option value="Balanced">Equilibrada (padrão)</option>
                <option value="Basic">Básica</option>
                <option value="None">Desativada</option>
              </select>
            </label>

            <label className="pore-sidepanel-field">
              <span>Aparência dos Sites</span>
              <select
                value={store.settings.colorScheme}
                onChange={(e) =>
                  updateBrowserPreferences({
                    colorScheme: e.target.value as WebColorSchemeMode,
                  })
                }
              >
                <option value="Auto">Automática</option>
                <option value="Dark">Escura</option>
                <option value="Light">Clara</option>
              </select>
            </label>

            <label className="pore-sidepanel-field">
              <span>Zoom ({Math.round(store.settings.defaultZoom * 100)}%)</span>
              <input
                type="range"
                min="0.8"
                max="1.5"
                step="0.1"
                value={store.settings.defaultZoom}
                onChange={(e) =>
                  updateBrowserPreferences({ defaultZoom: Number(e.target.value) })
                }
              />
            </label>

            <div className="pore-sidepanel-field">
              <span>Página inicial</span>
              <div className="pore-browser-home-url-row">
                <input
                  type="text"
                  data-grammar-ignore="true"
                  value={homeDraft}
                  onChange={(e) => setHomeDraft(e.target.value)}
                  placeholder="Vazio = Nova aba limpa"
                />
                <button
                  type="button"
                  className="spec-ghost-btn"
                  onClick={() => {
                    updateBrowserPreferences({ homePageUrl: homeDraft.trim() });
                    onNotify('Página inicial salva');
                  }}
                >
                  Salvar
                </button>
              </div>
            </div>

            <div className="pore-sidepanel-toggles">
              <label className="pore-sidepanel-switch">
                <input
                  type="checkbox"
                  checked={store.settings.startInWebHome}
                  onChange={(e) => {
                    updateBrowserPreferences({ startInWebHome: e.target.checked });
                    onNotify(
                      e.target.checked
                        ? 'pore. abrirá direto no Início & Web'
                        : 'pore. abrirá direto nas Notas',
                    );
                  }}
                />
                <span>Abrir o pore. direto no Início Web</span>
              </label>
              <label className="pore-sidepanel-switch">
                <input
                  type="checkbox"
                  checked={store.settings.privateMode}
                  onChange={(e) => updateBrowserPreferences({ privateMode: e.target.checked })}
                />
                <span>Modo Privado</span>
              </label>
              <label className="pore-sidepanel-switch">
                <input
                  type="checkbox"
                  checked={store.settings.enableJavaScript}
                  onChange={(e) =>
                    updateBrowserPreferences({ enableJavaScript: e.target.checked })
                  }
                />
                <span>JavaScript ativo</span>
              </label>
              <label className="pore-sidepanel-switch">
                <input
                  type="checkbox"
                  checked={store.settings.enableAutofill}
                  onChange={(e) => updateBrowserPreferences({ enableAutofill: e.target.checked })}
                />
                <span>Preenchimento automático</span>
              </label>
              <label className="pore-sidepanel-switch">
                <input
                  type="checkbox"
                  checked={store.settings.enablePasswordSave}
                  onChange={(e) =>
                    updateBrowserPreferences({ enablePasswordSave: e.target.checked })
                  }
                />
                <span>Salvar senhas</span>
              </label>
            </div>

            <div className="pore-sidepanel-pills">
              {isNativeWv2 && (
                <>
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() =>
                      sendNativeWebViewMessage({ type: 'wv2-clear-data', scope: 'cache' })
                    }
                  >
                    Limpar cache
                  </button>
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() =>
                      sendNativeWebViewMessage({ type: 'wv2-clear-data', scope: 'cookies' })
                    }
                  >
                    Limpar cookies
                  </button>
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    onClick={() => sendNativeWebViewMessage({ type: 'wv2-open-downloads' })}
                  >
                    Downloads
                  </button>
                  <button type="button" className="spec-ghost-btn" onClick={onInspectDevTools}>
                    DevTools
                  </button>
                </>
              )}
              <button
                type="button"
                className="spec-ghost-btn"
                onClick={() => {
                  clearAllBrowserHistory();
                  onNotify('Histórico apagado');
                }}
              >
                Apagar histórico
              </button>
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
