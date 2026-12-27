import type { ReactNode } from 'react';
import type { AccountType, FinanceCategory } from '../lib/finances';

const APPLE_SILHOUETTE =
  'M15.8 12.6c0-2.1 1.7-3.1 1.8-3.2-1-1.4-2.5-1.6-3-1.6-1.3-.1-2.5.8-3.1.8s-1.6-.7-2.7-.7c-1.4 0-2.7.8-3.4 2-1.5 2.5-.4 6.2 1 8.3.7 1 1.5 2.1 2.6 2.1 1-.1 1.4-.7 2.7-.7s1.6.7 2.7.6c1.1 0 1.8-1 2.5-2 .8-1.1 1.1-2.2 1.1-2.3 0 0-2.2-.8-2.2-3.3zM13.8 6.4c.6-.7 1-1.7.9-2.7-.9 0-1.9.6-2.5 1.3-.5.6-1 1.6-.9 2.6 1 .1 1.9-.5 2.5-1.2z';

/**
 * Returns crisp, recognizable vector brand emblems on a 24x24 viewBox.
 * All <linearGradient> IDs incorporate `uid` so concurrent badges never collide.
 */
export function renderFinanceBrandSvg(brandId: string, uid: string): ReactNode | null {
  switch (brandId) {
    /* ─────────────── Streaming & Mídia ─────────────── */
    case 'appletv':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <g transform="translate(-0.6, 5.2) scale(0.46)">
            <path d={APPLE_SILHOUETTE} fill="currentColor" />
          </g>
          <text
            x="9.2"
            y="16.1"
            fill="currentColor"
            fontSize="9.8"
            fontWeight="700"
            letterSpacing="-0.5"
            fontFamily="-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Inter', sans-serif"
          >
            tv
          </text>
          <path
            d="M20.3 8.1v3.6M18.5 9.9h3.6"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            opacity="0.92"
          />
        </svg>
      );
    case 'apple':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d={APPLE_SILHOUETTE} fill="currentColor" />
        </svg>
      );
    case 'applemusic':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M17.2 4.8l-7.4 1.5c-.5.1-.8.5-.8 1v8.2a2.5 2.5 0 1 0 1.6 2.3V10l5.6-1.1v5.6a2.5 2.5 0 1 0 1.6 2.3V5.6c0-.5-.3-.9-.6-.8z"
            fill="currentColor"
          />
        </svg>
      );
    case 'netflix':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M6.3 3.5h3.3v17H6.3V3.5z" fill="#B20710" />
          <path d="M14.4 3.5h3.3v17h-3.3V3.5z" fill="#B20710" />
          <path d="M6.3 3.5h3.4l8 17h-3.4l-8-17z" fill="#E50914" />
        </svg>
      );
    case 'spotify':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M4.8 9.2c4.6-1.4 10.1-1 14.3 1.2"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.35"
            strokeLinecap="round"
          />
          <path
            d="M6.2 13.1c3.8-1 8.2-.7 11.6 1"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <path
            d="M7.6 16.7c2.9-.7 6.2-.4 8.9.8"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'youtube':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="2.5" y="5.5" width="19" height="13" rx="4" fill="currentColor" opacity="0.2" />
          <polygon points="10,8.5 16.5,12 10,15.5" fill="currentColor" />
        </svg>
      );
    case 'youtubemusic':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="5.3" fill="none" stroke="currentColor" strokeWidth="1.1" opacity="0.7" />
          <polygon points="10.2,9.2 15.2,12 10.2,14.8" fill="currentColor" />
        </svg>
      );
    case 'prime':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <text
            x="12"
            y="11.5"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="6.6"
            fontWeight="800"
            letterSpacing="-0.2"
            fontFamily="system-ui, -apple-system, 'Inter', sans-serif"
          >
            prime
          </text>
          <path
            d="M4.8 14.3c4.2 3.2 10.2 3.2 14.4.3"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
          <path
            d="M16.8 13.7l2.7.9-.9 2.6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case 'disney':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <path
            d="M4.5 11.4c3.4-4.8 10.4-5.7 14.4-2.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
          <text
            x="11"
            y="17.8"
            textAnchor="middle"
            fill="currentColor"
            fontSize="11.5"
            fontWeight="800"
            fontFamily="Georgia, serif"
          >
            D
          </text>
          <path
            d="M18.3 10.8v4.8M15.9 13.2h4.8"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'max':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text
            x="12"
            y="15.5"
            textAnchor="middle"
            fill="currentColor"
            fontSize="9.8"
            fontWeight="900"
            letterSpacing="-0.5"
            fontFamily="system-ui, -apple-system, 'Inter', sans-serif"
          >
            max
          </text>
          <circle cx="12.25" cy="12.95" r="0.95" fill="currentColor" opacity="0.3" />
        </svg>
      );
    case 'globoplay':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M8.5 6.4c0-1.1 1.2-1.8 2.2-1.2l8.5 5.1c.9.6.9 2 0 2.6l-8.5 5.1c-1 .6-2.2-.1-2.2-1.2V6.4z"
            fill="currentColor"
          />
          <circle cx="12.3" cy="11.6" r="1.5" fill="#FF4B2B" />
        </svg>
      );
    case 'paramount':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 18L11.2 8.2l2.1 3.1 1.9-2.4L19.5 18H4.5z" fill="currentColor" opacity="0.92" />
          <path
            d="M4.8 11.4a7.6 7.6 0 0 1 14.4 0"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeDasharray="1 2.7"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'crunchyroll':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M12.6 4.2a8 8 0 1 0 7.2 11.4 5.6 5.6 0 1 1-4.8-8.6c1 0 1.9.3 2.7.7a8 8 0 0 0-5.1-3.5z"
            fill="currentColor"
          />
          <circle cx="15.3" cy="11.6" r="1.8" fill="currentColor" />
        </svg>
      );
    case 'deezer':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M12 18.8s-6.5-3.9-6.5-8.4a3.6 3.6 0 0 1 6.5-2.1 3.6 3.6 0 0 1 6.5 2.1c0 4.5-6.5 8.4-6.5 8.4z"
            fill="currentColor"
          />
          <path d="M8.5 10.6c1.2 1.8 5.8 1.8 7 0" fill="none" stroke="#6D28D9" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'tidal':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="6.5,7.2 9.3,10 6.5,12.8 3.7,10" fill="currentColor" />
          <polygon points="12,7.2 14.8,10 12,12.8 9.2,10" fill="currentColor" />
          <polygon points="17.5,7.2 20.3,10 17.5,12.8 14.7,10" fill="currentColor" />
          <polygon points="12,12.8 14.8,15.6 12,18.4 9.2,15.6" fill="currentColor" />
        </svg>
      );
    case 'twitch':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5 4h14v10l-3.6 3.6h-3L9.6 20.4v-2.8H5V4zm2 2v9.4h4.1v2l2-2h2.4l1.5-1.5V6H7z" fill="currentColor" />
          <rect x="10.2" y="8.2" width="1.8" height="4.4" fill="currentColor" />
          <rect x="13.8" y="8.2" width="1.8" height="4.4" fill="currentColor" />
        </svg>
      );
    case 'audible':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 13.5l7.5 4.8 7.5-4.8v1.9L12 20.2l-7.5-4.8v-1.9z" fill="currentColor" />
          <path d="M7 11.4a7.5 7.5 0 0 1 10 0M9.3 13.3a4.5 4.5 0 0 1 5.4 0" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'kindle':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M4.5 6.5C7 5.5 9.8 5.8 12 7.2c2.2-1.4 5-1.7 7.5-.7v10.2c-2.5-.9-5.3-.7-7.5.7-2.2-1.4-5-1.6-7.5-.7V6.5z"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <line x1="12" y1="7.2" x2="12" y2="17.4" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      );

    /* ─────────────── IA, Apps & Tech ─────────────── */
    case 'chatgpt':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <g fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 4.2a3.3 3.3 0 0 1 3.1 2.2 3.3 3.3 0 0 1 4.1 2.3 3.3 3.3 0 0 1-.8 3.6 3.3 3.3 0 0 1-1.3 4.6 3.3 3.3 0 0 1-3.5.3 3.3 3.3 0 0 1-4.8 1.2 3.3 3.3 0 0 1-2.5-2.8 3.3 3.3 0 0 1-1.8-4.5 3.3 3.3 0 0 1 1.7-3.1A3.3 3.3 0 0 1 12 4.2z" />
            <circle cx="12" cy="12" r="2.7" />
            <path d="M12 9.3V5.4M14.3 10.6l3.3-1.9M14.3 13.4l3.3 1.9M12 14.7v3.9M9.7 13.4l-3.3 1.9M9.7 10.6L6.4 8.7" />
          </g>
        </svg>
      );
    case 'claude':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M12 3.5v17M4.7 7.8l14.6 8.4M19.3 7.8L4.7 16.2M8.4 4.7l7.2 14.6M15.6 4.7l-7.2 14.6"
            stroke="currentColor"
            strokeWidth="1.95"
            strokeLinecap="round"
          />
        </svg>
      );
    case 'gemini':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <defs>
            <linearGradient id={`fin-gem-${uid}`} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#4285F4" />
              <stop offset="52%" stopColor="#9B72CB" />
              <stop offset="100%" stopColor="#D96570" />
            </linearGradient>
          </defs>
          <path
            d="M12 3.2c.6 5.2 3.6 8.2 8.8 8.8-5.2.6-8.2 3.6-8.8 8.8-.6-5.2-3.6-8.2-8.8-8.8 5.2-.6 8.2-3.6 8.8-8.8z"
            fill={`url(#fin-gem-${uid})`}
          />
        </svg>
      );
    case 'icloud':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M6.8 17.6h10.2a4.1 4.1 0 0 0 .6-8.1A5.6 5.6 0 0 0 6.5 10.6a3.6 3.6 0 0 0 .3 7z"
            fill="currentColor"
          />
        </svg>
      );
    case 'google':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12.2 4.5l-4.5 3.6 2.2 2.6 2-1.6V19.5h3.5V4.5h-3.2z" fill="#4285F4" />
          <path d="M7.7 8.1l2.2 2.6 2-1.6V4.5L7.7 8.1z" fill="#EA4335" />
          <path d="M11.9 14.8h3.5v4.7h-3.5z" fill="#34A853" />
          <path d="M11.9 10.6h3.5v4.2h-3.5z" fill="#FBBC05" />
        </svg>
      );
    case 'notion':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="2.6" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path
            d="M8.8 16.1V8.1l6.4 8V8.1"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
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
    case 'github':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path
            d="M12 3.2a8.8 8.8 0 0 0-2.8 17.1c.4.1.6-.2.6-.4v-1.6c-2.4.5-2.9-1-2.9-1-.4-1-.9-1.2-.9-1.2-.8-.5.1-.5.1-.5.8.1 1.3.9 1.3.9.8 1.3 2 .9 2.5.7.1-.6.3-.9.5-1.1-1.9-.2-3.9-1-3.9-4.3 0-.9.3-1.7.9-2.3-.1-.2-.4-1.1.1-2.3 0 0 .7-.2 2.4.9a8.2 8.2 0 0 1 4.4 0c1.7-1.1 2.4-.9 2.4-.9.5 1.2.2 2.1.1 2.3.5.6.9 1.4.9 2.3 0 3.3-2 4.1-3.9 4.3.3.3.6.8.6 1.6v2.4c0 .2.2.5.6.4A8.8 8.8 0 0 0 12 3.2z"
            fill="currentColor"
          />
        </svg>
      );
    case 'cursor':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="12,3.5 19.5,7.8 19.5,16.2 12,20.5 4.5,16.2 4.5,7.8" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
          <polygon points="12,3.5 19.5,7.8 12,12.2 4.5,7.8" fill="currentColor" opacity="0.28" />
          <polygon points="12,12.2 19.5,7.8 19.5,16.2 12,20.5" fill="currentColor" opacity="0.88" />
        </svg>
      );
    case 'dropbox':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="8,5.2 3.5,8.2 8,11.2 12,8.2" fill="currentColor" />
          <polygon points="16,5.2 12,8.2 16,11.2 20.5,8.2" fill="currentColor" />
          <polygon points="3.5,14.2 8,17.2 12,14.2 8,11.2" fill="currentColor" />
          <polygon points="20.5,14.2 16,11.2 12,14.2 16,17.2" fill="currentColor" />
          <polygon points="8,18.4 12,15.6 16,18.4 12,20.8" fill="currentColor" opacity="0.88" />
        </svg>
      );
    case 'canva':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" strokeWidth="1.6" opacity="0.35" />
          <text x="12" y="15.8" textAnchor="middle" fill="currentColor" fontSize="11.5" fontWeight="700" fontStyle="italic" fontFamily="Georgia, serif">
            C
          </text>
        </svg>
      );
    case 'adobe':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M14.3 4H20v16L14.3 4zM9.7 4H4v16L9.7 4zM12 10.2L15.6 20h-2.5l-1-2.9H9.5L12 10.2z" fill="currentColor" />
        </svg>
      );
    case 'microsoft':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="4" y="4" width="7.2" height="7.2" fill="#F25022" />
          <rect x="12.8" y="4" width="7.2" height="7.2" fill="#7FBA00" />
          <rect x="4" y="12.8" width="7.2" height="7.2" fill="#00A4EF" />
          <rect x="12.8" y="12.8" width="7.2" height="7.2" fill="#FFB900" />
        </svg>
      );
    case 'onepassword':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="12" cy="12" r="8.3" fill="none" stroke="currentColor" strokeWidth="2.1" />
          <path d="M12 7.2c-1 0-1.6.7-1.6 1.5v1.6l-.8.8.8.8v3.4c0 .8.6 1.5 1.6 1.5s1.6-.7 1.6-1.5v-1.6l.8-.8-.8-.8V8.7c0-.8-.6-1.5-1.6-1.5z" fill="currentColor" />
        </svg>
      );
    case 'bitwarden':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5 4.8h14v7.6c0 4.4-4 7-7 8.1-3-1.1-7-3.7-7-8.1V4.8z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d="M12 6.8v11.5c2.2-1 5-2.9 5-6V6.8h-5z" fill="currentColor" opacity="0.88" />
        </svg>
      );
    case 'proton':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 6.8l7.5 6 7.5-6v10.4a1.6 1.6 0 0 1-1.6 1.6H6.1a1.6 1.6 0 0 1-1.6-1.6V6.8z" fill="currentColor" opacity="0.35" />
          <path d="M4.5 6.8l7.5 6 7.5-6" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" />
          <path d="M4.5 6.8h15" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'nordvpn':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.2 17.5a8.5 8.5 0 1 1 15.6 0l-2.6-4.7-2.6 2.8-2.6-5.2-2.6 4.7-1.6-2-3.6 4.4z" fill="currentColor" />
        </svg>
      );
    case 'vercel':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="12,4.5 20.5,19 3.5,19" fill="currentColor" />
        </svg>
      );
    case 'supabase':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M13.5 20.4c-.5.6-1.5.3-1.5-.5v-6.7h6.6c1 0 1.5 1.1.9 1.9l-6 5.3z" fill="currentColor" />
          <path d="M10.5 3.6c.5-.6 1.5-.3 1.5.5v6.7H5.4c-1 0-1.5-1.1-.9-1.9l6-5.3z" fill="currentColor" opacity="0.65" />
        </svg>
      );
    case 'aws':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="12.5" textAnchor="middle" fill="#FFFFFF" fontSize="8.4" fontWeight="800" letterSpacing="-0.3" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            aws
          </text>
          <path d="M4.6 15.2c4.4 2.9 10.2 2.9 14.6.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M17.2 14.8l2.4.5-.6 2.3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'cloudflare':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M6.2 16.8h12.2a2.6 2.6 0 0 0 .4-5.2 4.6 4.6 0 0 0-8.6-1.7 3.2 3.2 0 0 0-4 6.9z" fill="currentColor" />
        </svg>
      );
    case 'linear':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M5.5 13.5l5 5M4.5 10.2l9.3 9.3M6.8 6.8l10.4 10.4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'slack':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="10.4" y="4" width="2.8" height="6.8" rx="1.4" fill="#36C5F0" />
          <rect x="13.8" y="8" width="2.8" height="2.8" rx="1.4" fill="#2EB67D" />
          <rect x="13.2" y="10.4" width="6.8" height="2.8" rx="1.4" fill="#2EB67D" />
          <rect x="10.8" y="13.2" width="2.8" height="6.8" rx="1.4" fill="#ECB22E" />
          <rect x="4" y="10.8" width="6.8" height="2.8" rx="1.4" fill="#E01E5A" />
        </svg>
      );
    case 'zoom':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="3.5" y="7.5" width="11.5" height="9" rx="2.4" fill="currentColor" />
          <path d="M16 10.3l4.5-2.6v8.6L16 13.7v-3.4z" fill="currentColor" />
        </svg>
      );
    case 'linkedin':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="7.2" cy="7.1" r="1.7" fill="currentColor" />
          <rect x="5.6" y="10.2" width="3.2" height="8.6" rx="0.5" fill="currentColor" />
          <path d="M11.2 10.2h3v1.2c.6-.9 1.6-1.5 2.9-1.5 2.2 0 3.3 1.5 3.3 4v4.9h-3.2v-4.2c0-1.1-.4-1.8-1.4-1.8-1.1 0-1.4.8-1.4 1.8v4.2h-3.2v-8.6z" fill="currentColor" />
        </svg>
      );
    case 'x':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M14.3 10.7L19.8 4h-1.4l-4.7 5.7L9.8 4H5l5.9 8.7L5 20h1.4l5.1-6.1 4.1 6.1H20l-5.7-9.3z" fill="currentColor" />
        </svg>
      );
    case 'duolingo':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5.5 7.5c0-1.5 1.8-2.4 3.2-1.5l3.3 2 3.3-2c1.4-.9 3.2 0 3.2 1.5v6.2a6.5 6.5 0 0 1-13 0V7.5z" fill="currentColor" opacity="0.24" />
          <circle cx="9.4" cy="11.4" r="2.2" fill="#FFFFFF" />
          <circle cx="14.6" cy="11.4" r="2.2" fill="#FFFFFF" />
          <circle cx="9.6" cy="11.6" r="1" fill="#18181B" />
          <circle cx="14.4" cy="11.6" r="1" fill="#18181B" />
          <polygon points="12,13 10.3,15.3 13.7,15.3" fill="#FFC800" />
        </svg>
      );

    /* ─────────────── Games & Social ─────────────── */
    case 'playstation':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M10.4 4.5v14.8l2.8.9V9.1c0-.9.4-1.3 1-1.1.7.2.9.9.9 1.8v4.5c2.2 1 3.7 0 3.7-2.7 0-2.5-1-3.8-3.6-4.7l-4.8-1.6v-.8z" fill="currentColor" />
          <path d="M4.2 16.9c1.2.9 3 .9 4.7.3v-2.1l-2.3.8c-.5.2-.9.1-.9-.2 0-.3.3-.6.9-.8l2.3-.8v-2.2l-3.9 1.4c-1.5.5-2 1.6-.8 2.6z" fill="currentColor" opacity="0.88" />
          <path d="M19.8 16.2l-3.8-1.3v2.1l1.5.5c.6.2.7.5.2.7-.5.2-1.2.2-1.7 0v1.9c1.6.3 3.2 0 4.3-.8 1.2-.9.9-2.5-.5-3.1z" fill="currentColor" opacity="0.88" />
        </svg>
      );
    case 'xbox':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="12" cy="12" r="8.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M6.8 6.5c2.2.8 4.4 2.7 5.2 5.4.8-2.7 3-4.6 5.2-5.4" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M6.2 17.5c1.1-2.5 3.1-4.8 5.8-6.4 2.7 1.6 4.7 3.9 5.8 6.4" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'nintendo':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M10.8 4.8H8.6a3.4 3.4 0 0 0-3.4 3.4v7.6a3.4 3.4 0 0 0 3.4 3.4h2.2V4.8zm-2.7 6.3a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8z" fill="currentColor" />
          <path d="M13.2 4.8v14.4h2.2a3.4 3.4 0 0 0 3.4-3.4V8.2a3.4 3.4 0 0 0-3.4-3.4h-2.2zm2.9 10.6a1.4 1.4 0 1 1 0-2.8 1.4 1.4 0 0 1 0 2.8z" fill="currentColor" opacity="0.88" />
        </svg>
      );
    case 'steam':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <circle cx="15.6" cy="8.8" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <circle cx="15.6" cy="8.8" r="1.4" fill="currentColor" />
          <circle cx="8.6" cy="15.6" r="2.7" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M10.4 13.7l3.2-2.7M3.8 13.2l4.4 2" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );
    case 'discord':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M18.6 6.8a13.7 13.7 0 0 0-3.5-1.1l-.4.9a12.5 12.5 0 0 0-5.4 0l-.4-.9a13.7 13.7 0 0 0-3.5 1.1C3.2 10.1 2.7 13.3 3 16.5a13.8 13.8 0 0 0 4.2 2.1l.9-1.4c-.5-.2-1-.4-1.4-.7l.3-.2c2.7 1.3 6.2 1.3 8.9 0l.3.2c-.4.3-.9.5-1.4.7l.9 1.4a13.8 13.8 0 0 0 4.2-2.1c.4-3.7-.7-6.9-1.3-9.7zM9.2 14.3c-.8 0-1.5-.8-1.5-1.7s.7-1.7 1.5-1.7 1.5.8 1.5 1.7-.6 1.7-1.5 1.7zm5.6 0c-.8 0-1.5-.8-1.5-1.7s.7-1.7 1.5-1.7 1.5.8 1.5 1.7-.7 1.7-1.5 1.7z" fill="currentColor" />
        </svg>
      );

    /* ─────────────── Delivery, Transporte & Compras ─────────────── */
    case 'ifood':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="13.2" textAnchor="middle" fill="currentColor" fontSize="8.8" fontWeight="800" fontStyle="italic" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            iFood
          </text>
          <path d="M6.8 15.8c3.2 2.8 7.6 2.8 10.4-.2" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
          <path d="M15.4 15.2l2.1-.1-.3 2.1" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'uber':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="15.2" textAnchor="middle" fill="currentColor" fontSize="8.6" fontWeight="600" letterSpacing="-0.3" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            Uber
          </text>
        </svg>
      );
    case 'rappi':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5.5 12c1.2-2.2 3.3-3.2 4.8-2.3.8.5 1.2 1.1 1.7 1.1s.9-.6 1.7-1.1c1.5-.9 3.6.1 4.8 2.3-2.1 1.6-4.1 1.9-6.5 1.9s-4.4-.3-6.5-1.9z" fill="currentColor" />
          <path d="M8.5 15.6c2.2 1.2 4.8 1.2 7 0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" opacity="0.82" />
        </svg>
      );
    case 'ninety9':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="16.4" textAnchor="middle" fill="currentColor" fontSize="12.2" fontWeight="900" letterSpacing="-0.6" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            99
          </text>
        </svg>
      );
    case 'mercadolivre':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <ellipse cx="12" cy="12" rx="8.6" ry="6.2" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M6.8 12.2l3.1-2.1 2.1 1.6 2.2-1.8 3 2.3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'amazon':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <text x="12" y="13.4" textAnchor="middle" fill="#FFFFFF" fontSize="12.8" fontWeight="800" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            a
          </text>
          <path d="M5.2 15.6c4.2 3.1 9.6 3.1 13.6.3" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <path d="M16.8 15l2.5.7-.7 2.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'shopee':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M8.8 8.5V7a3.2 3.2 0 0 1 6.4 0v1.5" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M5.4 8.6h13.2l-1 10.6a1.5 1.5 0 0 1-1.5 1.3H7.9a1.5 1.5 0 0 1-1.5-1.3l-1-10.6z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <text x="12" y="17.2" textAnchor="middle" fill="currentColor" fontSize="7.6" fontWeight="800" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            S
          </text>
        </svg>
      );
    case 'airbnb':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.8c-1.5 0-2.8 1.5-4.3 4.5-1.5 3-2.6 5.5-2.6 7a3.6 3.6 0 0 0 3.6 3.6c1.3 0 2.4-.7 3.3-1.8.9 1.1 2 1.8 3.3 1.8a3.6 3.6 0 0 0 3.6-3.6c0-1.5-1.1-4-2.6-7-1.5-3-2.8-4.5-4.3-4.5zm0 11.4c-1-1.1-1.7-2.4-1.7-3.4a1.7 1.7 0 0 1 3.4 0c0 1-.7 2.3-1.7 3.4z" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinejoin="round" />
        </svg>
      );
    case 'semparar':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.8l6.8 6.8a1.8 1.8 0 0 1 0 2.6l-4.6 4.6a1.8 1.8 0 0 1-2.6 0L4.8 12V4.8H12z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <path d="M9.5 11.2h5.2M12.6 8.8l2.5 2.4-2.5 2.4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'combustivel':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.2s5.8 6.2 5.8 10.2a5.8 5.8 0 0 1-11.6 0C6.2 10.4 12 4.2 12 4.2z" fill="currentColor" />
          <path d="M10 15.2a2.2 2.2 0 0 0 2.5 2" fill="none" stroke="#9A3412" strokeWidth="1.5" strokeLinecap="round" opacity="0.6" />
        </svg>
      );

    /* ─────────────── Bancos & Cartões ─────────────── */
    case 'nubank':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="16.2" textAnchor="middle" fill="currentColor" fontSize="11.2" fontWeight="800" letterSpacing="-0.7" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            Nu
          </text>
        </svg>
      );
    case 'inter':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="15.3" textAnchor="middle" fill="currentColor" fontSize="8.8" fontWeight="800" letterSpacing="-0.3" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            inter
          </text>
        </svg>
      );
    case 'itau':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="3.4" fill="#003087" opacity="0.14" />
          <text x="12" y="15.4" textAnchor="middle" fill="currentColor" fontSize="8.2" fontWeight="900" letterSpacing="-0.3" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            Itaú
          </text>
        </svg>
      );
    case 'bradesco':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5.5 14.5a6.5 6.5 0 0 1 13 0" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" />
          <path d="M8.5 17.5V12.5a3.5 3.5 0 0 1 7 0v5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <rect x="11" y="15" width="2" height="4.2" rx="1" fill="currentColor" />
        </svg>
      );
    case 'santander':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12.2 4.8c1.1 2-1.2 3.4-.3 5.2.9 1.7 4 2.4 4 5.2 0 2.3-1.8 4-3.9 4s-3.9-1.7-3.9-4c0-1.6.9-2.8 1.9-3.9-.3 1.4.4 2.4 1.3 2.8-.6-1.9.8-3.6.3-5.3-.3-1.1-.1-2.6.6-4z" fill="currentColor" />
        </svg>
      );
    case 'bb':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.4l6.2 4.4-2.8 2L12 8.4l-3.4 2.4-2.8-2L12 4.4zM12 19.6l-6.2-4.4 2.8-2 3.4 2.4 3.4-2.4 2.8 2-6.2 4.4z" fill="currentColor" />
          <path d="M5.8 12l2.8-2 2.4 1.7-2.8 2L5.8 12zm12.4 0l-2.4 1.7-2.8-2 2.4-1.7 2.8 2z" fill="currentColor" />
        </svg>
      );
    case 'caixa':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5.2 6.8h4.5l4.2 5.2-4.2 5.2H5.2l4.2-5.2-4.2-5.2z" fill="#F97316" />
          <path d="M18.8 6.8h-4.5l-4.2 5.2 4.2 5.2h4.5L14.6 12l4.2-5.2z" fill="#FFFFFF" />
        </svg>
      );
    case 'btg':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="15.2" textAnchor="middle" fill="currentColor" fontSize="8.8" fontWeight="800" letterSpacing="0.4" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            btg
          </text>
        </svg>
      );
    case 'c6':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="16" textAnchor="middle" fill="currentColor" fontSize="11.2" fontWeight="800" letterSpacing="-0.5" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            C6
          </text>
        </svg>
      );
    case 'picpay':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="5" y="7" width="10.2" height="10.2" rx="2.8" fill="none" stroke="currentColor" strokeWidth="2.2" />
          <rect x="13.4" y="5.6" width="5.6" height="5.6" rx="1.6" fill="currentColor" />
        </svg>
      );
    case 'mercadopago':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <ellipse cx="12" cy="12" rx="8.4" ry="5.8" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M7 12.2l2.8-1.9 2.2 1.5 2.2-1.5 2.8 1.9" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'xp':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="16" textAnchor="middle" fill="currentColor" fontSize="11.4" fontWeight="900" letterSpacing="-0.6" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            XP
          </text>
        </svg>
      );
    case 'wise':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M6.4 6.5h12.2l-3.6 11.4h-2.5l2.8-8.8h-4.6l1.7 2.8L9.6 14 5.8 7.5l.6-1z" fill="currentColor" />
        </svg>
      );
    case 'nomad':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M6.8 17.6V6.4l10.4 11.2V6.4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'sicredi':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.5l2.1 5.1 5.5.4-4.2 3.5 1.3 5.4-4.7-2.9-4.7 2.9 1.3-5.4-4.2-3.5 5.5-.4L12 4.5z" fill="currentColor" />
        </svg>
      );

    /* ─────────────── Telecom, Saúde & Contas Fixas ─────────────── */
    case 'vivo':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <text x="12" y="15.4" textAnchor="middle" fill="currentColor" fontSize="8.8" fontWeight="800" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            vivo
          </text>
        </svg>
      );
    case 'claro':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.8v4M16.8 7.2l-2.8 2.8M19.2 12h-4" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
          <circle cx="9.2" cy="14.8" r="3.4" fill="currentColor" />
        </svg>
      );
    case 'tim':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <path d="M4.5 9.2h15M4.5 12h10.5M4.5 14.8h15" stroke="#EF4444" strokeWidth="1.9" strokeLinecap="round" />
          <text x="12" y="14.6" textAnchor="middle" fill="currentColor" fontSize="7.4" fontWeight="900" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            TIM
          </text>
        </svg>
      );
    case 'smartfit':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg fin-brand-svg--wide" aria-hidden="true">
          <path d="M5 14.8h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          <text x="12" y="12.2" textAnchor="middle" fill="currentColor" fontSize="6.6" fontWeight="900" letterSpacing="-0.2" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            smart
          </text>
          <text x="12" y="19.6" textAnchor="middle" fill="#FFFFFF" fontSize="4.8" fontWeight="700" fontFamily="system-ui, -apple-system, 'Inter', sans-serif">
            fit
          </text>
        </svg>
      );
    case 'wellhub':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.8 8.2l3 8.2L12 10.6l4.2 5.8 3-8.2" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'strava':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="10.4,4.2 15.6,14.2 12.6,14.2 10.4,9.8 8.2,14.2 5.2,14.2" fill="currentColor" />
          <polygon points="15.2,19.8 18.8,12.8 16.4,12.8 15.2,15.3 14,12.8 11.6,12.8" fill="currentColor" opacity="0.6" />
        </svg>
      );
    case 'academia':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M6.5 8.5v7M17.5 8.5v7M4.2 10v4M19.8 10v4M6.5 12h11" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'internet':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 9.8a10.6 10.6 0 0 1 15 0M7.8 13.2a6.2 6.2 0 0 1 8.4 0" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
          <circle cx="12" cy="17.1" r="1.7" fill="currentColor" />
        </svg>
      );
    case 'energia':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="13.2,3.5 6.5,13 11.6,13 10.8,20.5 17.5,11 12.4,11" fill="currentColor" />
        </svg>
      );
    case 'agua':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.2s6 6.4 6 10.4a6 6 0 0 1-12 0c0-4 6-10.4 6-10.4z" fill="currentColor" />
        </svg>
      );
    case 'condominio':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="6" y="4.5" width="12" height="15" rx="1.6" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M9.5 8.5h1.6M12.9 8.5h1.6M9.5 12h1.6M12.9 12h1.6M10.5 19.5v-3.8h3v3.8" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
        </svg>
      );
    case 'aluguel':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 11.5L12 5l7.5 6.5V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19v-7.5z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d="M9.8 20.5v-5.5h4.4v5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'cartao':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="3.5" y="6" width="17" height="12" rx="2.3" fill="none" stroke="currentColor" strokeWidth="2" />
          <line x1="3.5" y1="10.2" x2="20.5" y2="10.2" stroke="currentColor" strokeWidth="2" />
          <line x1="7.2" y1="14.6" x2="11" y2="14.6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      );
    case 'mercado':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M3.8 6h2.2l1.6 8.2a1.4 1.4 0 0 0 1.4 1.1h7.8a1.4 1.4 0 0 0 1.3-1l1.4-5.5H6.6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="9.6" cy="18.6" r="1.4" fill="currentColor" />
          <circle cx="16.4" cy="18.6" r="1.4" fill="currentColor" />
        </svg>
      );
    case 'farmacia':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M10 4.8h4v5.2h5.2v4H14v5.2h-4V14H4.8v-4H10V4.8z" fill="currentColor" />
        </svg>
      );

    /* ─────────────── Receitas ─────────────── */
    case 'salario':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.5v15M16 8.2c0-1.5-1.8-2.6-4-2.6s-4 1-4 2.6c0 1.7 1.7 2.4 4 2.9 2.3.5 4 1.2 4 3 0 1.6-1.8 2.8-4 2.8s-4-1.1-4-2.7" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'freelance':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M7 17L17 7M9.5 7H17v7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'dividendos':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 16.5l5-5 3.5 3.5 6.5-7M15 8h4.5v4.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    default:
      return null;
  }
}

export function renderFinanceCategorySvg(category: FinanceCategory): ReactNode {
  switch (category) {
    case 'streaming':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <polygon points="9.2,7.2 17.4,12 9.2,16.8" fill="currentColor" />
        </svg>
      );
    case 'software':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="4.5" y="4.5" width="6.2" height="6.2" rx="1.5" fill="currentColor" />
          <rect x="13.3" y="4.5" width="6.2" height="6.2" rx="1.5" fill="currentColor" opacity="0.72" />
          <rect x="4.5" y="13.3" width="6.2" height="6.2" rx="1.5" fill="currentColor" opacity="0.72" />
          <rect x="13.3" y="13.3" width="6.2" height="6.2" rx="1.5" fill="currentColor" />
        </svg>
      );
    case 'moradia':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 11.4L12 5l7.5 6.4V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19v-7.6z" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
          <path d="M9.8 20.5v-5.3h4.4v5.3" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
      );
    case 'alimentacao':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M7 4.8v6.4a2.2 2.2 0 0 0 4.4 0V4.8M9.2 4.8v14.4M16.5 4.8c-1.8 1.5-2.2 3.8-2.2 6.4h2.2v8" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'transporte':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5 13.5l1.6-5.2a1.8 1.8 0 0 1 1.7-1.3h7.4a1.8 1.8 0 0 1 1.7 1.3L19 13.5v4.3a1 1 0 0 1-1 1h-1.2a1 1 0 0 1-1-1v-1H8.2v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-4.3z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="8.2" cy="14" r="1" fill="currentColor" />
          <circle cx="15.8" cy="14" r="1" fill="currentColor" />
        </svg>
      );
    case 'saude':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 19s-6.8-4.2-6.8-9.1a3.9 3.9 0 0 1 6.8-2.4 3.9 3.9 0 0 1 6.8 2.4C18.8 14.8 12 19 12 19z" fill="currentColor" />
        </svg>
      );
    case 'educacao':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M3.5 9.8L12 5.5l8.5 4.3L12 14.1 3.5 9.8z" fill="currentColor" />
          <path d="M6.8 12v4.1c1.8 1.5 8.6 1.5 10.4 0V12" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'lazer':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.8 9.2h14.4a1.2 1.2 0 0 1 1.2 1.2v1.2a1.8 1.8 0 0 0 0 3.6v1.2a1.2 1.2 0 0 1-1.2 1.2H4.8a1.2 1.2 0 0 1-1.2-1.2v-1.2a1.8 1.8 0 0 0 0-3.6v-1.2a1.2 1.2 0 0 1 1.2-1.2z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <line x1="12" y1="9.2" x2="12" y2="17.6" stroke="currentColor" strokeWidth="1.5" strokeDasharray="2 2" />
        </svg>
      );
    case 'salario':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.5v15M16 8.2c0-1.5-1.8-2.6-4-2.6s-4 1-4 2.6c0 1.7 1.7 2.4 4 2.9 2.3.5 4 1.2 4 3 0 1.6-1.8 2.8-4 2.8s-4-1.1-4-2.7" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'freelance':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M7 17L17 7M9.5 7H17v7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'investimentos':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 16.5l5-5 3.5 3.5 6.5-7M15 8h4.5v4.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'reembolso':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M7.5 9.5l-3.5 3.5 3.5 3.5M4.5 13h10a4.5 4.5 0 0 0 0-9H13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'transferencia':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M5.5 9h13l-3-3M18.5 15h-13l3 3" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'outros':
    default:
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12.2 4.8l6.8 6.8a1.6 1.6 0 0 1 0 2.3l-5.1 5.1a1.6 1.6 0 0 1-2.3 0L4.8 12.2V4.8h7.4z" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
          <circle cx="8.8" cy="8.8" r="1.4" fill="currentColor" />
        </svg>
      );
  }
}

export function renderFinanceAccountTypeSvg(type: AccountType): ReactNode {
  switch (type) {
    case 'credit':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="3.5" y="6" width="17" height="12" rx="2.3" fill="none" stroke="currentColor" strokeWidth="2" />
          <line x1="3.5" y1="10.2" x2="20.5" y2="10.2" stroke="currentColor" strokeWidth="2" />
        </svg>
      );
    case 'savings':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M12 4.2a7.8 7.8 0 0 1 7.8 7.8v2.2a3.8 3.8 0 0 1-3.8 3.8h-8a3.8 3.8 0 0 1-3.8-3.8V12A7.8 7.8 0 0 1 12 4.2z" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <path d="M9.5 12h5M12 9.5v5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
    case 'investment':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.5 16.5l5-5 3.5 3.5 6.5-7M15 8h4.5v4.5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
    case 'cash':
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <rect x="3.5" y="6.8" width="17" height="10.4" rx="2" fill="none" stroke="currentColor" strokeWidth="1.9" />
          <circle cx="12" cy="12" r="2.4" fill="currentColor" />
        </svg>
      );
    case 'checking':
    default:
      return (
        <svg viewBox="0 0 24 24" className="fin-brand-svg" aria-hidden="true">
          <path d="M4.2 9.4L12 4.8l7.8 4.6H4.2zM6.5 11.4v5.8M12 11.4v5.8M17.5 11.4v5.8M4.2 19h15.6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      );
  }
}
