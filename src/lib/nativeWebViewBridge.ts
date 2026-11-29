export interface NativeWebViewStateEvent {
  type: 'wv2-state';
  tabId?: string;
  url: string;
  title: string;
  faviconUrl?: string;
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  isMuted: boolean;
  isPlayingAudio?: boolean;
}

export interface NativeWebViewReadyEvent {
  type: 'wv2-ready';
  browserVersion: string;
}

export interface NativeWebViewExtractedEvent {
  type: 'wv2-extracted';
  tabId?: string;
  requestId: string;
  rawResult: string;
}

export interface NativeWebViewClearedEvent {
  type: 'wv2-cleared';
  scope?: string;
}

export interface InstalledBrowserExtension {
  id: string;
  name: string;
  isEnabled: boolean;
}

export interface DiscoverableBrowserExtension {
  name: string;
  description: string;
  version: string;
  source: string;
  path: string;
  extensionId?: string;
}

export interface NativeWebViewExtensionsEvent {
  type: 'wv2-extensions';
  installed: InstalledBrowserExtension[];
  builtin: DiscoverableBrowserExtension[];
  discovered: DiscoverableBrowserExtension[];
}

export interface NativeWebViewExtensionToastEvent {
  type: 'wv2-extension-toast';
  message: string;
}

export interface NativeWebViewDownloadEvent {
  type: 'wv2-download';
  tabId?: string;
  filePath: string;
  uri: string;
}

export interface NativeWebViewShortcutEvent {
  type: 'wv2-shortcut';
  action: string;
  index?: number;
}

/** Item do menu do botão direito escolhido dentro de um site. */
export interface NativeWebViewContextActionEvent {
  type: 'wv2-context-action';
  tabId?: string;
  action: 'clip' | 'highlight' | 'read-later' | 'read-later-link' | 'open-notes';
  text?: string;
  url?: string;
  title?: string;
  linkUrl?: string;
}

/** Foto (JPEG em data URL) do site, tirada antes de esconder o WebView. */
export interface NativeWebViewSnapshotEvent {
  type: 'wv2-snapshot';
  tabId?: string;
  dataUrl: string;
}

/** Resposta do mini player: estado do <video>/<audio> de uma aba (rawResult é JSON da página). */
export interface NativeWebViewMediaInfoEvent {
  type: 'wv2-media-info';
  tabId?: string;
  action: string;
  isPlayingAudio: boolean;
  rawResult: string;
}

export type NativeWebViewEvent =
  | NativeWebViewStateEvent
  | NativeWebViewReadyEvent
  | NativeWebViewExtractedEvent
  | NativeWebViewClearedEvent
  | NativeWebViewExtensionsEvent
  | NativeWebViewExtensionToastEvent
  | NativeWebViewDownloadEvent
  | NativeWebViewShortcutEvent
  | NativeWebViewContextActionEvent
  | NativeWebViewSnapshotEvent
  | NativeWebViewMediaInfoEvent;

export interface NativeExtractedPage {
  url: string;
  title: string;
  selection: string;
  siteName: string;
  description: string;
  html: string;
}

interface ChromeWebViewHost {
  postMessage: (msg: string | Record<string, unknown>) => void;
  addEventListener: (type: 'message', listener: (ev: MessageEvent) => void) => void;
  removeEventListener: (type: 'message', listener: (ev: MessageEvent) => void) => void;
}

declare global {
  interface ChromeRuntimeWithWebView {
    webview?: ChromeWebViewHost;
  }
  interface Window {
    chrome?: ChromeRuntimeWithWebView;
  }
}

let activeSurfaceOwnerId: string | null = null;
const surfaceOwnerListeners = new Set<(ownerId: string | null) => void>();

export function hasNativeWebViewBridge(): boolean {
  return typeof window !== 'undefined' && Boolean(window.chrome?.webview?.postMessage);
}

export function getActiveNativeSurfaceOwner(): string | null {
  return activeSurfaceOwnerId;
}

export function claimNativeSurface(ownerId: string): void {
  if (activeSurfaceOwnerId === ownerId) return;
  activeSurfaceOwnerId = ownerId;
  surfaceOwnerListeners.forEach((cb) => cb(activeSurfaceOwnerId));
}

export function releaseNativeSurface(ownerId: string): void {
  if (activeSurfaceOwnerId !== ownerId) return;
  activeSurfaceOwnerId = null;
  surfaceOwnerListeners.forEach((cb) => cb(null));
}

export function onNativeSurfaceOwnerChange(
  cb: (ownerId: string | null) => void,
): () => void {
  surfaceOwnerListeners.add(cb);
  return () => {
    surfaceOwnerListeners.delete(cb);
  };
}

export function sendNativeWebViewMessage(msg: Record<string, unknown>): void {
  const host = window.chrome?.webview;
  if (!host?.postMessage) return;
  try {
    host.postMessage(JSON.stringify(msg));
  } catch {
    // ignore IPC transport failures during teardown
  }
}

export function onNativeWebViewMessage(
  cb: (msg: NativeWebViewEvent) => void,
): () => void {
  const host = window.chrome?.webview;
  if (!host?.addEventListener) return () => {};

  const handler = (ev: MessageEvent) => {
    try {
      const parsed =
        typeof ev.data === 'string'
          ? (JSON.parse(ev.data) as NativeWebViewEvent)
          : (ev.data as NativeWebViewEvent);
      if (parsed && typeof parsed === 'object' && typeof parsed.type === 'string') {
        cb(parsed);
      }
    } catch {
      // ignore malformed messages
    }
  };

  host.addEventListener('message', handler);
  return () => {
    host.removeEventListener('message', handler);
  };
}

export function extractFromNativeWebView(
  tabId?: string,
  timeoutMs = 6000,
): Promise<NativeExtractedPage | null> {
  if (!hasNativeWebViewBridge()) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    const requestId = `ext_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;

    const finish = (value: NativeExtractedPage | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      unsubscribe();
      resolve(value);
    };

    const unsubscribe = onNativeWebViewMessage((msg) => {
      if (msg.type !== 'wv2-extracted' || msg.requestId !== requestId) return;
      try {
        const raw = msg.rawResult;
        if (!raw || raw === 'null') {
          finish(null);
          return;
        }
        const parsed = JSON.parse(raw) as Partial<NativeExtractedPage> | null;
        if (!parsed || typeof parsed !== 'object' || typeof parsed.html !== 'string') {
          finish(null);
          return;
        }
        finish({
          url: typeof parsed.url === 'string' ? parsed.url : '',
          title: typeof parsed.title === 'string' ? parsed.title : '',
          selection: typeof parsed.selection === 'string' ? parsed.selection : '',
          siteName: typeof parsed.siteName === 'string' ? parsed.siteName : '',
          description: typeof parsed.description === 'string' ? parsed.description : '',
          html: parsed.html,
        });
      } catch {
        finish(null);
      }
    });

    const timer = window.setTimeout(() => finish(null), timeoutMs);
    sendNativeWebViewMessage({ type: 'wv2-extract', tabId, requestId });
  });
}
