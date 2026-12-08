/**
 * Galaxy view of the knowledge graph: physics, seeding and the canvas art
 * (sky, background stars, star/spike/nebula sprites).
 *
 * Each top-level folder is a constellation with its own star color and nebula;
 * notes without a folder sit in the galactic core.
 */

export type Rgb = readonly [number, number, number];

/** Star colors for constellations, loosely after real star/nebula colors. */
export const CONSTELLATION_COLORS: readonly Rgb[] = [
  [126, 168, 255], // azul (estrela tipo B)
  [255, 204, 120], // dourado (tipo G)
  [255, 138, 168], // rosa (nebulosa de emissão)
  [104, 226, 206], // turquesa
  [190, 150, 255], // violeta
  [255, 160, 98], // laranja (tipo K)
  [162, 234, 140], // verde-claro
  [158, 216, 255], // azul-gelo
];
export const CORE_STAR_COLOR: Rgb = [238, 240, 255];
export const LOCKED_STAR_COLOR: Rgb = [150, 140, 178];
const CORE_GLOW_COLOR: Rgb = [255, 214, 170];

export function rgba(c: Rgb, a: number): string {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}

/** FNV-1a: stable per-id randomness (twinkle phase, jitter) that survives reloads. */
export function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function unitHash(s: string): number {
  return hashString(s) / 4294967296;
}

export function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface FolderLike {
  id: string;
  parentId: string | null;
}

/** Top-level folder (constellation) that contains `folderId`; null when it no longer exists. */
export function rootFolderId(
  folderId: string | null,
  folderById: Map<string, FolderLike>,
): string | null {
  let cur = folderId ? folderById.get(folderId) : undefined;
  if (!cur) return null;
  const seen = new Set<string>();
  while (cur.parentId && !seen.has(cur.id)) {
    const parent = folderById.get(cur.parentId);
    if (!parent) break;
    seen.add(cur.id);
    cur = parent;
  }
  return cur.id;
}

// ---------------------------------------------------------------------------
// Physics
// ---------------------------------------------------------------------------

export interface GalaxyBody {
  id: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Constellation id, or null for the galactic core. */
  group: string | null;
}

export interface GalaxyLink {
  a: GalaxyBody;
  b: GalaxyBody;
  rest: number;
}

export const LINK_REST = { subpage: 70, wikilink: 105 } as const;

const GRAVITY = 0.004;
const COHESION = 0.022;
/** Each constellation (and the core) pushes other constellations' stars away. */
const GROUP_REPULSION = 900;
const REPULSION = 2400;
const REPULSION_RANGE_SQ = 120_000;
const SPRING = 0.03;
/** Links between constellations are longer and looser: bridges, not glue. */
const CROSS_SPRING = 0.3;
const CROSS_REST = 2;
const DAMPING = 0.82;
const CORE_KEY = '\u0000core';

/**
 * One step of the force layout, scaled by `energy` (1 = hot, 0 = settled):
 * stars repel, links pull to their rest length, constellations hold together
 * and keep apart from each other, and everything drifts gently to the center.
 */
export function stepGalaxy(
  bodies: GalaxyBody[],
  links: GalaxyLink[],
  energy: number,
  dragged: GalaxyBody | null = null,
): void {
  const centroids = new Map<string, { x: number; y: number; n: number }>();
  for (const b of bodies) {
    const key = b.group ?? CORE_KEY;
    const c = centroids.get(key);
    if (c) {
      c.x += b.x;
      c.y += b.y;
      c.n += 1;
    } else {
      centroids.set(key, { x: b.x, y: b.y, n: 1 });
    }
  }
  for (const c of centroids.values()) {
    c.x /= c.n;
    c.y /= c.n;
  }
  const centroidList = [...centroids.entries()];

  const n = bodies.length;
  const rep = REPULSION * energy;
  for (let i = 0; i < n; i += 1) {
    const a = bodies[i];
    a.vx -= a.x * GRAVITY * energy;
    a.vy -= a.y * GRAVITY * energy;
    if (a.group) {
      const c = centroids.get(a.group);
      if (c && c.n > 1) {
        a.vx += (c.x - a.x) * COHESION * energy;
        a.vy += (c.y - a.y) * COHESION * energy;
      }
      for (const [key, other] of centroidList) {
        if (key === a.group) continue;
        const dx = a.x - other.x;
        const dy = a.y - other.y;
        const distSq = Math.max(100, dx * dx + dy * dy);
        const f = (GROUP_REPULSION * other.n * energy) / distSq / Math.sqrt(distSq);
        a.vx += dx * f;
        a.vy += dy * f;
      }
    }
    for (let j = i + 1; j < n; j += 1) {
      const b = bodies[j];
      let dx = b.x - a.x;
      let dy = b.y - a.y;
      let distSq = dx * dx + dy * dy;
      if (distSq < 1) {
        dx = 0.7;
        dy = -0.5;
        distSq = 1;
      }
      if (distSq < REPULSION_RANGE_SQ) {
        const invDist = 1 / Math.sqrt(distSq);
        const f = rep / distSq;
        const fx = dx * invDist * f;
        const fy = dy * invDist * f;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }
  }

  for (const link of links) {
    const dx = link.b.x - link.a.x;
    const dy = link.b.y - link.a.y;
    const dist = Math.hypot(dx, dy) || 1;
    const cross = link.a.group !== null && link.b.group !== null && link.a.group !== link.b.group;
    const pull = cross
      ? (dist - link.rest * CROSS_REST) * SPRING * CROSS_SPRING * energy
      : (dist - link.rest) * SPRING * energy;
    const fx = (dx / dist) * pull;
    const fy = (dy / dist) * pull;
    link.a.vx += fx;
    link.a.vy += fy;
    link.b.vx -= fx;
    link.b.vy -= fy;
  }

  for (const b of bodies) {
    if (b === dragged) {
      b.vx = 0;
      b.vy = 0;
      continue;
    }
    b.vx *= DAMPING;
    b.vy *= DAMPING;
    b.x += b.vx;
    b.y += b.vy;
  }
}

/** How many layout steps to run before the first frame, so the galaxy opens already formed. */
export function warmupSteps(count: number): number {
  if (count <= 1) return 0;
  return Math.max(8, Math.min(160, Math.floor(15_000_000 / (count * count))));
}

/**
 * Initial positions: constellations placed around the core like spiral arms,
 * each one a small sunflower spiral of its stars; core stars at the center.
 */
export function seedGalaxy(
  stars: { id: string; group: string | null }[],
): Map<string, { x: number; y: number }> {
  const members = new Map<string | null, string[]>();
  for (const s of stars) {
    const list = members.get(s.group);
    if (list) list.push(s.id);
    else members.set(s.group, [s.id]);
  }
  const groups = [...members.keys()]
    .filter((g): g is string => g !== null)
    .sort((a, b) => (members.get(b)?.length ?? 0) - (members.get(a)?.length ?? 0));
  const ring = groups.length > 1 ? 90 * Math.sqrt(groups.length) : 0;

  const out = new Map<string, { x: number; y: number }>();
  const place = (ids: string[], cx: number, cy: number) => {
    ids.forEach((id, j) => {
      const angle = j * 2.39996 + unitHash(id) * 0.6;
      const r = 13 * Math.sqrt(j + 0.5);
      out.set(id, { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r });
    });
  };
  groups.forEach((g, i) => {
    const angle = (i / groups.length) * Math.PI * 2 + 0.35;
    place(members.get(g) ?? [], Math.cos(angle) * ring, Math.sin(angle) * ring * 0.8);
  });
  place(members.get(null) ?? [], 0, 0);
  return out;
}

// ---------------------------------------------------------------------------
// Canvas art
// ---------------------------------------------------------------------------

const spriteCache = new Map<string, HTMLCanvasElement>();

function cachedSprite(key: string, size: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const hit = spriteCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) paint(ctx);
  spriteCache.set(key, canvas);
  return canvas;
}

/** Glowing star: white-hot core fading through its color. Draw at 7× the star radius. */
export function starSprite(c: Rgb): HTMLCanvasElement {
  return cachedSprite(`star:${c.join(',')}`, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.1, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.24, rgba(c, 0.85));
    g.addColorStop(0.45, rgba(c, 0.28));
    g.addColorStop(0.7, rgba(c, 0.07));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

/** Four-point diffraction spikes for bright stars (hubs, pinned, current). */
export function spikeSprite(c: Rgb): HTMLCanvasElement {
  return cachedSprite(`spike:${c.join(',')}`, 128, (ctx) => {
    ctx.translate(64, 64);
    const ray = (length: number, alpha: number) => {
      const g = ctx.createLinearGradient(-length, 0, length, 0);
      g.addColorStop(0, rgba(c, 0));
      g.addColorStop(0.5, `rgba(255,255,255,${alpha})`);
      g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g;
      ctx.fillRect(-length, -0.75, length * 2, 1.5);
    };
    ray(64, 0.9);
    ctx.rotate(Math.PI / 2);
    ray(64, 0.9);
    ctx.rotate(Math.PI / 4);
    ray(30, 0.35);
    ctx.rotate(Math.PI / 2);
    ray(30, 0.35);
  });
}

/** Soft gas cloud behind a constellation. */
export function nebulaSprite(c: Rgb): HTMLCanvasElement {
  return cachedSprite(`nebula:${c.join(',')}`, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, rgba(c, 0.2));
    g.addColorStop(0.4, rgba(c, 0.085));
    g.addColorStop(0.75, rgba(c, 0.025));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

export const CORE_GLOW = CORE_GLOW_COLOR;

function prepare(canvas: HTMLCanvasElement, w: number, h: number, dpr: number) {
  canvas.width = Math.max(1, Math.floor(w * dpr));
  canvas.height = Math.max(1, Math.floor(h * dpr));
  const ctx = canvas.getContext('2d');
  ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return ctx;
}

const STAR_TINTS: Rgb[] = [
  [255, 255, 255],
  [255, 255, 255],
  [255, 255, 255],
  [200, 215, 255],
  [255, 228, 196],
];

/** Static sky: deep-space gradient, a Milky Way band with its own dust, distant nebulae. */
export function paintSky(canvas: HTMLCanvasElement, w: number, h: number, dpr: number): void {
  const ctx = prepare(canvas, w, h, dpr);
  if (!ctx) return;
  const rnd = mulberry32(11);

  const base = ctx.createRadialGradient(w * 0.55, h * 0.45, 0, w * 0.55, h * 0.45, Math.hypot(w, h) * 0.68);
  base.addColorStop(0, '#10173a');
  base.addColorStop(0.45, '#080b1e');
  base.addColorStop(1, '#020309');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  const clouds: Rgb[] = [
    [96, 64, 190],
    [40, 96, 180],
    [170, 60, 140],
    [30, 120, 150],
  ];
  for (const c of clouds) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = (0.18 + rnd() * 0.22) * Math.max(w, h);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(c, 0.11));
    g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }

  // Milky Way: a soft diagonal haze, denser with faint stars along its spine.
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-0.42);
  const bandH = Math.max(w, h) * 0.34;
  const band = ctx.createLinearGradient(0, -bandH / 2, 0, bandH / 2);
  band.addColorStop(0, 'rgba(110,120,255,0)');
  band.addColorStop(0.35, 'rgba(120,130,255,0.045)');
  band.addColorStop(0.5, 'rgba(206,176,255,0.085)');
  band.addColorStop(0.65, 'rgba(255,176,206,0.04)');
  band.addColorStop(1, 'rgba(255,176,206,0)');
  ctx.fillStyle = band;
  ctx.fillRect(-w * 1.5, -bandH / 2, w * 3, bandH);
  const bandStars = Math.round((w * h) / 2600);
  for (let i = 0; i < bandStars; i += 1) {
    const u = (rnd() - 0.5) * Math.hypot(w, h);
    const v = (rnd() + rnd() + rnd() - 1.5) * bandH * 0.22;
    ctx.fillStyle = rgba(STAR_TINTS[i % STAR_TINTS.length], 0.15 + rnd() * 0.45);
    ctx.beginPath();
    ctx.arc(u, v, 0.25 + rnd() * 0.55, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  const vignette = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.35, w / 2, h / 2, Math.hypot(w, h) * 0.6);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,6,0.55)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
}

/** Uniform distant stars; tiled with parallax while panning. */
export function paintStarLayer(canvas: HTMLCanvasElement, w: number, h: number, dpr: number, seed: number): void {
  const ctx = prepare(canvas, w, h, dpr);
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const rnd = mulberry32(seed);
  const count = Math.round((w * h) / 1500);
  for (let i = 0; i < count; i += 1) {
    const big = rnd() > 0.93;
    ctx.fillStyle = rgba(STAR_TINTS[Math.floor(rnd() * STAR_TINTS.length)], big ? 0.55 + rnd() * 0.4 : 0.2 + rnd() * 0.5);
    ctx.beginPath();
    ctx.arc(rnd() * w, rnd() * h, big ? 0.8 + rnd() * 0.6 : 0.3 + rnd() * 0.45, 0, Math.PI * 2);
    ctx.fill();
  }
}

export interface Twinkler {
  x: number;
  y: number;
  r: number;
  phase: number;
  speed: number;
  color: Rgb;
}

/** A few brighter background stars that twinkle. */
export function makeTwinklers(w: number, h: number, seed: number): Twinkler[] {
  const rnd = mulberry32(seed);
  const count = Math.min(90, Math.round((w * h) / 22_000));
  return Array.from({ length: count }, (_, i) => ({
    x: rnd() * w,
    y: rnd() * h,
    r: 0.6 + rnd() * 1.1,
    phase: rnd() * Math.PI * 2,
    speed: 0.6 + rnd() * 1.6,
    color: STAR_TINTS[i % STAR_TINTS.length],
  }));
}
