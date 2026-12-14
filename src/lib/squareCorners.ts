/**
 * Tightens the rounded corners of an SVG path.
 *
 * A corner fillet is a curve (arc, cubic or quadratic) that sits between two
 * straight segments. Its start and end tangents meet at the corner point X it
 * replaces. Scaling the curve towards X by `k` keeps it tangent to both lines
 * and shrinks the rounding by that factor, so a soft 5-unit corner becomes a
 * crisp 2-unit one while the rest of the drawing stays put.
 *
 * Curves that are not fillets (circles, waves, curves next to other curves) are
 * left alone, as is any path using commands this does not read (S, T).
 */

type Pt = { x: number; y: number };

type Seg =
  | { t: 'M'; p: Pt }
  | { t: 'L'; p: Pt }
  | { t: 'C'; c1: Pt; c2: Pt; p: Pt }
  | { t: 'Q'; c: Pt; p: Pt }
  | { t: 'A'; rx: number; ry: number; rot: number; large: number; sweep: number; p: Pt }
  | { t: 'Z' };

const TOKEN_RE = /[MmLlHhVvCcQqAaZzSsTt]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

function parse(d: string): Seg[] | null {
  const tokens = d.match(TOKEN_RE);
  if (!tokens) return null;
  const segs: Seg[] = [];
  let i = 0;
  let cmd = '';
  let cur: Pt = { x: 0, y: 0 };
  let start: Pt = { x: 0, y: 0 };
  const num = () => {
    const v = Number(tokens[i++]);
    if (!Number.isFinite(v)) throw new Error('bad number');
    return v;
  };
  try {
    while (i < tokens.length) {
      if (/[A-Za-z]/.test(tokens[i])) cmd = tokens[i++];
      const rel = cmd === cmd.toLowerCase();
      const pt = (): Pt => {
        const x = num();
        const y = num();
        return rel ? { x: cur.x + x, y: cur.y + y } : { x, y };
      };
      switch (cmd.toUpperCase()) {
        case 'M': {
          cur = start = pt();
          segs.push({ t: 'M', p: cur });
          cmd = rel ? 'l' : 'L'; // extra pairs after M are lines
          break;
        }
        case 'L':
          cur = pt();
          segs.push({ t: 'L', p: cur });
          break;
        case 'H': {
          const x = num();
          cur = { x: rel ? cur.x + x : x, y: cur.y };
          segs.push({ t: 'L', p: cur });
          break;
        }
        case 'V': {
          const y = num();
          cur = { x: cur.x, y: rel ? cur.y + y : y };
          segs.push({ t: 'L', p: cur });
          break;
        }
        case 'C': {
          const c1 = pt();
          const c2 = pt();
          cur = pt();
          segs.push({ t: 'C', c1, c2, p: cur });
          break;
        }
        case 'Q': {
          const c = pt();
          cur = pt();
          segs.push({ t: 'Q', c, p: cur });
          break;
        }
        case 'A': {
          const rx = num();
          const ry = num();
          const rot = num();
          const large = num();
          const sweep = num();
          cur = pt();
          segs.push({ t: 'A', rx, ry, rot, large, sweep, p: cur });
          break;
        }
        case 'Z':
          segs.push({ t: 'Z' });
          cur = start;
          break;
        default:
          return null; // S, T: not used by the catalog; leave such paths alone
      }
    }
  } catch {
    return null;
  }
  return segs;
}

const sub = (a: Pt, b: Pt): Pt => ({ x: a.x - b.x, y: a.y - b.y });
const cross = (a: Pt, b: Pt) => a.x * b.y - a.y * b.x;
const len = (a: Pt) => Math.hypot(a.x, a.y);
const isZero = (a: Pt) => len(a) < 1e-6;

function arcCenter(s: Pt, seg: Extract<Seg, { t: 'A' }>): Pt | null {
  if (Math.abs(seg.rx - seg.ry) > 1e-6) return null;
  const r = seg.rx;
  const v = sub(seg.p, s);
  const chord = len(v);
  if (chord < 1e-6) return null;
  const h = chord / 2;
  const d = Math.sqrt(Math.max(0, r * r - h * h));
  const sign = seg.large === seg.sweep ? -1 : 1;
  return {
    x: (s.x + seg.p.x) / 2 + (sign * d * -v.y) / chord,
    y: (s.y + seg.p.y) / 2 + (sign * d * v.x) / chord,
  };
}

/** Start and end tangent directions of a curve segment, or null. */
function tangents(s: Pt, seg: Seg): [Pt, Pt] | null {
  if (seg.t === 'C') {
    const t0 = isZero(sub(seg.c1, s)) ? sub(seg.c2, s) : sub(seg.c1, s);
    const t1 = isZero(sub(seg.p, seg.c2)) ? sub(seg.p, seg.c1) : sub(seg.p, seg.c2);
    return [t0, t1];
  }
  if (seg.t === 'Q') return [sub(seg.c, s), sub(seg.p, seg.c)];
  if (seg.t === 'A') {
    const c = arcCenter(s, seg);
    if (!c) return null;
    const dir = seg.sweep ? 1 : -1;
    const tan = (q: Pt): Pt => ({ x: -(q.y - c.y) * dir, y: (q.x - c.x) * dir });
    return [tan(s), tan(seg.p)];
  }
  return null;
}

const fmt = (n: number) => String(Math.round(n * 100) / 100);
const pt = (p: Pt) => `${fmt(p.x)} ${fmt(p.y)}`;

export function squareCorners(d: string, k = 0.45, maxCorner = 7.5): string {
  const segs = parse(d);
  if (!segs) return d;

  // Start point of every segment, and the subpath each one belongs to.
  const starts: Pt[] = [];
  const subStart: number[] = [];
  let cur: Pt = { x: 0, y: 0 };
  let mIndex = 0;
  segs.forEach((seg, i) => {
    starts.push(cur);
    if (seg.t === 'M') mIndex = i;
    subStart.push(mIndex);
    if (seg.t === 'Z') cur = (segs[mIndex] as { p: Pt }).p;
    else cur = seg.p;
  });

  const closes = (m: number) => {
    for (let j = m + 1; j < segs.length && segs[j].t !== 'M'; j++) if (segs[j].t === 'Z') return true;
    return false;
  };
  const straightBefore = (i: number) => {
    const prev = segs[i - 1];
    if (!prev) return false;
    if (prev.t === 'L') return true;
    return prev.t === 'M' && closes(i - 1);
  };
  const straightAfter = (i: number) => {
    const next = segs[i + 1];
    if (!next || next.t === 'M') return true; // open stroke ends here
    if (next.t === 'L') return true;
    if (next.t === 'Z') {
      const m = segs[subStart[i]] as { p: Pt };
      // Closing back onto the start point: the next stroke is the first one.
      if (isZero(sub(m.p, (segs[i] as { p: Pt }).p))) return segs[subStart[i] + 1]?.t === 'L';
      return true;
    }
    return false;
  };

  let out = '';
  segs.forEach((seg, i) => {
    const s = starts[i];
    if (seg.t === 'M') {
      out += `M${pt(seg.p)}`;
      return;
    }
    if (seg.t === 'Z') {
      out += 'Z';
      return;
    }
    if (seg.t === 'L') {
      out += `L${pt(seg.p)}`;
      return;
    }

    const emitOriginal = () => {
      if (seg.t === 'C') out += `C${pt(seg.c1)} ${pt(seg.c2)} ${pt(seg.p)}`;
      else if (seg.t === 'Q') out += `Q${pt(seg.c)} ${pt(seg.p)}`;
      else out += `A${fmt(seg.rx)} ${fmt(seg.ry)} ${fmt(seg.rot)} ${seg.large} ${seg.sweep} ${pt(seg.p)}`;
    };

    if (!straightBefore(i) || !straightAfter(i)) return emitOriginal();
    const t = tangents(s, seg);
    if (!t) return emitOriginal();
    const [t0, t1] = t;
    const denom = cross(t0, t1);
    if (Math.abs(denom) < 1e-6 * len(t0) * len(t1)) return emitOriginal(); // parallel: a cap, not a corner
    const ps = sub(seg.p, s);
    const a = cross(ps, t1) / denom;
    const b = cross(ps, t0) / denom;
    if (a <= 0 || b >= 0) return emitOriginal();
    const X = { x: s.x + a * t0.x, y: s.y + a * t0.y };
    if (len(sub(X, s)) > maxCorner || len(sub(X, seg.p)) > maxCorner) return emitOriginal();

    const f = (q: Pt): Pt => ({ x: X.x + (q.x - X.x) * k, y: X.y + (q.y - X.y) * k });
    out += `L${pt(f(s))}`;
    if (seg.t === 'C') out += `C${pt(f(seg.c1))} ${pt(f(seg.c2))} ${pt(f(seg.p))}`;
    else if (seg.t === 'Q') out += `Q${pt(f(seg.c))} ${pt(f(seg.p))}`;
    else out += `A${fmt(seg.rx * k)} ${fmt(seg.ry * k)} ${fmt(seg.rot)} ${seg.large} ${seg.sweep} ${pt(f(seg.p))}`;
  });
  return out;
}
