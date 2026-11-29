import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from 'react';
import { createPortal } from 'react-dom';
import {
  getBrowserStore,
  mergeLegacyBookmarks,
  popClosedBrowserTab,
  pushClosedBrowserTab,
  recordBrowserVisit,
  removeGlobalBookmark,
  restoreSpecificClosedTab,
  sameBookmarkUrl,
  subscribeBrowserStore,
  updateBrowserPreferences,
  updateHubTabsState,
  upsertGlobalBookmark,
  type BrowserHubTab,
  type BrowserStoreState,
  type BrowserTabGroupColor,
} from '../../lib/browserStore';
import {
  claimNativeSurface,
  extractFromNativeWebView,
  getActiveNativeSurfaceOwner,
  hasNativeWebViewBridge,
  onNativeSurfaceOwnerChange,
  onNativeWebViewMessage,
  releaseNativeSurface,
  sendNativeWebViewMessage,
  type DiscoverableBrowserExtension,
  type InstalledBrowserExtension,
  type NativeWebViewContextActionEvent,
} from '../../lib/nativeWebViewBridge';
import {
  makePageItemId,
  parseBrowserData,
  type BrowserData,
  type BrowserSearchEngine,
} from '../../lib/pageTypes';
import {
  SEARCH_ENGINE_OPTIONS,
  extractReadableFromHtml,
  fetchWebArticle,
  getSearchEngineOption,
  isDirectUrlInput,
  normalizeDirectUrl,
  openPopupBrowserWindow,
  runInAppSearch,
  type WebArticleResult,
  type WebSearchResponse,
} from '../../lib/webReader';
import type { Note } from '../../types/note';
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ArrowUpRightIcon,
  BookOpenIcon,
  CloseIcon,
  FilePlusIcon,
  GlobeBrowserIcon,
  EditIcon,
  LockIcon,
  MoreHorizontalIcon,
  RefreshCwIcon,
  SearchIcon,
  SidebarIcon,
} from '../Icons';
import { MarkdownPreview } from '../MarkdownPreview';
import { WindowControls } from '../WindowControls';
import { BrowserDrawers, type BrowserDrawerTab, type DrawerTabRuntime } from './BrowserDrawers';
import { BookmarksBar } from './BookmarksBar';
import { SIDEBAR_MOTION_EVENT, type SidebarMotionDetail } from '../../lib/sidebarMotion';
import { PageNotesPanel } from './PageNotesPanel';
import { WebStartPage, computeTopSites } from './WebStartPage';
import {
  INBOX_NOTE_TITLE,
  READ_LATER_NOTE_TITLE,
  addHighlight,
  findNamedNote,
  findNotesForPage,
  getHighlights,
  highlightsForPage,
  isWritableTextNote,
  pageKeyFromUrl,
  parseReadLater,
  quoteBlock,
  readLaterLine,
  removeHighlight,
  sourceLine,
  subscribeHighlights,
  type BrowserNotesBridge,
  type WebHighlight,
} from '../../lib/webNotes';

export interface BrowserAppChrome {
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  theme: string;
  onToggleTheme: () => void;
  onOpenPalette: () => void;
  onOpenGraph: () => void;
  onOpenAppSettings: () => void;
}

// Domínios com dois níveis no fim (ex.: globo.com.br → "globo.com.br" inteiro é o principal).
const TWO_LEVEL_SUFFIXES = new Set([
  'com.br', 'net.br', 'org.br', 'gov.br', 'edu.br', 'art.br', 'blog.br', 'app.br',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.jp', 'ne.jp',
  'co.nz', 'com.ar', 'com.mx', 'com.pt', 'co.in', 'com.cn', 'co.kr', 'com.tr',
]);

/**
 * Divide a URL para exibir: "https://www." (cinza) + "youtube.com" (destaque)
 * + "/watch?v=…" (cinza). Devolve null se não for uma URL http(s).
 */
function splitUrlForDisplay(raw: string): { before: string; main: string; after: string } | null {
  const text = raw.trim();
  const m = /^(https?:\/\/)([^/?#\s]+)(.*)$/i.exec(text);
  if (!m) return null;
  const [, scheme, hostPort, rest] = m;
  const host = hostPort.replace(/:\d+$/, '');
  const port = hostPort.slice(host.length);
  if (/^[\d.]+$/.test(host) || host === 'localhost' || !host.includes('.')) {
    return { before: scheme, main: host, after: port + rest };
  }
  const labels = host.split('.');
  const lastTwo = labels.slice(-2).join('.');
  const take = TWO_LEVEL_SUFFIXES.has(lastTwo) && labels.length >= 3 ? 3 : 2;
  const main = labels.slice(-take).join('.');
  const sub = host.slice(0, host.length - main.length);
  return { before: scheme + sub, main, after: port + rest };
}

/** Estrela de favorito (vazada ou cheia). */
function StarIcon({ filled = false }: { filled?: boolean }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
    </svg>
  );
}

export interface BrowserPendingCommand {
  token: number;
  action: string;
  index?: number;
  tabId?: string;
  url?: string;
  x?: number;
  y?: number;
}

interface BrowserPageProps {
  note: Note;
  compact?: boolean;
  isPrimaryHub?: boolean;
  /** As abas já aparecem na barra lateral do app: esconde a faixa horizontal. */
  tabsInSidebar?: boolean;
  pendingCommand?: BrowserPendingCommand | null;
  recentNotes?: Note[];
  onOpenNote?: (noteId: string) => void;
  onOpenSideBySide?: (noteId: string) => void;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onOpenAsNewNote: (title: string, content: string) => void;
  onAppendToPrimary?: (markdown: string) => void;
  /** Botões do app que moram na barra do navegador quando ele ocupa a tela (Início & Web). */
  appChrome?: BrowserAppChrome;
  /** Acesso às notas (Inbox, notas da página, Ler depois). */
  notesBridge?: BrowserNotesBridge;
  onNotify: (msg: string) => void;
}

const ENGINE_SHORT_CODE: Record<BrowserSearchEngine, string> = {
  duckduckgo: 'DDG',
  google: 'G',
  bing: 'Bing',
  brave: 'Brave',
  startpage: 'SP',
  ecosia: 'Eco',
  integrated: 'API',
  wikipedia: 'Wiki',
  academic: 'Acad',
  dev: 'Dev',
};

const OVERLAY_BLOCKER_SELECTOR =
  '.modal-backdrop, .cmd-backdrop, .pin-lock-screen, .pin-modal-backdrop, .app-settings-backdrop, .writing-assistant-backdrop, .page-settings-popover, .context-menu, [aria-modal="true"]';

const POPUP_ENGINE_OPTIONS = SEARCH_ENGINE_OPTIONS.filter((opt) => opt.mode === 'popup');
const IN_APP_ENGINE_OPTIONS = SEARCH_ENGINE_OPTIONS.filter((opt) => opt.mode === 'in-app');

interface SearchViewState {
  query: string;
  engine: BrowserSearchEngine;
  loading: boolean;
  error: string | null;
  response: WebSearchResponse | null;
}

let lastConsumedCommandToken = 0;

function hasVisibleModalOverlay(): boolean {
  const nodes = document.querySelectorAll(OVERLAY_BLOCKER_SELECTOR);
  for (let i = 0; i < nodes.length; i += 1) {
    const el = nodes[i] as HTMLElement;
    if (el.offsetWidth > 0 || el.offsetHeight > 0 || el.getClientRects().length > 0) {
      return true;
    }
  }
  return false;
}

const GROUP_COLOR_SWATCHES: Array<{ id: BrowserTabGroupColor; title: string }> = [
  { id: 'none', title: 'Sem grupo' },
  { id: 'blue', title: 'Azul' },
  { id: 'violet', title: 'Roxo' },
  { id: 'emerald', title: 'Verde' },
  { id: 'amber', title: 'Âmbar' },
  { id: 'rose', title: 'Rosa' },
];

function extractHostTitle(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function orderTabsWithPins(tabs: BrowserHubTab[]): BrowserHubTab[] {
  const pinned = tabs.filter((t) => t.pinned);
  const unpinned = tabs.filter((t) => !t.pinned);
  return [...pinned, ...unpinned];
}

function createInitialTabs(data: BrowserData): { tabs: BrowserHubTab[]; activeTabId: string } {
  if (data.tabs && data.tabs.length > 0) {
    const active =
      data.activeTabId && data.tabs.some((t) => t.id === data.activeTabId)
        ? data.activeTabId
        : data.tabs[0].id;
    return { tabs: data.tabs, activeTabId: active };
  }
  const initialId = makePageItemId('tab');
  return {
    tabs: [
      {
        id: initialId,
        title: data.cachedTitle?.trim() || (data.currentUrl ? data.currentUrl : 'Nova guia'),
        url: data.currentUrl || '',
      },
    ],
    activeTabId: initialId,
  };
}

export function BrowserPage({
  note,
  compact = false,
  isPrimaryHub = false,
  tabsInSidebar = false,
  pendingCommand = null,
  recentNotes = [],
  onOpenNote,
  onOpenSideBySide,
  onUpdateTitle,
  onUpdateContent,
  onOpenAsNewNote,
  onAppendToPrimary,
  notesBridge,
  appChrome,
  onNotify,
}: BrowserPageProps) {
  const isNativeWv2 = hasNativeWebViewBridge();
  const surfaceId = useMemo(
    () => `browser_${note.id}_${Math.random().toString(36).slice(2, 6)}`,
    [note.id],
  );
  const data = useMemo(() => parseBrowserData(note.content), [note.content]);
  const initialNoteTabs = useMemo(() => createInitialTabs(data), [data]);

  const [store, setStore] = useState<BrowserStoreState>(() => getBrowserStore());
  const tabs: BrowserHubTab[] = isPrimaryHub ? store.hubTabs : initialNoteTabs.tabs;
  const activeTabId: string = isPrimaryHub ? store.hubActiveTabId : initialNoteTabs.activeTabId;
  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || tabs[0],
    [activeTabId, tabs],
  );
  const currentUrl = activeTab?.url ?? (isPrimaryHub ? '' : data.currentUrl) ?? '';

  const [addressInput, setAddressInput] = useState(currentUrl);
  const [loadingReader, setLoadingReader] = useState(false);
  const [savingUrl, setSavingUrl] = useState<string | null>(null);
  const [bridgeError, setBridgeError] = useState<string | null>(null);
  const [searchState, setSearchState] = useState<SearchViewState | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<BrowserDrawerTab | null>(null);
  const [notesPanelOpen, setNotesPanelOpen] = useState(false);
  const [urlFocused, setUrlFocused] = useState(false);
  // Barra lateral se movendo: o site (janela nativa) não acompanha transform,
  // então some por um instante e uma foto borrada desliza no lugar dele.
  const [sidebarMoving, setSidebarMoving] = useState(false);
  // Segura o site escondido um pouco mais que o movimento, pro blur sair antes.
  const [siteHeld, setSiteHeld] = useState(false);
  const [siteSnapshot, setSiteSnapshot] = useState<{
    tabId: string;
    url: string;
    dataUrl: string;
  } | null>(null);
  // Foto do site já guardada pra esta página? Então menus abrem sem esperar captura.
  const hasCachedSnapshotRef = useRef(false);
  hasCachedSnapshotRef.current = Boolean(
    siteSnapshot && siteSnapshot.tabId === activeTabId && siteSnapshot.url === currentUrl,
  );
  const [barMenuOpen, setBarMenuOpen] = useState(false);
  const [barSubmenu, setBarSubmenu] = useState<'browser' | 'app' | null>(null);
  const barMenuRef = useRef<HTMLDivElement>(null);
  /** Fecha o menu ⋯ e executa a ação escolhida. */
  const runBarAction = (fn: () => void) => {
    setBarMenuOpen(false);
    setBarSubmenu(null);
    fn();
  };
  const [engineMenuOpen, setEngineMenuOpen] = useState(false);
  const [tabContextMenu, setTabContextMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);
  const [dragTabId, setDragTabId] = useState<string | null>(null);
  const [navHistory, setNavHistory] = useState<{ stack: string[]; index: number }>(() => ({
    stack: data.currentUrl ? [data.currentUrl] : [],
    index: data.currentUrl ? 0 : -1,
  }));
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isSurfaceOwner, setIsSurfaceOwner] = useState(true);
  const [isOverlayOpen, setIsOverlayOpen] = useState(false);
  const [tabStates, setTabStates] = useState<Record<string, DrawerTabRuntime>>({});

  const [installedExtensions, setInstalledExtensions] = useState<InstalledBrowserExtension[]>([]);
  const [builtinExtensions, setBuiltinExtensions] = useState<DiscoverableBrowserExtension[]>([]);
  const [discoveredExtensions, setDiscoveredExtensions] = useState<DiscoverableBrowserExtension[]>(
    [],
  );
  const [loadingExtensions, setLoadingExtensions] = useState(false);
  const [hubReaderState, setHubReaderState] = useState<{
    viewMode: 'browse' | 'reader';
    cachedTitle?: string;
    cachedSiteName?: string;
    cachedMarkdown?: string;
  }>({ viewMode: 'browse' });

  const effectiveViewMode = isPrimaryHub ? hubReaderState.viewMode : data.viewMode;
  const effectiveCachedTitle = isPrimaryHub ? hubReaderState.cachedTitle : data.cachedTitle;
  const effectiveCachedSiteName = isPrimaryHub ? hubReaderState.cachedSiteName : data.cachedSiteName;
  const effectiveCachedMarkdown = isPrimaryHub ? hubReaderState.cachedMarkdown : data.cachedMarkdown;
  const latestCurrentUrlRef = useRef(currentUrl);
  latestCurrentUrlRef.current = currentUrl;
  const effectiveViewModeRef = useRef(effectiveViewMode);
  effectiveViewModeRef.current = effectiveViewMode;

  const activeTabRuntime: DrawerTabRuntime = tabStates[activeTabId] || {
    isLoading: false,
    canGoBack: false,
    canGoForward: false,
    isMuted: false,
    isPlayingAudio: false,
  };

  const selectedEngine: BrowserSearchEngine =
    (!isPrimaryHub && data.searchEngine) || store.settings.defaultEngine || 'duckduckgo';
  const selectedEngineOption = useMemo(() => getSearchEngineOption(selectedEngine), [selectedEngine]);

  const iframeRef = useRef<HTMLIFrameElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  // Área exata do site (o "cartão" arredondado dentro do viewport).
  const nativeHostRef = useRef<HTMLDivElement>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);
  const startSearchInputRef = useRef<HTMLInputElement>(null);
  const engineWrapRef = useRef<HTMLDivElement>(null);
  const tabMenuRef = useRef<HTMLDivElement>(null);
  const latestDataRef = useRef<BrowserData>(data);
  latestDataRef.current = data;
  const latestTabsRef = useRef<{ tabs: BrowserHubTab[]; activeTabId: string }>({
    tabs,
    activeTabId,
  });
  latestTabsRef.current = { tabs, activeTabId };

  useEffect(() => {
    setStore(getBrowserStore());
    if (data.bookmarks.length > 0) {
      mergeLegacyBookmarks(data.bookmarks);
    }
    return subscribeBrowserStore((next) => setStore(next));
  }, [data.bookmarks]);

  useEffect(() => {
    setAddressInput(currentUrl);
  }, [currentUrl, note.id]);

  // Fecha o menu ⋯ ao clicar fora ou apertar Esc
  useEffect(() => {
    if (!barMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (barMenuRef.current && !barMenuRef.current.contains(e.target as Node)) {
        setBarMenuOpen(false);
        setBarSubmenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setBarMenuOpen(false);
        setBarSubmenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [barMenuOpen]);

  // Close engine selector popover or tab context menu on outside click
  useEffect(() => {
    if (!engineMenuOpen && !tabContextMenu) return;
    const onDown = (e: MouseEvent) => {
      if (engineMenuOpen && engineWrapRef.current && !engineWrapRef.current.contains(e.target as Node)) {
        setEngineMenuOpen(false);
      }
      if (tabContextMenu && tabMenuRef.current && !tabMenuRef.current.contains(e.target as Node)) {
        setTabContextMenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [engineMenuOpen, tabContextMenu]);

  useEffect(() => {
    if (!isNativeWv2) return;
    sendNativeWebViewMessage({
      type: 'wv2-apply-settings',
      trackingPrevention: store.settings.trackingPrevention,
      colorScheme: store.settings.colorScheme,
      defaultZoom: store.settings.defaultZoom,
      enableJavaScript: store.settings.enableJavaScript,
      enableAutofill: store.settings.enableAutofill,
      enablePasswordSave: store.settings.enablePasswordSave,
    });
  }, [
    isNativeWv2,
    store.settings.colorScheme,
    store.settings.defaultZoom,
    store.settings.enableAutofill,
    store.settings.enableJavaScript,
    store.settings.enablePasswordSave,
    store.settings.trackingPrevention,
  ]);

  const refreshExtensions = useCallback(() => {
    if (!isNativeWv2) return;
    setLoadingExtensions(true);
    sendNativeWebViewMessage({ type: 'wv2-list-extensions' });
  }, [isNativeWv2]);

  useEffect(() => {
    if (!isNativeWv2) return;
    claimNativeSurface(surfaceId);
    setIsSurfaceOwner(getActiveNativeSurfaceOwner() === surfaceId);
    const unsub = onNativeSurfaceOwnerChange((ownerId) => {
      setIsSurfaceOwner(ownerId === surfaceId);
    });
    sendNativeWebViewMessage({ type: 'wv2-ping' });
    refreshExtensions();
    return () => {
      unsub();
      releaseNativeSurface(surfaceId);
      sendNativeWebViewMessage({ type: 'wv2-bounds', visible: false });
    };
  }, [isNativeWv2, refreshExtensions, surfaceId]);

  const persistBrowser = useCallback(
    (updater: (prev: BrowserData) => BrowserData) => {
      if (isPrimaryHub) return;
      const next = updater(latestDataRef.current);
      onUpdateContent(JSON.stringify(next));
    },
    [isPrimaryHub, onUpdateContent],
  );

  const commitBrowserState = useCallback(
    (
      nextTabs: BrowserHubTab[],
      nextActiveId: string,
      meta?: {
        currentUrl?: string;
        viewMode?: 'browse' | 'reader';
        cachedTitle?: string;
        cachedSiteName?: string;
        cachedMarkdown?: string;
      },
    ) => {
      const ordered = orderTabsWithPins(nextTabs);
      const safeActive = ordered.some((t) => t.id === nextActiveId) ? nextActiveId : ordered[0].id;
      if (isPrimaryHub) {
        updateHubTabsState(ordered, safeActive);
        if (meta && (meta.viewMode !== undefined || 'cachedMarkdown' in meta || 'cachedTitle' in meta)) {
          setHubReaderState((prev) => ({
            viewMode: meta.viewMode ?? prev.viewMode,
            cachedTitle: 'cachedTitle' in meta ? meta.cachedTitle : prev.cachedTitle,
            cachedSiteName: 'cachedSiteName' in meta ? meta.cachedSiteName : prev.cachedSiteName,
            cachedMarkdown: 'cachedMarkdown' in meta ? meta.cachedMarkdown : prev.cachedMarkdown,
          }));
        }
        return;
      }
      persistBrowser((prev) => ({
        ...prev,
        tabs: ordered,
        activeTabId: safeActive,
        currentUrl: meta?.currentUrl ?? prev.currentUrl,
        viewMode: meta?.viewMode ?? prev.viewMode,
        cachedTitle: meta && 'cachedTitle' in meta ? meta.cachedTitle : prev.cachedTitle,
        cachedSiteName: meta && 'cachedSiteName' in meta ? meta.cachedSiteName : prev.cachedSiteName,
        cachedMarkdown: meta && 'cachedMarkdown' in meta ? meta.cachedMarkdown : prev.cachedMarkdown,
      }));
    },
    [isPrimaryHub, persistBrowser],
  );

  const extractArticleWithFallback = useCallback(
    async (
      targetUrl: string,
    ): Promise<{ article: WebArticleResult; selection: string }> => {
      if (isNativeWv2 && isSurfaceOwner) {
        const live = await extractFromNativeWebView(latestTabsRef.current.activeTabId);
        if (live && live.html) {
          const article = extractReadableFromHtml(live.html, live.url || targetUrl, {
            title: live.title,
            siteName: live.siteName,
            description: live.description,
          });
          return { article, selection: live.selection.trim() };
        }
      }
      const article = await fetchWebArticle(targetUrl);
      return { article, selection: '' };
    },
    [isNativeWv2, isSurfaceOwner],
  );

  const loadArticleMeta = useCallback(
    async (targetUrl: string, showSpinner = false) => {
      if (!targetUrl) return;
      if (showSpinner) setLoadingReader(true);
      setBridgeError(null);
      try {
        const { article } = await extractArticleWithFallback(targetUrl);
        const curTabs = latestTabsRef.current.tabs;
        const curActiveId = latestTabsRef.current.activeTabId;
        const updatedTabs = curTabs.map((t) =>
          t.id === curActiveId && (t.url === targetUrl || t.url === article.finalUrl)
            ? { ...t, url: article.finalUrl, title: article.title }
            : t,
        );
        commitBrowserState(updatedTabs, curActiveId, {
          currentUrl: article.finalUrl,
          cachedTitle: article.title,
          cachedSiteName: article.siteName,
          cachedMarkdown: article.markdown,
        });
        recordBrowserVisit({ url: article.finalUrl, title: article.title });
        if (!isPrimaryHub && (!note.title.trim() || note.title === 'Navegador Web')) {
          onUpdateTitle(article.title.slice(0, 64));
        }
      } catch (err) {
        if (!isNativeWv2 || showSpinner) {
          const msg = err instanceof Error ? err.message : 'Erro ao ler página web.';
          setBridgeError(msg);
        }
      } finally {
        if (showSpinner) setLoadingReader(false);
      }
    },
    [
      commitBrowserState,
      extractArticleWithFallback,
      isNativeWv2,
      isPrimaryHub,
      note.title,
      onUpdateTitle,
    ],
  );

  const navigateToUrl = useCallback(
    (
      rawInput: string,
      pushHistory = true,
      forcedViewMode?: 'browse' | 'reader',
      targetTabOverride?: string,
    ) => {
      const url = normalizeDirectUrl(rawInput);
      const tabId = targetTabOverride || latestTabsRef.current.activeTabId;
      setSearchState(null);
      setEngineMenuOpen(false);
      setTabContextMenu(null);

      if (!url) {
        setAddressInput('');
        const updatedTabs = latestTabsRef.current.tabs.map((t) =>
          t.id === tabId ? { ...t, url: '', title: 'Nova guia' } : t,
        );
        commitBrowserState(updatedTabs, tabId, {
          currentUrl: '',
          viewMode: 'browse',
          cachedTitle: undefined,
          cachedMarkdown: undefined,
        });
        if (isNativeWv2) {
          sendNativeWebViewMessage({ type: 'wv2-bounds', visible: false });
        }
        return;
      }

      setAddressInput(url);
      setBridgeError(null);

      if (pushHistory) {
        setNavHistory((prev) => {
          const head = prev.stack.slice(0, prev.index + 1);
          if (head[head.length - 1] === url) return prev;
          const nextStack = [...head, url].slice(-30);
          return { stack: nextStack, index: nextStack.length - 1 };
        });
      }

      const nextViewMode = forcedViewMode ?? effectiveViewModeRef.current;
      const hostLabel = extractHostTitle(url);

      const updatedTabs = latestTabsRef.current.tabs.map((t) =>
        t.id === tabId ? { ...t, url, title: hostLabel } : t,
      );
      commitBrowserState(updatedTabs, tabId, {
        currentUrl: url,
        viewMode: nextViewMode,
        cachedTitle: hostLabel,
        cachedSiteName: hostLabel,
        cachedMarkdown: undefined,
      });

      recordBrowserVisit({ url, title: hostLabel });

      if (isNativeWv2 && nextViewMode === 'browse') {
        claimNativeSurface(surfaceId);
        sendNativeWebViewMessage({ type: 'wv2-activate-tab', tabId, url });
        sendNativeWebViewMessage({ type: 'wv2-navigate', tabId, url });
      } else {
        void loadArticleMeta(url, nextViewMode === 'reader');
      }
    },
    [commitBrowserState, isNativeWv2, loadArticleMeta, surfaceId],
  );

  const focusBlankSearchInput = useCallback(() => {
    window.setTimeout(() => {
      if (startSearchInputRef.current) {
        startSearchInputRef.current.focus();
      } else if (urlInputRef.current) {
        urlInputRef.current.focus();
        urlInputRef.current.select();
      }
    }, 30);
  }, []);

  const handleNewTab = useCallback(
    (initialUrl = '') => {
      const nextId = makePageItemId('btab');
      const targetUrl = normalizeDirectUrl(initialUrl || store.settings.homePageUrl || '');
      const title = targetUrl ? extractHostTitle(targetUrl) : 'Nova guia';

      setSearchState(null);
      setEngineMenuOpen(false);
      setTabContextMenu(null);
      const nextTabs = [...latestTabsRef.current.tabs, { id: nextId, title, url: targetUrl }].slice(
        -24,
      );
      commitBrowserState(nextTabs, nextId, {
        currentUrl: targetUrl,
        viewMode: 'browse',
        cachedTitle: title,
        cachedMarkdown: undefined,
      });

      if (isNativeWv2) {
        claimNativeSurface(surfaceId);
        sendNativeWebViewMessage({ type: 'wv2-activate-tab', tabId: nextId, url: targetUrl });
        if (targetUrl) {
          sendNativeWebViewMessage({ type: 'wv2-navigate', tabId: nextId, url: targetUrl });
        } else {
          sendNativeWebViewMessage({ type: 'wv2-bounds', visible: false });
          focusBlankSearchInput();
        }
      } else if (!targetUrl) {
        focusBlankSearchInput();
      }
    },
    [commitBrowserState, focusBlankSearchInput, isNativeWv2, store.settings.homePageUrl, surfaceId],
  );

  const handleSelectTab = useCallback(
    (tabId: string) => {
      const target = latestTabsRef.current.tabs.find((t) => t.id === tabId);
      if (!target) return;
      setSearchState(null);
      setEngineMenuOpen(false);
      setTabContextMenu(null);
      commitBrowserState(latestTabsRef.current.tabs, tabId, {
        currentUrl: target.url,
        viewMode: 'browse',
        cachedTitle: target.title,
        cachedMarkdown: undefined,
      });
      if (isNativeWv2) {
        claimNativeSurface(surfaceId);
        sendNativeWebViewMessage({ type: 'wv2-activate-tab', tabId, url: target.url });
      }
    },
    [commitBrowserState, isNativeWv2, surfaceId],
  );

  const handleCloseTab = useCallback(
    (tabId: string) => {
      const curTabs = latestTabsRef.current.tabs;
      const idx = curTabs.findIndex((t) => t.id === tabId);
      const target = idx >= 0 ? curTabs[idx] : null;
      setTabContextMenu(null);

      if (target && target.url.trim()) {
        pushClosedBrowserTab({
          id: target.id,
          title: target.title,
          url: target.url,
          faviconUrl: target.faviconUrl,
          groupColor: target.groupColor,
          index: idx,
        });
      }
      if (isNativeWv2) {
        sendNativeWebViewMessage({ type: 'wv2-close-tab', tabId });
      }
      if (curTabs.length <= 1) {
        const freshId = makePageItemId('btab');
        commitBrowserState([{ id: freshId, title: 'Nova guia', url: '' }], freshId, {
          currentUrl: '',
          viewMode: 'browse',
          cachedTitle: undefined,
          cachedMarkdown: undefined,
        });
        focusBlankSearchInput();
        return;
      }
      const nextTabs = curTabs.filter((t) => t.id !== tabId);
      const nextActive =
        tabId === latestTabsRef.current.activeTabId
          ? nextTabs[Math.max(0, Math.min(idx, nextTabs.length - 1))]
          : nextTabs.find((t) => t.id === latestTabsRef.current.activeTabId) || nextTabs[0];
      commitBrowserState(nextTabs, nextActive.id, {
        currentUrl: nextActive.url,
        viewMode: 'browse',
        cachedTitle: nextActive.title,
        cachedMarkdown: undefined,
      });
      if (isNativeWv2) {
        sendNativeWebViewMessage({
          type: 'wv2-activate-tab',
          tabId: nextActive.id,
          url: nextActive.url,
        });
      }
    },
    [commitBrowserState, focusBlankSearchInput, isNativeWv2],
  );

  const handleReopenClosedTab = useCallback(
    (specificId?: string) => {
      const res = specificId ? restoreSpecificClosedTab(specificId) : popClosedBrowserTab();
      const restored = res.tab;
      if (!restored) {
        onNotify('Nenhuma aba fechada recentemente');
        return;
      }
      const newTabId = makePageItemId('btab');
      const restoredTab: BrowserHubTab = {
        id: newTabId,
        title: restored.title || extractHostTitle(restored.url),
        url: restored.url,
        faviconUrl: restored.faviconUrl,
        groupColor: restored.groupColor,
      };
      const curTabs = latestTabsRef.current.tabs;
      let nextTabs: BrowserHubTab[];
      if (curTabs.length === 1 && !curTabs[0].url.trim()) {
        nextTabs = [restoredTab];
      } else {
        const insertAt = Math.min(Math.max(0, restored.index), curTabs.length);
        nextTabs = [...curTabs.slice(0, insertAt), restoredTab, ...curTabs.slice(insertAt)];
      }
      setSearchState(null);
      setEngineMenuOpen(false);
      commitBrowserState(nextTabs, newTabId, {
        currentUrl: restored.url,
        viewMode: 'browse',
        cachedTitle: restoredTab.title,
        cachedMarkdown: undefined,
      });
      if (isNativeWv2) {
        claimNativeSurface(surfaceId);
        sendNativeWebViewMessage({ type: 'wv2-activate-tab', tabId: newTabId, url: restored.url });
        sendNativeWebViewMessage({ type: 'wv2-navigate', tabId: newTabId, url: restored.url });
      }
      onNotify(`Aba reaberta: ${restoredTab.title}`);
    },
    [commitBrowserState, isNativeWv2, onNotify, surfaceId],
  );

  const handleTogglePinTab = useCallback(
    (tabId: string) => {
      const nextTabs = latestTabsRef.current.tabs.map((t) =>
        t.id === tabId ? { ...t, pinned: !t.pinned } : t,
      );
      commitBrowserState(nextTabs, latestTabsRef.current.activeTabId);
      setTabContextMenu(null);
    },
    [commitBrowserState],
  );

  const handleSetTabColor = useCallback(
    (tabId: string, color: BrowserTabGroupColor) => {
      const nextTabs = latestTabsRef.current.tabs.map((t) =>
        t.id === tabId ? { ...t, groupColor: color === 'none' ? undefined : color } : t,
      );
      commitBrowserState(nextTabs, latestTabsRef.current.activeTabId);
      setTabContextMenu(null);
    },
    [commitBrowserState],
  );

  const handleToggleMuteTab = useCallback(
    (tabId: string) => {
      const muted = Boolean(tabStates[tabId]?.isMuted);
      if (isNativeWv2) {
        sendNativeWebViewMessage({ type: 'wv2-mute', tabId, muted: !muted });
      }
      setTabContextMenu(null);
    },
    [isNativeWv2, tabStates],
  );

  const handleDuplicateTab = useCallback(
    (tabId: string) => {
      const curTabs = latestTabsRef.current.tabs;
      const idx = curTabs.findIndex((t) => t.id === tabId);
      if (idx < 0) return;
      const src = curTabs[idx];
      const dupId = makePageItemId('btab');
      const dupTab: BrowserHubTab = {
        ...src,
        id: dupId,
        pinned: false,
      };
      const nextTabs = [...curTabs.slice(0, idx + 1), dupTab, ...curTabs.slice(idx + 1)];
      commitBrowserState(nextTabs, dupId, {
        currentUrl: dupTab.url,
        viewMode: 'browse',
        cachedTitle: dupTab.title,
        cachedMarkdown: undefined,
      });
      if (isNativeWv2 && dupTab.url) {
        claimNativeSurface(surfaceId);
        sendNativeWebViewMessage({ type: 'wv2-activate-tab', tabId: dupId, url: dupTab.url });
        sendNativeWebViewMessage({ type: 'wv2-navigate', tabId: dupId, url: dupTab.url });
      }
      setTabContextMenu(null);
    },
    [commitBrowserState, isNativeWv2, surfaceId],
  );

  const handleCloseOtherTabs = useCallback(
    (keepTabId: string) => {
      const curTabs = latestTabsRef.current.tabs;
      curTabs.forEach((t, idx) => {
        if (t.id !== keepTabId && !t.pinned) {
          if (t.url.trim()) {
            pushClosedBrowserTab({
              id: t.id,
              title: t.title,
              url: t.url,
              faviconUrl: t.faviconUrl,
              groupColor: t.groupColor,
              index: idx,
            });
          }
          if (isNativeWv2) {
            sendNativeWebViewMessage({ type: 'wv2-close-tab', tabId: t.id });
          }
        }
      });
      const nextTabs = curTabs.filter((t) => t.id === keepTabId || t.pinned);
      const target = nextTabs.find((t) => t.id === keepTabId) || nextTabs[0];
      commitBrowserState(nextTabs, target.id, {
        currentUrl: target.url,
        viewMode: 'browse',
        cachedTitle: target.title,
      });
      if (isNativeWv2) {
        sendNativeWebViewMessage({ type: 'wv2-activate-tab', tabId: target.id, url: target.url });
      }
      setTabContextMenu(null);
    },
    [commitBrowserState, isNativeWv2],
  );

  const handleCloseDuplicateTabs = useCallback(() => {
    const curTabs = latestTabsRef.current.tabs;
    const seen = new Set<string>();
    const kept: BrowserHubTab[] = [];
    let removed = 0;
    curTabs.forEach((t, idx) => {
      const key = t.url.trim().toLowerCase();
      if (key && seen.has(key) && !t.pinned) {
        removed += 1;
        pushClosedBrowserTab({
          id: t.id,
          title: t.title,
          url: t.url,
          faviconUrl: t.faviconUrl,
          groupColor: t.groupColor,
          index: idx,
        });
        if (isNativeWv2) {
          sendNativeWebViewMessage({ type: 'wv2-close-tab', tabId: t.id });
        }
      } else {
        if (key) seen.add(key);
        kept.push(t);
      }
    });
    if (removed === 0) {
      onNotify('Nenhuma aba duplicada encontrada');
      return;
    }
    const nextActive = kept.some((t) => t.id === latestTabsRef.current.activeTabId)
      ? latestTabsRef.current.activeTabId
      : kept[0].id;
    commitBrowserState(kept, nextActive);
    onNotify(`${removed} aba(s) duplicada(s) fechada(s)`);
  }, [commitBrowserState, isNativeWv2, onNotify]);

  const handleSaveSessionToNote = useCallback(() => {
    const valid = latestTabsRef.current.tabs.filter((t) => t.url.trim());
    if (valid.length === 0) {
      onNotify('Nenhuma página aberta para salvar');
      return;
    }
    const stamp = new Date().toLocaleString('pt-BR');
    const lines = valid.map((t) => `- [${t.title || t.url}](${t.url})`).join('\n');
    onOpenAsNewNote(`Sessão Web (${valid.length} abas)`, `> Salvo em ${stamp}\n\n${lines}`);
    onNotify('Sessão de abas salva em uma nota');
  }, [onNotify, onOpenAsNewNote]);

  const handleDropTab = useCallback(
    (targetTabId: string) => {
      if (!dragTabId || dragTabId === targetTabId) return;
      const curTabs = [...latestTabsRef.current.tabs];
      const fromIdx = curTabs.findIndex((t) => t.id === dragTabId);
      const toIdx = curTabs.findIndex((t) => t.id === targetTabId);
      if (fromIdx < 0 || toIdx < 0) return;
      const [moved] = curTabs.splice(fromIdx, 1);
      curTabs.splice(toIdx, 0, moved);
      commitBrowserState(curTabs, latestTabsRef.current.activeTabId);
      setDragTabId(null);
    },
    [commitBrowserState, dragTabId],
  );

  const executeSearch = useCallback(
    async (rawQuery: string, engineOverride?: BrowserSearchEngine) => {
      const query = rawQuery.trim();
      if (!query) return;

      const engine =
        engineOverride ??
        (latestDataRef.current.searchEngine || store.settings.defaultEngine || 'duckduckgo');
      const opt = getSearchEngineOption(engine);
      setBridgeError(null);
      setEngineMenuOpen(false);
      setAddressInput(query);

      if (opt.mode === 'popup' && opt.buildUrl) {
        if (isNativeWv2) {
          navigateToUrl(opt.buildUrl(query), true, 'browse');
        } else {
          openPopupBrowserWindow(opt.buildUrl(query));
          onNotify(`Pesquisa aberta no ${opt.shortLabel} (janela externa)`);
        }
        return;
      }

      const curTabs = latestTabsRef.current.tabs;
      const curActiveId = latestTabsRef.current.activeTabId;
      commitBrowserState(
        curTabs.map((t) => (t.id === curActiveId ? { ...t, url: '', title: `Busca: ${query}` } : t)),
        curActiveId,
        {
          currentUrl: '',
          viewMode: 'browse',
          cachedTitle: undefined,
          cachedMarkdown: undefined,
        },
      );
      if (isNativeWv2) {
        sendNativeWebViewMessage({ type: 'wv2-bounds', visible: false });
      }
      setSearchState({
        query,
        engine,
        loading: true,
        error: null,
        response: null,
      });

      try {
        const response = await runInAppSearch(query, engine);
        setSearchState({
          query,
          engine,
          loading: false,
          error: null,
          response,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro ao pesquisar.';
        setSearchState({
          query,
          engine,
          loading: false,
          error: msg,
          response: null,
        });
      }
    },
    [commitBrowserState, isNativeWv2, navigateToUrl, onNotify, store.settings.defaultEngine],
  );

  useEffect(() => {
    if (!isNativeWv2 || !isSurfaceOwner) return;
    if (effectiveViewMode === 'browse') {
      sendNativeWebViewMessage({
        type: 'wv2-activate-tab',
        tabId: activeTabId,
        url: currentUrl,
      });
    }
  }, [activeTabId, currentUrl, effectiveViewMode, isNativeWv2, isSurfaceOwner, note.id]);

  const shortcutHandlerRef = useRef<
    (action: string, index?: number, cmd?: BrowserPendingCommand) => void
  >(() => {});

  useEffect(() => {
    if (!isNativeWv2) return;
    return onNativeWebViewMessage((msg) => {
      if (msg.type === 'wv2-ready') return;
      if (msg.type === 'wv2-cleared') {
        onNotify('Dados de navegação limpos');
        return;
      }
      if (msg.type === 'wv2-extension-toast') {
        onNotify(msg.message);
        return;
      }
      if (msg.type === 'wv2-download') {
        const fileName = msg.filePath.split(/[/\\]/).pop() || 'arquivo';
        onNotify(`Download iniciado: ${fileName}`);
        return;
      }
      if (msg.type === 'wv2-shortcut') {
        if (isSurfaceOwner) {
          shortcutHandlerRef.current(msg.action, msg.index);
        }
        return;
      }
      if (msg.type === 'wv2-extensions') {
        setInstalledExtensions(msg.installed || []);
        setBuiltinExtensions(msg.builtin || []);
        setDiscoveredExtensions(msg.discovered || []);
        setLoadingExtensions(false);
        return;
      }
      if (msg.type !== 'wv2-state' || !isSurfaceOwner) return;

      const msgTabId = msg.tabId || latestTabsRef.current.activeTabId;
      setTabStates((prev) => ({
        ...prev,
        [msgTabId]: {
          isLoading: msg.isLoading,
          canGoBack: msg.canGoBack,
          canGoForward: msg.canGoForward,
          isMuted: msg.isMuted,
          isPlayingAudio: Boolean(msg.isPlayingAudio),
        },
      }));

      if (msg.url) {
        if (
          msgTabId === latestTabsRef.current.activeTabId &&
          document.activeElement !== urlInputRef.current
        ) {
          setAddressInput(msg.url);
        }

        const nextTitle = msg.title?.trim();
        recordBrowserVisit({
          url: msg.url,
          title: nextTitle,
          faviconUrl: msg.faviconUrl,
        });

        const curTabs = latestTabsRef.current.tabs;
        let changed = false;
        const updatedTabs = curTabs.map((t) => {
          if (t.id !== msgTabId) return t;
          const resolvedTitle = nextTitle || t.title;
          const resolvedFav = msg.faviconUrl || t.faviconUrl;
          if (t.url === msg.url && t.title === resolvedTitle && t.faviconUrl === resolvedFav) {
            return t;
          }
          changed = true;
          return { ...t, url: msg.url, title: resolvedTitle, faviconUrl: resolvedFav };
        });
        const isCur = msgTabId === latestTabsRef.current.activeTabId;
        if (changed) {
          commitBrowserState(updatedTabs, latestTabsRef.current.activeTabId, {
            currentUrl: isCur ? msg.url : undefined,
            cachedTitle: isCur && nextTitle ? nextTitle : undefined,
            cachedMarkdown: isCur ? undefined : undefined,
          });
        }
      }
    });
  }, [commitBrowserState, isNativeWv2, isSurfaceOwner, onNotify]);

  useEffect(() => {
    if (!isNativeWv2) return;
    let lastOverlay = hasVisibleModalOverlay();
    const syncOverlayFlag = () => {
      const next = hasVisibleModalOverlay();
      if (next && !lastOverlay) {
        // Menu/janela acabou de abrir: esconde o site JÁ (antes do React), senão
        // o menu fica por baixo do site até a próxima volta do React = "delay".
        sendNativeWebViewMessage({
          type: 'wv2-bounds',
          visible: false,
          snapshot: !hasCachedSnapshotRef.current,
        });
      }
      lastOverlay = next;
      setIsOverlayOpen((prev) => (prev === next ? prev : next));
    };
    syncOverlayFlag();
    const mo = new MutationObserver(syncOverlayFlag);
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-modal'],
    });
    return () => mo.disconnect();
  }, [isNativeWv2]);

  // Note: side panel stays visible alongside the live site because we measure viewportRef instead of the full page!
  useEffect(() => {
    if (!isNativeWv2) return;
    const shouldShow =
      isSurfaceOwner &&
      Boolean(currentUrl) &&
      effectiveViewMode === 'browse' &&
      !engineMenuOpen &&
      !isOverlayOpen &&
      !siteHeld;

    // Algo do app cobre o site (menu, configurações…): o WebView nativo não
    // pode ficar por baixo do HTML, então tira uma foto do site antes de escondê-lo.
    const coveredByOverlay =
      isSurfaceOwner &&
      Boolean(currentUrl) &&
      effectiveViewMode === 'browse' &&
      (engineMenuOpen || isOverlayOpen);

    const pushBounds = () => {
      const el = nativeHostRef.current ?? viewportRef.current;
      if (!shouldShow || !el) {
        sendNativeWebViewMessage({
          type: 'wv2-bounds',
          visible: false,
          snapshot: coveredByOverlay && !hasCachedSnapshotRef.current,
        });
        lastSentKey = '';
        return;
      }
      const rect = el.getBoundingClientRect();
      // Cor da moldura em volta do site: os cantos arredondados são pintados nela.
      // pore. flow: o site é o fundo do cartão; só os cantos de baixo são
      // arredondados, na cor do fundo do app (fora do cartão).
      const flow = isPrimaryHub;
      const colorSource = flow
        ? document.querySelector<HTMLElement>('.app-shell') ?? document.body
        : viewportRef.current;
      const cornerColor = colorSource ? getComputedStyle(colorSource).backgroundColor : '';
      const cornerMask = flow ? (activeDrawer ? '0010' : '0011') : '1111';
      const radius = flow ? 14 : 10;
      const key = `${rect.left}|${rect.top}|${rect.width}|${rect.height}|${window.devicePixelRatio}|${cornerColor}|${cornerMask}`;
      if (key === lastSentKey) return;
      lastSentKey = key;
      sendNativeWebViewMessage({
        type: 'wv2-bounds',
        visible: rect.width >= 24 && rect.height >= 24,
        x: rect.left,
        y: rect.top,
        width: rect.width,
        height: rect.height,
        viewportW: window.innerWidth,
        viewportH: window.innerHeight,
        dpr: window.devicePixelRatio,
        // Cantos arredondados do site (como no Edge), em px da página.
        radius,
        cornerColor,
        cornerMask,
      });
    };

    // Junta vários avisos (resize, ResizeObserver, scroll) em um envio por quadro.
    let lastSentKey = '';
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        pushBounds();
      });
    };

    pushBounds();
    let ro: ResizeObserver | null = null;
    if (viewportRef.current && typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(schedule);
      ro.observe(viewportRef.current);
      if (nativeHostRef.current) ro.observe(nativeHostRef.current);
    }
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);

    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      ro?.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [
    activeDrawer,
    notesPanelOpen,
    siteHeld,
    currentUrl,
    effectiveViewMode,
    engineMenuOpen,
    isNativeWv2,
    isOverlayOpen,
    isSurfaceOwner,
  ]);

  useEffect(() => {
    if (!pendingCommand || pendingCommand.token <= lastConsumedCommandToken) return;
    lastConsumedCommandToken = pendingCommand.token;
    shortcutHandlerRef.current(pendingCommand.action, pendingCommand.index, pendingCommand);
  }, [pendingCommand]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if ((mod && !e.shiftKey && !e.altKey && key === 'l') || (!mod && !e.shiftKey && e.altKey && key === 'd')) {
        e.preventDefault();
        shortcutHandlerRef.current('focus-address');
      } else if (mod && !e.shiftKey && !e.altKey && key === 'd') {
        e.preventDefault();
        shortcutHandlerRef.current('toggle-bookmark');
      } else if (mod && !e.shiftKey && !e.altKey && key === 'h') {
        e.preventDefault();
        shortcutHandlerRef.current('open-history');
      } else if (mod && !e.altKey && e.key === 'Tab') {
        e.preventDefault();
        shortcutHandlerRef.current(e.shiftKey ? 'prev-tab' : 'next-tab');
      } else if (mod && !e.shiftKey && !e.altKey && key >= '1' && key <= '9') {
        e.preventDefault();
        shortcutHandlerRef.current('select-tab-index', Number(key) - 1);
      } else if (!mod && !e.shiftKey && e.altKey && e.key === 'ArrowLeft') {
        e.preventDefault();
        shortcutHandlerRef.current('go-back');
      } else if (!mod && !e.shiftKey && e.altKey && e.key === 'ArrowRight') {
        e.preventDefault();
        shortcutHandlerRef.current('go-forward');
      } else if ((mod && !e.shiftKey && !e.altKey && key === 'r') || (!mod && !e.shiftKey && !e.altKey && e.key === 'F5')) {
        e.preventDefault();
        shortcutHandlerRef.current('reload-tab');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const onIframeMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const msg = e.data as { type?: string; url?: string; title?: string } | null;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'pore-browser-nav' && typeof msg.url === 'string') {
        navigateToUrl(msg.url, true);
      } else if (
        msg.type === 'pore-browser-open-popup' &&
        typeof msg.url === 'string' &&
        /^https?:\/\//i.test(msg.url)
      ) {
        openPopupBrowserWindow(msg.url);
      } else if (msg.type === 'pore-browser-loaded' && typeof msg.url === 'string') {
        setAddressInput(msg.url);
        if (msg.title && msg.title.trim()) {
          persistBrowser((prev) => ({
            ...prev,
            currentUrl: msg.url || prev.currentUrl,
            cachedTitle: msg.title?.trim() || prev.cachedTitle,
          }));
        }
      }
    };
    window.addEventListener('message', onIframeMessage);
    return () => window.removeEventListener('message', onIframeMessage);
  }, [navigateToUrl, persistBrowser]);

  const handleSubmitAddress = (e: FormEvent) => {
    e.preventDefault();
    const raw = addressInput.trim();
    if (!raw) {
      navigateToUrl('', false);
      return;
    }
    if (isDirectUrlInput(raw)) {
      navigateToUrl(raw, true);
    } else {
      void executeSearch(raw);
    }
  };

  const handleEngineChange = (nextEngine: BrowserSearchEngine) => {
    setEngineMenuOpen(false);
    persistBrowser((prev) => ({ ...prev, searchEngine: nextEngine }));
    updateBrowserPreferences({ defaultEngine: nextEngine });
    const nextOpt = getSearchEngineOption(nextEngine);
    const activeQuery =
      searchState?.query || (!isDirectUrlInput(addressInput) ? addressInput.trim() : '');
    if (nextOpt.mode === 'in-app' && activeQuery) {
      void executeSearch(activeQuery, nextEngine);
    }
  };

  const handlePasteUrl = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        onNotify('Área de transferência vazia');
        return;
      }
      setAddressInput(text);
      if (isDirectUrlInput(text)) {
        navigateToUrl(text, true);
      } else {
        void executeSearch(text);
      }
    } catch {
      onNotify('Cole na barra de endereço usando Ctrl+V');
    }
  };

  const handleCaptureUrlToNote = async (targetUrl: string, fallbackTitle?: string) => {
    setSavingUrl(targetUrl);
    try {
      const res = await fetchWebArticle(targetUrl);
      const title = res.title || fallbackTitle || 'Recorte Web';
      const body = `> Fonte: [${title}](${res.finalUrl || targetUrl})\n\n${res.markdown || '_Sem texto extraível._'}`;
      onOpenAsNewNote(title, body);
      onNotify('Artigo capturado como nova nota');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Não foi possível capturar a página');
    } finally {
      setSavingUrl(null);
    }
  };

  const isNativeBrowseActive =
    isNativeWv2 && isSurfaceOwner && Boolean(currentUrl) && effectiveViewMode === 'browse';
  const canGoBack = isNativeBrowseActive ? activeTabRuntime.canGoBack : navHistory.index > 0;
  const canGoForward = isNativeBrowseActive
    ? activeTabRuntime.canGoForward
    : navHistory.index >= 0 && navHistory.index < navHistory.stack.length - 1;

  const handleBack = () => {
    if (!canGoBack) return;
    if (isNativeBrowseActive) {
      sendNativeWebViewMessage({ type: 'wv2-back', tabId: activeTabId });
      return;
    }
    const nextIdx = navHistory.index - 1;
    const targetUrl = navHistory.stack[nextIdx];
    setNavHistory((prev) => ({ ...prev, index: nextIdx }));
    navigateToUrl(targetUrl, false);
  };

  const handleForward = () => {
    if (!canGoForward) return;
    if (isNativeBrowseActive) {
      sendNativeWebViewMessage({ type: 'wv2-forward', tabId: activeTabId });
      return;
    }
    const nextIdx = navHistory.index + 1;
    const targetUrl = navHistory.stack[nextIdx];
    setNavHistory((prev) => ({ ...prev, index: nextIdx }));
    navigateToUrl(targetUrl, false);
  };

  const handleReload = () => {
    if (!currentUrl) return;
    if (isNativeBrowseActive) {
      sendNativeWebViewMessage({
        type: activeTabRuntime.isLoading ? 'wv2-stop' : 'wv2-reload',
        tabId: activeTabId,
      });
      return;
    }
    setReloadNonce((n) => n + 1);
    void loadArticleMeta(currentUrl, effectiveViewMode === 'reader');
  };

  const isBookmarked = Boolean(
    currentUrl && store.bookmarks.some((b) => sameBookmarkUrl(b.url, currentUrl)),
  );

  const toggleBookmark = () => {
    if (!currentUrl) return;
    if (isBookmarked) {
      removeGlobalBookmark(currentUrl);
      onNotify('Removido dos favoritos');
    } else {
      upsertGlobalBookmark({
        title: activeTab?.title || effectiveCachedTitle?.trim() || currentUrl,
        url: currentUrl,
        folder: 'Geral',
        faviconUrl: activeTab?.faviconUrl,
      });
      onNotify('Salvo nos Favoritos');
    }
  };

  const toggleReaderMode = () => {
    if (!currentUrl) return;
    const nextMode = effectiveViewMode === 'reader' ? 'browse' : 'reader';
    commitBrowserState(tabs, activeTabId, { viewMode: nextMode });
    if (nextMode === 'reader') {
      void loadArticleMeta(currentUrl, true);
    }
  };

  const handleCaptureToNote = async () => {
    if (!currentUrl) return;
    let md = effectiveCachedMarkdown;
    let title = activeTab?.title || effectiveCachedTitle || 'Recorte Web';
    if (!md || isNativeWv2) {
      setLoadingReader(true);
      try {
        const { article } = await extractArticleWithFallback(currentUrl);
        md = article.markdown || md;
        title = article.title || title;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Não foi possível capturar a página');
        setLoadingReader(false);
        return;
      }
      setLoadingReader(false);
    }
    const body = `> Fonte: [${title}](${currentUrl})\n\n${md || '_Sem texto extraível._'}`;
    onOpenAsNewNote(title, body);
    onNotify('Artigo capturado como nova nota');
  };

  const handleSendToPrimaryNote = async () => {
    if (!currentUrl) return;
    if (!onAppendToPrimary) {
      await handleCiteToPageNote();
      return;
    }
    let md = effectiveCachedMarkdown;
    let title = activeTab?.title || effectiveCachedTitle || currentUrl;
    let selection = '';
    if (!md || isNativeWv2) {
      setLoadingReader(true);
      try {
        const extracted = await extractArticleWithFallback(currentUrl);
        selection = extracted.selection;
        md = extracted.article.markdown || md;
        title = extracted.article.title || title;
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Erro ao extrair conteúdo');
        setLoadingReader(false);
        return;
      }
      setLoadingReader(false);
    }
    const excerpt = selection || (md || '').slice(0, 1600);
    onAppendToPrimary(`\n:::callout[info] ${title}\nFonte: ${currentUrl}\n\n${excerpt}\n:::\n`);
    onNotify(
      selection
        ? 'Trecho selecionado inserido na nota principal'
        : 'Trecho inserido na nota principal',
    );
  };

  /** "Citar" no navegador principal: o trecho selecionado vai pra nota da página. */
  const handleCiteToPageNote = async () => {
    if (!notesBridge || !currentUrl) return;
    let selection = '';
    let title = activeTab?.title || effectiveCachedTitle || currentUrl;
    if (isNativeWv2 && isSurfaceOwner) {
      const live = await extractFromNativeWebView(latestTabsRef.current.activeTabId);
      selection = live?.selection.trim() ?? '';
      title = live?.title || title;
    }
    if (!selection) {
      setActiveDrawer(null);
      setNotesPanelOpen(true);
      onNotify('Selecione um trecho na página para citar (ou escreva no painel)');
      return;
    }
    clipToPageNote(currentUrl, title, selection);
    onNotify('Trecho citado na nota da página');
  };

  const readerPreviewNote: Note = useMemo(
    () => ({
      ...note,
      title: activeTab?.title || effectiveCachedTitle || 'Modo Leitor',
      content:
        effectiveCachedMarkdown ||
        (loadingReader
          ? 'Extraindo texto limpo do artigo…'
          : 'Clique em **Atualizar** ou desative o Modo Leitor se a página exigir renderização dinâmica.'),
      pageType: 'note',
    }),
    [activeTab?.title, effectiveCachedMarkdown, effectiveCachedTitle, loadingReader, note],
  );

  const displayRecentNotes = useMemo(
    () => recentNotes.filter((n) => !n.lock && n.pageType !== 'browser').slice(0, 4),
    [recentNotes],
  );

  /* ───────────── Navegador ↔ notas ───────────── */

  const [allHighlights, setAllHighlights] = useState<WebHighlight[]>(() => getHighlights());
  useEffect(() => subscribeHighlights(setAllHighlights), []);

  const bookmarksBarOnNewTab = store.settings.bookmarksBarMode !== 'never';
  const topSites = useMemo(
    () =>
      computeTopSites(
        store.history,
        bookmarksBarOnNewTab ? store.bookmarks.slice(0, 12).map((b) => b.url) : [],
      ),
    [bookmarksBarOnNewTab, store.bookmarks, store.history],
  );

  const readLaterNote = useMemo(
    () => (notesBridge ? findNamedNote(notesBridge.notes, READ_LATER_NOTE_TITLE) : undefined),
    [notesBridge],
  );
  const readLaterItems = useMemo(
    () => (readLaterNote ? parseReadLater(readLaterNote.content) : []),
    [readLaterNote],
  );
  const currentPageKey = useMemo(() => pageKeyFromUrl(currentUrl), [currentUrl]);
  const isQueuedToRead = Boolean(
    currentPageKey &&
      readLaterItems.some((i) => !i.done && pageKeyFromUrl(i.url) === currentPageKey),
  );

  const pageNotes = useMemo(
    () => (notesBridge && currentUrl ? findNotesForPage(notesBridge.notes, currentUrl) : []),
    [currentUrl, notesBridge],
  );
  const pageHighlights = useMemo(
    () => (currentUrl ? highlightsForPage(currentUrl, allHighlights) : []),
    [allHighlights, currentUrl],
  );

  // Notas criadas nesta sessão, por página: evita criar duas se o usuário
  // recortar duas vezes antes da lista de notas atualizar.
  const createdPageNotesRef = useRef(new Map<string, string>());

  /** Acha (ou cria) a nota desta página e devolve o id. */
  const ensurePageNote = useCallback(
    (url: string, title: string): string | null => {
      if (!notesBridge) return null;
      const existing = findNotesForPage(notesBridge.notes, url).find(isWritableTextNote);
      if (existing) return existing.id;
      const key = pageKeyFromUrl(url);
      const recent = key ? createdPageNotesRef.current.get(key) : undefined;
      if (recent) return recent;
      const cleanTitle = title.trim() || extractHostTitle(url);
      const id = notesBridge.createNoteQuietly(cleanTitle, `${sourceLine(cleanTitle, url)}\n`, '🔖');
      if (id && key) createdPageNotesRef.current.set(key, id);
      return id;
    },
    [notesBridge],
  );

  /** Coloca um trecho na nota da página (cria a nota se precisar). */
  const clipToPageNote = useCallback(
    (url: string, title: string, text: string, asHighlight = false) => {
      const body = quoteBlock(text, asHighlight);
      if (!body) return;
      const id = ensurePageNote(url, title);
      if (!id || !notesBridge) return;
      notesBridge.appendToNote(id, `\n${body}\n`);
      setActiveDrawer(null);
      setNotesPanelOpen(true);
    },
    [ensurePageNote, notesBridge],
  );

  const handleCreatePageNote = useCallback(() => {
    if (!currentUrl) return;
    const id = ensurePageNote(currentUrl, activeTab?.title || effectiveCachedTitle || '');
    if (id) onNotify('Nota da página criada');
  }, [activeTab?.title, currentUrl, effectiveCachedTitle, ensurePageNote, onNotify]);

  const addToReadLater = useCallback(
    (url: string, title: string) => {
      if (!notesBridge || !url) return;
      const key = pageKeyFromUrl(url);
      const queue = readLaterNote ? parseReadLater(readLaterNote.content) : [];
      if (queue.some((i) => !i.done && pageKeyFromUrl(i.url) === key)) {
        onNotify('Já está na lista Ler depois');
        return;
      }
      notesBridge.appendToNamedNote(READ_LATER_NOTE_TITLE, readLaterLine(title, url), '📚');
      onNotify('Adicionado em Ler depois');
    },
    [notesBridge, onNotify, readLaterNote],
  );

  const handleReadLaterDone = useCallback(
    (url: string) => {
      if (!notesBridge || !readLaterNote) return;
      const key = pageKeyFromUrl(url);
      const lines = readLaterNote.content.split('\n');
      const idx = lines.findIndex((line) => {
        const [item] = parseReadLater(line);
        return item && !item.done && pageKeyFromUrl(item.url) === key;
      });
      if (idx < 0) return;
      lines[idx] = lines[idx].replace(/\[ \]/, '[x]');
      notesBridge.updateNoteContent(readLaterNote.id, lines.join('\n'));
      onNotify('Marcado como lido');
    },
    [notesBridge, onNotify, readLaterNote],
  );

  const handleQuickCapture = useCallback(
    (text: string) => {
      if (!notesBridge) return;
      notesBridge.appendToNamedNote(INBOX_NOTE_TITLE, `- ${text}`, '📥');
      onNotify('Anotado na Inbox');
    },
    [notesBridge, onNotify],
  );

  const handleHighlight = useCallback(
    (url: string, title: string, text: string) => {
      const saved = addHighlight(url, text);
      if (!saved) {
        onNotify('Esse trecho já está destacado');
        return;
      }
      clipToPageNote(url, title, saved.text, true);
      onNotify('Destacado e salvo na nota da página');
    },
    [clipToPageNote, onNotify],
  );

  // Itens do menu do botão direito dentro do site (app de desktop).
  const contextActionRef = useRef<(msg: NativeWebViewContextActionEvent) => void>(() => {});
  contextActionRef.current = (msg) => {
    if (!notesBridge) {
      onNotify('Abra o navegador pelo Início & Web para enviar para as notas');
      return;
    }
    const url = msg.url || currentUrl;
    const title = msg.title || activeTab?.title || extractHostTitle(url);
    if (msg.action === 'clip' && msg.text) {
      clipToPageNote(url, title, msg.text);
      onNotify('Trecho enviado para a nota da página');
    } else if (msg.action === 'highlight' && msg.text) {
      handleHighlight(url, title, msg.text);
    } else if (msg.action === 'read-later') {
      addToReadLater(url, title);
    } else if (msg.action === 'read-later-link' && msg.linkUrl) {
      addToReadLater(msg.linkUrl, msg.text || extractHostTitle(msg.linkUrl));
    } else if (msg.action === 'open-notes') {
      setActiveDrawer(null);
      setNotesPanelOpen(true);
    }
  };

  useEffect(() => {
    if (!isNativeWv2) return;
    return onNativeWebViewMessage((msg) => {
      if (msg.type === 'wv2-context-action' && isSurfaceOwner) {
        contextActionRef.current(msg);
      }
      if (msg.type === 'wv2-snapshot' && isSurfaceOwner && msg.dataUrl.startsWith('data:image/')) {
        setSiteSnapshot({
          tabId: msg.tabId || '',
          url: latestCurrentUrlRef.current,
          dataUrl: msg.dataUrl,
        });
      }
    });
  }, [isNativeWv2, isSurfaceOwner]);

  useEffect(() => {
    if (!isNativeWv2) return;
    let timer = 0;
    let holdTimer = 0;
    const onMotion = (ev: Event) => {
      const detail = (ev as CustomEvent<SidebarMotionDetail>).detail;
      if (!isSurfaceOwner || !latestCurrentUrlRef.current) return;
      // Esconde já, no mesmo quadro (sem esperar o React), pra não aparecer
      // o site parado no lugar antigo enquanto a barra desliza.
      sendNativeWebViewMessage({ type: 'wv2-bounds', visible: false });
      setSidebarMoving(true);
      setSiteHeld(true);
      window.clearTimeout(timer);
      window.clearTimeout(holdTimer);
      const dur = detail?.durationMs ?? 260;
      timer = window.setTimeout(() => setSidebarMoving(false), dur + 20);
      holdTimer = window.setTimeout(() => setSiteHeld(false), dur + 160);
    };
    window.addEventListener(SIDEBAR_MOTION_EVENT, onMotion);
    return () => {
      window.removeEventListener(SIDEBAR_MOTION_EVENT, onMotion);
      window.clearTimeout(timer);
      window.clearTimeout(holdTimer);
    };
  }, [isNativeWv2, isSurfaceOwner]);

  // Mantém uma foto recente do site (pra usar borrada nas transições).
  useEffect(() => {
    if (!isNativeWv2 || !isSurfaceOwner || !currentUrl || activeTabRuntime.isLoading) return;
    if (effectiveViewMode !== 'browse' || siteHeld) return;
    const timer = window.setTimeout(() => {
      sendNativeWebViewMessage({ type: 'wv2-snapshot-only', tabId: activeTabId });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [activeTabId, activeTabRuntime.isLoading, currentUrl, effectiveViewMode, isNativeWv2, isSurfaceOwner, siteHeld]);

  // Repinta os destaques no site quando a página termina de carregar.
  const highlightTexts = useMemo(() => pageHighlights.map((h) => h.text), [pageHighlights]);
  useEffect(() => {
    if (!isNativeWv2 || !isSurfaceOwner || !currentUrl || activeTabRuntime.isLoading) return;
    sendNativeWebViewMessage({
      type: 'wv2-apply-highlights',
      tabId: activeTabId,
      texts: highlightTexts,
    });
  }, [activeTabId, activeTabRuntime.isLoading, currentUrl, highlightTexts, isNativeWv2, isSurfaceOwner]);

  const toggleDrawer = useCallback(
    (drawer: BrowserDrawerTab) => {
      setEngineMenuOpen(false);
      setTabContextMenu(null);
      setActiveDrawer((prev) => {
        const next = prev === drawer ? null : drawer;
        if (next === 'extensions') {
          refreshExtensions();
        }
        return next;
      });
    },
    [refreshExtensions],
  );

  shortcutHandlerRef.current = (action: string, index?: number, cmd?: BrowserPendingCommand) => {
    // Comandos vindos das abas na barra lateral do app.
    if (action === 'open-url' && cmd?.url) {
      handleNewTab(cmd.url);
      return;
    }
    if (action === 'select-tab' && cmd?.tabId) {
      handleSelectTab(cmd.tabId);
      return;
    }
    if (action === 'close-tab-id' && cmd?.tabId) {
      handleCloseTab(cmd.tabId);
      return;
    }
    if (action === 'open-tab-menu' && cmd?.tabId) {
      setEngineMenuOpen(false);
      setTabContextMenu({
        tabId: cmd.tabId,
        x: Math.min(cmd.x ?? 120, Math.max(20, window.innerWidth - 230)),
        y: Math.min(cmd.y ?? 120, Math.max(20, window.innerHeight - 280)),
      });
      return;
    }
    if (action === 'new-tab') {
      handleNewTab('');
      return;
    }
    if (action === 'close-tab') {
      handleCloseTab(latestTabsRef.current.activeTabId);
      return;
    }
    if (action === 'reopen-closed-tab') {
      handleReopenClosedTab();
      return;
    }
    if (action === 'toggle-tab-manager') {
      toggleDrawer('tabs');
      return;
    }
    if (action === 'focus-address') {
      urlInputRef.current?.focus();
      urlInputRef.current?.select();
      return;
    }
    if (action === 'toggle-bookmark') {
      toggleBookmark();
      return;
    }
    if (action === 'open-history') {
      toggleDrawer('history');
      return;
    }
    if (action === 'go-back') {
      handleBack();
      return;
    }
    if (action === 'go-forward') {
      handleForward();
      return;
    }
    if (action === 'reload-tab') {
      handleReload();
      return;
    }
    const curTabs = latestTabsRef.current.tabs;
    if (curTabs.length <= 1) return;
    const curIdx = curTabs.findIndex((t) => t.id === latestTabsRef.current.activeTabId);
    if (action === 'next-tab') {
      const next = curTabs[(curIdx + 1) % curTabs.length];
      if (next) handleSelectTab(next.id);
    } else if (action === 'prev-tab') {
      const prev = curTabs[(curIdx - 1 + curTabs.length) % curTabs.length];
      if (prev) handleSelectTab(prev.id);
    } else if (action === 'select-tab-index' && typeof index === 'number') {
      const target = index === 8 ? curTabs[curTabs.length - 1] : curTabs[index];
      if (target) handleSelectTab(target.id);
    }
  };

  const contextTab = tabContextMenu
    ? tabs.find((t) => t.id === tabContextMenu.tabId) ?? null
    : null;
  const contextTabRt = contextTab ? tabStates[contextTab.id] : undefined;

  // Favoritos ficam na janela do navegador: na nova aba viram cartõezinhos;
  // dentro das páginas, pílulas no cartão (só com "Mostrar sempre").
  const showBookmarksBar =
    store.settings.bookmarksBarMode === 'always' && Boolean(currentUrl);
  const showFavoriteTiles =
    store.settings.bookmarksBarMode !== 'never' && store.bookmarks.length > 0;

  const enabledExtensionsCount = useMemo(
    () => installedExtensions.filter((e) => e.isEnabled).length,
    [installedExtensions],
  );

  return (
    <div
      className={`pore-browser-page${compact ? ' pore-browser-page--compact' : ''}${
        isPrimaryHub ? ' pore-browser-page--flow' : ''
      }${currentUrl ? '' : ' is-blank'}`}
    >
      {/* Cartão principal: barra + site. A nota da página vira um 2º cartão ao lado. */}
      <div className="pore-browser-main">
      {/* Faixa de abas: no Início & Web só quando as abas não estão na barra lateral */}
      {(isPrimaryHub ? !tabsInSidebar : tabs.length > 1) && (
        <div className="pore-browser-tabs-strip" role="tablist" aria-label="Abas do navegador">
          {tabs.map((tab) => {
            const isActive = tab.id === activeTabId;
            const rt = tabStates[tab.id];
            const color = tab.groupColor || 'none';
            return (
              <div
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                draggable
                onDragStart={(e: DragEvent<HTMLDivElement>) => {
                  setDragTabId(tab.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                onDragOver={(e: DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                }}
                onDrop={(e: DragEvent<HTMLDivElement>) => {
                  e.preventDefault();
                  handleDropTab(tab.id);
                }}
                onDragEnd={() => setDragTabId(null)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setEngineMenuOpen(false);
                  setTabContextMenu({
                    tabId: tab.id,
                    x: Math.min(e.clientX, Math.max(20, window.innerWidth - 230)),
                    y: Math.min(e.clientY, Math.max(20, window.innerHeight - 280)),
                  });
                }}
                className={`pore-browser-tab${isActive ? ' is-active' : ''}${
                  tab.pinned ? ' is-pinned' : ''
                }${dragTabId === tab.id ? ' is-dragging' : ''}`}
                onClick={() => handleSelectTab(tab.id)}
                onAuxClick={(e) => {
                  if (e.button === 1) {
                    e.preventDefault();
                    handleCloseTab(tab.id);
                  }
                }}
                title={tab.url || 'Nova guia (Ctrl+T)'}
              >
                {color !== 'none' && <span className={`pore-tab-dot pore-tab-dot--${color}`} />}
                {tab.pinned && <span title="Fixada">📌</span>}
                {tab.faviconUrl ? (
                  <img src={tab.faviconUrl} alt="" className="pore-browser-favicon" />
                ) : (
                  <GlobeBrowserIcon size={12} />
                )}
                <span className="pore-browser-tab-title">{tab.title || 'Nova guia'}</span>
                {(rt?.isPlayingAudio || rt?.isMuted) && (
                  <button
                    type="button"
                    className="pore-browser-tab-audio"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleToggleMuteTab(tab.id);
                    }}
                    title={rt?.isMuted ? 'Ativar áudio' : 'Silenciar aba'}
                    aria-label={rt?.isMuted ? 'Ativar áudio' : 'Silenciar aba'}
                  >
                    {rt?.isMuted ? '🔇' : '🔊'}
                  </button>
                )}
                <button
                  type="button"
                  className="pore-browser-tab-close"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCloseTab(tab.id);
                  }}
                  title="Fechar aba (Ctrl+W)"
                  aria-label={`Fechar aba ${tab.title}`}
                >
                  <CloseIcon size={11} />
                </button>
              </div>
            );
          })}

          <div className="pore-browser-tabs-tail">
            <button
              type="button"
              className="pore-browser-tab-add"
              onClick={() => handleNewTab('')}
              title="Nova guia / busca web (Ctrl+T)"
              aria-label="Nova guia"
            >
              +
            </button>
            {store.closedTabs.length > 0 && (
              <button
                type="button"
                className="pore-browser-tab-add"
                onClick={() => handleReopenClosedTab()}
                title="Reabrir aba fechada (Ctrl+Shift+T)"
                aria-label="Reabrir aba fechada"
              >
                ↺
              </button>
            )}
            <button
              type="button"
              className={`pore-tabs-trigger-btn${activeDrawer === 'tabs' ? ' is-active' : ''}`}
              onClick={() => toggleDrawer('tabs')}
              title="Gerenciador de Abas (Ctrl+Shift+A)"
              aria-label="Gerenciador de Abas"
            >
              Abas ({tabs.length})
            </button>
          </div>
        </div>
      )}

      {/* Barra única: navegação, endereço, Notas e um menu ⋯ com o resto */}
      <header className={`pore-browser-bar${appChrome ? ' pore-browser-bar--app' : ''}`}>
        <div className="pore-browser-nav-btns">
          {appChrome && (
            <button
              type="button"
              className="pore-nav-icon-btn"
              onClick={appChrome.onToggleSidebar}
              title={
                appChrome.sidebarOpen
                  ? 'Recolher barra lateral (Ctrl+\\)'
                  : 'Abrir barra lateral (Ctrl+\\)'
              }
              aria-label={appChrome.sidebarOpen ? 'Recolher barra lateral' : 'Abrir barra lateral'}
            >
              <SidebarIcon size={15} />
            </button>
          )}
          <button
            type="button"
            className="pore-nav-icon-btn"
            disabled={!canGoBack}
            onClick={handleBack}
            title="Voltar (Alt+←)"
            aria-label="Voltar"
          >
            <ArrowLeftIcon size={14} />
          </button>
          <button
            type="button"
            className="pore-nav-icon-btn"
            disabled={!canGoForward}
            onClick={handleForward}
            title="Avançar (Alt+→)"
            aria-label="Avançar"
          >
            <ArrowRightIcon size={14} />
          </button>
          <button
            type="button"
            className="pore-nav-icon-btn"
            disabled={!currentUrl}
            onClick={handleReload}
            title={activeTabRuntime.isLoading ? 'Parar' : 'Recarregar (F5)'}
            aria-label={activeTabRuntime.isLoading ? 'Parar' : 'Recarregar'}
          >
            {activeTabRuntime.isLoading ? <CloseIcon size={13} /> : <RefreshCwIcon size={13} />}
          </button>
        </div>

        {/* Endereço */}
        <div className="pore-omnibox-wrap" ref={engineWrapRef}>
          <form className="pore-omnibox" onSubmit={handleSubmitAddress}>
            <button
              type="button"
              className="pore-engine-pill"
              onClick={() => setEngineMenuOpen((v) => !v)}
              title={`Buscador ativo: ${selectedEngineOption.shortLabel} (clique para trocar)`}
              aria-haspopup="listbox"
              aria-expanded={engineMenuOpen}
            >
              <span>{ENGINE_SHORT_CODE[selectedEngine] || 'Web'}</span>
              <span className="pore-engine-caret">▾</span>
            </button>

            <span className="pore-omnibox-sec" aria-hidden="true">
              {currentUrl.startsWith('https://') ? (
                <LockIcon size={11} />
              ) : (
                <SearchIcon size={11} />
              )}
            </span>

            <span className="pore-omnibox-field">
              <input
                ref={urlInputRef}
                type="text"
                data-grammar-ignore="true"
                className={`pore-omnibox-input${
                  !urlFocused && splitUrlForDisplay(addressInput) ? ' is-dressed' : ''
                }`}
                value={addressInput}
                onChange={(e) => setAddressInput(e.target.value)}
                onFocus={(e) => {
                  setUrlFocused(true);
                  e.currentTarget.select();
                }}
                onBlur={() => setUrlFocused(false)}
                placeholder={`Buscar no ${selectedEngineOption.shortLabel} ou digitar URL…`}
                aria-label="Endereço URL ou busca"
              />
              {!urlFocused && splitUrlForDisplay(addressInput) && (
                // Só visual: domínio principal em destaque, o resto em cinza.
                <span className="pore-omnibox-dressed" aria-hidden="true">
                  {(() => {
                    const parts = splitUrlForDisplay(addressInput)!;
                    return (
                      <>
                        <span className="is-dim">{parts.before}</span>
                        <span className="is-main">{parts.main}</span>
                        <span className="is-dim">{parts.after}</span>
                      </>
                    );
                  })()}
                </span>
              )}
            </span>

            {currentUrl && (
              <div className="pore-omnibox-tail">
                <button
                  type="button"
                  className={`pore-omnibox-icon-btn${
                    effectiveViewMode === 'reader' ? ' is-active' : ''
                  }`}
                  onClick={toggleReaderMode}
                  title={effectiveViewMode === 'reader' ? 'Voltar ao site completo' : 'Modo leitor'}
                  aria-label="Alternar modo leitor"
                >
                  <BookOpenIcon size={13} />
                </button>
                <button
                  type="button"
                  className={`pore-omnibox-icon-btn${isBookmarked ? ' is-active' : ''}`}
                  onClick={toggleBookmark}
                  title={isBookmarked ? 'Remover dos favoritos (Ctrl+D)' : 'Favoritar (Ctrl+D)'}
                  aria-label="Favoritar página"
                >
                  <StarIcon filled={isBookmarked} />
                </button>
              </div>
            )}
          </form>

          {engineMenuOpen && (
            <div className="pore-engine-popover" role="listbox" aria-label="Escolher buscador">
              <div className="pore-engine-pop-label">Buscadores web</div>
              {POPUP_ENGINE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pore-engine-pop-item${selectedEngine === opt.id ? ' is-selected' : ''}`}
                  onClick={() => handleEngineChange(opt.id)}
                >
                  <span>{opt.shortLabel}</span>
                  {opt.id === 'duckduckgo' && <span className="pore-engine-tag">Padrão</span>}
                </button>
              ))}
              <div className="pore-engine-pop-label">Pesquisa direta via API</div>
              {IN_APP_ENGINE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pore-engine-pop-item${selectedEngine === opt.id ? ' is-selected' : ''}`}
                  onClick={() => handleEngineChange(opt.id)}
                >
                  <span>{opt.shortLabel}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Direita: só o que se usa toda hora */}
        <div className="pore-browser-actions">
          {isNativeBrowseActive && (activeTabRuntime.isPlayingAudio || activeTabRuntime.isMuted) && (
            <button
              type="button"
              className={`pore-nav-icon-btn${activeTabRuntime.isMuted ? ' is-active' : ''}`}
              onClick={() =>
                sendNativeWebViewMessage({
                  type: 'wv2-mute',
                  tabId: activeTabId,
                  muted: !activeTabRuntime.isMuted,
                })
              }
              title={activeTabRuntime.isMuted ? 'Ativar áudio' : 'Silenciar aba'}
              aria-label="Silenciar aba"
            >
              {activeTabRuntime.isMuted ? '🔇' : '🔊'}
            </button>
          )}

          {currentUrl && notesBridge && (
            <button
              type="button"
              className={`pore-bar-pill-btn pore-bar-notes-btn${notesPanelOpen ? ' is-active' : ''}`}
              onClick={() => {
                setActiveDrawer(null);
                setNotesPanelOpen((open) => !open);
              }}
              title="Notas desta página"
              aria-pressed={notesPanelOpen}
            >
              <EditIcon size={13} />
              {!compact && <span>Notas</span>}
              {pageNotes.length > 0 && <span className="pore-bar-count">{pageNotes.length}</span>}
            </button>
          )}

          {currentUrl && !notesBridge && onAppendToPrimary && (
            <button
              type="button"
              className="pore-bar-pill-btn"
              onClick={() => void handleSendToPrimaryNote()}
              title="Citar trecho selecionado ou resumo na nota"
            >
              <BookOpenIcon size={13} />
              {!compact && <span>Citar</span>}
            </button>
          )}

          <div className="pore-bar-menu-wrap" ref={barMenuRef}>
            <button
              type="button"
              className={`pore-nav-icon-btn pore-ext-btn${barMenuOpen ? ' is-active' : ''}`}
              onClick={() => {
                setEngineMenuOpen(false);
                setBarSubmenu(null);
                setBarMenuOpen((v) => !v);
              }}
              title="Mais opções"
              aria-label="Mais opções"
              aria-haspopup="menu"
              aria-expanded={barMenuOpen}
            >
              <MoreHorizontalIcon size={16} />
              {enabledExtensionsCount > 0 && <span className="pore-ext-dot" />}
            </button>

            {barMenuOpen && (
              <div className="context-menu pore-bar-menu" role="menu" aria-label="Mais opções">
                {currentUrl && (
                  <>
                    {(notesBridge || onAppendToPrimary) && (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => runBarAction(() => void handleSendToPrimaryNote())}
                      >
                        <span>Citar seleção na nota</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => runBarAction(() => void handleCaptureToNote())}
                    >
                      <span>Salvar página como nota</span>
                    </button>
                    {notesBridge && (
                      <button
                        type="button"
                        role="menuitem"
                        disabled={isQueuedToRead}
                        onClick={() =>
                          runBarAction(() =>
                            addToReadLater(
                              currentUrl,
                              activeTab?.title || effectiveCachedTitle || currentUrl,
                            ),
                          )
                        }
                      >
                        <span>{isQueuedToRead ? 'Já está em Ler depois' : 'Ler depois'}</span>
                      </button>
                    )}
                    <div className="pore-bar-menu-sep" role="separator" />
                  </>
                )}

                <button type="button" role="menuitem" onClick={() => runBarAction(() => handleNewTab(''))}>
                  <span>Nova aba</span>
                  <kbd>Ctrl+T</kbd>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    runBarAction(() => {
                      setActiveDrawer(null);
                      navigateToUrl('', false);
                    })
                  }
                >
                  <span>Página inicial</span>
                </button>
                <button type="button" role="menuitem" onClick={() => runBarAction(() => void handlePasteUrl())}>
                  <span>Colar e ir</span>
                </button>

                <div className="pore-bar-menu-sep" role="separator" />

                <div
                  className={`pore-bar-sub${barSubmenu === 'browser' ? ' is-open' : ''}`}
                  onMouseEnter={() => setBarSubmenu('browser')}
                >
                  <button
                    type="button"
                    role="menuitem"
                    aria-haspopup="menu"
                    aria-expanded={barSubmenu === 'browser'}
                    onClick={() => setBarSubmenu((s) => (s === 'browser' ? null : 'browser'))}
                  >
                    <span>Navegador</span>
                    <span className="pore-bar-sub-caret">›</span>
                  </button>
                  {barSubmenu === 'browser' && (
                    <div className="context-menu pore-bar-menu pore-bar-submenu" role="menu">
                      {(
                        [
                          ['tabs', 'Abas', 'Ctrl+Shift+A'],
                          ['bookmarks', 'Favoritos', ''],
                          ['history', 'Histórico', ''],
                          ['extensions', 'Extensões', ''],
                          ['settings', 'Ajustes do navegador', ''],
                        ] as const
                      ).map(([drawer, label, hint]) => (
                        <button
                          key={drawer}
                          type="button"
                          role="menuitem"
                          onClick={() => runBarAction(() => toggleDrawer(drawer))}
                        >
                          <span>{label}</span>
                          {drawer === 'extensions' && enabledExtensionsCount > 0 && (
                            <span className="pore-bar-menu-badge">{enabledExtensionsCount}</span>
                          )}
                          {hint && <kbd>{hint}</kbd>}
                        </button>
                      ))}
                      <div className="pore-bar-menu-sep" role="separator" />
                      <button
                        type="button"
                        role="menuitemcheckbox"
                        aria-checked={store.settings.bookmarksBarMode === 'always'}
                        onClick={() =>
                          runBarAction(() =>
                            updateBrowserPreferences({
                              bookmarksBarMode:
                                store.settings.bookmarksBarMode === 'always' ? 'newtab' : 'always',
                            }),
                          )
                        }
                      >
                        <span>Barra de favoritos em todas as páginas</span>
                        {store.settings.bookmarksBarMode === 'always' && <span>✓</span>}
                      </button>
                    </div>
                  )}
                </div>

                {appChrome && (
                  <div
                    className={`pore-bar-sub${barSubmenu === 'app' ? ' is-open' : ''}`}
                    onMouseEnter={() => setBarSubmenu('app')}
                  >
                    <button
                      type="button"
                      role="menuitem"
                      aria-haspopup="menu"
                      aria-expanded={barSubmenu === 'app'}
                      onClick={() => setBarSubmenu((s) => (s === 'app' ? null : 'app'))}
                    >
                      <span>pore.</span>
                      <span className="pore-bar-sub-caret">›</span>
                    </button>
                    {barSubmenu === 'app' && (
                      <div className="context-menu pore-bar-menu pore-bar-submenu" role="menu">
                        <button type="button" role="menuitem" onClick={() => runBarAction(appChrome.onOpenPalette)}>
                          <span>Buscar e comandos</span>
                          <kbd>Ctrl+K</kbd>
                        </button>
                        <button type="button" role="menuitem" onClick={() => runBarAction(appChrome.onToggleTheme)}>
                          <span>{appChrome.theme === 'light' ? 'Modo escuro' : 'Modo claro'}</span>
                          <kbd>Ctrl+Shift+D</kbd>
                        </button>
                        <button type="button" role="menuitem" onClick={() => runBarAction(appChrome.onOpenGraph)}>
                          <span>Grafo de conhecimento</span>
                          <kbd>Ctrl+Shift+G</kbd>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => runBarAction(appChrome.onOpenAppSettings)}
                        >
                          <span>Configurações do pore.</span>
                          <kbd>Ctrl+,</kbd>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
          {appChrome && <WindowControls />}
        </div>
      </header>

      {/* Barra de favoritos */}
      {showBookmarksBar && store.bookmarks.length > 0 && (
        <BookmarksBar
          bookmarks={store.bookmarks}
          barStyle={store.settings.bookmarksBarStyle}
          onOpen={(url, newTab) => {
            if (newTab) {
              handleNewTab(url);
            } else {
              navigateToUrl(url, true, 'browse');
            }
          }}
          onNotify={onNotify}
        />
      )}

      {isNativeBrowseActive && activeTabRuntime.isLoading && (
        <div className="pore-browser-loading-bar" aria-hidden="true" />
      )}

      {bridgeError && (
        <div className="pore-browser-banner" role="status">
          <span>{bridgeError}</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setBridgeError(null)}
            aria-label="Dispensar aviso"
          >
            <CloseIcon size={12} />
          </button>
        </div>
      )}

      {/* Horizontal split body: Viewport left + Side Panel right */}
      <div className="pore-browser-body">
        <div
          ref={viewportRef}
          className={`pore-browser-viewport${
            isNativeWv2 && currentUrl && effectiveViewMode === 'browse'
              ? ' pore-browser-viewport--card'
              : ''
          }`}
        >
          {!currentUrl && searchState ? (
            <div className="pore-search-results">
              <div className="pore-search-header">
                <strong>Resultados para “{searchState.query}”</strong>
                <div className="pore-search-tabs" role="tablist">
                  {IN_APP_ENGINE_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="tab"
                      aria-selected={searchState.engine === opt.id}
                      className={`pore-search-tab${searchState.engine === opt.id ? ' is-active' : ''}`}
                      onClick={() => handleEngineChange(opt.id)}
                    >
                      {opt.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              {searchState.loading ? (
                <div className="pore-search-status">Buscando…</div>
              ) : searchState.error ? (
                <div className="pore-search-status">{searchState.error}</div>
              ) : (
                <>
                  {searchState.response?.instantAnswer && (
                    <div className="pore-search-instant-card">
                      <div className="pore-search-instant-top">
                        <strong>{searchState.response.instantAnswer.heading}</strong>
                        <span className="pore-search-source-badge">
                          {searchState.response.instantAnswer.source}
                        </span>
                      </div>
                      <p>{searchState.response.instantAnswer.text}</p>
                    </div>
                  )}

                  {searchState.response && searchState.response.results.length > 0 ? (
                    <div className="pore-search-list">
                      {searchState.response.results.map((item) => (
                        <article key={item.id} className="pore-search-result-card">
                          <div className="pore-search-result-meta">
                            <span className="pore-search-result-url">{item.url}</span>
                            <span className="pore-search-source-badge">{item.source}</span>
                          </div>
                          <button
                            type="button"
                            className="pore-search-result-title"
                            onClick={() =>
                              navigateToUrl(item.url, true, isNativeWv2 ? 'browse' : 'reader')
                            }
                          >
                            {item.title}
                          </button>
                          {item.snippet && (
                            <p className="pore-search-result-snippet">{item.snippet}</p>
                          )}
                          <div className="pore-search-result-actions">
                            <button
                              type="button"
                              className="spec-ghost-btn"
                              onClick={() => navigateToUrl(item.url, true, 'browse')}
                            >
                              <GlobeBrowserIcon size={12} />
                              <span>Abrir</span>
                            </button>
                            <button
                              type="button"
                              className="spec-ghost-btn"
                              onClick={() => navigateToUrl(item.url, true, 'reader')}
                            >
                              <BookOpenIcon size={12} />
                              <span>Ler limpo</span>
                            </button>
                            <button
                              type="button"
                              className="spec-ghost-btn"
                              disabled={savingUrl === item.url}
                              onClick={() => void handleCaptureUrlToNote(item.url, item.title)}
                            >
                              <FilePlusIcon size={12} />
                              <span>{savingUrl === item.url ? 'Salvando…' : '+ Nota'}</span>
                            </button>
                            <button
                              type="button"
                              className="spec-ghost-btn"
                              onClick={() => openPopupBrowserWindow(item.url)}
                            >
                              <ArrowUpRightIcon size={12} />
                              <span>Externa</span>
                            </button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="pore-search-status">
                      Nenhum resultado encontrado para “{searchState.query}”.
                    </div>
                  )}
                </>
              )}
            </div>
          ) : !currentUrl ? (
            <WebStartPage
              inputRef={startSearchInputRef}
              query={addressInput}
              onQueryChange={setAddressInput}
              onSubmitWeb={handleSubmitAddress}
              engineLabel={selectedEngineOption.shortLabel}
              notes={notesBridge?.notes ?? (isPrimaryHub ? displayRecentNotes : [])}
              sites={topSites}
              readLater={readLaterItems}
              history={store.history}
              favorites={
                showFavoriteTiles ? (
                  <BookmarksBar
                    variant="tiles"
                    bookmarks={store.bookmarks}
                    barStyle={store.settings.bookmarksBarStyle}
                    onOpen={(url, newTab) => {
                      if (newTab) handleNewTab(url);
                      else navigateToUrl(url, true, 'browse');
                    }}
                    onNotify={onNotify}
                  />
                ) : undefined
              }
              closedTabTitle={store.closedTabs[0]?.title}
              onReopenClosedTab={() => handleReopenClosedTab()}
              onOpenUrl={(url) => navigateToUrl(url, true, 'browse')}
              onOpenNote={notesBridge?.openNote ?? (isPrimaryHub ? onOpenNote : undefined)}
              onOpenBeside={notesBridge?.openBeside ?? (isPrimaryHub ? onOpenSideBySide : undefined)}
              onQuickCapture={notesBridge ? handleQuickCapture : undefined}
              onReadLaterDone={notesBridge ? handleReadLaterDone : undefined}
            />
          ) : effectiveViewMode === 'reader' ? (
            <div className="pore-browser-reader">
              <div className="pore-browser-reader-meta">
                <span>{effectiveCachedSiteName || 'Modo Leitor'}</span>
                <span>·</span>
                <a href={currentUrl} target="_blank" rel="noopener noreferrer">
                  {currentUrl}
                </a>
              </div>
              <MarkdownPreview
                note={readerPreviewNote}
                allNotes={[]}
                font="lora"
                fontSize={compact ? 15 : 17}
                onToggleTask={() => {}}
                onSelectTag={() => {}}
                onSelectNote={() => {}}
              />
            </div>
          ) : isNativeWv2 ? (
            !isSurfaceOwner ? (
              <div className="pore-browser-takeover">
                <p>O navegador integrado está em outro painel aberto.</p>
                <button
                  type="button"
                  className="spec-primary-btn"
                  onClick={() => {
                    claimNativeSurface(surfaceId);
                    sendNativeWebViewMessage({
                      type: 'wv2-activate-tab',
                      tabId: activeTabId,
                      url: currentUrl,
                    });
                  }}
                >
                  Ativar neste painel
                </button>
              </div>
            ) : (
              <div ref={nativeHostRef} className="pore-browser-native-host">
                {siteSnapshot && siteSnapshot.tabId === activeTabId && siteSnapshot.url === currentUrl ? (
                  <img
                    className={`pore-browser-snapshot${sidebarMoving ? ' is-blurred' : ''}`}
                    src={siteSnapshot.dataUrl}
                    alt=""
                  />
                ) : (
                <span>
                  {isOverlayOpen || engineMenuOpen
                    ? 'Pausado visualmente enquanto menu está aberto.'
                    : activeTabRuntime.isLoading
                      ? `Carregando ${currentUrl}…`
                      : `${currentUrl}`}
                </span>
                )}
              </div>
            )
          ) : (
            <iframe
              ref={iframeRef}
              key={`${currentUrl}#${reloadNonce}`}
              src={`/__pore_web/proxy?url=${encodeURIComponent(currentUrl)}`}
              sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
              className="pore-browser-iframe"
              title={data.cachedTitle || 'Navegador Web do pore.'}
            />
          )}
        </div>

        {activeDrawer && (
          <BrowserDrawers
            activeDrawer={activeDrawer}
            store={store}
            isNativeWv2={isNativeWv2}
            tabs={tabs}
            activeTabId={activeTabId}
            tabStates={tabStates}
            currentUrl={currentUrl}
            currentTitle={activeTab?.title || effectiveCachedTitle || ''}
            currentFavicon={activeTab?.faviconUrl}
            installedExtensions={installedExtensions}
            builtinExtensions={builtinExtensions}
            discoveredExtensions={discoveredExtensions}
            loadingExtensions={loadingExtensions}
            onClose={() => setActiveDrawer(null)}
            onSwitchDrawer={(tab) => {
              setActiveDrawer(tab);
              if (tab === 'extensions') refreshExtensions();
            }}
            onOpenUrl={(url, newTab) => {
              if (newTab) {
                handleNewTab(url);
              } else {
                navigateToUrl(url, true, 'browse');
              }
            }}
            onSelectTab={handleSelectTab}
            onCloseTab={handleCloseTab}
            onTogglePinTab={handleTogglePinTab}
            onSetTabColor={handleSetTabColor}
            onToggleMuteTab={handleToggleMuteTab}
            onDuplicateTab={handleDuplicateTab}
            onCloseOtherTabs={handleCloseOtherTabs}
            onCloseDuplicateTabs={handleCloseDuplicateTabs}
            onSaveSessionToNote={handleSaveSessionToNote}
            onReopenClosedTab={handleReopenClosedTab}
            onNewTab={handleNewTab}
            onRefreshExtensions={refreshExtensions}
            onInspectDevTools={() => {
              sendNativeWebViewMessage({ type: 'wv2-devtools', tabId: activeTabId });
            }}
            onNotify={onNotify}
          />
        )}
      </div>
      </div>

      {!activeDrawer && notesPanelOpen && notesBridge && currentUrl && (
        <PageNotesPanel
          bridge={notesBridge}
          pageTitle={activeTab?.title || effectiveCachedTitle || currentUrl}
          pageNotes={pageNotes}
          highlights={pageHighlights}
          isNative={isNativeWv2}
          isQueuedToRead={isQueuedToRead}
          onCreatePageNote={handleCreatePageNote}
          onReadLater={() =>
            addToReadLater(currentUrl, activeTab?.title || effectiveCachedTitle || currentUrl)
          }
          onRemoveHighlight={removeHighlight}
          onClose={() => setNotesPanelOpen(false)}
        />
      )}

      {contextTab && tabContextMenu && createPortal(
        <div
          ref={tabMenuRef}
          className="context-menu pore-tab-context-menu"
          style={{ left: tabContextMenu.x, top: tabContextMenu.y }}
          role="menu"
          aria-label="Ações da aba"
        >
          <button
            type="button"
            onClick={() => {
              if (contextTab.url && isNativeWv2) {
                sendNativeWebViewMessage({ type: 'wv2-reload', tabId: contextTab.id });
              }
              setTabContextMenu(null);
            }}
          >
            Recarregar aba
          </button>
          <button type="button" onClick={() => handleDuplicateTab(contextTab.id)}>
            Duplicar aba
          </button>
          <button type="button" onClick={() => handleTogglePinTab(contextTab.id)}>
            {contextTab.pinned ? 'Desafixar aba' : 'Fixar aba'}
          </button>
          {(contextTabRt?.isPlayingAudio || contextTabRt?.isMuted) && (
            <button type="button" onClick={() => handleToggleMuteTab(contextTab.id)}>
              {contextTabRt?.isMuted ? 'Ativar áudio' : 'Silenciar aba'}
            </button>
          )}
          <div className="pore-tab-ctx-colors" aria-label="Cor do grupo">
            {GROUP_COLOR_SWATCHES.map((swatch) => (
              <button
                key={swatch.id}
                type="button"
                className={`pore-tab-ctx-swatch pore-tab-ctx-swatch--${swatch.id}${
                  (contextTab.groupColor || 'none') === swatch.id ? ' is-selected' : ''
                }`}
                onClick={() => handleSetTabColor(contextTab.id, swatch.id)}
                title={swatch.title}
                aria-label={swatch.title}
              >
                {swatch.id === 'none' ? '×' : ''}
              </button>
            ))}
          </div>
          {tabs.length > 1 && (
            <button type="button" onClick={() => handleCloseOtherTabs(contextTab.id)}>
              Fechar outras abas
            </button>
          )}
          <button
            type="button"
            className="is-danger"
            onClick={() => handleCloseTab(contextTab.id)}
          >
            Fechar aba (Ctrl+W)
          </button>
        </div>,
        document.body,
      )}
    </div>
  );
}
