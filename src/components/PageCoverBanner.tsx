import { useEffect, useId, useRef, useState } from 'react';
import { PAGE_COVER_OPTIONS, type PageCoverOption } from '../data/appearanceCatalog';
import { useBackLayer } from '../hooks/useBackLayer';
import type { PageCoverId } from '../types/note';
import { CheckIcon, CloseIcon, CoverBannerIcon, SparklesIcon } from './Icons';

interface PageCoverBannerProps {
  coverId?: PageCoverId;
  compact?: boolean;
  pickerOpenSignal?: number;
  onChangeCover?: (next: PageCoverId | undefined) => void;
}

/**
 * Renders crisp minimalist rounded duotone vector artwork reactive to `--icon-accent` & `--ink-primary`
 * for proprietary `pore-*` covers.
 */
export function PoreCoverArtwork({ coverId }: { coverId: PageCoverId }) {
  const uid = useId().replace(/:/g, '');
  if (!coverId.startsWith('pore-')) return null;

  const gradId = `pcov-grad-${uid}`;
  const softGradId = `pcov-soft-${uid}`;

  return (
    <svg
      className="pore-cover-svg"
      viewBox="0 0 960 180"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      shapeRendering="geometricPrecision"
    >
      <defs>
        <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="var(--icon-accent)" stopOpacity="0.28" />
          <stop offset="100%" stopColor="var(--icon-accent)" stopOpacity="0.05" />
        </linearGradient>
        <linearGradient id={softGradId} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--icon-accent)" stopOpacity="0.18" />
          <stop offset="100%" stopColor="var(--ink-primary)" stopOpacity="0.04" />
        </linearGradient>
      </defs>

      {coverId === 'pore-topography' && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M-40 148 C 110 88, 250 176, 410 118 C 565 62, 710 144, 1000 72 L 1000 200 L -40 200 Z"
            fill={`url(#${gradId})`}
          />
          <path
            d="M-30 42 C 130 98, 280 8, 460 66 C 640 124, 790 26, 990 78"
            stroke="var(--ink-primary)"
            strokeOpacity="0.11"
            strokeWidth="1.6"
          />
          <path
            d="M-30 78 C 145 128, 290 42, 470 96 C 645 148, 800 58, 995 106"
            stroke="var(--icon-accent)"
            strokeOpacity="0.48"
            strokeWidth="2.1"
          />
          <path
            d="M-30 116 C 150 162, 305 78, 485 128 C 660 176, 815 92, 995 138"
            stroke="var(--ink-primary)"
            strokeOpacity="0.14"
            strokeWidth="1.5"
          />
          <rect
            x="690"
            y="28"
            width="138"
            height="68"
            rx="34"
            fill={`url(#${softGradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.34"
            strokeWidth="1.8"
          />
          <circle cx="212" cy="68" r="22" fill={`url(#${gradId})`} stroke="var(--icon-accent)" strokeOpacity="0.45" strokeWidth="1.8" />
          <circle cx="212" cy="68" r="5" fill="var(--icon-accent)" fillOpacity="0.7" />
        </g>
      )}

      {coverId === 'pore-bauhaus' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <rect
            x="72"
            y="24"
            width="132"
            height="132"
            rx="38"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.42"
            strokeWidth="2"
          />
          <circle
            cx="268"
            cy="90"
            r="52"
            fill="none"
            stroke="var(--ink-primary)"
            strokeOpacity="0.14"
            strokeWidth="2"
          />
          <path
            d="M268 38 A 52 52 0 0 1 320 90 L 268 90 Z"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.52"
            strokeWidth="2"
          />
          <rect
            x="372"
            y="50"
            width="216"
            height="80"
            rx="40"
            fill={`url(#${softGradId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.13"
            strokeWidth="1.8"
          />
          <circle cx="414" cy="90" r="22" fill="var(--icon-accent)" fillOpacity="0.22" stroke="var(--icon-accent)" strokeOpacity="0.55" strokeWidth="2" />
          <line x1="454" y1="78" x2="548" y2="78" stroke="var(--ink-primary)" strokeOpacity="0.2" strokeWidth="2.2" />
          <line x1="454" y1="102" x2="520" y2="102" stroke="var(--icon-accent)" strokeOpacity="0.45" strokeWidth="2.2" />
          <rect
            x="648"
            y="26"
            width="230"
            height="128"
            rx="36"
            fill="none"
            stroke="var(--ink-primary)"
            strokeOpacity="0.11"
            strokeWidth="1.8"
          />
          <circle cx="814" cy="90" r="38" fill={`url(#${gradId})`} stroke="var(--icon-accent)" strokeOpacity="0.44" strokeWidth="2" />
        </g>
      )}

      {coverId === 'pore-waves' && (
        <g fill="none" strokeLinecap="round">
          <path
            d="M-20 124 C 160 54, 320 168, 500 96 C 680 24, 810 140, 980 78 L 980 195 L -20 195 Z"
            fill={`url(#${gradId})`}
          />
          <path
            d="M-20 144 C 180 92, 350 184, 540 122 C 720 64, 835 156, 980 112 L 980 195 L -20 195 Z"
            fill={`url(#${softGradId})`}
          />
          <path
            d="M-20 96 C 150 32, 320 146, 500 76 C 680 6, 815 118, 980 58"
            stroke="var(--icon-accent)"
            strokeOpacity="0.52"
            strokeWidth="2.2"
          />
          <path
            d="M-20 124 C 160 54, 320 168, 500 96 C 680 24, 810 140, 980 78"
            stroke="var(--ink-primary)"
            strokeOpacity="0.16"
            strokeWidth="1.6"
          />
          <circle cx="500" cy="76" r="7" fill="var(--icon-accent)" fillOpacity="0.65" />
          <circle cx="176" cy="68" r="5" fill="var(--icon-accent)" fillOpacity="0.4" />
          <circle cx="776" cy="58" r="10" fill={`url(#${gradId})`} stroke="var(--icon-accent)" strokeOpacity="0.5" strokeWidth="1.8" />
        </g>
      )}

      {coverId === 'pore-constellation' && (
        <g strokeLinecap="round" strokeLinejoin="round">
          <circle cx="290" cy="92" r="118" fill="none" stroke="var(--ink-primary)" strokeOpacity="0.09" strokeWidth="1.4" strokeDasharray="5 7" />
          <circle cx="690" cy="86" r="96" fill="none" stroke="var(--icon-accent)" strokeOpacity="0.22" strokeWidth="1.5" strokeDasharray="4 6" />
          <path
            d="M118 122 L 226 62 L 348 108 L 486 48 L 618 114 L 744 58 L 862 104"
            fill="none"
            stroke="var(--icon-accent)"
            strokeOpacity="0.42"
            strokeWidth="1.9"
          />
          <path
            d="M226 62 L 312 34 L 486 48 L 574 142 L 744 58"
            fill="none"
            stroke="var(--ink-primary)"
            strokeOpacity="0.13"
            strokeWidth="1.4"
          />
          {[
            [118, 122, 6],
            [226, 62, 11],
            [312, 34, 5],
            [348, 108, 9],
            [486, 48, 13],
            [574, 142, 6],
            [618, 114, 8],
            [744, 58, 12],
            [862, 104, 7],
          ].map(([cx, cy, r], i) => (
            <g key={i}>
              <circle
                cx={cx}
                cy={cy}
                r={r * 1.9}
                fill="var(--icon-accent)"
                fillOpacity={i % 2 === 0 ? 0.14 : 0.08}
              />
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill="var(--bg-canvas)"
                stroke="var(--icon-accent)"
                strokeOpacity="0.68"
                strokeWidth="2"
              />
            </g>
          ))}
        </g>
      )}

      {coverId === 'pore-grid-perspective' && (
        <g fill="none" strokeLinecap="round">
          {[120, 240, 360, 480, 600, 720, 840].map((x) => (
            <line
              key={x}
              x1={480 + (x - 480) * 0.42}
              y1="0"
              x2={x}
              y2="180"
              stroke="var(--ink-primary)"
              strokeOpacity="0.09"
              strokeWidth="1.3"
            />
          ))}
          {[32, 68, 108, 152].map((y) => (
            <line
              key={y}
              x1="0"
              y1={y}
              x2="960"
              y2={y}
              stroke="var(--ink-primary)"
              strokeOpacity="0.08"
              strokeWidth="1.2"
            />
          ))}
          <rect
            x="356"
            y="34"
            width="248"
            height="112"
            rx="28"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.5"
            strokeWidth="2"
          />
          <rect
            x="384"
            y="56"
            width="192"
            height="68"
            rx="18"
            stroke="var(--icon-accent)"
            strokeOpacity="0.32"
            strokeWidth="1.6"
          />
          <circle cx="480" cy="90" r="14" fill="var(--icon-accent)" fillOpacity="0.28" stroke="var(--icon-accent)" strokeOpacity="0.7" strokeWidth="2" />
        </g>
      )}

      {coverId === 'pore-botanical-line' && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M90 176 C 180 108, 310 68, 490 82 C 660 95, 775 56, 890 18"
            stroke="var(--icon-accent)"
            strokeOpacity="0.48"
            strokeWidth="2.2"
          />
          {[
            'M220 102 C 206 58, 252 34, 286 64 C 272 96, 242 108, 220 102 Z',
            'M356 80 C 362 34, 416 24, 434 60 C 408 86, 376 90, 356 80 Z',
            'M518 84 C 542 126, 598 132, 612 92 C 584 68, 544 72, 518 84 Z',
            'M686 68 C 684 24, 738 12, 762 46 C 740 74, 708 78, 686 68 Z',
          ].map((d, idx) => (
            <path
              key={idx}
              d={d}
              fill={`url(#${gradId})`}
              stroke="var(--icon-accent)"
              strokeOpacity="0.46"
              strokeWidth="1.9"
            />
          ))}
          <path
            d="M286 112 C 308 148, 360 156, 382 122 C 354 98, 314 100, 286 112 Z"
            fill={`url(#${softGradId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.16"
            strokeWidth="1.6"
          />
        </g>
      )}

      {coverId === 'pore-zen-rings' && (
        <g fill="none" strokeLinecap="round">
          {[36, 68, 104, 144, 190].map((r, i) => (
            <circle
              key={r}
              cx="612"
              cy="92"
              r={r}
              stroke={i % 2 === 0 ? 'var(--icon-accent)' : 'var(--ink-primary)'}
              strokeOpacity={i % 2 === 0 ? 0.38 - i * 0.05 : 0.12}
              strokeWidth={i === 0 ? 2.2 : 1.6}
              fill={i === 0 ? `url(#${gradId})` : 'none'}
            />
          ))}
          <rect
            x="96"
            y="48"
            width="240"
            height="84"
            rx="42"
            fill={`url(#${softGradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.32"
            strokeWidth="1.8"
          />
          <circle cx="142" cy="90" r="18" fill="var(--icon-accent)" fillOpacity="0.24" stroke="var(--icon-accent)" strokeOpacity="0.6" strokeWidth="1.9" />
          <line x1="178" y1="90" x2="298" y2="90" stroke="var(--ink-primary)" strokeOpacity="0.16" strokeWidth="2" />
        </g>
      )}

      {coverId === 'pore-editorial-arch' && (
        <g fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path
            d="M128 180 L 128 92 A 74 74 0 0 1 276 92 L 276 180"
            fill={`url(#${gradId})`}
            stroke="var(--icon-accent)"
            strokeOpacity="0.46"
            strokeWidth="2"
          />
          <path
            d="M324 180 L 324 76 A 92 92 0 0 1 508 76 L 508 180"
            fill={`url(#${softGradId})`}
            stroke="var(--ink-primary)"
            strokeOpacity="0.15"
            strokeWidth="1.8"
          />
          <path
            d="M556 180 L 556 104 A 62 62 0 0 1 680 104 L 680 180"
            stroke="var(--icon-accent)"
            strokeOpacity="0.34"
            strokeWidth="1.8"
          />
          <circle cx="792" cy="64" r="32" fill={`url(#${gradId})`} stroke="var(--icon-accent)" strokeOpacity="0.5" strokeWidth="2" />
          <line x1="64" y1="158" x2="896" y2="158" stroke="var(--ink-primary)" strokeOpacity="0.1" strokeWidth="1.4" />
        </g>
      )}
    </svg>
  );
}

export function PoreCoverSwatch({
  cover,
  active,
  onSelect,
  disabled,
}: {
  cover: PageCoverOption;
  active: boolean;
  onSelect: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={`page-cover-gallery-card${active ? ' is-active' : ''}`}
      onClick={onSelect}
      title={cover.label}
      aria-label={`Capa ${cover.label}`}
      aria-pressed={active}
    >
      <span
        className="page-cover-gallery-thumb"
        data-cover={cover.id}
        style={{ backgroundImage: cover.cssBackground }}
      >
        <PoreCoverArtwork coverId={cover.id} />
        {active && (
          <span className="page-cover-gallery-check" aria-hidden="true">
            <CheckIcon size={10} />
          </span>
        )}
      </span>
      <span className="page-cover-gallery-label">{cover.label}</span>
    </button>
  );
}

/**
 * Editorial & proprietary theme-reactive cover header rendered at the top of a note.
 */
export function PageCoverBanner({
  coverId,
  compact = false,
  pickerOpenSignal = 0,
  onChangeCover,
}: PageCoverBannerProps) {
  const [galleryOpen, setGalleryOpen] = useState(false);
  // Android's back closes the cover gallery, like Escape.
  useBackLayer(galleryOpen, () => setGalleryOpen(false));
  const wrapRef = useRef<HTMLDivElement>(null);
  const lastSignalRef = useRef(pickerOpenSignal);

  useEffect(() => {
    if (pickerOpenSignal !== lastSignalRef.current) {
      lastSignalRef.current = pickerOpenSignal;
      if (pickerOpenSignal > 0 && coverId) {
        setGalleryOpen(true);
      }
    }
  }, [pickerOpenSignal, coverId]);

  useEffect(() => {
    if (!galleryOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setGalleryOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setGalleryOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [galleryOpen]);

  if (!coverId) return null;
  const cover = PAGE_COVER_OPTIONS.find((item) => item.id === coverId);
  if (!cover) return null;

  const themeCovers = PAGE_COVER_OPTIONS.filter((c) => c.category === 'theme');
  const classicCovers = PAGE_COVER_OPTIONS.filter((c) => c.category === 'classic');

  return (
    <div
      ref={wrapRef}
      className={`page-cover-banner-wrap${compact ? ' page-cover-banner-wrap--compact' : ''}${
        galleryOpen ? ' is-gallery-open' : ''
      }`}
    >
      <div
        className={`page-cover-banner${compact ? ' page-cover-banner--compact' : ''}`}
        data-cover={cover.id}
        style={{ backgroundImage: cover.cssBackground }}
        aria-label={`Capa ${cover.label}`}
      >
        <PoreCoverArtwork coverId={cover.id} />

        {onChangeCover && (
          <div className="page-cover-actions">
            <button
              type="button"
              className="page-cover-btn"
              aria-expanded={galleryOpen}
              onClick={() => setGalleryOpen((prev) => !prev)}
              title="Escolher estilo de capa"
            >
              <CoverBannerIcon size={11} />
              <span>Galeria de capas</span>
            </button>
            <button
              type="button"
              className="page-cover-btn"
              onClick={() => {
                setGalleryOpen(false);
                onChangeCover(undefined);
              }}
              title="Remover capa"
            >
              Remover
            </button>
          </div>
        )}
      </div>

      {onChangeCover && galleryOpen && (
        <div className="page-cover-gallery-popover" role="dialog" aria-label="Galeria de capas">
          <div className="page-cover-gallery-head">
            <span className="page-cover-gallery-title">
              <SparklesIcon size={12} />
              <span>Capas da Página</span>
            </span>
            <div className="page-cover-gallery-head-actions">
              <button
                type="button"
                className="page-cover-gallery-remove"
                onClick={() => {
                  setGalleryOpen(false);
                  onChangeCover(undefined);
                }}
              >
                Sem capa
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setGalleryOpen(false)}
                aria-label="Fechar galeria de capas"
              >
                <CloseIcon size={12} />
              </button>
            </div>
          </div>

          <div className="page-cover-gallery-section">
            <div className="page-cover-gallery-subtitle">
              Autorais pore. · Reagem à cor de destaque do tema
            </div>
            <div className="page-cover-gallery-grid">
              {themeCovers.map((item) => (
                <PoreCoverSwatch
                  key={item.id}
                  cover={item}
                  active={item.id === cover.id}
                  onSelect={() => onChangeCover(item.id)}
                />
              ))}
            </div>
          </div>

          <div className="page-cover-gallery-section">
            <div className="page-cover-gallery-subtitle">Clássicas &amp; Atmosféricas</div>
            <div className="page-cover-gallery-grid">
              {classicCovers.map((item) => (
                <PoreCoverSwatch
                  key={item.id}
                  cover={item}
                  active={item.id === cover.id}
                  onSelect={() => onChangeCover(item.id)}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
