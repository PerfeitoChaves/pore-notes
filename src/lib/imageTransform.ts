export type AspectPreset = 'free' | '1:1' | '16:9' | '4:3' | '3:2' | '9:16';

export type ImageAnnotationTool =
  | 'pen'
  | 'highlighter'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'pixelate'
  | 'text';

export interface ImageAnnotationItem {
  id: string;
  tool: ImageAnnotationTool;
  color: string;
  size: number;
  points?: [number, number][];
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  text?: string;
}

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ImageTransformState {
  crop: CropRect;
  aspectPreset: AspectPreset;
  quarterTurns: 0 | 1 | 2 | 3;
  fineAngle: number;
  flipH: boolean;
  flipV: boolean;
  skewX: number;
  skewY: number;
  perspectiveX: number;
  perspectiveY: number;
  lensDistort: number;
  stretchX: number;
  stretchY: number;
  brightness: number;
  contrast: number;
  saturation: number;
  hue: number;
  sepia: number;
  grayscale: number;
  invert: number;
  blur: number;
  borderRadius: number;
  annotations: ImageAnnotationItem[];
}

export const ASPECT_RATIOS: Record<AspectPreset, number | null> = {
  free: null,
  '1:1': 1,
  '16:9': 16 / 9,
  '4:3': 4 / 3,
  '3:2': 3 / 2,
  '9:16': 9 / 16,
};

export const DEFAULT_IMAGE_TRANSFORM: ImageTransformState = {
  crop: { x: 0, y: 0, w: 1, h: 1 },
  aspectPreset: 'free',
  quarterTurns: 0,
  fineAngle: 0,
  flipH: false,
  flipV: false,
  skewX: 0,
  skewY: 0,
  perspectiveX: 0,
  perspectiveY: 0,
  lensDistort: 0,
  stretchX: 100,
  stretchY: 100,
  brightness: 100,
  contrast: 100,
  saturation: 100,
  hue: 0,
  sepia: 0,
  grayscale: 0,
  invert: 0,
  blur: 0,
  borderRadius: 0,
  annotations: [],
};

/**
 * Clamps a normalized [0..1] crop rectangle and enforces an optional target pixel aspect ratio.
 */
export function clampCropRect(
  crop: CropRect,
  targetPixelRatio: number | null,
  sourceAspect = 1,
): CropRect {
  const MIN_SIZE = 0.06;
  let x = Number.isFinite(crop.x) ? Math.max(0, Math.min(1 - MIN_SIZE, crop.x)) : 0;
  let y = Number.isFinite(crop.y) ? Math.max(0, Math.min(1 - MIN_SIZE, crop.y)) : 0;
  let w = Number.isFinite(crop.w) ? Math.max(MIN_SIZE, Math.min(1 - x, crop.w)) : 1;
  let h = Number.isFinite(crop.h) ? Math.max(MIN_SIZE, Math.min(1 - y, crop.h)) : 1;

  if (targetPixelRatio && targetPixelRatio > 0 && sourceAspect > 0) {
    // Desired ratio in normalized coordinates: (w * srcW) / (h * srcH) = targetPixelRatio
    // => w / h = targetPixelRatio / sourceAspect
    const normRatio = targetPixelRatio / sourceAspect;
    const centerX = x + w / 2;
    const centerY = y + h / 2;

    h = w / normRatio;
    if (h > 1) {
      h = 1;
      w = h * normRatio;
    }
    if (w > 1) {
      w = 1;
      h = w / normRatio;
    }
    w = Math.max(MIN_SIZE, w);
    h = Math.max(MIN_SIZE, h);

    x = Math.max(0, Math.min(1 - w, centerX - w / 2));
    y = Math.max(0, Math.min(1 - h, centerY - h / 2));
  }

  return {
    x: Number(x.toFixed(4)),
    y: Number(y.toFixed(4)),
    w: Number(w.toFixed(4)),
    h: Number(h.toFixed(4)),
  };
}

export function isDefaultImageTransform(state: ImageTransformState): boolean {
  return (
    state.crop.x === 0 &&
    state.crop.y === 0 &&
    state.crop.w === 1 &&
    state.crop.h === 1 &&
    state.quarterTurns === 0 &&
    state.fineAngle === 0 &&
    !state.flipH &&
    !state.flipV &&
    state.skewX === 0 &&
    state.skewY === 0 &&
    state.perspectiveX === 0 &&
    state.perspectiveY === 0 &&
    state.lensDistort === 0 &&
    state.stretchX === 100 &&
    state.stretchY === 100 &&
    state.brightness === 100 &&
    state.contrast === 100 &&
    state.saturation === 100 &&
    state.hue === 0 &&
    state.sepia === 0 &&
    state.grayscale === 0 &&
    state.invert === 0 &&
    state.blur === 0 &&
    state.borderRadius === 0 &&
    state.annotations.length === 0
  );
}

/**
 * Summarizes active image modifications in Portuguese for activity logs and toasts.
 */
export function summarizeImageTransform(state: ImageTransformState): string {
  const parts: string[] = [];
  if (state.crop.x > 0 || state.crop.y > 0 || state.crop.w < 1 || state.crop.h < 1) {
    parts.push('corte');
  }
  if (state.quarterTurns !== 0 || state.fineAngle !== 0) {
    const deg = state.quarterTurns * 90 + state.fineAngle;
    parts.push(`giro ${deg}°`);
  }
  if (state.flipH || state.flipV) {
    parts.push('espelhamento');
  }
  if (
    state.skewX !== 0 ||
    state.skewY !== 0 ||
    state.perspectiveX !== 0 ||
    state.perspectiveY !== 0 ||
    state.lensDistort !== 0 ||
    state.stretchX !== 100 ||
    state.stretchY !== 100
  ) {
    parts.push('distorção geométrica');
  }
  if (
    state.brightness !== 100 ||
    state.contrast !== 100 ||
    state.saturation !== 100 ||
    state.hue !== 0 ||
    state.sepia > 0 ||
    state.grayscale > 0 ||
    state.invert > 0 ||
    state.blur > 0
  ) {
    parts.push('ajustes de cor');
  }
  if (state.borderRadius > 0) {
    parts.push(`cantos ${state.borderRadius}%`);
  }
  if (state.annotations.length > 0) {
    parts.push(`${state.annotations.length} anotação(ões)`);
  }
  return parts.length > 0 ? parts.join(', ') : 'sem alterações';
}

/**
 * Applies radial barrel (amount > 0) or pincushion (amount < 0) distortion to RGBA pixels using bilinear sampling.
 */
export function applyLensDistortionToRgba(
  src: Uint8ClampedArray,
  width: number,
  height: number,
  amount: number,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  if (width <= 1 || height <= 1 || amount === 0) {
    out.set(src);
    return out;
  }

  const cx = (width - 1) / 2;
  const cy = (height - 1) / 2;
  const invCx = cx > 0 ? 1 / cx : 1;
  const invCy = cy > 0 ? 1 / cy : 1;
  const k = (amount / 100) * 0.42;

  for (let y = 0; y < height; y += 1) {
    const ny = (y - cy) * invCy;
    const ny2 = ny * ny;
    for (let x = 0; x < width; x += 1) {
      const nx = (x - cx) * invCx;
      const r2 = nx * nx + ny2;
      const factor = k >= 0 ? 1 / (1 + k * r2) : Math.max(0.15, 1 - k * r2);

      const sx = cx + nx * factor * cx;
      const sy = cy + ny * factor * cy;
      const dstIdx = (y * width + x) * 4;

      if (sx < 0 || sx > width - 1 || sy < 0 || sy > height - 1) {
        out[dstIdx] = 0;
        out[dstIdx + 1] = 0;
        out[dstIdx + 2] = 0;
        out[dstIdx + 3] = 0;
        continue;
      }

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(width - 1, x0 + 1);
      const y1 = Math.min(height - 1, y0 + 1);
      const fx = sx - x0;
      const fy = sy - y0;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;

      const i00 = (y0 * width + x0) * 4;
      const i10 = (y0 * width + x1) * 4;
      const i01 = (y1 * width + x0) * 4;
      const i11 = (y1 * width + x1) * 4;

      out[dstIdx] = Math.round(src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11);
      out[dstIdx + 1] = Math.round(
        src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11,
      );
      out[dstIdx + 2] = Math.round(
        src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11,
      );
      out[dstIdx + 3] = Math.round(
        src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11,
      );
    }
  }

  return out;
}

function getSourceDimensions(source: HTMLImageElement | HTMLCanvasElement): {
  width: number;
  height: number;
} {
  if (source instanceof HTMLCanvasElement) {
    return { width: Math.max(1, source.width), height: Math.max(1, source.height) };
  }
  return {
    width: Math.max(1, source.naturalWidth || source.width),
    height: Math.max(1, source.naturalHeight || source.height),
  };
}

/**
 * Renders the source image after 90° quarter turns and flips (base stage for interactive cropping).
 */
export function renderOrientedSourceCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  quarterTurns: 0 | 1 | 2 | 3,
  flipH: boolean,
  flipV: boolean,
  maxDim = 1800,
): HTMLCanvasElement {
  const { width: rawW, height: rawH } = getSourceDimensions(source);
  const scale = Math.min(1, maxDim / Math.max(rawW, rawH));
  const scaledW = Math.max(1, Math.round(rawW * scale));
  const scaledH = Math.max(1, Math.round(rawH * scale));
  const rotated90 = quarterTurns === 1 || quarterTurns === 3;

  const canvas = document.createElement('canvas');
  canvas.width = rotated90 ? scaledH : scaledW;
  canvas.height = rotated90 ? scaledW : scaledH;

  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((quarterTurns * Math.PI) / 2);
  ctx.scale(flipH ? -1 : 1, flipV ? -1 : 1);
  ctx.drawImage(source, -scaledW / 2, -scaledH / 2, scaledW, scaledH);
  ctx.restore();
  return canvas;
}

function buildFilterString(state: ImageTransformState): string {
  const parts: string[] = [];
  if (state.brightness !== 100) parts.push(`brightness(${state.brightness}%)`);
  if (state.contrast !== 100) parts.push(`contrast(${state.contrast}%)`);
  if (state.saturation !== 100) parts.push(`saturate(${state.saturation}%)`);
  if (state.hue !== 0) parts.push(`hue-rotate(${state.hue}deg)`);
  if (state.sepia > 0) parts.push(`sepia(${state.sepia}%)`);
  if (state.grayscale > 0) parts.push(`grayscale(${state.grayscale}%)`);
  if (state.invert > 0) parts.push(`invert(${state.invert}%)`);
  if (state.blur > 0) parts.push(`blur(${state.blur}px)`);
  return parts.length > 0 ? parts.join(' ') : 'none';
}

function applyTrapezoidWarp(
  input: HTMLCanvasElement,
  perspectiveX: number,
  perspectiveY: number,
): HTMLCanvasElement {
  const w = input.width;
  const h = input.height;
  let current = input;

  if (perspectiveY !== 0) {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (ctx) {
      const strips = Math.min(96, Math.max(24, Math.round(h / 4)));
      const strength = (perspectiveY / 100) * 0.42;
      for (let i = 0; i < strips; i += 1) {
        const sy = (i / strips) * h;
        const sh = Math.max(1, h / strips);
        const t = i / Math.max(1, strips - 1);
        const factor =
          strength >= 0 ? 1 - strength * (1 - t) : 1 - Math.abs(strength) * t;
        const dw = Math.max(1, w * factor);
        const dx = (w - dw) / 2;
        ctx.drawImage(current, 0, sy, w, sh + 0.9, dx, sy, dw, sh + 0.9);
      }
      current = out;
    }
  }

  if (perspectiveX !== 0) {
    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (ctx) {
      const strips = Math.min(96, Math.max(24, Math.round(w / 4)));
      const strength = (perspectiveX / 100) * 0.42;
      for (let i = 0; i < strips; i += 1) {
        const sx = (i / strips) * w;
        const sw = Math.max(1, w / strips);
        const t = i / Math.max(1, strips - 1);
        const factor =
          strength >= 0 ? 1 - strength * (1 - t) : 1 - Math.abs(strength) * t;
        const dh = Math.max(1, h * factor);
        const dy = (h - dh) / 2;
        ctx.drawImage(current, sx, 0, sw + 0.9, h, sx, dy, sw + 0.9, dh);
      }
      current = out;
    }
  }

  return current;
}

/**
 * Pixelates a rectangular RGBA region in-place for privacy redaction (e.g. passwords, sensitive values).
 */
export function pixelateRgbaRegion(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  blockSize = 14,
): void {
  const x0 = Math.max(0, Math.floor(Math.min(rx, rx + rw)));
  const y0 = Math.max(0, Math.floor(Math.min(ry, ry + rh)));
  const x1 = Math.min(width, Math.ceil(Math.max(rx, rx + rw)));
  const y1 = Math.min(height, Math.ceil(Math.max(ry, ry + rh)));
  const step = Math.max(4, Math.round(blockSize));
  if (x1 - x0 < 2 || y1 - y0 < 2) return;

  for (let by = y0; by < y1; by += step) {
    const byEnd = Math.min(y1, by + step);
    for (let bx = x0; bx < x1; bx += step) {
      const bxEnd = Math.min(x1, bx + step);
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let aSum = 0;
      let count = 0;

      for (let py = by; py < byEnd; py += 1) {
        const rowOffset = py * width * 4;
        for (let px = bx; px < bxEnd; px += 1) {
          const idx = rowOffset + px * 4;
          rSum += data[idx];
          gSum += data[idx + 1];
          bSum += data[idx + 2];
          aSum += data[idx + 3];
          count += 1;
        }
      }

      if (count === 0) continue;
      const rAvg = Math.round(rSum / count);
      const gAvg = Math.round(gSum / count);
      const bAvg = Math.round(bSum / count);
      const aAvg = Math.round(aSum / count);

      for (let py = by; py < byEnd; py += 1) {
        const rowOffset = py * width * 4;
        for (let px = bx; px < bxEnd; px += 1) {
          const idx = rowOffset + px * 4;
          data[idx] = rAvg;
          data[idx + 1] = gAvg;
          data[idx + 2] = bAvg;
          data[idx + 3] = aAvg;
        }
      }
    }
  }
}

/**
 * Draws vector annotations, text labels, and mosaic privacy redactions onto a target canvas.
 */
export function renderAnnotationsOnCanvas(
  canvas: HTMLCanvasElement,
  annotations: ImageAnnotationItem[],
): void {
  if (annotations.length === 0) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  const baseUnit = Math.max(1, Math.min(w, h) / 480);

  for (const item of annotations) {
    if (item.tool === 'pixelate') {
      const x1 = (item.x1 ?? 0) * w;
      const y1 = (item.y1 ?? 0) * h;
      const x2 = (item.x2 ?? 0) * w;
      const y2 = (item.y2 ?? 0) * h;
      const rx = Math.min(x1, x2);
      const ry = Math.min(y1, y2);
      const rw = Math.abs(x2 - x1);
      const rh = Math.abs(y2 - y1);
      if (rw >= 4 && rh >= 4) {
        const imgData = ctx.getImageData(0, 0, w, h);
        pixelateRgbaRegion(
          imgData.data,
          w,
          h,
          rx,
          ry,
          rw,
          rh,
          Math.max(8, item.size * 3.5 * baseUnit),
        );
        ctx.putImageData(imgData, 0, 0);
      }
      continue;
    }

    ctx.save();
    ctx.strokeStyle = item.color;
    ctx.fillStyle = item.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (item.tool === 'pen' || item.tool === 'highlighter') {
      const pts = item.points ?? [];
      if (pts.length > 0) {
        ctx.globalAlpha = item.tool === 'highlighter' ? 0.36 : 1;
        ctx.lineWidth = Math.max(2, item.size * (item.tool === 'highlighter' ? 5 : 1.5) * baseUnit);
        ctx.beginPath();
        ctx.moveTo(pts[0][0] * w, pts[0][1] * h);
        for (let i = 1; i < pts.length; i += 1) {
          ctx.lineTo(pts[i][0] * w, pts[i][1] * h);
        }
        if (pts.length === 1) {
          ctx.lineTo(pts[0][0] * w + 0.5, pts[0][1] * h + 0.5);
        }
        ctx.stroke();
      }
    } else if (item.tool === 'rect') {
      const x1 = (item.x1 ?? 0) * w;
      const y1 = (item.y1 ?? 0) * h;
      const x2 = (item.x2 ?? 0) * w;
      const y2 = (item.y2 ?? 0) * h;
      ctx.lineWidth = Math.max(2, item.size * 1.4 * baseUnit);
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else if (item.tool === 'ellipse') {
      const x1 = (item.x1 ?? 0) * w;
      const y1 = (item.y1 ?? 0) * h;
      const x2 = (item.x2 ?? 0) * w;
      const y2 = (item.y2 ?? 0) * h;
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const rx = Math.max(2, Math.abs(x2 - x1) / 2);
      const ry = Math.max(2, Math.abs(y2 - y1) / 2);
      ctx.lineWidth = Math.max(2, item.size * 1.4 * baseUnit);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (item.tool === 'arrow') {
      const x1 = (item.x1 ?? 0) * w;
      const y1 = (item.y1 ?? 0) * h;
      const x2 = (item.x2 ?? 0) * w;
      const y2 = (item.y2 ?? 0) * h;
      const lw = Math.max(2, item.size * 1.5 * baseUnit);
      const headLen = Math.max(10, lw * 3.8);
      const angle = Math.atan2(y2 - y1, x2 - x1);

      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - headLen * Math.cos(angle - Math.PI / 6),
        y2 - headLen * Math.sin(angle - Math.PI / 6),
      );
      ctx.lineTo(
        x2 - headLen * Math.cos(angle + Math.PI / 6),
        y2 - headLen * Math.sin(angle + Math.PI / 6),
      );
      ctx.closePath();
      ctx.fill();
    } else if (item.tool === 'text') {
      const label = (item.text ?? '').trim();
      if (label) {
        const px = (item.x1 ?? 0.5) * w;
        const py = (item.y1 ?? 0.5) * h;
        const fontPx = Math.max(14, Math.round((12 + item.size * 3.2) * baseUnit));
        ctx.font = `700 ${fontPx}px Inter, "Segoe UI", sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.lineWidth = Math.max(2, fontPx * 0.14);
        ctx.strokeStyle = item.color === '#18181b' ? '#ffffff' : 'rgba(15, 23, 42, 0.85)';
        ctx.strokeText(label, px, py);
        ctx.fillText(label, px, py);
      }
    }

    ctx.restore();
  }
}

/**
 * Executes the full offline Canvas pipeline: orient -> crop -> stretch/rotate/skew/filters -> perspective -> lens -> annotations -> rounded corners.
 */
export function renderTransformedImageToCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  state: ImageTransformState,
  options: { maxDimension?: number; extraDraftAnnotation?: ImageAnnotationItem | null } = {},
): HTMLCanvasElement {
  const maxDim = options.maxDimension ?? 1600;
  const oriented = renderOrientedSourceCanvas(
    source,
    state.quarterTurns,
    state.flipH,
    state.flipV,
    maxDim,
  );

  const sx = Math.max(0, Math.floor(state.crop.x * oriented.width));
  const sy = Math.max(0, Math.floor(state.crop.y * oriented.height));
  const sw = Math.max(2, Math.min(oriented.width - sx, Math.round(state.crop.w * oriented.width)));
  const sh = Math.max(2, Math.min(oriented.height - sy, Math.round(state.crop.h * oriented.height)));

  const stretchW = Math.max(2, Math.round(sw * (state.stretchX / 100)));
  const stretchH = Math.max(2, Math.round(sh * (state.stretchY / 100)));

  const angleRad = (state.fineAngle * Math.PI) / 180;
  const skewXRad = (Math.max(-42, Math.min(42, state.skewX)) * Math.PI) / 180;
  const skewYRad = (Math.max(-42, Math.min(42, state.skewY)) * Math.PI) / 180;
  const tanX = Math.tan(skewXRad);
  const tanY = Math.tan(skewYRad);
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);

  // Transform matrix product M = R(angle) * Skew(tanX, tanY)
  const a = cos + -sin * tanY;
  const b = sin + cos * tanY;
  const c = cos * tanX - sin;
  const d = sin * tanX + cos;

  const corners = [
    [-stretchW / 2, -stretchH / 2],
    [stretchW / 2, -stretchH / 2],
    [stretchW / 2, stretchH / 2],
    [-stretchW / 2, stretchH / 2],
  ];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const [cx, cy] of corners) {
    const tx = a * cx + c * cy;
    const ty = b * cx + d * cy;
    if (tx < minX) minX = tx;
    if (tx > maxX) maxX = tx;
    if (ty < minY) minY = ty;
    if (ty > maxY) maxY = ty;
  }

  const outW = Math.max(2, Math.min(2200, Math.ceil(maxX - minX)));
  const outH = Math.max(2, Math.min(2200, Math.ceil(maxY - minY)));

  let stageCanvas = document.createElement('canvas');
  stageCanvas.width = outW;
  stageCanvas.height = outH;
  const stageCtx = stageCanvas.getContext('2d');
  if (!stageCtx) return stageCanvas;

  stageCtx.save();
  stageCtx.filter = buildFilterString(state);
  stageCtx.translate(outW / 2, outH / 2);
  stageCtx.rotate(angleRad);
  stageCtx.transform(1, tanY, tanX, 1, 0, 0);
  stageCtx.drawImage(
    oriented,
    sx,
    sy,
    sw,
    sh,
    -stretchW / 2,
    -stretchH / 2,
    stretchW,
    stretchH,
  );
  stageCtx.restore();

  if (state.perspectiveX !== 0 || state.perspectiveY !== 0) {
    stageCanvas = applyTrapezoidWarp(stageCanvas, state.perspectiveX, state.perspectiveY);
  }

  if (state.lensDistort !== 0) {
    const lensCtx = stageCanvas.getContext('2d');
    if (lensCtx) {
      const imgData = lensCtx.getImageData(0, 0, stageCanvas.width, stageCanvas.height);
      const distorted = applyLensDistortionToRgba(
        imgData.data,
        stageCanvas.width,
        stageCanvas.height,
        state.lensDistort,
      );
      imgData.data.set(distorted);
      lensCtx.putImageData(imgData, 0, 0);
    }
  }

  if (state.annotations.length > 0 || options.extraDraftAnnotation) {
    const allAnnotations = options.extraDraftAnnotation
      ? [...state.annotations, options.extraDraftAnnotation]
      : state.annotations;
    renderAnnotationsOnCanvas(stageCanvas, allAnnotations);
  }

  if (state.borderRadius > 0) {
    const rCtx = stageCanvas.getContext('2d');
    if (rCtx) {
      const w = stageCanvas.width;
      const h = stageCanvas.height;
      const r = Math.min(w / 2, h / 2, (state.borderRadius / 100) * Math.min(w, h));
      rCtx.save();
      rCtx.globalCompositeOperation = 'destination-in';
      rCtx.beginPath();
      rCtx.moveTo(r, 0);
      rCtx.lineTo(w - r, 0);
      rCtx.quadraticCurveTo(w, 0, w, r);
      rCtx.lineTo(w, h - r);
      rCtx.quadraticCurveTo(w, h, w - r, h);
      rCtx.lineTo(r, h);
      rCtx.quadraticCurveTo(0, h, 0, h - r);
      rCtx.lineTo(0, r);
      rCtx.quadraticCurveTo(0, 0, r, 0);
      rCtx.closePath();
      rCtx.fillStyle = '#000000';
      rCtx.fill();
      rCtx.restore();
    }
  }

  return stageCanvas;
}

/**
 * Encodes an HTMLCanvasElement as a PNG Blob.
 */
export function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Falha ao gerar PNG editado.'));
      },
      'image/png',
    );
  });
}
