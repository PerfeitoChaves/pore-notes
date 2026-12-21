// Tells the Windows app (Pore.exe, a WebView2 window) which colour the top of the page
// is, so it paints its title bar to match and the bar reads as part of the app.
// Anywhere else (browser, Android) there is no window to tell, and this does nothing.

type WebViewHost = { postMessage: (message: string) => void };

function webViewHost(): WebViewHost | null {
  const chrome = (window as unknown as { chrome?: { webview?: WebViewHost } }).chrome;
  return chrome?.webview && typeof chrome.webview.postMessage === 'function' ? chrome.webview : null;
}

/** `rgb(12, 12, 13)` → `#0c0c0d`; null for a transparent or unreadable colour. */
export function cssColorToHex(css: string): string | null {
  const m = css.match(/^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)(?:[\s,/]+([\d.]+))?\s*\)$/);
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) === 0) return null;
  return '#' + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('');
}

/** Light text on a dark frame, dark text on a light one. */
export function frameTextFor(hex: string): { text: string; dark: boolean } {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.5;
  return { text: dark ? '#e8e8e8' : '#1a1a1a', dark };
}

let lastSent = '';

/** Sends the colour at the top of the window, once it has settled after a theme change. */
export function syncWindowFrame(): void {
  const host = webViewHost();
  if (!host) return;
  requestAnimationFrame(() => {
    const shell = document.querySelector('.app-shell');
    let el: Element | null = shell ?? document.body;
    let hex: string | null = null;
    while (el && !(hex = cssColorToHex(getComputedStyle(el).backgroundColor))) el = el.parentElement;
    if (!hex) return;
    const { text, dark } = frameTextFor(hex);
    const message = JSON.stringify({ type: 'window-frame', color: hex, text, dark });
    if (message === lastSent) return;
    lastSent = message;
    host.postMessage(message);
  });
}
