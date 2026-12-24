/**
 * The light a book is read by: the sun or the moon through a window with leaves
 * outside, rain running down the glass, a candle, a lamp. All of it is worked
 * out here, with no picture to load.
 *
 * A light is first a field of how much of it reaches each spot of the page, from
 * 0 (shadow) to 1. The field is far smaller than the page and is stretched over
 * it: shadows are soft, so nobody misses the dots in between, and it is quick
 * enough to paint while the leaves move.
 */

export type PageLightKind = 'sun' | 'moon' | 'rain' | 'candle' | 'lamp';
/** When the light moves: never, for some seconds after a page is turned, or all the time. */
export type LightMotion = 'still' | 'turns' | 'always';

export const PAGE_LIGHTS: ReadonlyArray<{ id: PageLightKind; label: string; moves: boolean }> = [
  { id: 'sun', label: 'Sol', moves: true },
  { id: 'moon', label: 'Luar', moves: true },
  { id: 'rain', label: 'Chuva', moves: true },
  { id: 'candle', label: 'Vela', moves: true },
  { id: 'lamp', label: 'Abajur', moves: false },
];

/** The air in the room, which is what moves the leaves, the flame and the drops. */
export interface Air {
  /** Seconds it has been moving for. */
  t: number;
  /** How hard it blows, 0 to 1. */
  force: number;
  /** Which way it leans on things, -1 to 1. */
  push: number;
  /** How far the drops have run down the glass, in seconds at full force. */
  run: number;
}

export const STILL: Readonly<Air> = { t: 0, force: 0, push: 0, run: 0 };

/** The most dots a light is painted with. */
const DOTS = 48_000;
/** Far leaves are a blur and a flame has no edges: this many times fewer dots, each way, do for them. */
const COARSE = 3;

const mix = (a: number, b: number, share: number) => a + (b - a) * share;
const smooth = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
/** From shadow to light across an edge `soft` px to each side of it. */
const edge = (d: number, soft: number) => smooth(d / (2 * soft) + 0.5);
/** How much a strip `half` px to each side hides at `d` px from its middle, once its edges are soft. */
const strip = (d: number, half: number, soft: number) => edge(d + half, soft) - edge(d - half, soft);
/** Light spreading from a point that hangs one `reach` over the page. */
const spread = (dx: number, dy: number, reach: number) => {
  const near = 1 / (1 + (dx * dx + dy * dy) / (reach * reach));
  return near * Math.sqrt(near);
};

/** The same "random" numbers every time, so a light is always the same light. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let z = Math.imul(state ^ (state >>> 15), state | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

/** Half a step up or down, dot by dot: without it a slow fade shows as rings, above all in the dark. */
const GRAIN = (() => {
  const random = seeded(3);
  return Float32Array.from({ length: 4093 }, () => (random() - 0.5) * 0.98);
})();

/** How wide a leaf is from its stalk (0) to its tip (64), of its widest. */
const LEAF = Float32Array.from({ length: 66 }, (_, i) => Math.sin(Math.PI * Math.pow(Math.min(1, i / 64), 0.72)));

/** How much light reaches each dot of the page. */
class Field {
  readonly light: Float32Array;
  readonly columns: number;
  readonly rows: number;
  /** The size of a dot on the page, px. */
  readonly dot: number;

  constructor(width: number, height: number, dot: number) {
    this.dot = dot;
    this.columns = Math.max(1, Math.round(width / dot));
    this.rows = Math.max(1, Math.round(height / dot));
    this.light = new Float32Array(this.columns * this.rows);
  }

  /** Calls `at` with every dot inside a box of the page: its place in the field, and on the page. */
  private within(x0: number, y0: number, x1: number, y1: number, at: (i: number, x: number, y: number) => void): void {
    const { columns, rows, dot } = this;
    const left = Math.max(0, Math.floor(x0 / dot));
    const right = Math.min(columns - 1, Math.floor(x1 / dot));
    const top = Math.max(0, Math.floor(y0 / dot));
    const bottom = Math.min(rows - 1, Math.floor(y1 / dot));
    for (let row = top; row <= bottom; row++) {
      for (let column = left; column <= right; column++) {
        at(row * columns + column, (column + 0.5) * dot, (row + 0.5) * dot);
      }
    }
  }

  fill(at: (x: number, y: number) => number): void {
    const { light, dot, columns, rows } = this;
    this.within(0, 0, columns * dot, rows * dot, (i, x, y) => {
      light[i] = at(x, y);
    });
  }

  /** The shadow of a leaf whose stalk meets it at (x, y). */
  leaf(x: number, y: number, angle: number, length: number, half: number, soft: number, dark: number): void {
    const { light } = this;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const reach = half + soft;
    const tipX = x + cos * length;
    const tipY = y + sin * length;
    this.within(Math.min(x, tipX) - reach, Math.min(y, tipY) - reach, Math.max(x, tipX) + reach, Math.max(y, tipY) + reach, (i, px, py) => {
      const along = ((px - x) * cos + (py - y) * sin) / length;
      if (along < 0 || along > 1) return;
      const place = along * 64;
      const n = Math.floor(place);
      const wide = half * mix(LEAF[n], LEAF[n + 1], place - n);
      light[i] *= 1 - dark * strip(Math.abs((py - y) * cos - (px - x) * sin), wide, soft);
    });
  }

  /** The shadow of a length of twig. */
  twig(x0: number, y0: number, x1: number, y1: number, half: number, soft: number, dark: number): void {
    const { light } = this;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const square = dx * dx + dy * dy;
    const reach = half + soft;
    this.within(Math.min(x0, x1) - reach, Math.min(y0, y1) - reach, Math.max(x0, x1) + reach, Math.max(y0, y1) + reach, (i, px, py) => {
      const along = ((px - x0) * dx + (py - y0) * dy) / square;
      if (along < 0 || along >= 1) return;
      light[i] *= 1 - dark * strip(Math.hypot(px - x0 - along * dx, py - y0 - along * dy), half, soft);
    });
  }

  /** A drop on the glass gathers the light: dark at its rim, bright within. */
  drop(x: number, y: number, radius: number): void {
    const { light } = this;
    const reach = radius * 1.7;
    this.within(x - reach, y - reach, x + reach, y + reach, (i, px, py) => {
      const dx = (px - x) / radius;
      const dy = (py - y) / radius;
      const body = smooth((1.35 - Math.hypot(dx, dy / 1.12)) / 0.8);
      const core = smooth((0.75 - Math.hypot(dx - 0.18, dy - 0.3)) / 0.7);
      light[i] = Math.min(1, light[i] * (1 - 0.4 * body * (1 - core)) + 0.34 * body * core);
    });
  }

  /** The wet path a drop leaves behind as it runs down to `y`. */
  trail(path: (y: number) => number, y: number, length: number, radius: number): void {
    const { light, dot, columns, rows } = this;
    const half = radius * 0.5;
    const soft = radius * 0.55;
    const from = Math.max(0, Math.floor((y - length) / dot));
    const to = Math.min(rows - 1, Math.floor(y / dot));
    for (let row = from; row <= to; row++) {
      const py = (row + 0.5) * dot;
      const middle = path(py);
      const fresh = Math.max(0, 1 - (y - py) / length);
      const left = Math.max(0, Math.floor((middle - radius * 2) / dot));
      const right = Math.min(columns - 1, Math.floor((middle + radius * 2) / dot));
      for (let column = left; column <= right; column++) {
        const d = (column + 0.5) * dot - middle;
        const i = row * columns + column;
        const rim = strip(Math.abs(d + half * 1.6), half * 0.5, soft);
        light[i] = Math.min(1, light[i] * (1 - 0.28 * rim * fresh) + 0.2 * strip(Math.abs(d), half, soft) * fresh * fresh);
      }
    }
  }

  /** Lays a coarser field over this one, smoothly: what of the light it lets by. */
  shade(coarse: Field): void {
    const { light, columns, rows } = this;
    // Between which two dots of the other each of these falls, and how near the second. Every row is alike.
    const between = (i: number, count: number, others: number) =>
      Math.max(0, Math.min(others - 1.001, ((i + 0.5) * others) / count - 0.5));
    const left = new Uint16Array(columns);
    const over = new Float32Array(columns);
    for (let column = 0; column < columns; column++) {
      const x = between(column, columns, coarse.columns);
      left[column] = x;
      over[column] = x - left[column];
    }
    const right = coarse.columns > 1 ? 1 : 0;
    for (let row = 0, i = 0; row < rows; row++) {
      const y = between(row, rows, coarse.rows);
      const above = Math.floor(y) * coarse.columns;
      const below = coarse.rows > 1 ? above + coarse.columns : above;
      const down = y - Math.floor(y);
      for (let column = 0; column < columns; column++, i++) {
        const at = left[column];
        light[i] *= mix(
          mix(coarse.light[above + at], coarse.light[above + at + right], over[column]),
          mix(coarse.light[below + at], coarse.light[below + at + right], over[column]),
          down,
        );
      }
    }
  }
}

interface Leaf {
  /** The joint of the branch it grows from. */
  joint: number;
  /** Its angle to the branch. */
  angle: number;
  length: number;
  half: number;
  phase: number;
}

interface BranchShape {
  x: number;
  y: number;
  /** Where it heads as it comes in, and how much it has turned by its tip. */
  angle: number;
  bend: number;
  length: number;
  joints: number;
  /** The length of its largest leaves, px. */
  leaf: number;
  soft: number;
  dark: number;
  /** How far the wind bends it. */
  gives: number;
  /** Half its thickness; none when it is too far to be made out. */
  wood?: number;
}

type Branch = BranchShape & { leaves: Leaf[]; phase: number };

function grow(shape: BranchShape, random: () => number): Branch {
  const leaves: Leaf[] = [];
  for (let joint = 1; joint <= shape.joints; joint++) {
    // Leaves alternate along a twig; a far branch is thick with them; and one ends it.
    const sides = joint === shape.joints ? [0] : shape.wood ? [joint % 2 ? 1 : -1] : [1, -1];
    for (const side of sides) {
      const length = shape.leaf * mix(1.08, 0.66, joint / shape.joints) * mix(0.84, 1.16, random());
      leaves.push({
        joint,
        angle: side * mix(0.62, 1.05, random()),
        length,
        half: length * mix(0.16, 0.215, random()),
        phase: random() * 6.28,
      });
    }
  }
  return { ...shape, leaves, phase: random() * 6.28 };
}

/** Lays a branch's shadow, bent as the air has it. */
function sway(field: Field, branch: Branch, { t, force, push }: Air): void {
  const { joints, soft, dark, phase } = branch;
  const step = branch.length / joints;
  let { x, y, angle } = branch;
  let next = 0;
  for (let joint = 0; joint <= joints; joint++) {
    const out = joint / joints;
    for (; next < branch.leaves.length && branch.leaves[next].joint === joint; next++) {
      const leaf = branch.leaves[next];
      const flutter = force * 0.34 * mix(0.4, 1, out) * Math.sin(t * 5.2 + leaf.phase);
      const at = angle + leaf.angle + flutter;
      const stalk = branch.leaf * 0.1;
      field.leaf(x + Math.cos(at) * stalk, y + Math.sin(at) * stalk, at, leaf.length, leaf.half, soft, dark);
    }
    if (joint === joints) return;
    const swing = Math.sin(t * 1.9 + phase) + 0.45 * Math.sin(t * 3.3 + phase * 2 + joint * 0.35);
    angle = branch.angle + branch.bend * out * out + branch.gives * out * (push * 0.9 + force * 0.8 * swing);
    const toX = x + Math.cos(angle) * step;
    const toY = y + Math.sin(angle) * step;
    if (branch.wood) field.twig(x, y, toX, toY, branch.wood * mix(1.2, 0.55, out), soft * 0.8, dark);
    x = toX;
    y = toY;
  }
}

interface Runner {
  x: number;
  from: number;
  radius: number;
  /** px a second at full force. */
  speed: number;
  sway: number;
  phase: number;
  trail: number;
}

type Colour = readonly [number, number, number];

/** On light paper the light multiplies the page: what it leaves of it where it falls, and in the shadow. */
const BY_DAY: Record<PageLightKind, readonly [Colour, Colour]> = {
  sun: [[1, 0.984, 0.935], [0.745, 0.745, 0.775]],
  moon: [[0.895, 0.93, 0.985], [0.665, 0.71, 0.81]],
  rain: [[0.965, 0.985, 1], [0.7, 0.755, 0.805]],
  candle: [[1, 0.935, 0.785], [0.8, 0.655, 0.5]],
  lamp: [[1, 0.965, 0.865], [0.76, 0.685, 0.58]],
};

/** On dark paper it is a glow over the page: its colour, and how much of it at the most. */
const BY_NIGHT: Record<PageLightKind, readonly [Colour, number]> = {
  sun: [[255, 206, 138], 0.18],
  moon: [[168, 196, 255], 0.15],
  rain: [[168, 200, 226], 0.16],
  candle: [[255, 160, 78], 0.23],
  lamp: [[255, 192, 118], 0.2],
};

/**
 * What this light does to a leaf of paper as it folds: the colour of the shadow it throws, and of
 * the gleam where it bends towards the light.
 */
export function foldTones(kind: PageLightKind | 'none', dark: boolean): { shade: Colour; gleam: Colour } {
  if (kind === 'none') return { shade: [0, 0, 0], gleam: [255, 255, 255] };
  if (dark) return { shade: [0, 0, 0], gleam: BY_NIGHT[kind][0] };
  const [lit, shadow] = BY_DAY[kind];
  // As deep as it goes without losing its colour: what every colour of it has in common is left out.
  const common = Math.min(...shadow);
  const [red, green, blue] = shadow.map((left) => Math.round(255 * (left - common)));
  return { shade: [red, green, blue], gleam: [Math.round(255 * lit[0]), Math.round(255 * lit[1]), Math.round(255 * lit[2])] };
}

export class PageLight {
  readonly kind: PageLightKind;
  private readonly width: number;
  private readonly height: number;
  /** A length in proportion to the page: 1 px on a phone. */
  private readonly unit: number;
  private readonly field: Field;
  /** What of the light never moves. */
  private readonly rest: Float32Array;
  /** What needs few dots: it is worked out here, and then laid over the field. */
  private coarse: Field | null = null;
  private farBranches: Branch[] = [];
  private branches: Branch[] = [];
  private runners: Runner[] = [];

  constructor(kind: PageLightKind, width: number, height: number) {
    this.kind = kind;
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    const size = Math.sqrt(this.width * this.height);
    this.unit = size / 577;
    const dot = Math.max(1, size / Math.sqrt(DOTS));
    this.field = new Field(this.width, this.height, dot);
    if (kind === 'sun' || kind === 'moon') {
      this.window();
      this.foliage(seeded(kind === 'sun' ? 7 : 19));
    } else if (kind === 'rain') this.wetGlass(seeded(5));
    else if (kind === 'lamp') this.shade();
    else this.field.light.fill(1);
    if (kind !== 'rain' && kind !== 'lamp') this.coarse = new Field(this.width, this.height, dot * COARSE);
    this.rest = this.field.light.slice();
  }

  get columns(): number {
    return this.field.columns;
  }

  get rows(): number {
    return this.field.rows;
  }

  /**
   * The panes of a window, laid down on the page by a low light: its uprights
   * lean and its crossbars climb. The far end of a shadow is softer than the
   * near one, as shadows are.
   */
  private window(): void {
    const { width, height, unit } = this;
    const [lean, climb] = [0.4, 0.17];
    const upright = { x: Math.sin(lean), y: Math.cos(lean) };
    const cross = { x: Math.cos(climb), y: -Math.sin(climb) };
    const area = cross.x * upright.y - cross.y * upright.x;

    // Panes of much the same size on any page, enough of them to light all of it but the corners.
    const panes = (from: number, to: number, size: number, bar: number) => {
      const count = Math.max(2, Math.round((to - from) / size));
      const pane = (to - from - bar * (count - 1)) / count;
      const starts = Array.from({ length: count }, (_, i) => from + i * (pane + bar));
      return (at: number, soft: number) => {
        let lit = 0;
        for (const start of starts) lit += edge(at - start, soft) * edge(start + pane - at, soft);
        return Math.min(1, lit);
      };
    };
    const across = panes(0, width * 1.18, 225 * unit, 17 * unit);
    const down = panes(-0.1 * height, 1.034 * height + 0.115 * width, 265 * unit, 22 * unit);
    const left = -0.16 * width - upright.x * height * 0.5;
    const top = -0.02 * height;

    this.field.fill((px, py) => {
      const x = px - left;
      const y = py - top;
      const deep = py / height;
      const soft = mix(4.5, 12, deep) * unit;
      return (
        across((x * upright.y - y * upright.x) / area, soft) *
        down((y * cross.x - x * cross.y) / area, soft) *
        mix(1, 0.9, deep)
      );
    });
  }

  /** What grows outside the window: soft masses far from it, and twigs by the glass whose leaves can be told apart. */
  private foliage(random: () => number): void {
    const { width, height, unit } = this;
    const mass = (x: number, y: number, angle: number, length: number, joints: number) =>
      grow({
        x, y, angle, length: length * unit, joints,
        bend: mix(-0.3, 0.4, random()), leaf: 95 * unit, soft: 17 * unit, dark: 0.42, gives: 0.1,
      }, random);
    for (let i = 0; i < 5; i++) {
      this.farBranches.push(mass(width * mix(0.62, 1.12, random()), height * mix(-0.08, 0.1, random()), mix(1.7, 2.7, random()), 210, 6));
    }
    for (let i = 0; i < 3; i++) {
      this.farBranches.push(mass(width * mix(-0.12, 0.02, random()), height * mix(0.78, 1.04, random()), mix(-1, -0.2, random()), 190, 5));
    }
    const twig = (x: number, y: number, angle: number, bend: number, length: number, joints: number, leaf: number, soft: number, dark: number) =>
      grow({ x, y, angle, bend, length: length * unit, joints, leaf: leaf * unit, soft: soft * unit, dark, gives: 0.22, wood: 2 * unit }, random);
    this.branches = [
      twig(width + 26 * unit, height * 0.015, 2.62, -0.62, 300, 11, 60, 5.2, 0.86),
      twig(width + 30 * unit, height * 0.1, 2.36, -0.72, 235, 9, 54, 5.8, 0.82),
      twig(-26 * unit, height * 0.83, -0.42, 0.72, 205, 8, 52, 7.4, 0.74),
    ];
  }

  /** A grey sky through wet glass: hardly a shadow of the window, and drops all over it. */
  private wetGlass(random: () => number): void {
    const { width, height, unit, field } = this;
    const soft = 26 * unit;
    field.fill((x, y) => {
      const away = Math.hypot((x - width * 0.25) / (width * 1.25), (y - height * 0.12) / (height * 1.1));
      const upright = strip(Math.abs(x - y * 0.12 - width * 0.46), 15 * unit, soft);
      const crossbar = strip(Math.abs(y + x * 0.05 - height * 0.44), 15 * unit, soft);
      return mix(0.88, 0.42, smooth(away)) * (1 - 0.62 * upright) * (1 - 0.5 * crossbar);
    });
    for (let i = 0; i < 150; i++) {
      // Many small, few large.
      const radius = mix(3.6, 12.5, Math.pow(random(), 3.2)) * unit;
      field.drop(width * random(), height * random(), radius);
    }
    const lanes = 8;
    for (let lane = 0; lane < lanes; lane++) {
      this.runners.push({
        x: (width * (lane + mix(0.2, 0.8, random()))) / lanes,
        from: height * mix(-0.1, 0.9, random()),
        radius: mix(7.5, 11.5, random()) * unit,
        speed: mix(34, 90, random()) * unit,
        sway: mix(3, 8, random()) * unit,
        phase: random() * 6.28,
        trail: mix(130, 300, random()) * unit,
      });
    }
  }

  /** The pool of light a lampshade lets down. */
  private shade(): void {
    const { width, height, unit, field } = this;
    const pool = 0.62 * Math.sqrt(width * height) + 40 * unit;
    field.fill((x, y) => {
      const dx = x - width * 0.6;
      const dy = (y - height * 0.26) / 1.22;
      const lit = spread(dx, dy, pool * 1.05);
      return mix(0.04 + 0.2 * lit, 0.16 + 0.84 * lit, edge(pool * 1.02 - Math.hypot(dx, dy), pool * 0.12));
    });
  }

  /** The field as the air has it now. */
  private fall(air: Air): Float32Array {
    const { width, height, unit, field, coarse } = this;
    const { t, force, push, run } = air;
    field.light.set(this.rest);
    if (coarse && this.kind === 'candle') {
      // The flame leans and gutters, and all the light there is goes with it. It only ever loses
      // light, and slowly enough never to flash.
      const x = width * 0.9 + unit * (push * 22 + force * (16 * Math.sin(t * 2.1) + 10 * Math.sin(t * 5.3 + 1)));
      const y = height * -0.03 + unit * force * 12 * Math.sin(t * 3.7);
      const lost = force * (1 - (Math.sin(t * 3.1) + Math.sin(t * 7.9) + 0.5 * Math.sin(t * 12.7 + 2)) / 2.5);
      const reach = 0.86 * Math.sqrt(width * height) * (1 - 0.05 * lost);
      const flame = 1 - 0.13 * lost;
      coarse.fill((px, py) => flame * spread(px - x, py - y, reach));
    } else if (coarse) {
      coarse.light.fill(1);
      for (const branch of this.farBranches) sway(coarse, branch, air);
    }
    if (coarse) field.shade(coarse);
    for (const branch of this.branches) sway(field, branch, air);
    for (const { x, from, radius, speed, sway: wide, phase, trail } of this.runners) {
      // Out at the bottom, back in at the top.
      const round = height * 1.25 + trail;
      const y = ((from + run * speed + round) % round) - height * 0.05;
      const path = (at: number) =>
        x + wide * (Math.sin(at / (58 * unit) + phase) + 0.5 * Math.sin(at / (23 * unit) + phase * 3));
      field.trail(path, y, trail, radius);
      field.drop(path(y), y, radius);
    }
    return field.light;
  }

  /**
   * Paints the light into `out`, four bytes a dot. On light paper the picture is
   * meant to multiply the page; on dark paper, to lie over it (`.book-light`).
   */
  paint(out: Uint8ClampedArray, look: { dark: boolean; strength: number }, air: Air = STILL): void {
    const light = this.fall(air);
    const { columns, rows } = this;
    const { dark, strength } = look;
    // The moon looks in from the other side.
    const mirrored = this.kind === 'moon';
    const [glow, most] = BY_NIGHT[this.kind];
    const [lit, shadow] = BY_DAY[this.kind];
    // On light paper, each colour of a dot in the shadow, and what the light adds to it.
    const [red, green, blue] = shadow.map((left) => 255 * (1 - strength * (1 - left)));
    const [toRed, toGreen, toBlue] = shadow.map((left, i) => 255 * strength * (lit[i] - left));
    // On dark paper, the colour of the glow is the same all over, and the light is how much of it there is.
    const tint = (glow[2] << 16) | (glow[1] << 8) | glow[0];
    // A dot is written whole, not a colour at a time: this runs for every one of them, many times a second.
    const dots = new Uint32Array(out.buffer, out.byteOffset, columns * rows);
    for (let row = 0, i = 0, g = 0; row < rows; row++) {
      const last = 2 * row * columns + columns - 1;
      for (let column = 0; column < columns; column++, i++) {
        const l = light[mirrored ? last - i : i];
        // Half a step more, for what follows only ever rounds down.
        const grain = GRAIN[g] + 0.5;
        if (++g === GRAIN.length) g = 0;
        dots[i] = dark
          ? ((255 * most * strength * l + grain) << 24) | tint
          : (255 << 24) | ((blue + toBlue * l + grain) << 16) | ((green + toGreen * l + grain) << 8) | (red + toRed * l + grain);
      }
    }
  }
}

/** Seconds for a gust to lose most of itself, and for things to feel it. */
const GUST = 1.25;
const FELT = 0.22;
/** With no page turned for this long (s), a breeze that always blows dies down: the reader left. */
const LEFT_ALONE = 180;

/** Moves the air: a page turned stirs it, and it settles. */
export class Breeze {
  readonly air: Air = { ...STILL };
  private readonly motion: LightMotion;
  private gust = 0;
  private way: 1 | -1 = 1;
  private alone = 0;

  constructor(motion: LightMotion) {
    this.motion = motion;
  }

  blow(way: 1 | -1): void {
    if (this.motion === 'still') return;
    this.gust = 1;
    this.way = way;
    this.alone = 0;
  }

  /** How long (ms) a picture of this air will do. A breath hardly moves a thing: painted seldom, it spares the battery. */
  get lasts(): number {
    return this.motion === 'always' && this.air.force < 0.45 ? 64 : 32;
  }

  /** Lets `seconds` go by; false once the air is still and there is nothing more to draw. */
  step(seconds: number): boolean {
    const { air } = this;
    if (this.motion === 'still') return false;
    this.gust *= Math.exp(-seconds / GUST);
    this.alone += seconds;
    const always = this.motion === 'always' && this.alone < LEFT_ALONE;
    const breath = always ? 0.28 + 0.13 * Math.sin(air.t * 0.41) * Math.sin(air.t * 0.23 + 1) : 0;
    const force = Math.max(this.gust, breath);
    if (force < 0.01 && air.force < 0.01) {
      air.force = 0;
      air.push = 0;
      return false;
    }
    const felt = 1 - Math.exp(-seconds / FELT);
    air.force += (force - air.force) * felt;
    air.push += (this.gust * this.way - air.push) * felt;
    air.t += seconds;
    air.run += air.force * seconds;
    return true;
  }
}
