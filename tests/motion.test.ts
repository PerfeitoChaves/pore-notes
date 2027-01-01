import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import {
  CSS_SPRINGS,
  SPRINGS,
  motionTokens,
  settleTime,
  springCurve,
  springMotion,
} from '../src/lib/motion/spring.ts';

function peak(spec: { damping: number; response: number }, v0 = 0): number {
  const motion = springMotion(spec, v0);
  let best = 0;
  for (let t = 0; t < 3; t += 0.0005) best = Math.max(best, motion.position(t));
  return best;
}

/** Evaluates a CSS linear() easing at input progress x (0..1). */
function evalLinear(easing: string, x: number): number {
  const body = easing.slice('linear('.length, -1);
  const stops = body.split(',').map((part, i, all) => {
    const [value, pct] = part.trim().split(/\s+/);
    const at = pct ? parseFloat(pct) / 100 : i === 0 ? 0 : i === all.length - 1 ? 1 : NaN;
    return [at, parseFloat(value)] as const;
  });
  for (let i = 1; i < stops.length; i += 1) {
    const [x1, y1] = stops[i];
    const [x0, y0] = stops[i - 1];
    if (x <= x1) return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return 1;
}

describe('spring physics', () => {
  it('starts at 0 with the given speed and comes to rest at 1', () => {
    for (const spec of Object.values(SPRINGS)) {
      for (const v0 of [0, 4, -2]) {
        const motion = springMotion(spec, v0);
        assert.equal(motion.position(0), 0);
        assert.ok(Math.abs(motion.velocity(0) - v0) < 1e-9);
        assert.ok(Math.abs(motion.position(3) - 1) < 1e-4);
      }
    }
  });

  it('overshoots only when underdamped, by the textbook amount', () => {
    const ratio = 0.8;
    const expected = Math.exp((-ratio * Math.PI) / Math.sqrt(1 - ratio * ratio));
    assert.ok(Math.abs(peak({ damping: ratio, response: 0.4 }) - 1 - expected) < 1e-3);
    assert.ok(peak({ damping: 1, response: 0.3 }) <= 1 + 1e-9);
    assert.ok(peak({ damping: 1.3, response: 0.3 }) <= 1 + 1e-9);
  });

  it('matches its own velocity (derivative check)', () => {
    for (const spec of [SPRINGS.bounce, SPRINGS.press, { damping: 1.4, response: 0.3 }]) {
      const motion = springMotion(spec, 1.5);
      for (const t of [0.01, 0.07, 0.2, 0.41]) {
        const h = 1e-5;
        const numeric = (motion.position(t + h) - motion.position(t - h)) / (2 * h);
        assert.ok(Math.abs(numeric - motion.velocity(t)) < 1e-4, `t=${t}`);
      }
    }
  });

  it('settles later for softer springs, and a head start moves it sooner', () => {
    assert.ok(settleTime(SPRINGS.press) < settleTime(SPRINGS.move));
    assert.ok(settleTime(SPRINGS.move) < settleTime(SPRINGS.bounce));
    const still = springMotion(SPRINGS.move, 0).position(0.05);
    const flicked = springMotion(SPRINGS.move, 6).position(0.05);
    assert.ok(flicked > still);
  });
});

describe('spring easings', () => {
  it('writes a compact linear() that traces the spring', () => {
    for (const name of CSS_SPRINGS) {
      const spec = SPRINGS[name];
      const curve = springCurve(spec);
      assert.match(curve.easing, /^linear\(0, .+, 1\)$/);
      assert.ok(curve.easing.split(',').length < 40, `${name} has too many stops`);
      const motion = springMotion(spec);
      const seconds = curve.duration / 1000;
      for (let i = 1; i < 100; i += 1) {
        const x = i / 100;
        const error = Math.abs(evalLinear(curve.easing, x) - motion.position(x * seconds));
        assert.ok(error < 0.004, `${name} off by ${error.toFixed(4)} at ${x}`);
      }
    }
  });

  it('keeps index.css in step with the springs', () => {
    const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    for (const speed of ['fluid', 'snappy'] as const) {
      const block = css.match(
        new RegExp(`html\\[data-motion='${speed}'\\] \\{\\n  /\\* springs \\*/\\n([\\s\\S]*?)\\n\\}`),
      );
      assert.ok(block, `no spring block for ${speed} in index.css`);
      const expected = Object.entries(motionTokens(speed))
        .map(([key, value]) => `  ${key}: ${value};`)
        .join('\n');
      assert.equal(
        block[1],
        expected,
        `index.css springs for ${speed} are out of date; regenerate them from motionTokens('${speed}')`,
      );
    }
  });

  it('stays finite when given NaN or Infinity inputs', () => {
    const motion = springMotion({ damping: NaN, response: Infinity }, NaN);
    assert.equal(Number.isFinite(motion.position(NaN)), true);
    assert.equal(Number.isFinite(motion.position(0.2)), true);
    assert.equal(Number.isFinite(motion.velocity(0.2)), true);
    assert.equal(Number.isFinite(settleTime({ damping: NaN, response: 0.3 }, Infinity)), true);
  });
});

describe('what the motion looks for', () => {
  const source = readFileSync(new URL('../src/lib/motion/lists.ts', import.meta.url), 'utf8');
  const namesIn = (text: string) => [...new Set([...text.matchAll(/\.([a-z][\w-]*)/g)].map((match) => match[1]))].sort();
  const lists = source.match(/const LISTS = \[([\s\S]*?)\]/)![1].replace(/:not\([^)]*\)/g, '');
  const menus = source.match(/const MENUS =\s*'([^']*)'/)![1];

  it('is on a screen: a list that changes its name would stop moving, and say nothing', () => {
    const components = new URL('../src/components/', import.meta.url);
    const screens = readdirSync(components, { recursive: true, encoding: 'utf8' })
      .filter((file) => file.endsWith('.tsx'))
      .map((file) => readFileSync(new URL(file.replaceAll('\\', '/'), components), 'utf8'))
      .join('\n');
    const missing = [...namesIn(lists), ...namesIn(menus)].filter((name) => !new RegExp(`(?<![\\w-])${name}(?![\\w-])`).test(screens));
    assert.deepEqual(missing, []);
  });

  it('is what the styles make the measure of its items', () => {
    const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8');
    const rule = css.match(/Lists that flow[^*]*\*\/\s*html\[data-springs='on'\] :is\(([^)]*)\)/)![1];
    assert.deepEqual(namesIn(rule), namesIn(lists));
  });
});
