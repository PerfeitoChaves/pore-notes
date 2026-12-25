import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Breeze, PAGE_LIGHTS, PageLight, STILL, foldTones, type Air, type PageLightKind } from '../src/lib/pageLight.ts';
import {
  DEFAULT_READER_PREFS,
  READER_LIMITS,
  READER_PALETTES,
  mixHex,
  normalizeReaderPrefs,
  type ReaderPalette,
} from '../src/lib/readerPrefs.ts';

type RGB = [number, number, number];

const PHONE = [387, 861] as const;
const KINDS = PAGE_LIGHTS.map((l) => l.id);
/** Two moments of a strong wind, one blowing each way. */
const WINDY: Air[] = [
  { t: 1.3, force: 1, push: 1, run: 2 },
  { t: 2.9, force: 1, push: -1, run: 9 },
];

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as RGB;
const luminance = (c: RGB) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: RGB, b: RGB) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

function picture(kind: PageLightKind, dark: boolean, strength: number, air: Air = STILL, [w, h]: readonly [number, number] = PHONE) {
  const light = new PageLight(kind, w, h);
  const out = new Uint8ClampedArray(light.columns * light.rows * 4);
  light.paint(out, { dark, strength }, air);
  return out;
}

/** What a colour of the page becomes under one dot of the light, as `.book-light` lays it there. */
const under = (dot: RGB, alpha: number, dark: boolean) => (c: RGB) =>
  c.map((v, i) => (dark ? v + (dot[i] - v) * (alpha / 255) : (v * dot[i]) / 255)) as RGB;

/** The different dots of a picture: far fewer than all of them. */
function dots(out: Uint8ClampedArray): Array<{ dot: RGB; alpha: number }> {
  const seen = new Map<number, { dot: RGB; alpha: number }>();
  for (let i = 0; i < out.length; i += 4) {
    const key = ((out[i] << 24) | (out[i + 1] << 16) | (out[i + 2] << 8) | out[i + 3]) >>> 0;
    if (!seen.has(key)) seen.set(key, { dot: [out[i], out[i + 1], out[i + 2]], alpha: out[i + 3] });
  }
  return [...seen.values()];
}

/** The hardest spot of the page to read, over every dot of the light. */
function hardest(out: Uint8ClampedArray, palette: ReaderPalette, ink: string): number {
  let least = Infinity;
  for (const { dot, alpha } of dots(out)) {
    const lit = under(dot, alpha, palette.dark);
    least = Math.min(least, contrast(lit(rgb(ink)), lit(rgb(palette.bg))));
  }
  return least;
}

/** How bright a white page (or, in the dark, the glow over a black one) is at each dot, 0 to 1. */
const brightness = (out: Uint8ClampedArray, dark: boolean) =>
  dots(out).map(({ dot, alpha }) => luminance(under(dot, alpha, dark)(dark ? [0, 0, 0] : [255, 255, 255])));

describe('the papers of the reader', () => {
  it('let what is small and grey, and a link, be read, on the page and on a panel over it', () => {
    const hard = Object.entries(READER_PALETTES).flatMap(([name, { bg, fg, muted, link }]) => {
      const panel = mixHex(bg, fg, 0.06);
      // In a panel, the tabs and the chapter being read are on a shade more.
      return Object.entries({ 'grey on the page': [muted, bg], 'grey on a shade of a panel': [muted, mixHex(panel, fg, 0.08)], 'a link': [link, bg], 'a tool in use': [link, panel] })
        .map(([what, [ink, behind]]) => [what, contrast(rgb(ink), rgb(behind))] as const)
        .flatMap(([what, has]) => (has < 4.5 ? [`${name}: ${what} has ${has.toFixed(2)}`] : []));
    });
    assert.deepEqual(hard, []);
  });
});

describe('the light on the page', () => {
  it('leaves the words easy to read on every paper, at full strength and in the wind', () => {
    const hard: string[] = [];
    for (const [name, palette] of Object.entries(READER_PALETTES)) {
      for (const kind of KINDS) {
        for (const air of [STILL, ...WINDY]) {
          const out = picture(kind, palette.dark, 1, air);
          const words = hardest(out, palette, palette.fg);
          // The chapter and the page number are set small and grey, and are no worse off for it.
          const small = hardest(out, palette, palette.muted) / contrast(rgb(palette.muted), rgb(palette.bg));
          if (words < 5.5 || small < 0.6) hard.push(`${kind} on ${name}: ${words.toFixed(1)}:1, small print at ${small.toFixed(2)}`);
        }
      }
    }
    assert.deepEqual(hard, []);
  });

  it('falls in light and shadow, on light paper and on dark', () => {
    const { lightStrength } = DEFAULT_READER_PREFS;
    for (const kind of KINDS) {
      const day = brightness(picture(kind, false, lightStrength), false);
      assert.ok(Math.max(...day) > 0.86, `${kind}: the lit paper is still paper`);
      assert.ok(Math.min(...day) < 0.76, `${kind}: there is a shadow on it`);
      const night = brightness(picture(kind, true, lightStrength), true);
      assert.ok(Math.max(...night) > 0.006, `${kind}: a dark page is lit too`);
      assert.ok(Math.min(...night) < Math.max(...night) / 3, `${kind}: and not all of it`);
    }
  });

  it('is as strong as the reader wants it', () => {
    const [least, most] = READER_LIMITS.lightStrength;
    const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
    for (const kind of KINDS) {
      for (const dark of [false, true]) {
        const [soft, middle, strong] = [least, (least + most) / 2, most].map((s) => mean(brightness(picture(kind, dark, s), dark)));
        const grows = dark ? soft < middle && middle < strong : soft > middle && middle > strong;
        assert.ok(grows, `${kind}, ${dark ? 'dark' : 'light'} paper: ${[soft, middle, strong]}`);
      }
      assert.ok(picture(kind, true, 0).every((v, i) => i % 4 !== 3 || v === 0), 'with no strength there is no light');
      assert.ok(picture(kind, false, 0).every((v) => v === 255), 'nor shadow');
    }
  });

  it('moves with the air, and is at rest what it always was', () => {
    for (const kind of KINDS) {
      const light = new PageLight(kind, ...PHONE);
      const paint = (air?: Air) => {
        const out = new Uint8ClampedArray(light.columns * light.rows * 4);
        light.paint(out, { dark: false, strength: 1 }, air);
        return Buffer.from(out.buffer);
      };
      const rest = paint();
      const blown = WINDY.map(paint);
      // A lamp has nothing in it that the air can move.
      const still = blown.every((b) => b.equals(rest));
      assert.equal(still, !PAGE_LIGHTS.find((l) => l.id === kind)?.moves, `${kind} in the wind`);
      if (!still) assert.equal(blown[0].equals(blown[1]), false, `${kind} keeps moving`);
      assert.ok(paint({ ...STILL, t: 40 }).equals(rest), `${kind}: once the air is still, so is the light`);
      assert.ok(Buffer.from(picture(kind, false, 1).buffer).equals(rest), `${kind}: the same light every time`);
    }
  });

  it('flickers by a candle enough to be seen, and never flashes', () => {
    const FRAME = 1 / 30;
    for (const [paper, motion, least] of [
      ['#ffffff', 'turns', 0.05],
      ['#ffffff', 'always', 0.03],
      ['#000000', 'turns', 0.15],
      ['#000000', 'always', 0.08],
    ] as const) {
      const dark = paper === '#000000';
      const light = new PageLight('candle', 60, 80);
      const out = new Uint8ClampedArray(light.columns * light.rows * 4);
      /** How bright the paper is by the flame: the quarter of the page at the top right. */
      const seen = (air: Air) => {
        light.paint(out, { dark, strength: 1 }, air);
        let sum = 0;
        for (let row = 0; row < light.rows / 2; row++) {
          for (let column = light.columns >> 1; column < light.columns; column++) {
            const i = (row * light.columns + column) * 4;
            sum += luminance(under([out[i], out[i + 1], out[i + 2]], out[i + 3], dark)(rgb(paper)));
          }
        }
        return sum;
      };
      const rest = seen(STILL);
      const breeze = new Breeze(motion);
      if (motion === 'turns') breeze.blow(1);
      // Of a breeze that always blows, what it is once it has settled.
      else for (let t = 0; t < 5; t += FRAME) breeze.step(FRAME);
      const flame: number[] = [];
      for (let t = 0; t < 6; t += FRAME) {
        breeze.step(FRAME);
        flame.push(seen(breeze.air) / rest);
      }
      const how = `${motion}, on ${paper}: from ${Math.min(...flame).toFixed(3)} to ${Math.max(...flame).toFixed(3)}`;
      assert.ok(Math.min(...flame) < 1 - least && Math.min(...flame) > 0.75, how);
      assert.ok(Math.max(...flame) < 1.02, `${how}: the words were measured by a still flame`);
      const dips = flame.flatMap((v, i) => (v < flame[i - 1] && v <= flame[i + 1] ? [i * FRAME] : []));
      const most = Math.max(...dips.map((at) => dips.filter((dip) => dip >= at && dip < at + 1).length));
      assert.ok(most <= 3, `${how}: ${most} dips in a second`);
    }
  });

  it('is a small picture, whatever the size of the page', () => {
    for (const [w, h] of [PHONE, [861, 387], [1280, 800], [3840, 2160], [54, 40], [1, 1]] as const) {
      for (const kind of KINDS) {
        const { columns, rows } = new PageLight(kind, w, h);
        assert.ok(columns >= 1 && rows >= 1 && columns * rows < 50_000, `${kind} at ${w}×${h}: ${columns}×${rows}`);
        assert.ok(Math.abs(columns / rows / (w / h) - 1) < 0.05, `${kind} keeps the shape of ${w}×${h}`);
      }
    }
    const { columns } = new PageLight('sun', ...PHONE);
    assert.ok(PHONE[0] / columns < 3, 'fine enough for the edge of a leaf');
  });
});

describe('the air over the page', () => {
  const FRAME = 1 / 30;
  /** Lets `seconds` go by, and tells how the air was in each frame, until it is still. */
  const pass = (breeze: Breeze, seconds: number) => {
    const seen: Air[] = [];
    for (let t = 0; t < seconds; t += FRAME) {
      const moving = breeze.step(FRAME);
      seen.push({ ...breeze.air });
      if (!moving) break;
    }
    return seen;
  };

  it('is stirred by a turned page, and still again some seconds later', () => {
    for (const way of [1, -1] as const) {
      const breeze = new Breeze('turns');
      assert.equal(breeze.step(FRAME), false, 'nothing moves by itself');
      breeze.blow(way);
      const seen = pass(breeze, 20);
      const seconds = seen.length * FRAME;
      assert.ok(seconds > 3 && seconds < 8, `it moved for ${seconds} s`);
      assert.ok(seen.slice(0, 20).some((a) => a.force > 0.6), 'the page is felt at once');
      assert.ok(seen.every((a) => a.push * way >= 0) && seen.some((a) => a.push * way > 0.3), 'and it blows the way it was turned');
      assert.deepEqual([breeze.air.force, breeze.air.push], [0, 0]);
      assert.equal(breeze.step(FRAME), false);
      // It comes and goes softly: a leaf never jumps.
      let before: Air = STILL;
      for (const air of seen) {
        assert.ok(Math.abs(air.force - before.force) < 0.2 && Math.abs(air.push - before.push) < 0.2, `a jump: ${JSON.stringify([before, air])}`);
        assert.ok(air.t >= before.t && air.run >= before.run, 'nor goes back');
        before = air;
      }
    }
  });

  it('never moves for a reader who wants it still', () => {
    const breeze = new Breeze('still');
    breeze.blow(1);
    assert.equal(breeze.step(FRAME), false);
    assert.deepEqual(breeze.air, STILL);
  });

  it('can blow all the time, until nobody has turned a page for some minutes', () => {
    const breeze = new Breeze('always');
    const minute = pass(breeze, 60);
    assert.ok(minute.length > 59 / FRAME && minute.slice(60).every((a) => a.force > 0.1), 'with no page turned');
    assert.ok(Math.max(...minute.map((a) => a.force)) < 0.8, 'more softly than when one is');
    // So soft a breath needs few pictures, and spares the battery; a page turned needs them all.
    assert.ok(breeze.lasts > 50, `a new picture every ${breeze.lasts} ms`);
    breeze.blow(1);
    pass(breeze, 0.4);
    assert.ok(breeze.lasts < 36, `a new picture every ${breeze.lasts} ms`);
    const left = (pass(breeze, 600).length * FRAME) / 60;
    assert.ok(left > 1 && left < 5, `left alone, it goes on for ${left.toFixed(1)} minutes`);
    assert.deepEqual([breeze.air.force, breeze.air.push], [0, 0]);
    breeze.blow(1);
    assert.ok(pass(breeze, 30).length > 29 / FRAME, 'and the next page wakes it');
  });
});

describe('a leaf that turns in the light', () => {
  const warmth = ([red, , blue]: readonly number[]) => red - blue;

  it('throws a shadow of its colour', () => {
    assert.deepEqual(foldTones('none', false), { shade: [0, 0, 0], gleam: [255, 255, 255] });
    for (const kind of KINDS) {
      const { shade, gleam } = foldTones(kind, false);
      assert.ok(Math.max(...shade) < 90 && Math.min(...gleam) > 190, `${kind}: ${shade} and ${gleam}`);
      assert.ok([...shade, ...gleam].every((v) => Number.isInteger(v) && v >= 0 && v <= 255), `${kind}: ${shade} and ${gleam}`);
    }
    const of = (kind: PageLightKind) => warmth(foldTones(kind, false).shade);
    assert.ok(of('candle') > of('lamp') && of('lamp') > 20, 'by a flame it is brown');
    assert.ok(of('moon') < -20 && of('rain') < -10, 'and blue by the moon');
  });

  it('shines a little on dark paper, where no shadow is seen', () => {
    for (const kind of KINDS) assert.deepEqual(foldTones(kind, true).shade, [0, 0, 0]);
    const of = (kind: PageLightKind | 'none') => warmth(foldTones(kind, true).gleam);
    assert.equal(of('none'), 0);
    assert.ok(of('candle') > 100 && of('moon') < -50);
  });
});

describe('the reader’s choice of light', () => {
  it('is none until one is chosen', () => {
    assert.equal(DEFAULT_READER_PREFS.light, 'none');
    assert.equal(normalizeReaderPrefs({ theme: 'paper' }).light, 'none', 'nor for who read before there was any');
    assert.equal(normalizeReaderPrefs({ light: 'disco' }).light, 'none');
  });

  it('is kept, and brought back within bounds', () => {
    for (const light of KINDS) assert.equal(normalizeReaderPrefs({ light }).light, light);
    const [least, most] = READER_LIMITS.lightStrength;
    assert.equal(normalizeReaderPrefs({ lightStrength: 7 }).lightStrength, most);
    assert.equal(normalizeReaderPrefs({ lightStrength: 0 }).lightStrength, least);
    assert.equal(normalizeReaderPrefs({ lightMotion: 'always' }).lightMotion, 'always');
    assert.equal(normalizeReaderPrefs({ lightMotion: 'hurricane' }).lightMotion, 'turns');
  });
});
