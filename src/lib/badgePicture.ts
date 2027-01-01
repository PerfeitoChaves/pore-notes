/**
 * The tile of an item as a picture, for the phone's home screen: it cannot draw the app's own
 * (components/FinanceBadge.tsx), nor read an SVG.
 */
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { renderFinanceBrandSvg, renderFinanceCategorySvg } from '../components/FinanceBrandIcons';
import { financeBadgeFace, type FinanceBadgeItem } from './financeBadge';
import { getFinanceBrandImagePath } from './finances';
import { getMediaRecord } from './mediaStore';

/** Pixels. The home screen shows it at 26dp, which is less than this on any phone. */
const SIDE = 96;

async function loadImage(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

/** The app's drawing for the ones without a logo, in the ink of its tile. */
function drawnGlyph(item: FinanceBadgeItem, brandId: string | undefined, ink: string): { src: string; share: number } | null {
  const holder = document.createElement('div');
  const root = createRoot(holder);
  flushSync(() => root.render((brandId && renderFinanceBrandSvg(brandId, 'widget')) || renderFinanceCategorySvg(item.category)));
  const svg = holder.querySelector('svg');
  if (!svg) return null;
  // As in .fin-brand-svg.
  const share = svg.classList.contains('fin-brand-svg--wide') ? 0.82 : 0.6;
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', String(SIDE * share));
  svg.setAttribute('height', String(SIDE * share));
  svg.setAttribute('color', ink);
  const src = `data:image/svg+xml,${encodeURIComponent(svg.outerHTML)}`;
  root.unmount();
  return { src, share };
}

/** A PNG in base64, or null when its picture is not on this device (it may still be on its way from the Drive). */
export async function drawBadgePicture(item: FinanceBadgeItem): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIDE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const { mediaId, brand, glyph, tileBg, tileBg2, tileInk } = financeBadgeFace(item);

  const tile = new Path2D();
  const radius = (SIDE * 10) / 36;
  tile.moveTo(radius, 0);
  tile.arcTo(SIDE, 0, SIDE, SIDE, radius);
  tile.arcTo(SIDE, SIDE, 0, SIDE, radius);
  tile.arcTo(0, SIDE, 0, 0, radius);
  tile.arcTo(0, 0, SIDE, 0, radius);
  ctx.clip(tile);

  // linear-gradient(155deg, …), as in .fin-badge.
  const angle = (155 * Math.PI) / 180;
  const reach = (SIDE / 2) * (Math.abs(Math.sin(angle)) + Math.abs(Math.cos(angle)));
  const [dx, dy] = [Math.sin(angle) * reach, -Math.cos(angle) * reach];
  const fill = ctx.createLinearGradient(SIDE / 2 - dx, SIDE / 2 - dy, SIDE / 2 + dx, SIDE / 2 + dy);
  fill.addColorStop(0, tileBg);
  fill.addColorStop(1, tileBg2);
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, SIDE, SIDE);

  try {
    const logo = getFinanceBrandImagePath(brand?.id);
    if (mediaId) {
      const record = await getMediaRecord(mediaId);
      if (!record?.blob) return null;
      const picture = await createImageBitmap(record.blob);
      const side = Math.min(picture.width, picture.height);
      ctx.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
      picture.close();
    } else if (logo) {
      ctx.drawImage(await loadImage(logo), 0, 0, SIDE, SIDE);
    } else if (glyph) {
      ctx.fillStyle = tileInk;
      ctx.font = `750 ${SIDE * 0.45}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(glyph, SIDE / 2, SIDE * 0.53);
    } else {
      const drawn = drawnGlyph(item, brand?.id, tileInk);
      if (!drawn) return null;
      const size = SIDE * drawn.share;
      ctx.drawImage(await loadImage(drawn.src), (SIDE - size) / 2, (SIDE - size) / 2, size, size);
    }
  } catch {
    return null;
  }

  // One edge for both the light and the dark home screen, so that a tile of their colour does not melt into it.
  ctx.strokeStyle = 'rgba(140, 125, 147, 0.4)';
  ctx.lineWidth = SIDE / 18;
  ctx.stroke(tile);
  return canvas.toDataURL('image/png').split(',')[1];
}
