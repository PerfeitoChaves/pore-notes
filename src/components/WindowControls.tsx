import { useEffect, useState } from 'react';
import { hasNativeWebViewBridge, sendNativeWebViewMessage } from '../lib/nativeWebViewBridge';

/**
 * Minimizar / maximizar / fechar dentro da barra do app (app de desktop).
 * A janela do Pore.exe não tem mais a barra de título do Windows.
 * Fora do app de desktop (navegador comum) não renderiza nada.
 */

let lastMaximized = false;
const listeners = new Set<(maximized: boolean) => void>();
let listening = false;

function startListening() {
  if (listening || typeof window === 'undefined') return;
  const host = window.chrome?.webview;
  if (!host?.addEventListener) return;
  listening = true;
  host.addEventListener('message', (ev: MessageEvent) => {
    try {
      const msg = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data;
      if (msg && msg.type === 'win-state') {
        lastMaximized = Boolean(msg.maximized);
        listeners.forEach((cb) => cb(lastMaximized));
      }
    } catch {
      // ignora mensagens que não são JSON
    }
  });
  sendNativeWebViewMessage({ type: 'win-query' });
}

/** Marca o <html> para o CSS ligar as áreas de arrastar a janela. */
export function markDesktopFrame(): void {
  if (typeof document === 'undefined' || !hasNativeWebViewBridge()) return;
  document.documentElement.classList.add('is-desktop-frame');
  startListening();
  syncHostBackground();
}

/**
 * Conta pra janela nativa qual é a cor de fundo do app (tema claro/escuro),
 * pra ela abrir já com essa cor e não piscar escuro antes do app carregar.
 */
function syncHostBackground(): void {
  let last = '';
  const send = () => {
    const bg = getComputedStyle(document.body).backgroundColor;
    if (!bg || bg === last || bg === 'rgba(0, 0, 0, 0)') return;
    last = bg;
    sendNativeWebViewMessage({ type: 'win-bg', color: bg });
  };
  const start = () => {
    send();
    // Tema muda por classe/atributo no <html> ou <body>.
    const mo = new MutationObserver(() => window.requestAnimationFrame(send));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
    mo.observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme', 'style'] });
  };
  if (document.body) start();
  else window.addEventListener('DOMContentLoaded', start, { once: true });
}

export function WindowControls() {
  const [maximized, setMaximized] = useState(lastMaximized);

  useEffect(() => {
    startListening();
    listeners.add(setMaximized);
    return () => {
      listeners.delete(setMaximized);
    };
  }, []);

  if (!hasNativeWebViewBridge()) return null;

  return (
    <div className="window-controls" role="group" aria-label="Controles da janela">
      <button
        type="button"
        className="window-btn"
        onClick={() => sendNativeWebViewMessage({ type: 'win-minimize' })}
        title="Minimizar"
        aria-label="Minimizar"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M0 5.5h10" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
      <button
        type="button"
        className="window-btn"
        onClick={() => sendNativeWebViewMessage({ type: 'win-toggle-maximize' })}
        title={maximized ? 'Restaurar' : 'Maximizar'}
        aria-label={maximized ? 'Restaurar' : 'Maximizar'}
      >
        {maximized ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M2.5 2.5V.5h7v7h-2" stroke="currentColor" strokeWidth="1" />
            <rect x=".5" y="2.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <rect x=".5" y=".5" width="9" height="9" stroke="currentColor" strokeWidth="1" />
          </svg>
        )}
      </button>
      <button
        type="button"
        className="window-btn window-btn--close"
        onClick={() => sendNativeWebViewMessage({ type: 'win-close' })}
        title="Fechar"
        aria-label="Fechar"
      >
        <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
          <path d="M.5.5l9 9M9.5.5l-9 9" stroke="currentColor" strokeWidth="1" />
        </svg>
      </button>
    </div>
  );
}
