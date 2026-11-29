import { makePageItemId, type BrowserSearchEngine } from './pageTypes';

export type TrackingPreventionMode = 'None' | 'Basic' | 'Balanced' | 'Strict';
export type WebColorSchemeMode = 'Auto' | 'Light' | 'Dark';
export type BookmarksBarDisplay = 'always' | 'newtab' | 'never';
/** Como cada favorito aparece na barra: ícone e nome, só ícone ou só nome. */
export type BookmarkChipStyle = 'both' | 'icon' | 'name';
export type BrowserTabGroupColor = 'none' | 'blue' | 'violet' | 'emerald' | 'amber' | 'rose';

export interface BrowserPreferences {
  defaultEngine: BrowserSearchEngine;
  homePageUrl: string;
  bookmarksBarMode: BookmarksBarDisplay;
  bookmarksBarStyle: BookmarkChipStyle;
  trackingPrevention: TrackingPreventionMode;
  colorScheme: WebColorSchemeMode;
  defaultZoom: number;
  privateMode: boolean;
  enableJavaScript: boolean;
  enableAutofill: boolean;
  enablePasswordSave: boolean;
  startInWebHome: boolean;
}

export interface GlobalBrowserBookmark {
  id: string;
  title: string;
  url: string;
  folder: string;
  faviconUrl?: string;
  createdAt: number;
  /** Sobrescreve o estilo da barra só para este favorito. */
  display?: BookmarkChipStyle;
}

export interface GlobalBrowserHistoryEntry {
  id: string;
  title: string;
  url: string;
  faviconUrl?: string;
  visitedAt: number;
}

export interface BrowserHubTab {
  id: string;
  title: string;
  url: string;
  faviconUrl?: string;
  pinned?: boolean;
  groupColor?: BrowserTabGroupColor;
}

export interface ClosedBrowserTab {
  id: string;
  title: string;
  url: string;
  faviconUrl?: string;
  groupColor?: BrowserTabGroupColor;
  closedAt: number;
  index: number;
}

export interface BrowserStoreState {
  settings: BrowserPreferences;
  bookmarks: GlobalBrowserBookmark[];
  history: GlobalBrowserHistoryEntry[];
  hubTabs: BrowserHubTab[];
  hubActiveTabId: string;
  closedTabs: ClosedBrowserTab[];
}

const STORAGE_KEY = 'pore_browser_store_v1';
const START_WEB_FLAG_KEY = 'pore_start_in_web';
const MAX_HISTORY_ITEMS = 500;
const MAX_BOOKMARK_ITEMS = 250;
const MAX_HUB_TABS = 60;
const MAX_CLOSED_TABS = 25;

export const DEFAULT_BROWSER_PREFERENCES: BrowserPreferences = {
  defaultEngine: 'duckduckgo',
  homePageUrl: '',
  bookmarksBarMode: 'newtab',
  bookmarksBarStyle: 'both',
  trackingPrevention: 'Balanced',
  colorScheme: 'Auto',
  defaultZoom: 1,
  privateMode: false,
  enableJavaScript: true,
  enableAutofill: true,
  enablePasswordSave: true,
  startInWebHome: true,
};

const STARTER_BOOKMARKS: GlobalBrowserBookmark[] = [
  {
    id: 'bm_starter_ddg',
    title: 'DuckDuckGo',
    url: 'https://duckduckgo.com',
    folder: 'Geral',
    createdAt: 1,
  },
  {
    id: 'bm_starter_wiki',
    title: 'Wikipedia PT',
    url: 'https://pt.wikipedia.org/wiki/Wikip%C3%A9dia:P%C3%A1gina_principal',
    folder: 'Pesquisa',
    createdAt: 2,
  },
  {
    id: 'bm_starter_yt',
    title: 'YouTube',
    url: 'https://www.youtube.com',
    folder: 'Mídia',
    createdAt: 3,
  },
  {
    id: 'bm_starter_gh',
    title: 'GitHub',
    url: 'https://github.com/trending',
    folder: 'Dev',
    createdAt: 4,
  },
];

const VALID_GROUP_COLORS = new Set<BrowserTabGroupColor>([
  'none',
  'blue',
  'violet',
  'emerald',
  'amber',
  'rose',
]);

function makeDefaultHubTabs(): { hubTabs: BrowserHubTab[]; hubActiveTabId: string } {
  const firstId = makePageItemId('btab');
  return {
    hubTabs: [{ id: firstId, title: 'Nova guia', url: '' }],
    hubActiveTabId: firstId,
  };
}

function isChipStyle(v: unknown): v is BookmarkChipStyle {
  return v === 'both' || v === 'icon' || v === 'name';
}

/** Mesma página? Ignora protocolo, www, #âncora e barra final. */
export function sameBookmarkUrl(a: string, b: string): boolean {
  const norm = (raw: string) => {
    try {
      const u = new URL(raw.trim());
      const path = u.pathname.replace(/\/+$/, '');
      return `${u.hostname.toLowerCase().replace(/^www\./, '')}${path}${u.search}`;
    } catch {
      return raw.trim();
    }
  };
  return norm(a) === norm(b);
}

let cachedStore: BrowserStoreState | null = null;
const listeners = new Set<(state: BrowserStoreState) => void>();

function safeLoadStore(): BrowserStoreState {
  const fallbackTabs = makeDefaultHubTabs();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        settings: { ...DEFAULT_BROWSER_PREFERENCES },
        bookmarks: [...STARTER_BOOKMARKS],
        history: [],
        hubTabs: fallbackTabs.hubTabs,
        hubActiveTabId: fallbackTabs.hubActiveTabId,
        closedTabs: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<BrowserStoreState>;
    const rawSettings = (parsed?.settings || {}) as Partial<BrowserPreferences>;
    const settings: BrowserPreferences = {
      defaultEngine: rawSettings.defaultEngine || 'duckduckgo',
      homePageUrl: typeof rawSettings.homePageUrl === 'string' ? rawSettings.homePageUrl : '',
      bookmarksBarMode:
        rawSettings.bookmarksBarMode === 'always' || rawSettings.bookmarksBarMode === 'never'
          ? rawSettings.bookmarksBarMode
          : 'newtab',
      bookmarksBarStyle: isChipStyle(rawSettings.bookmarksBarStyle)
        ? rawSettings.bookmarksBarStyle
        : 'both',
      trackingPrevention:
        rawSettings.trackingPrevention === 'None' ||
        rawSettings.trackingPrevention === 'Basic' ||
        rawSettings.trackingPrevention === 'Strict'
          ? rawSettings.trackingPrevention
          : 'Balanced',
      colorScheme:
        rawSettings.colorScheme === 'Dark' || rawSettings.colorScheme === 'Light'
          ? rawSettings.colorScheme
          : 'Auto',
      defaultZoom:
        typeof rawSettings.defaultZoom === 'number' &&
        rawSettings.defaultZoom >= 0.5 &&
        rawSettings.defaultZoom <= 2
          ? rawSettings.defaultZoom
          : 1,
      privateMode: Boolean(rawSettings.privateMode),
      enableJavaScript: rawSettings.enableJavaScript !== false,
      enableAutofill: rawSettings.enableAutofill !== false,
      enablePasswordSave: rawSettings.enablePasswordSave !== false,
      startInWebHome: rawSettings.startInWebHome !== false,
    };

    try {
      window.localStorage.setItem(START_WEB_FLAG_KEY, settings.startInWebHome ? '1' : '0');
    } catch {
      // ignore storage failure
    }

    const bookmarks: GlobalBrowserBookmark[] = [];
    if (Array.isArray(parsed?.bookmarks)) {
      for (const item of parsed.bookmarks) {
        if (!item || typeof item !== 'object' || typeof item.url !== 'string' || !item.url.trim()) {
          continue;
        }
        bookmarks.push({
          id: typeof item.id === 'string' ? item.id : makePageItemId('bm'),
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : item.url,
          url: item.url.trim(),
          folder: typeof item.folder === 'string' && item.folder.trim() ? item.folder.trim() : 'Geral',
          faviconUrl: typeof item.faviconUrl === 'string' ? item.faviconUrl : undefined,
          createdAt: typeof item.createdAt === 'number' ? item.createdAt : Date.now(),
          display: isChipStyle(item.display) ? item.display : undefined,
        });
      }
    }

    const history: GlobalBrowserHistoryEntry[] = [];
    if (Array.isArray(parsed?.history)) {
      for (const item of parsed.history) {
        if (!item || typeof item !== 'object' || typeof item.url !== 'string' || !item.url.trim()) {
          continue;
        }
        history.push({
          id: typeof item.id === 'string' ? item.id : makePageItemId('hist'),
          title: typeof item.title === 'string' && item.title.trim() ? item.title.trim() : item.url,
          url: item.url.trim(),
          faviconUrl: typeof item.faviconUrl === 'string' ? item.faviconUrl : undefined,
          visitedAt: typeof item.visitedAt === 'number' ? item.visitedAt : Date.now(),
        });
      }
    }

    const hubTabs: BrowserHubTab[] = [];
    if (Array.isArray(parsed?.hubTabs)) {
      for (const item of parsed.hubTabs) {
        if (!item || typeof item !== 'object' || typeof item.id !== 'string') continue;
        const groupColor =
          typeof item.groupColor === 'string' && VALID_GROUP_COLORS.has(item.groupColor as BrowserTabGroupColor)
            ? (item.groupColor as BrowserTabGroupColor)
            : undefined;
        hubTabs.push({
          id: item.id,
          title: typeof item.title === 'string' && item.title.trim() ? item.title : 'Nova guia',
          url: typeof item.url === 'string' ? item.url : '',
          faviconUrl: typeof item.faviconUrl === 'string' ? item.faviconUrl : undefined,
          pinned: Boolean(item.pinned),
          groupColor: groupColor && groupColor !== 'none' ? groupColor : undefined,
        });
      }
    }
    const finalHubTabs = hubTabs.length > 0 ? hubTabs.slice(0, MAX_HUB_TABS) : fallbackTabs.hubTabs;
    const hubActiveTabId =
      typeof parsed?.hubActiveTabId === 'string' &&
      finalHubTabs.some((t) => t.id === parsed.hubActiveTabId)
        ? parsed.hubActiveTabId
        : finalHubTabs[0].id;

    const closedTabs: ClosedBrowserTab[] = [];
    if (Array.isArray(parsed?.closedTabs)) {
      for (const item of parsed.closedTabs) {
        if (!item || typeof item !== 'object' || typeof item.url !== 'string' || !item.url.trim()) {
          continue;
        }
        const groupColor =
          typeof item.groupColor === 'string' && VALID_GROUP_COLORS.has(item.groupColor as BrowserTabGroupColor)
            ? (item.groupColor as BrowserTabGroupColor)
            : undefined;
        closedTabs.push({
          id: typeof item.id === 'string' ? item.id : makePageItemId('closed'),
          title: typeof item.title === 'string' && item.title.trim() ? item.title : item.url,
          url: item.url.trim(),
          faviconUrl: typeof item.faviconUrl === 'string' ? item.faviconUrl : undefined,
          groupColor: groupColor && groupColor !== 'none' ? groupColor : undefined,
          closedAt: typeof item.closedAt === 'number' ? item.closedAt : Date.now(),
          index: typeof item.index === 'number' && item.index >= 0 ? item.index : 0,
        });
      }
    }

    return {
      settings,
      bookmarks: bookmarks.slice(0, MAX_BOOKMARK_ITEMS),
      history: history.slice(0, MAX_HISTORY_ITEMS),
      hubTabs: finalHubTabs,
      hubActiveTabId,
      closedTabs: closedTabs.slice(0, MAX_CLOSED_TABS),
    };
  } catch {
    return {
      settings: { ...DEFAULT_BROWSER_PREFERENCES },
      bookmarks: [...STARTER_BOOKMARKS],
      history: [],
      hubTabs: fallbackTabs.hubTabs,
      hubActiveTabId: fallbackTabs.hubActiveTabId,
      closedTabs: [],
    };
  }
}

function commitStore(next: BrowserStoreState): BrowserStoreState {
  cachedStore = next;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    window.localStorage.setItem(START_WEB_FLAG_KEY, next.settings.startInWebHome ? '1' : '0');
  } catch {
    // ignore storage quota failure
  }
  listeners.forEach((cb) => cb(next));
  return next;
}

export function getBrowserStore(): BrowserStoreState {
  if (!cachedStore) {
    cachedStore = safeLoadStore();
  }
  return cachedStore;
}

export function subscribeBrowserStore(cb: (state: BrowserStoreState) => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function updateBrowserPreferences(
  patch: Partial<BrowserPreferences>,
): BrowserStoreState {
  const cur = getBrowserStore();
  return commitStore({
    ...cur,
    settings: {
      ...cur.settings,
      ...patch,
    },
  });
}

export function upsertGlobalBookmark(input: {
  id?: string;
  title: string;
  url: string;
  folder?: string;
  faviconUrl?: string;
}): BrowserStoreState {
  const cur = getBrowserStore();
  const cleanUrl = input.url.trim();
  if (!cleanUrl) return cur;
  const folder = input.folder?.trim() || 'Geral';
  const title = input.title.trim() || cleanUrl;

  const existingIdx = cur.bookmarks.findIndex((b) =>
    input.id ? b.id === input.id : sameBookmarkUrl(b.url, cleanUrl),
  );
  const nextBookmarks = [...cur.bookmarks];
  if (existingIdx >= 0) {
    nextBookmarks[existingIdx] = {
      ...nextBookmarks[existingIdx],
      title,
      url: cleanUrl,
      folder,
      faviconUrl: input.faviconUrl ?? nextBookmarks[existingIdx].faviconUrl,
    };
  } else {
    nextBookmarks.push({
      id: makePageItemId('bm'),
      title,
      url: cleanUrl,
      folder,
      faviconUrl: input.faviconUrl,
      createdAt: Date.now(),
    });
  }
  return commitStore({
    ...cur,
    bookmarks: nextBookmarks.slice(0, MAX_BOOKMARK_ITEMS),
  });
}

export function removeGlobalBookmark(idOrUrl: string): BrowserStoreState {
  const cur = getBrowserStore();
  return commitStore({
    ...cur,
    bookmarks: cur.bookmarks.filter((b) => b.id !== idOrUrl && !sameBookmarkUrl(b.url, idOrUrl)),
  });
}

/** Edita só alguns campos de um favorito (nome, endereço, estilo). */
export function patchGlobalBookmark(
  id: string,
  patch: Partial<Pick<GlobalBrowserBookmark, 'title' | 'url' | 'display' | 'folder'>>,
): BrowserStoreState {
  const cur = getBrowserStore();
  return commitStore({
    ...cur,
    bookmarks: cur.bookmarks.map((b) => {
      if (b.id !== id) return b;
      const next = { ...b, ...patch };
      next.title = next.title.trim() || next.url;
      next.url = next.url.trim() || b.url;
      return next;
    }),
  });
}

/** Move o favorito `id` para a posição de `targetId` (arrastar e soltar). */
export function moveGlobalBookmark(id: string, targetId: string): BrowserStoreState {
  const cur = getBrowserStore();
  const list = [...cur.bookmarks];
  const from = list.findIndex((b) => b.id === id);
  const to = list.findIndex((b) => b.id === targetId);
  if (from < 0 || to < 0 || from === to) return cur;
  const [moved] = list.splice(from, 1);
  list.splice(to, 0, moved);
  return commitStore({ ...cur, bookmarks: list });
}

export function mergeLegacyBookmarks(
  items: Array<{ title: string; url: string }>,
): void {
  if (!items.length) return;
  const cur = getBrowserStore();
  const knownUrls = new Set(cur.bookmarks.map((b) => b.url));
  const additions: GlobalBrowserBookmark[] = [];
  for (const item of items) {
    if (!item.url || knownUrls.has(item.url)) continue;
    knownUrls.add(item.url);
    additions.push({
      id: makePageItemId('bm'),
      title: item.title || item.url,
      url: item.url,
      folder: 'Importados',
      createdAt: Date.now(),
    });
  }
  if (additions.length === 0) return;
  commitStore({
    ...cur,
    bookmarks: [...additions, ...cur.bookmarks].slice(0, MAX_BOOKMARK_ITEMS),
  });
}

export function recordBrowserVisit(input: {
  url: string;
  title?: string;
  faviconUrl?: string;
}): BrowserStoreState {
  const cur = getBrowserStore();
  if (cur.settings.privateMode) return cur;
  const cleanUrl = input.url.trim();
  if (!cleanUrl || !/^https?:\/\//i.test(cleanUrl)) return cur;

  let hostTitle = cleanUrl;
  try {
    hostTitle = new URL(cleanUrl).hostname.replace(/^www\./, '');
  } catch {
    // ignore parse failure
  }
  const title = input.title?.trim() || hostTitle;
  const now = Date.now();

  const existing = cur.history.find((h) => h.url === cleanUrl);
  if (
    existing &&
    now - existing.visitedAt < 2500 &&
    existing.title === title &&
    (!input.faviconUrl || existing.faviconUrl === input.faviconUrl)
  ) {
    return cur;
  }

  const filtered = cur.history.filter((h) => h.url !== cleanUrl);
  const nextHistory: GlobalBrowserHistoryEntry[] = [
    {
      id: makePageItemId('hist'),
      title,
      url: cleanUrl,
      faviconUrl: input.faviconUrl || existing?.faviconUrl,
      visitedAt: now,
    },
    ...filtered,
  ].slice(0, MAX_HISTORY_ITEMS);

  const bookmarks =
    input.faviconUrl && cur.bookmarks.some((b) => !b.faviconUrl && sameBookmarkUrl(b.url, cleanUrl))
      ? cur.bookmarks.map((b) =>
          !b.faviconUrl && sameBookmarkUrl(b.url, cleanUrl) ? { ...b, faviconUrl: input.faviconUrl } : b,
        )
      : cur.bookmarks;

  return commitStore({
    ...cur,
    bookmarks,
    history: nextHistory,
  });
}

export function deleteHistoryEntry(id: string): BrowserStoreState {
  const cur = getBrowserStore();
  return commitStore({
    ...cur,
    history: cur.history.filter((h) => h.id !== id),
  });
}

export function clearAllBrowserHistory(): BrowserStoreState {
  const cur = getBrowserStore();
  return commitStore({
    ...cur,
    history: [],
  });
}

export function groupHistoryEntries(entries: GlobalBrowserHistoryEntry[]): Array<{
  label: string;
  items: GlobalBrowserHistoryEntry[];
}> {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const todayMs = startOfToday.getTime();
  const yesterdayMs = todayMs - 86_400_000;

  const today: GlobalBrowserHistoryEntry[] = [];
  const yesterday: GlobalBrowserHistoryEntry[] = [];
  const earlier: GlobalBrowserHistoryEntry[] = [];

  for (const entry of entries) {
    if (entry.visitedAt >= todayMs) {
      today.push(entry);
    } else if (entry.visitedAt >= yesterdayMs) {
      yesterday.push(entry);
    } else {
      earlier.push(entry);
    }
  }

  const groups: Array<{ label: string; items: GlobalBrowserHistoryEntry[] }> = [];
  if (today.length) groups.push({ label: 'Hoje', items: today });
  if (yesterday.length) groups.push({ label: 'Ontem', items: yesterday });
  if (earlier.length) groups.push({ label: 'Anteriores', items: earlier });
  return groups;
}

export function updateHubTabsState(
  hubTabs: BrowserHubTab[],
  hubActiveTabId: string,
): BrowserStoreState {
  const cur = getBrowserStore();
  const safeTabs = hubTabs.length > 0 ? hubTabs.slice(0, MAX_HUB_TABS) : makeDefaultHubTabs().hubTabs;
  const safeActive = safeTabs.some((t) => t.id === hubActiveTabId) ? hubActiveTabId : safeTabs[0].id;
  return commitStore({
    ...cur,
    hubTabs: safeTabs,
    hubActiveTabId: safeActive,
  });
}

export function pushClosedBrowserTab(
  tab: Omit<ClosedBrowserTab, 'closedAt'>,
): BrowserStoreState {
  const cur = getBrowserStore();
  if (cur.settings.privateMode) return cur;
  if (!tab.url.trim()) return cur;
  const nextClosed: ClosedBrowserTab[] = [
    {
      ...tab,
      closedAt: Date.now(),
    },
    ...cur.closedTabs.filter((c) => c.id !== tab.id),
  ].slice(0, MAX_CLOSED_TABS);
  return commitStore({
    ...cur,
    closedTabs: nextClosed,
  });
}

export function popClosedBrowserTab(): {
  state: BrowserStoreState;
  tab: ClosedBrowserTab | null;
} {
  const cur = getBrowserStore();
  if (cur.closedTabs.length === 0) {
    return { state: cur, tab: null };
  }
  const [first, ...rest] = cur.closedTabs;
  const next = commitStore({
    ...cur,
    closedTabs: rest,
  });
  return { state: next, tab: first };
}

export function restoreSpecificClosedTab(id: string): {
  state: BrowserStoreState;
  tab: ClosedBrowserTab | null;
} {
  const cur = getBrowserStore();
  const found = cur.closedTabs.find((c) => c.id === id) ?? null;
  if (!found) {
    return { state: cur, tab: null };
  }
  const next = commitStore({
    ...cur,
    closedTabs: cur.closedTabs.filter((c) => c.id !== id),
  });
  return { state: next, tab: found };
}

export function clearClosedBrowserTabs(): BrowserStoreState {
  const cur = getBrowserStore();
  return commitStore({
    ...cur,
    closedTabs: [],
  });
}

/**
 * Fecha uma aba do Início & Web direto no store, quando a página do navegador
 * não está aberta (ex.: fechar pela barra lateral enquanto lê uma nota).
 */
export function closeHubTabInStore(tabId: string): BrowserStoreState {
  const cur = getBrowserStore();
  const idx = cur.hubTabs.findIndex((t) => t.id === tabId);
  if (idx < 0) return cur;
  const target = cur.hubTabs[idx];
  pushClosedBrowserTab({
    id: target.id,
    title: target.title,
    url: target.url,
    faviconUrl: target.faviconUrl,
    groupColor: target.groupColor,
    index: idx,
  });
  const rest = cur.hubTabs.filter((t) => t.id !== tabId);
  const nextActive =
    cur.hubActiveTabId === tabId
      ? (rest[Math.max(0, Math.min(idx, rest.length - 1))]?.id ?? '')
      : cur.hubActiveTabId;
  return updateHubTabsState(rest, nextActive);
}
