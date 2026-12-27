import { useEffect, useId, useState, type CSSProperties } from 'react';
import {
  getCategoryMeta,
  getFinanceBrand,
  matchFinanceBankBrand,
  resolveFinanceBrand,
  type FinanceAccount,
  type FinanceItem,
} from '../lib/finances';
import { onMediaUpdated } from '../lib/mediaArrival';
import { getMediaBlobUrl } from '../lib/mediaStore';
import {
  renderFinanceAccountTypeSvg,
  renderFinanceBrandSvg,
  renderFinanceCategorySvg,
} from './FinanceBrandIcons';

export type FinanceBadgeSize = 'xs' | 'sm' | 'md' | 'cal' | 'lg';

interface FinanceBadgeProps {
  item: Pick<FinanceItem, 'name' | 'icon' | 'color' | 'category'>;
  size?: FinanceBadgeSize;
  className?: string;
  tiltDeg?: number;
}

const CUSTOM_MEDIA_ICON_RE = /^media:([a-zA-Z0-9_-]+)$/;

function useLocalMediaBlobUrl(rawIcon: string): string | null {
  const match = CUSTOM_MEDIA_ICON_RE.exec(rawIcon);
  const mediaId = match ? match[1] : null;
  const [state, setState] = useState<{ mediaId: string | null; url: string | null }>({
    mediaId: null,
    url: null,
  });

  useEffect(() => {
    if (!mediaId) return;
    let cancelled = false;
    const load = () => {
      getMediaBlobUrl(mediaId).then((resolved) => {
        if (cancelled) return;
        const blobUrl = resolved && resolved.startsWith('blob:') ? resolved : null;
        setState({ mediaId, url: blobUrl });
      });
    };
    const off = onMediaUpdated(`media:${mediaId}`, load);
    load();
    return () => {
      cancelled = true;
      off();
    };
  }, [mediaId]);

  return mediaId && state.mediaId === mediaId ? state.url : null;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return false;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.72;
}

export function FinanceBadge({
  item,
  size = 'md',
  className,
  tiltDeg,
}: FinanceBadgeProps) {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  const rawIcon = item.icon?.trim() ?? '';
  const isCustomMedia = CUSTOM_MEDIA_ICON_RE.test(rawIcon);
  const customImgUrl = useLocalMediaBlobUrl(rawIcon);

  const brand = !isCustomMedia ? resolveFinanceBrand(rawIcon || undefined, item.name) : undefined;
  const brandSvg = brand ? renderFinanceBrandSvg(brand.id, uid) : null;

  const fallbackColor = item.color || getCategoryMeta(item.category).color;
  const tileBg = brand ? brand.tileBg : isCustomMedia ? '#18181B' : fallbackColor;
  const tileBg2 = brand ? brand.tileBg2 ?? brand.tileBg : isCustomMedia ? '#27272A' : fallbackColor;
  const tileInk = brand ? brand.tileInk : isLightHex(fallbackColor) ? '#18181B' : '#FFFFFF';
  const isLightTile = Boolean(brand?.isLightTile) || (!brand && !isCustomMedia && isLightHex(tileBg));

  const customGlyph = !isCustomMedia && !brand && rawIcon ? rawIcon : null;
  const showCustomImg = isCustomMedia && Boolean(customImgUrl);

  const style: CSSProperties = {
    '--fin-tile-bg': tileBg,
    '--fin-tile-bg2': tileBg2,
    '--fin-tile-ink': tileInk,
    ...(tiltDeg !== undefined ? { '--fin-tilt': `${tiltDeg}deg` } : {}),
  } as CSSProperties;

  return (
    <span
      className={`fin-badge fin-badge--${size}${isLightTile ? ' is-light-tile' : ''}${
        showCustomImg ? ' has-custom-img' : ''
      }${className ? ` ${className}` : ''}`}
      style={style}
      aria-hidden="true"
    >
      {showCustomImg && customImgUrl ? (
        <img src={customImgUrl} alt="" className="fin-badge-img" loading="lazy" decoding="async" />
      ) : brandSvg ? (
        brandSvg
      ) : customGlyph ? (
        <span className="fin-badge-emoji">{customGlyph}</span>
      ) : (
        renderFinanceCategorySvg(item.category)
      )}
    </span>
  );
}

interface FinanceBankBadgeProps {
  account: Pick<FinanceAccount, 'name' | 'type' | 'institution' | 'color' | 'icon'>;
  size?: FinanceBadgeSize;
  className?: string;
}

export function FinanceBankBadge({
  account,
  size = 'sm',
  className,
}: FinanceBankBadgeProps) {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  const rawIcon = account.icon?.trim() ?? '';
  const isCustomMedia = CUSTOM_MEDIA_ICON_RE.test(rawIcon);
  const customImgUrl = useLocalMediaBlobUrl(rawIcon);

  const explicitBrand = !isCustomMedia && rawIcon ? getFinanceBrand(rawIcon) : undefined;
  const brand =
    explicitBrand ??
    (!isCustomMedia ? matchFinanceBankBrand(account.institution, account.name) : undefined);
  const brandSvg = brand ? renderFinanceBrandSvg(brand.id, uid) : null;

  const fallbackColor = account.color || '#2563EB';
  const tileBg = brand ? brand.tileBg : isCustomMedia ? '#18181B' : fallbackColor;
  const tileBg2 = brand ? brand.tileBg2 ?? brand.tileBg : isCustomMedia ? '#27272A' : fallbackColor;
  const tileInk = brand ? brand.tileInk : isLightHex(fallbackColor) ? '#18181B' : '#FFFFFF';
  const isLightTile = Boolean(brand?.isLightTile) || (!brand && !isCustomMedia && isLightHex(tileBg));
  const showCustomImg = isCustomMedia && Boolean(customImgUrl);

  const style: CSSProperties = {
    '--fin-tile-bg': tileBg,
    '--fin-tile-bg2': tileBg2,
    '--fin-tile-ink': tileInk,
  } as CSSProperties;

  return (
    <span
      className={`fin-badge fin-badge--${size}${isLightTile ? ' is-light-tile' : ''}${
        showCustomImg ? ' has-custom-img' : ''
      }${className ? ` ${className}` : ''}`}
      style={style}
      aria-hidden="true"
    >
      {showCustomImg && customImgUrl ? (
        <img src={customImgUrl} alt="" className="fin-badge-img" loading="lazy" decoding="async" />
      ) : brandSvg ? (
        brandSvg
      ) : (
        renderFinanceAccountTypeSvg(account.type)
      )}
    </span>
  );
}
