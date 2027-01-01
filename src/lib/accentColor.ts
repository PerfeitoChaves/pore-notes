/** A colour that a person picks by turning a wheel: from `#rrggbb` to hue, and back. */

function parts(hex: string): { hue: number; saturation: number; lightness: number } {
  const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const lightness = (max + min) / 2;
  const range = max - min;
  if (range === 0) return { hue: 0, saturation: 0, lightness };
  const sixth = max === r ? ((g - b) / range + 6) % 6 : max === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { hue: sixth * 60, saturation: range / (1 - Math.abs(2 * lightness - 1)), lightness };
}

/** Where a colour stands in the wheel, from 0 (red) to 359. Greys stand at 0. */
export function accentHue(hex: string): number {
  return Math.round(parts(hex).hue) % 360;
}

/** The same colour in another hue. One with no colour to turn, or too near black or white to show it, gets some. */
export function withHue(hex: string, hue: number): string {
  const now = parts(hex);
  if (accentHue(hex) === hue && now.saturation > 0) return hex;
  const saturation = Math.max(now.saturation, 0.5);
  const lightness = Math.min(0.65, Math.max(0.35, now.lightness));
  const reach = saturation * Math.min(lightness, 1 - lightness);
  const channel = (n: number) => {
    const k = (n + hue / 30) % 12;
    return Math.round(255 * (lightness - reach * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0');
  };
  return `#${channel(0)}${channel(8)}${channel(4)}`;
}
