import { useCallback, useEffect, useRef, useState } from 'react';
import { getBrowserStore } from '../lib/browserStore';
import {
  hasNativeWebViewBridge,
  onNativeWebViewMessage,
  sendNativeWebViewMessage,
} from '../lib/nativeWebViewBridge';

/**
 * Mini player na barra lateral: aparece quando uma aba do navegador toca
 * áudio/vídeo (YouTube, Netflix, TikTok…). Pausar/tocar, avançar e encerrar,
 * com a cor do que está passando.
 */

interface MediaInfo {
  hasMedia: boolean;
  paused: boolean;
  title: string;
  artist: string;
  artwork: string;
  frameColor: string;
  themeColor: string;
  host: string;
  currentTime: number;
  duration: number;
}

interface SidebarMediaPlayerProps {
  open: boolean;
  onOpenTab: (tabId: string) => void;
}

const POLL_MS = 1500;

// Cor da marca quando a página não deixa ler a cor do vídeo (ex.: Netflix, com DRM).
const BRAND_COLORS: [RegExp, string][] = [
  [/(^|\.)youtube\.com$|(^|\.)youtu\.be$/, 'rgb(204, 0, 0)'],
  [/(^|\.)netflix\.com$/, 'rgb(229, 9, 20)'],
  [/(^|\.)tiktok\.com$/, 'rgb(37, 244, 238)'],
  [/(^|\.)spotify\.com$/, 'rgb(30, 215, 96)'],
  [/(^|\.)twitch\.tv$/, 'rgb(145, 70, 255)'],
  [/(^|\.)primevideo\.com$/, 'rgb(0, 168, 225)'],
  [/(^|\.)disneyplus\.com$/, 'rgb(17, 60, 207)'],
  [/(^|\.)soundcloud\.com$/, 'rgb(255, 85, 0)'],
];

const SAFE_COLOR = /^(#[0-9a-f]{3,8}|rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*(,\s*[\d.]+\s*)?\))$/i;

function parseRgb(color: string): [number, number, number] | null {
  const m = /rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(color);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const h = /^#([0-9a-f]{3}|[0-9a-f]{6})/i.exec(color);
  if (!h) return null;
  const hex = h[1].length === 3 ? h[1].replace(/./g, (c) => c + c) : h[1];
  return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
}

function luminance([r, g, b]: [number, number, number]): number {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Escolhe a cor: quadro do vídeo > theme-color (se não for branco/preto puro) > marca. */
function pickColor(info: MediaInfo): string {
  const candidates = [info.frameColor, info.themeColor];
  for (const c of candidates) {
    const clean = c.trim();
    if (!clean || !SAFE_COLOR.test(clean)) continue;
    const rgb = parseRgb(clean);
    if (!rgb) continue;
    const lum = luminance(rgb);
    if (lum > 0.06 && lum < 0.94) return `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
  }
  const brand = BRAND_COLORS.find(([re]) => re.test(info.host));
  return brand ? brand[1] : 'rgb(55, 55, 60)';
}

function parseInfo(raw: string): MediaInfo | null {
  try {
    const v = JSON.parse(raw) as Partial<MediaInfo> | null;
    if (!v || typeof v !== 'object') return null;
    const str = (x: unknown, max = 300) => (typeof x === 'string' ? x.slice(0, max) : '');
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : 0);
    const artwork = str(v.artwork, 2000);
    return {
      hasMedia: Boolean(v.hasMedia),
      paused: v.paused !== false,
      title: str(v.title),
      artist: str(v.artist),
      artwork: /^https:\/\//i.test(artwork) ? artwork : '',
      frameColor: str(v.frameColor, 60),
      themeColor: str(v.themeColor, 60),
      host: str(v.host, 200).toLowerCase(),
      currentTime: num(v.currentTime),
      duration: num(v.duration),
    };
  } catch {
    return null;
  }
}

function cleanTitle(title: string, host: string): string {
  // "(3) Vídeo X - YouTube" → "Vídeo X"
  return (
    title
      .replace(/^\(\d+\)\s*/, '')
      .replace(/\s+[-|–]\s+(YouTube|Netflix|TikTok|Spotify|Twitch)\s*$/i, '')
      .trim() || host
  );
}

export function SidebarMediaPlayer({ open, onOpenTab }: SidebarMediaPlayerProps) {
  const [tabId, setTabId] = useState<string | null>(null);
  const [info, setInfo] = useState<MediaInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const tabIdRef = useRef<string | null>(null);
  tabIdRef.current = tabId;
  const stoppedRef = useRef<Set<string>>(new Set());

  const isNative = hasNativeWebViewBridge();

  const send = useCallback((id: string, action: string) => {
    sendNativeWebViewMessage({ type: 'wv2-media', tabId: id, action });
  }, []);

  // Escuta: aba começou a tocar → vira a aba do mini player.
  useEffect(() => {
    if (!isNative) return;
    return onNativeWebViewMessage((msg) => {
      if (msg.type === 'wv2-state' && msg.tabId) {
        if (msg.isPlayingAudio) {
          stoppedRef.current.delete(msg.tabId);
          if (tabIdRef.current !== msg.tabId) {
            setTabId(msg.tabId);
            send(msg.tabId, 'info');
          }
        }
        return;
      }
      if (msg.type === 'wv2-media-info' && msg.tabId && msg.tabId === tabIdRef.current) {
        setBusy(false);
        const parsed = parseInfo(msg.rawResult);
        if (!parsed || !parsed.hasMedia || msg.action === 'stop') {
          // Sem mídia na página (fechou, navegou) ou o usuário encerrou.
          if (msg.action === 'stop') stoppedRef.current.add(msg.tabId);
          setTabId(null);
          setInfo(null);
          return;
        }
        setInfo(parsed);
      }
    });
  }, [isNative, send]);

  // Atualiza o estado (tempo, pausa, cor) enquanto o mini player está visível.
  useEffect(() => {
    if (!tabId) return;
    const timer = window.setInterval(() => send(tabId, 'info'), POLL_MS);
    return () => window.clearInterval(timer);
  }, [send, tabId]);

  if (!isNative || !tabId || !info) return null;

  const color = pickColor(info);
  const rgb = parseRgb(color) ?? [55, 55, 60];
  const darkText = luminance(rgb) > 0.6;
  const title = cleanTitle(info.title, info.host);
  const subtitle = info.artist || info.host.replace(/^www\./, '');
  const progress = info.duration > 0 ? Math.min(100, (info.currentTime / info.duration) * 100) : 0;
  const hubTab = getBrowserStore().hubTabs.some((t) => t.id === tabId);

  const act = (action: string) => {
    setBusy(true);
    send(tabId, action);
  };

  return (
    <div
      className={`sidebar-media${darkText ? ' is-light' : ''}`}
      style={{ ['--media-color' as string]: color }}
      role="region"
      aria-label="Mídia tocando"
    >
      <button
        type="button"
        className="sidebar-media-info"
        onClick={() => hubTab && onOpenTab(tabId)}
        title={hubTab ? 'Ir para a aba' : title}
        tabIndex={open ? 0 : -1}
      >
        {info.artwork ? (
          <img className="sidebar-media-art" src={info.artwork} alt="" referrerPolicy="no-referrer" />
        ) : (
          <span className="sidebar-media-art sidebar-media-art--empty" aria-hidden="true">
            ♪
          </span>
        )}
        <span className="sidebar-media-text">
          <strong>{title}</strong>
          <small>{subtitle}</small>
        </span>
      </button>

      <div className="sidebar-media-controls">
        <button
          type="button"
          onClick={() => act('toggle')}
          disabled={busy}
          title={info.paused ? 'Tocar' : 'Pausar'}
          aria-label={info.paused ? 'Tocar' : 'Pausar'}
          tabIndex={open ? 0 : -1}
        >
          {info.paused ? (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M7 5v14l12-7z" />
            </svg>
          ) : (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="6" y="5" width="4" height="14" rx="1" />
              <rect x="14" y="5" width="4" height="14" rx="1" />
            </svg>
          )}
        </button>
        <button
          type="button"
          onClick={() => act('next')}
          disabled={busy}
          title="Avançar (próximo vídeo, ou +10 s)"
          aria-label="Avançar"
          tabIndex={open ? 0 : -1}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <path d="M5 5v14l9-7zM15 5h3v14h-3z" />
          </svg>
        </button>
        <button
          type="button"
          onClick={() => act('stop')}
          title="Encerrar (pausa e fecha o mini player)"
          aria-label="Encerrar"
          tabIndex={open ? 0 : -1}
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>

      {progress > 0 && (
        <div className="sidebar-media-progress" aria-hidden="true">
          <span style={{ width: `${progress}%` }} />
        </div>
      )}
    </div>
  );
}
