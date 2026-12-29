import {
  formatCountdownLabel,
  formatEventDatePt,
  suggestEventMonogram,
  summarizeEvent,
  type EventCoverTheme,
  type EventData,
  type EventFontStyle,
} from './events';
import { EVENT_COVER_THEMES } from './eventsAnalytics';
import { extractMediaId, getMediaBlobUrl } from './mediaStore';

export type EventCardFormat = 'story' | 'square' | 'landscape';
export type EventCardThemeMode = 'paper' | 'midnight' | 'photo';

export interface EventCardOptions {
  format: EventCardFormat;
  mode: EventCardThemeMode;
  showCountdown: boolean;
  showVenue: boolean;
  showDressPalette: boolean;
  customNote?: string;
  todayIso?: string;
}

const FORMAT_DIMENSIONS: Record<EventCardFormat, { width: number; height: number }> = {
  story: { width: 1080, height: 1920 },
  square: { width: 1080, height: 1080 },
  landscape: { width: 1440, height: 1080 },
};

const THEME_PAPER_BG: Record<EventCoverTheme, [string, string]> = {
  champagne: ['#fbf7f0', '#ece0cd'],
  botanical: ['#f4f8f3', '#dce8dc'],
  terracotta: ['#fcf4ef', '#f0d7c9'],
  midnight: ['#f2f5fa', '#dce5f2'],
  pearl: ['#f8f7fa', '#e8e5ed'],
  rose: ['#fcf3f6', '#f2dae2'],
  lavender: ['#f6f3fb', '#e2daf0'],
};

const THEME_DARK_BG: Record<EventCoverTheme, [string, string]> = {
  champagne: ['#241e18', '#14110e'],
  botanical: ['#162119', '#0e1510'],
  terracotta: ['#281915', '#170e0c'],
  midnight: ['#131f33', '#0b1220'],
  pearl: ['#1f1e24', '#131216'],
  rose: ['#26171c', '#150d10'],
  lavender: ['#1e1829', '#120e1a'],
};

function resolveCanvasFont(fontStyle: EventFontStyle | undefined, role: 'display' | 'body'): string {
  if (role === 'body') return '"Figtree", system-ui, -apple-system, sans-serif';
  if (fontStyle === 'modern') return '"Figtree", system-ui, -apple-system, sans-serif';
  if (fontStyle === 'classic') return '"Lora", Georgia, serif';
  return '"Newsreader", Georgia, serif';
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length === maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        let clipped = rest;
        while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1).trimEnd();
        }
        lines.push(clipped === rest ? rest : `${clipped}…`);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function drawCornerOrnament(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  dx: 1 | -1,
  dy: 1 | -1,
  size: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dx, dy);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, size);
  ctx.lineTo(0, 0);
  ctx.lineTo(size, 0);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, size * 0.42, 0, Math.PI / 2);
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(size * 0.16, size * 0.16, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

async function loadImageFromUrl(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function drawCoverImage(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  width: number,
  height: number,
  focusY = 50,
) {
  const imgRatio = img.naturalWidth / Math.max(1, img.naturalHeight);
  const canvasRatio = width / height;
  let drawW = width;
  let drawH = height;
  let offsetX = 0;
  let offsetY = 0;
  if (imgRatio > canvasRatio) {
    drawH = height;
    drawW = height * imgRatio;
    offsetX = (width - drawW) / 2;
  } else {
    drawW = width;
    drawH = width / imgRatio;
    const clampedFocus = Math.max(0, Math.min(100, focusY)) / 100;
    offsetY = (height - drawH) * clampedFocus;
  }
  ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
}

/**
 * Renders an offline high-resolution Save the Date / Event Invitation PNG using Canvas 2D.
 * Uses only fillText and safe local media blobs (no HTML/SVG injection).
 */
export async function renderEventCardToBlob(
  data: EventData,
  title: string,
  options: EventCardOptions,
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Fallback font metrics are fine if font loading rejects
    }
  }

  const { width, height } = FORMAT_DIMENSIONS[options.format];
  const isStory = options.format === 'story';
  const isLandscape = options.format === 'landscape';

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const themeId: EventCoverTheme = data.coverStyle ?? 'champagne';
  const themeMeta = EVENT_COVER_THEMES.find((t) => t.id === themeId) ?? EVENT_COVER_THEMES[0];
  const accent = data.accentColor || themeMeta.swatch;

  let drewPhoto = false;
  if (options.mode === 'photo' && data.coverImage) {
    const mediaId = extractMediaId(data.coverImage);
    if (mediaId) {
      const blobUrl = await getMediaBlobUrl(mediaId);
      if (blobUrl) {
        const img = await loadImageFromUrl(blobUrl);
        if (img) {
          drawCoverImage(ctx, img, width, height, data.coverFocusY ?? 50);
          const scrim = ctx.createLinearGradient(0, 0, 0, height);
          scrim.addColorStop(0, 'rgba(12, 10, 12, 0.56)');
          scrim.addColorStop(0.5, 'rgba(12, 10, 12, 0.64)');
          scrim.addColorStop(1, 'rgba(12, 10, 12, 0.82)');
          ctx.fillStyle = scrim;
          ctx.fillRect(0, 0, width, height);
          drewPhoto = true;
        }
      }
    }
  }

  const isDark = options.mode === 'midnight' || drewPhoto;
  if (!drewPhoto) {
    const [topColor, bottomColor] =
      options.mode === 'midnight' ? THEME_DARK_BG[themeId] : THEME_PAPER_BG[themeId];
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, topColor);
    grad.addColorStop(1, bottomColor);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Subtle radial ambient glow behind the title
    const glow = ctx.createRadialGradient(
      width / 2,
      height * 0.42,
      width * 0.05,
      width / 2,
      height * 0.42,
      width * 0.62,
    );
    glow.addColorStop(0, isDark ? 'rgba(255,255,255,0.06)' : 'rgba(255,255,255,0.58)');
    glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  const inkPrimary = isDark ? '#f8f4ef' : '#241e1b';
  const inkSecondary = isDark ? 'rgba(248, 244, 239, 0.78)' : 'rgba(36, 30, 27, 0.68)';
  const inkMuted = isDark ? 'rgba(248, 244, 239, 0.62)' : 'rgba(36, 30, 27, 0.52)';
  const frameOuter = isDark ? 'rgba(255, 255, 255, 0.34)' : 'rgba(36, 30, 27, 0.22)';
  const frameInner = isDark ? 'rgba(255, 255, 255, 0.16)' : accent;

  // Double hairline invitation border
  const pad = isStory ? 64 : 56;
  ctx.strokeStyle = frameOuter;
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

  ctx.save();
  ctx.globalAlpha = isDark ? 0.85 : 0.45;
  ctx.strokeStyle = frameInner;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(pad + 18, pad + 18, width - (pad + 18) * 2, height - (pad + 18) * 2);
  ctx.restore();

  // Corner ornaments
  const orn = isStory ? 54 : 44;
  const ornColor = isDark ? 'rgba(255,255,255,0.45)' : accent;
  drawCornerOrnament(ctx, pad + 18, pad + 18, 1, 1, orn, ornColor);
  drawCornerOrnament(ctx, width - pad - 18, pad + 18, -1, 1, orn, ornColor);
  drawCornerOrnament(ctx, pad + 18, height - pad - 18, 1, -1, orn, ornColor);
  drawCornerOrnament(ctx, width - pad - 18, height - pad - 18, -1, -1, orn, ornColor);

  const cx = width / 2;
  const safeMaxW = width - (pad + 110) * 2;
  const displayFont = resolveCanvasFont(data.fontStyle, 'display');
  const bodyFont = resolveCanvasFont(data.fontStyle, 'body');

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Vertical cursor
  let y = isStory ? 330 : isLandscape ? 190 : 185;

  // Overline label
  ctx.font = `500 ${isStory ? 26 : 20}px ${bodyFont}`;
  ctx.fillStyle = inkMuted;
  ctx.fillText('S A V E   T H E   D A T E', cx, y);
  y += isStory ? 140 : 102;

  // Monogram seal circle
  const sealR = isStory ? 76 : 58;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, y, sealR, 0, Math.PI * 2);
  ctx.fillStyle = isDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(255, 255, 255, 0.65)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.45)' : accent;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, y, sealR - 10, 0, Math.PI * 2);
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.45;
  ctx.stroke();
  ctx.restore();

  const monogram = data.monogram?.trim() || suggestEventMonogram(title, data.subtitle);
  ctx.font = `600 ${isStory ? 44 : 34}px ${displayFont}`;
  ctx.fillStyle = isDark ? '#fffaf4' : accent;
  ctx.fillText(monogram.toUpperCase(), cx, y + 2);
  y += sealR + (isStory ? 115 : 82);

  // Main title
  const displayTitle = title.trim() || 'Nosso Evento';
  const titleSize = isStory ? 92 : isLandscape ? 82 : 76;
  ctx.font = `600 ${titleSize}px ${displayFont}`;
  ctx.fillStyle = inkPrimary;
  const titleLines = wrapTextLines(ctx, displayTitle, safeMaxW, 2);
  for (const line of titleLines) {
    ctx.fillText(line, cx, y);
    y += titleSize * 1.12;
  }

  // Subtitle
  if (data.subtitle?.trim()) {
    y += isStory ? 14 : 6;
    ctx.font = `400 ${isStory ? 38 : 30}px ${displayFont}`;
    ctx.fillStyle = inkSecondary;
    const subLines = wrapTextLines(ctx, data.subtitle.trim(), safeMaxW, 2);
    for (const line of subLines) {
      ctx.fillText(line, cx, y);
      y += isStory ? 48 : 38;
    }
  }

  // Decorative hairline divider with diamond
  y += isStory ? 54 : 34;
  const divHalf = isStory ? 180 : 140;
  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.28)' : accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - divHalf, y);
  ctx.lineTo(cx - 18, y);
  ctx.moveTo(cx + 18, y);
  ctx.lineTo(cx + divHalf, y);
  ctx.stroke();

  ctx.save();
  ctx.translate(cx, y);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = isDark ? 'rgba(255,255,255,0.65)' : accent;
  ctx.fillRect(-5, -5, 10, 10);
  ctx.restore();
  y += isStory ? 84 : 58;

  // Date & Time
  const formattedDate = formatEventDatePt(data.eventDate);
  ctx.font = `600 ${isStory ? 46 : 36}px ${bodyFont}`;
  ctx.fillStyle = inkPrimary;
  ctx.fillText(formattedDate, cx, y);
  y += isStory ? 54 : 42;

  if (data.eventTime) {
    ctx.font = `400 ${isStory ? 30 : 24}px ${bodyFont}`;
    ctx.fillStyle = inkSecondary;
    ctx.fillText(`às ${data.eventTime}`, cx, y);
    y += isStory ? 58 : 44;
  }

  // Optional countdown pill
  if (options.showCountdown) {
    const sum = summarizeEvent(data, options.todayIso);
    const label = formatCountdownLabel(sum.countdownDays).toUpperCase();
    ctx.font = `600 ${isStory ? 22 : 18}px ${bodyFont}`;
    const pillW = ctx.measureText(label).width + (isStory ? 60 : 48);
    const pillH = isStory ? 54 : 44;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(cx - pillW / 2, y - pillH / 2 + 8, pillW, pillH, pillH / 2);
    ctx.fillStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.72)';
    ctx.fill();
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.34)' : accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = isDark ? '#fffaf4' : accent;
    ctx.fillText(label, cx, y + 9);
    ctx.restore();
    y += pillH + (isStory ? 64 : 42);
  }

  // Optional venues
  if (options.showVenue && (data.ceremonyVenueName || data.venueName)) {
    const lines: string[] = [];
    if (data.ceremonyVenueName) {
      lines.push(
        `Cerimônia: ${data.ceremonyVenueName}${data.ceremonyTime ? ` (${data.ceremonyTime})` : ''}`,
      );
    }
    if (data.venueName) {
      lines.push(`${data.ceremonyVenueName ? 'Recepção' : 'Local'}: ${data.venueName}`);
    }
    ctx.font = `500 ${isStory ? 30 : 24}px ${bodyFont}`;
    ctx.fillStyle = inkSecondary;
    for (const line of lines) {
      const wrapped = wrapTextLines(ctx, line, safeMaxW, 2);
      for (const wl of wrapped) {
        ctx.fillText(wl, cx, y);
        y += isStory ? 42 : 34;
      }
    }
    y += isStory ? 28 : 16;
  }

  // Custom note
  if (options.customNote?.trim()) {
    y += isStory ? 18 : 8;
    ctx.font = `italic 400 ${isStory ? 32 : 24}px ${displayFont}`;
    ctx.fillStyle = inkSecondary;
    const noteLines = wrapTextLines(ctx, options.customNote.trim(), safeMaxW - 40, 3);
    for (const nl of noteLines) {
      ctx.fillText(nl, cx, y);
      y += isStory ? 44 : 34;
    }
  }

  // Bottom dress code & palette swatches
  if (options.showDressPalette && (data.dressCode || (data.palette && data.palette.length > 0))) {
    const footerY = height - pad - (isStory ? 115 : 88);
    if (data.dressCode) {
      ctx.font = `500 ${isStory ? 24 : 20}px ${bodyFont}`;
      ctx.fillStyle = inkMuted;
      ctx.fillText(`TRAJE: ${data.dressCode.toUpperCase()}`, cx, footerY - (data.palette?.length ? 26 : 0));
    }
    if (data.palette && data.palette.length > 0) {
      const swatches = data.palette.slice(0, 6);
      const r = isStory ? 18 : 14;
      const gap = isStory ? 52 : 40;
      const startX = cx - ((swatches.length - 1) * gap) / 2;
      const swatchY = footerY + (data.dressCode ? 20 : 0);
      swatches.forEach((sw, idx) => {
        ctx.beginPath();
        ctx.arc(startX + idx * gap, swatchY, r, 0, Math.PI * 2);
        ctx.fillStyle = sw.hex;
        ctx.fill();
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(36,30,27,0.22)';
        ctx.lineWidth = 2;
        ctx.stroke();
      });
    }
  }

  // Subtle bottom palette ribbon
  if (data.palette && data.palette.length > 0) {
    const barH = 10;
    const barW = width - pad * 2;
    const segW = barW / Math.min(6, data.palette.length);
    data.palette.slice(0, 6).forEach((sw, i) => {
      ctx.fillStyle = sw.hex;
      ctx.fillRect(pad + i * segW, height - pad - barH, segW + 1, barH);
    });
  }

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Falha ao gerar PNG do cartão.'));
    }, 'image/png');
  });
}
