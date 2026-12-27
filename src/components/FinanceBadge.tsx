import type { CSSProperties } from 'react';
import {
  getCategoryMeta,
  getFinancePreset,
  type FinanceItem,
} from '../lib/finances';

interface FinanceBadgeProps {
  item: Pick<FinanceItem, 'name' | 'icon' | 'color' | 'category'>;
  size?: 'xs' | 'sm' | 'md' | 'cal';
  className?: string;
  tiltDeg?: number;
}

function renderBrandSvg(presetId: string) {
  switch (presetId) {
    case 'netflix':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M6.5 4h3.2v16H6.5V4z" fill="#B20710" />
          <path d="M14.3 4h3.2v16h-3.2V4z" fill="#B20710" />
          <path d="M6.5 4h3.3l7.7 16h-3.3L6.5 4z" fill="#E50914" />
        </svg>
      );
    case 'spotify':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M5.5 9.6c4.2-1.2 9.2-.9 13 1.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M6.7 13.3c3.4-.9 7.4-.6 10.5.9"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
          <path
            d="M8 16.7c2.6-.6 5.6-.4 8 .7"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="9.5,7.5 17.5,12 9.5,16.5" fill="currentColor" />
        </svg>
      );
    case 'notion':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect
            x="4.5"
            y="4.5"
            width="15"
            height="15"
            rx="2.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
          />
          <path
            d="M9 15.8V8.4l6 7.4V8.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'figma':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M9.5 4h2.5v5H9.5a2.5 2.5 0 0 1 0-5z" fill="#F24E1E" />
          <path d="M12 4h2.5a2.5 2.5 0 0 1 0 5H12V4z" fill="#FF7262" />
          <path d="M9.5 9H12v5H9.5a2.5 2.5 0 0 1 0-5z" fill="#A259FF" />
          <circle cx="14.5" cy="11.5" r="2.5" fill="#1ABCFE" />
          <path d="M9.5 14H12v2.5a2.5 2.5 0 1 1-2.5-2.5z" fill="#0ACF83" />
        </svg>
      );
    case 'dropbox':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="8,5.5 3.5,8.5 8,11.5 12,8.5" fill="currentColor" />
          <polygon points="16,5.5 12,8.5 16,11.5 20.5,8.5" fill="currentColor" />
          <polygon points="3.5,14.5 8,17.5 12,14.5 8,11.5" fill="currentColor" />
          <polygon points="20.5,14.5 16,11.5 12,14.5 16,17.5" fill="currentColor" />
          <polygon points="8,18.7 12,15.9 16,18.7 12,21" fill="currentColor" opacity="0.88" />
        </svg>
      );
    case 'chatgpt':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="12" cy="12" r="3.1" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path
            d="M12 4.5v4.2M12 15.3v4.2M5.5 8.2l3.6 2.1M14.9 13.7l3.6 2.1M18.5 8.2l-3.6 2.1M9.1 13.7l-3.6 2.1"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'claude':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M12 4v16M5.2 8.2l13.6 7.6M18.8 8.2L5.2 15.8"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'icloud':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M7.5 17.5h9.2a3.8 3.8 0 0 0 .5-7.5A5.2 5.2 0 0 0 7 9.4a3.6 3.6 0 0 0 .5 8.1z"
            fill="currentColor"
          />
        </svg>
      );
    case 'google':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12.2 5.2l-4 3.2 2 2.4 1.8-1.4V18.8h3.2V5.2h-3z" fill="#4285F4" />
          <path d="M8.2 8.4l2 2.4 2-1.6V5.2L8.2 8.4z" fill="#EA4335" />
          <path d="M12 14.5h3.2v4.3H12z" fill="#34A853" />
          <path d="M12 10.6h3.2v3.9H12z" fill="#FBBC05" />
        </svg>
      );
    case 'github':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polyline
            points="9 8 5 12 9 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polyline
            points="15 8 19 12 15 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'prime':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M5.5 13.5c3.6 3 9.2 3.2 13 0.4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
          />
          <path
            d="M16.2 12.6l2.6 1.2-1 2.7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'academia':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M6.5 8.5v7M17.5 8.5v7M4.2 10v4M19.8 10v4M6.5 12h11"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'internet':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M5 10a10 10 0 0 1 14 0M8 13.2a6 6 0 0 1 8 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <circle cx="12" cy="17" r="1.6" fill="currentColor" />
        </svg>
      );
    case 'energia':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="13.2,3.5 6.5,13 11.6,13 10.8,20.5 17.5,11 12.4,11" fill="currentColor" />
        </svg>
      );
    case 'aluguel':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M4.5 11.5L12 5l7.5 6.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19v-7.5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path d="M9.8 20.5v-5.5h4.4v5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'cartao':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect
            x="3.5"
            y="6"
            width="17"
            height="12"
            rx="2.3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
          <line x1="3.5" y1="10.2" x2="20.5" y2="10.2" stroke="currentColor" strokeWidth="2" />
          <line x1="7.2" y1="14.6" x2="11" y2="14.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'salario':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M12 4.5v15M16 8.2c0-1.5-1.8-2.6-4-2.6s-4 1-4 2.6c0 1.7 1.7 2.4 4 2.9 2.3.5 4 1.2 4 3 0 1.6-1.8 2.8-4 2.8s-4-1.1-4-2.7"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'freelance':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M7 17L17 7M9.5 7H17v7.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'dividendos':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M4.5 16.5l5-5 3.5 3.5 6.5-7M15 8h4.5v4.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    default:
      return null;
  }
}

function getMonogram(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return '$';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0] ?? ''}${words[1][0] ?? ''}`.toUpperCase();
}

export function FinanceBadge({
  item,
  size = 'md',
  className,
  tiltDeg,
}: FinanceBadgeProps) {
  const preset = getFinancePreset(item.icon);
  const brandSvg = preset ? renderBrandSvg(preset.id) : null;

  const fallbackColor = item.color || getCategoryMeta(item.category).color;
  const tileBg = preset ? preset.tileBg : fallbackColor;
  const tileInk = preset ? preset.tileInk : '#FFFFFF';
  const isLightTile =
    tileBg.toUpperCase() === '#F4F4F5' ||
    tileBg.toUpperCase() === '#F8FAFC' ||
    tileBg.toUpperCase() === '#EBF5FF' ||
    tileBg.toUpperCase() === '#FFF7ED' ||
    tileBg.toUpperCase() === '#F0F9FF' ||
    tileBg.toUpperCase() === '#FEFCE8' ||
    tileBg.toUpperCase() === '#EEF2FF' ||
    tileBg.toUpperCase() === '#F5F3FF' ||
    tileBg.toUpperCase() === '#DCFCE7' ||
    tileBg.toUpperCase() === '#CCFBF1' ||
    tileBg.toUpperCase() === '#E0F2FE';

  const customGlyph = !preset && item.icon ? item.icon.trim() : null;
  const style: CSSProperties = {
    '--fin-tile-bg': tileBg,
    '--fin-tile-ink': tileInk,
    ...(tiltDeg !== undefined ? { '--fin-tilt': `${tiltDeg}deg` } : {}),
  } as CSSProperties;

  return (
    <span
      className={`fin-badge fin-badge--${size}${isLightTile ? ' is-light-tile' : ''}${
        className ? ` ${className}` : ''
      }`}
      style={style}
      aria-hidden="true"
    >
      {brandSvg ? (
        brandSvg
      ) : customGlyph ? (
        <span className="fin-badge-emoji">{customGlyph}</span>
      ) : (
        <span className="fin-badge-mono">{preset?.monogram ?? getMonogram(item.name)}</span>
      )}
    </span>
  );
}
