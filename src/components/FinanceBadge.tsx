import { useEffect, useId, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { Capacitor } from '@capacitor/core';
import { isManagedDesktopServerSession } from '../lib/desktopSync';
import {
  getFinanceBrand,
  getFinanceBrandImagePath,
  matchFinanceBankBrand,
  resolveFinanceCardArt,
  type FinanceAccount,
} from '../lib/finances';
import { financeBadgeFace, financeIconMediaId, isLightHex, type FinanceBadgeItem } from '../lib/financeBadge';
import { onMediaUpdated } from '../lib/mediaArrival';
import { getMediaRecord } from '../lib/mediaStore';
import {
  renderFinanceAccountTypeSvg,
  renderFinanceBrandSvg,
  renderFinanceCategorySvg,
} from './FinanceBrandIcons';

export type FinanceBadgeSize = 'xs' | 'sm' | 'md' | 'cal' | 'lg';

interface FinanceBadgeProps {
  item: FinanceBadgeItem;
  size?: FinanceBadgeSize;
  className?: string;
  tiltDeg?: number;
}

const loadedFinanceAssets = new Set<string>();

function markFinanceAssetLoaded(src: string): void {
  loadedFinanceAssets.add(src);
}

function hasLocalBundledAssets(): boolean {
  return Capacitor.isNativePlatform() || isManagedDesktopServerSession();
}

function subscribeOnline(onStoreChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', onStoreChange);
  window.addEventListener('offline', onStoreChange);
  return () => {
    window.removeEventListener('online', onStoreChange);
    window.removeEventListener('offline', onStoreChange);
  };
}

function getOnlineSnapshot(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
}

function useFinanceAssetAvailable(src: string | null): boolean {
  const isOnline = useSyncExternalStore(subscribeOnline, getOnlineSnapshot, () => true);
  const [cachedSrc, setCachedSrc] = useState<string | null>(null);

  const readyImmediately = Boolean(
    src && (isOnline || hasLocalBundledAssets() || loadedFinanceAssets.has(src) || cachedSrc === src),
  );

  useEffect(() => {
    if (!src || readyImmediately || typeof caches === 'undefined') return;
    let cancelled = false;
    void caches
      .match(src)
      .then((hit) => {
        if (!hit || cancelled) return;
        loadedFinanceAssets.add(src);
        setCachedSrc(src);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [src, readyImmediately]);

  return readyImmediately;
}

function useLocalLogoBitmap(rawIcon: string): ImageBitmap | null {
  const mediaId = financeIconMediaId(rawIcon);
  const [state, setState] = useState<{ mediaId: string | null; bitmap: ImageBitmap | null }>({
    mediaId: null,
    bitmap: null,
  });

  useEffect(() => {
    if (!mediaId || typeof createImageBitmap !== 'function') return;
    let cancelled = false;
    let ownedBitmap: ImageBitmap | null = null;

    const load = () => {
      getMediaRecord(mediaId)
        .then(async (record) => {
          if (cancelled || !record?.blob) return null;
          const mime = (record.mime || record.blob.type || '').toLowerCase();
          if (mime.includes('svg') || mime.includes('html')) return null;
          return createImageBitmap(record.blob);
        })
        .then((nextBitmap) => {
          if (cancelled) {
            nextBitmap?.close();
            return;
          }
          const prev = ownedBitmap;
          ownedBitmap = nextBitmap;
          setState({ mediaId, bitmap: nextBitmap });
          if (prev && prev !== nextBitmap) prev.close();
        })
        .catch(() => {
          if (!cancelled) setState({ mediaId, bitmap: null });
        });
    };

    const off = onMediaUpdated(`media:${mediaId}`, load);
    load();

    return () => {
      cancelled = true;
      off();
      ownedBitmap?.close();
      ownedBitmap = null;
    };
  }, [mediaId]);

  return mediaId && state.mediaId === mediaId ? state.bitmap : null;
}

function CustomLogoCanvas({ bitmap }: { bitmap: ImageBitmap }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = bitmap.width;
    const h = bitmap.height;
    if (w <= 0 || h <= 0) return;
    const side = Math.min(w, h);
    const sx = (w - side) / 2;
    const sy = (h - side) / 2;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
  }, [bitmap]);

  return (
    <canvas
      ref={canvasRef}
      width={96}
      height={96}
      className="fin-badge-img"
      aria-hidden="true"
    />
  );
}

function CustomCardCanvas({ bitmap }: { bitmap: ImageBitmap }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = bitmap.width;
    const h = bitmap.height;
    if (w <= 0 || h <= 0) return;
    const targetRatio = canvas.width / canvas.height;
    const srcRatio = w / h;
    let sx = 0;
    let sy = 0;
    let sw = w;
    let sh = h;
    if (srcRatio > targetRatio) {
      sw = h * targetRatio;
      sx = (w - sw) / 2;
    } else if (srcRatio < targetRatio) {
      sh = w / targetRatio;
      sy = (h - sh) / 2;
    }
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  }, [bitmap]);

  return (
    <canvas
      ref={canvasRef}
      width={480}
      height={304}
      className="fin-card-art-img"
      aria-hidden="true"
    />
  );
}

export function FinanceBadge({
  item,
  size = 'md',
  className,
  tiltDeg,
}: FinanceBadgeProps) {
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');
  const [failedBrandId, setFailedBrandId] = useState<string | null>(null);

  const { mediaId, brand, glyph: customGlyph, tileBg, tileBg2, tileInk } = financeBadgeFace(item);
  const isCustomMedia = mediaId !== null;
  const customBitmap = useLocalLogoBitmap(item.icon ?? '');

  const brandImgSrc = brand ? getFinanceBrandImagePath(brand.id) : null;
  const brandImgAvailable = useFinanceAssetAvailable(brandImgSrc);
  const showBrandImg = Boolean(brand && brandImgSrc && brandImgAvailable && failedBrandId !== brand.id);
  const brandSvg = brand && !showBrandImg ? renderFinanceBrandSvg(brand.id, uid) : null;

  const isNeutralTile = Boolean(brand?.isNeutralTile);
  const isLightTile =
    isNeutralTile || Boolean(brand?.isLightTile) || (!brand && !isCustomMedia && isLightHex(tileBg));

  const showCustomImg = isCustomMedia && Boolean(customBitmap);

  const style: CSSProperties = {
    '--fin-tile-bg': tileBg,
    '--fin-tile-bg2': tileBg2,
    '--fin-tile-ink': tileInk,
    ...(tiltDeg !== undefined ? { '--fin-tilt': `${tiltDeg}deg` } : {}),
  } as CSSProperties;

  return (
    <span
      className={`fin-badge fin-badge--${size}${isLightTile ? ' is-light-tile' : ''}${
        isNeutralTile ? ' has-neutral-tile' : ''
      }${showCustomImg ? ' has-custom-img' : ''}${
        showBrandImg ? ' has-brand-img' : ''
      }${className ? ` ${className}` : ''}`}
      style={style}
      aria-hidden="true"
    >
      {showCustomImg && customBitmap ? (
        <CustomLogoCanvas bitmap={customBitmap} />
      ) : showBrandImg && brandImgSrc && brand ? (
        <img
          src={brandImgSrc}
          alt=""
          className="fin-brand-img"
          decoding="async"
          draggable={false}
          onLoad={() => markFinanceAssetLoaded(brandImgSrc)}
          onError={() => setFailedBrandId(brand.id)}
        />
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
  const [failedBrandId, setFailedBrandId] = useState<string | null>(null);

  const rawIcon = account.icon?.trim() ?? '';
  const isCustomMedia = financeIconMediaId(rawIcon) !== null;
  const customBitmap = useLocalLogoBitmap(rawIcon);

  const explicitBrand = !isCustomMedia && rawIcon ? getFinanceBrand(rawIcon) : undefined;
  const brand =
    explicitBrand ??
    (!isCustomMedia ? matchFinanceBankBrand(account.institution, account.name) : undefined);
  const brandImgSrc = brand ? getFinanceBrandImagePath(brand.id) : null;
  const brandImgAvailable = useFinanceAssetAvailable(brandImgSrc);
  const showBrandImg = Boolean(brand && brandImgSrc && brandImgAvailable && failedBrandId !== brand.id);
  const brandSvg = brand && !showBrandImg ? renderFinanceBrandSvg(brand.id, uid) : null;

  const fallbackColor = account.color || '#2563EB';
  const tileBg = brand ? brand.tileBg : isCustomMedia ? '#18181B' : fallbackColor;
  const tileBg2 = brand ? brand.tileBg2 ?? brand.tileBg : isCustomMedia ? '#27272A' : fallbackColor;
  const tileInk = brand ? brand.tileInk : isLightHex(fallbackColor) ? '#18181B' : '#FFFFFF';
  const isNeutralTile = Boolean(brand?.isNeutralTile);
  const isLightTile =
    isNeutralTile || Boolean(brand?.isLightTile) || (!brand && !isCustomMedia && isLightHex(tileBg));
  const showCustomImg = isCustomMedia && Boolean(customBitmap);

  const style: CSSProperties = {
    '--fin-tile-bg': tileBg,
    '--fin-tile-bg2': tileBg2,
    '--fin-tile-ink': tileInk,
  } as CSSProperties;

  return (
    <span
      className={`fin-badge fin-badge--${size}${isLightTile ? ' is-light-tile' : ''}${
        isNeutralTile ? ' has-neutral-tile' : ''
      }${showCustomImg ? ' has-custom-img' : ''}${
        showBrandImg ? ' has-brand-img' : ''
      }${className ? ` ${className}` : ''}`}
      style={style}
      aria-hidden="true"
    >
      {showCustomImg && customBitmap ? (
        <CustomLogoCanvas bitmap={customBitmap} />
      ) : showBrandImg && brandImgSrc && brand ? (
        <img
          src={brandImgSrc}
          alt=""
          className="fin-brand-img"
          decoding="async"
          draggable={false}
          onLoad={() => markFinanceAssetLoaded(brandImgSrc)}
          onError={() => setFailedBrandId(brand.id)}
        />
      ) : brandSvg ? (
        brandSvg
      ) : (
        renderFinanceAccountTypeSvg(account.type)
      )}
    </span>
  );
}

interface FinanceCardArtProps {
  account: Pick<FinanceAccount, 'name' | 'institution' | 'icon' | 'color' | 'cardArt'>;
  variant?: 'full' | 'mini';
  className?: string;
}

export function FinanceCardArt({
  account,
  variant = 'full',
  className,
}: FinanceCardArtProps) {
  const [failedCardId, setFailedCardId] = useState<string | null>(null);

  const rawArt = account.cardArt?.trim() ?? '';
  const isCustomMedia = financeIconMediaId(rawArt) !== null;
  const customBitmap = useLocalLogoBitmap(rawArt);

  const cardPreset = !isCustomMedia ? resolveFinanceCardArt(account) : undefined;
  const cardImgSrc = cardPreset ? cardPreset.imagePath : null;
  const cardImgAvailable = useFinanceAssetAvailable(cardImgSrc);
  const showCardImg = Boolean(cardPreset && cardImgSrc && cardImgAvailable && failedCardId !== cardPreset.id);
  const showCustomImg = isCustomMedia && Boolean(customBitmap);

  const accent = account.color || cardPreset?.accent || '#334155';
  const style: CSSProperties = {
    '--fin-card-accent': accent,
  } as CSSProperties;

  if (showCustomImg && customBitmap) {
    return (
      <span
        className={`fin-card-art fin-card-art--${variant}${className ? ` ${className}` : ''}`}
        style={style}
        aria-hidden="true"
      >
        <CustomCardCanvas bitmap={customBitmap} />
      </span>
    );
  }

  if (showCardImg && cardPreset && cardImgSrc) {
    return (
      <span
        className={`fin-card-art fin-card-art--${variant}${className ? ` ${className}` : ''}`}
        style={style}
        aria-hidden="true"
      >
        <img
          src={cardImgSrc}
          alt=""
          className="fin-card-art-img"
          decoding="async"
          draggable={false}
          onLoad={() => markFinanceAssetLoaded(cardImgSrc)}
          onError={() => setFailedCardId(cardPreset.id)}
        />
      </span>
    );
  }

  return (
    <span
      className={`fin-card-art fin-card-art--${variant} fin-card-art--fallback${
        className ? ` ${className}` : ''
      }`}
      style={style}
      aria-hidden="true"
    >
      <span className="fin-card-fallback-glare" />
      <span className="fin-card-fallback-chip-row">
        <span className="fin-card-fallback-chip" />
        <svg viewBox="0 0 24 24" className="fin-card-fallback-nfc" aria-hidden="true">
          <path d="M8.5 8.5a5 5 0 0 1 0 7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M12 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M15.5 3.5a12 12 0 0 1 0 17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
        </svg>
      </span>
      {variant === 'full' && (
        <span className="fin-card-fallback-meta">
          <span className="fin-card-fallback-inst">{account.institution || 'Cartão de crédito'}</span>
          <span className="fin-card-fallback-name">{account.name}</span>
        </span>
      )}
    </span>
  );
}
