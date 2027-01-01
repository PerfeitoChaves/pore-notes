import { getCategoryMeta, resolveFinanceBrand, type FinanceItem } from './finances';

export type FinanceBadgeItem = Pick<FinanceItem, 'name' | 'icon' | 'color' | 'category'>;

const CUSTOM_MEDIA_ICON_RE = /^media:([a-zA-Z0-9_-]+)$/;

/** The id of the picture that the person put in as an icon, if this is one. */
export function financeIconMediaId(icon: string | undefined): string | null {
  return CUSTOM_MEDIA_ICON_RE.exec(icon?.trim() ?? '')?.[1] ?? null;
}

export function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return false;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return false;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.72;
}

/** What goes in the tile of an item, and its colours: the person's picture, a brand, an emoji or the category. */
export function financeBadgeFace(item: FinanceBadgeItem) {
  const icon = item.icon?.trim() ?? '';
  const mediaId = financeIconMediaId(icon);
  const brand = mediaId ? undefined : resolveFinanceBrand(icon || undefined, item.name);
  const color = item.color || getCategoryMeta(item.category).color;
  return {
    mediaId,
    brand,
    glyph: !mediaId && !brand && icon ? icon : null,
    color,
    tileBg: brand ? brand.tileBg : mediaId ? '#18181B' : color,
    tileBg2: brand ? brand.tileBg2 ?? brand.tileBg : mediaId ? '#27272A' : color,
    tileInk: brand ? brand.tileInk : isLightHex(color) ? '#18181B' : '#FFFFFF',
  };
}

/** The same for two items with the same tile. The item below draws it again. */
export function financeBadgeKey(item: FinanceBadgeItem): string {
  const { mediaId, brand, glyph, color } = financeBadgeFace(item);
  if (mediaId) return JSON.stringify([`media:${mediaId}`]);
  if (brand) return JSON.stringify([brand.id]);
  return JSON.stringify(glyph ? [glyph, color] : ['', color, item.category]);
}

export function financeBadgeItem(key: string): FinanceBadgeItem {
  const [icon, color, category] = JSON.parse(key) as [string, string?, FinanceBadgeItem['category']?];
  return { name: '', icon, color, category: category ?? 'outros' };
}
