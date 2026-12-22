// Tells whatever the app lives in which colour the top of the page is, so that what the
// system draws around the page reads as part of it: the title bar of the Windows app
// (Pore.exe, a WebView2 window), and on Android the clock and the strips beside the page.
// In a browser there is nobody to tell, and this does nothing.
import { isNativeAndroid, setNativeFrame } from './poreNative.ts';

type WebViewHost = { postMessage: (message: string) => void };

/** What may cover the top of a phone's screen, the topmost first. */
const PHONE_TOPS = ['.viewer-backdrop', '.book-page.is-phone', '.topbar--mobile'];

function webViewHost(): WebViewHost | null {
  const chrome = (window as unknown as { chrome?: { webview?: WebViewHost } }).chrome;
  return chrome?.webview && typeof chrome.webview.postMessage === 'function' ? chrome.webview : null;
}

/**
 * What a stack of computed colours shows, front to back, as `#rrggbb`: glass lets through
 * what is behind it. Null when nothing in the stack is solid.
 */
export function layeredColor(layers: string[]): string | null {
  const seen = [0, 0, 0];
  let through = 1;
  for (const layer of layers) {
    const m = layer.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/);
    if (!m) continue;
    const alpha = m[4] === undefined ? 1 : Number(m[4]);
    for (let i = 0; i < 3; i++) seen[i] += Number(m[i + 1]) * alpha * through;
    if (alpha === 1) return '#' + seen.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('');
    through *= 1 - alpha;
  }
  return null;
}

function shownColor(el: Element | null): string | null {
  const layers: string[] = [];
  for (; el; el = el.parentElement) layers.push(getComputedStyle(el).backgroundColor);
  return layeredColor(layers);
}

/** Light text on a dark frame, dark text on a light one. */
export function frameTextFor(hex: string): { text: string; dark: boolean } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
  return { text: dark ? '#e8e8e8' : '#1a1a1a', dark };
}

let lastSent = '';

/** Sends the colour at the top of the page, once it has settled after a change. */
export function syncWindowFrame(): void {
  const host = webViewHost();
  if (!host && !isNativeAndroid()) return;
  requestAnimationFrame(() => {
    const covers = host ? [] : PHONE_TOPS;
    const top = [...covers, '.app-shell', 'body'].map((s) => document.querySelector(s)).find(Boolean);
    const color = shownColor(top ?? null);
    if (!color) return;
    const { text, dark } = frameTextFor(color);
    const message = JSON.stringify({ type: 'window-frame', color, text, dark });
    if (message === lastSent) return;
    lastSent = message;
    if (host) host.postMessage(message);
    else setNativeFrame({ color, dark });
  });
}
