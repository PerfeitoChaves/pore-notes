/**
 * The key sounds, made with arithmetic instead of recordings: nothing to
 * download, nothing to license, and it works offline.
 *
 * A key is a few things struck at once. Each one is either a burst of noise
 * (plastic on plastic) or a tone that dies away (the case, a bell, a drop of
 * water ringing), so a sound is just a short list of those.
 */

export type KeySoundPack = 'thock' | 'click' | 'typewriter' | 'drop' | 'kalimba';
/** What was pressed. `up` is the key coming back. */
export type KeyKind = 'key' | 'space' | 'enter' | 'back' | 'up';

export const KEY_SOUND_PACKS: readonly { id: KeySoundPack; label: string; about: string }[] = [
  { id: 'thock', label: 'Macio', about: 'Teclado mecânico grave e abafado' },
  { id: 'click', label: 'Clique', about: 'Teclado mecânico agudo, com estalo' },
  { id: 'typewriter', label: 'Máquina', about: 'Máquina de escrever, com sino no Enter' },
  { id: 'drop', label: 'Gota', about: 'Gotas d’água, o mais discreto' },
  { id: 'kalimba', label: 'Kalimba', about: 'Cada tecla é uma nota: o texto vira música' },
];

export const SAMPLE_RATE = 44_100;

interface Strike {
  /** Seconds after the press. */
  at?: number;
  gain: number;
  /** Seconds until it has faded to a thousandth. */
  fade: number;
  /** Seconds to reach full strength; the default is an instant hit. */
  attack?: number;
}
interface Noise extends Strike {
  /** Centre of the band, in Hz, and how narrow it is. */
  noise: number;
  q: number;
}
interface Tone extends Strike {
  tone: number;
  /** Where the pitch slides to. */
  to?: number;
}
type Part = Noise | Tone;

const VOICES: Record<KeySoundPack, Partial<Record<KeyKind, Part[]>> & { key: Part[] }> = {
  thock: {
    key: [
      { noise: 1500, q: 0.8, gain: 0.5, fade: 0.018 },
      { noise: 420, q: 1.1, gain: 1.5, fade: 0.06 },
      { tone: 196, to: 168, gain: 0.8, fade: 0.09 },
      { tone: 472, gain: 0.28, fade: 0.045 },
    ],
    space: [
      { noise: 1100, q: 0.8, gain: 0.45, fade: 0.022 },
      { noise: 290, q: 1, gain: 1.7, fade: 0.09 },
      { tone: 132, to: 112, gain: 1, fade: 0.13 },
      { tone: 330, gain: 0.25, fade: 0.06 },
    ],
    enter: [
      { noise: 1300, q: 0.8, gain: 0.5, fade: 0.02 },
      { noise: 340, q: 1, gain: 1.6, fade: 0.08 },
      { tone: 156, to: 132, gain: 0.95, fade: 0.12 },
      { tone: 392, gain: 0.25, fade: 0.06 },
    ],
    back: [
      { noise: 1900, q: 0.9, gain: 0.55, fade: 0.016 },
      { noise: 520, q: 1.2, gain: 1.3, fade: 0.05 },
      { tone: 232, to: 200, gain: 0.7, fade: 0.075 },
    ],
    up: [
      { noise: 2300, q: 1, gain: 0.5, fade: 0.014 },
      { noise: 760, q: 1.4, gain: 0.7, fade: 0.03 },
    ],
  },
  click: {
    // The click bar snaps a moment before the key hits the bottom.
    key: [
      { noise: 4600, q: 2.2, gain: 1.5, fade: 0.012 },
      { tone: 3750, gain: 0.2, fade: 0.016 },
      { noise: 2300, q: 1, gain: 0.9, fade: 0.028, at: 0.011 },
      { noise: 700, q: 1.1, gain: 0.8, fade: 0.05, at: 0.011 },
    ],
    space: [
      { noise: 3900, q: 2, gain: 1.3, fade: 0.013 },
      { noise: 1700, q: 1, gain: 0.9, fade: 0.035, at: 0.013 },
      { noise: 420, q: 1, gain: 1.3, fade: 0.08, at: 0.013 },
      { tone: 172, gain: 0.5, fade: 0.09, at: 0.013 },
    ],
    enter: [
      { noise: 4200, q: 2, gain: 1.4, fade: 0.013 },
      { noise: 1900, q: 1, gain: 0.9, fade: 0.032, at: 0.012 },
      { noise: 520, q: 1, gain: 1.1, fade: 0.07, at: 0.012 },
      { tone: 210, gain: 0.4, fade: 0.08, at: 0.012 },
    ],
    back: [
      { noise: 5200, q: 2.4, gain: 1.5, fade: 0.011 },
      { noise: 2700, q: 1.1, gain: 0.9, fade: 0.025, at: 0.01 },
      { noise: 860, q: 1.2, gain: 0.6, fade: 0.04, at: 0.01 },
    ],
    up: [
      { noise: 5400, q: 2.6, gain: 1.1, fade: 0.01 },
      { noise: 2900, q: 1.4, gain: 0.5, fade: 0.018, at: 0.006 },
    ],
  },
  typewriter: {
    // The arm, then the letter hitting paper over a hard rubber roll.
    key: [
      { noise: 2600, q: 0.9, gain: 0.5, fade: 0.014 },
      { noise: 3400, q: 0.7, gain: 1.5, fade: 0.026, at: 0.016 },
      { noise: 900, q: 0.9, gain: 1.1, fade: 0.055, at: 0.016 },
      { tone: 1240, gain: 0.14, fade: 0.07, at: 0.016 },
      { tone: 2870, gain: 0.08, fade: 0.05, at: 0.016 },
      { tone: 146, gain: 0.6, fade: 0.06, at: 0.016 },
    ],
    space: [
      { noise: 1300, q: 0.8, gain: 0.7, fade: 0.03 },
      { noise: 480, q: 0.9, gain: 1.4, fade: 0.08, at: 0.008 },
      { tone: 118, gain: 0.7, fade: 0.09, at: 0.008 },
      { noise: 3000, q: 1.4, gain: 0.35, fade: 0.012, at: 0.04 },
    ],
    enter: [
      { noise: 1500, q: 0.8, gain: 0.9, fade: 0.05 },
      { noise: 420, q: 0.9, gain: 1, fade: 0.09 },
      { tone: 2093, gain: 0.55, fade: 0.75, at: 0.03 },
      { tone: 4405, gain: 0.2, fade: 0.42, at: 0.03 },
      { tone: 6270, gain: 0.08, fade: 0.22, at: 0.03 },
    ],
    back: [
      { noise: 2100, q: 1, gain: 0.9, fade: 0.02 },
      { noise: 1200, q: 1, gain: 1, fade: 0.035, at: 0.022 },
      { tone: 320, gain: 0.35, fade: 0.05, at: 0.022 },
    ],
  },
  drop: {
    key: [
      { tone: 620, to: 1180, gain: 0.9, fade: 0.075, attack: 0.004 },
      { noise: 2400, q: 1, gain: 0.12, fade: 0.01 },
    ],
    space: [
      { tone: 380, to: 690, gain: 1, fade: 0.1, attack: 0.005 },
      { noise: 1600, q: 1, gain: 0.12, fade: 0.012 },
    ],
    enter: [
      { tone: 520, to: 940, gain: 0.8, fade: 0.09, attack: 0.004 },
      { tone: 780, to: 1410, gain: 0.7, fade: 0.12, attack: 0.004, at: 0.075 },
    ],
    back: [
      { tone: 980, to: 480, gain: 0.8, fade: 0.08, attack: 0.004 },
      { noise: 1800, q: 1, gain: 0.1, fade: 0.01 },
    ],
  },
  kalimba: {
    // Middle C; the player moves it to each key's note.
    key: [
      { tone: 523.25, gain: 1, fade: 0.62, attack: 0.002 },
      { tone: 1046.5, gain: 0.16, fade: 0.3 },
      { tone: 2867, gain: 0.12, fade: 0.09 },
      { noise: 1800, q: 0.9, gain: 0.35, fade: 0.012 },
    ],
    space: [
      { tone: 261.63, gain: 1, fade: 0.7, attack: 0.002 },
      { tone: 523.25, gain: 0.2, fade: 0.35 },
      { noise: 900, q: 0.9, gain: 0.4, fade: 0.016 },
    ],
    enter: [
      { tone: 392, gain: 0.8, fade: 0.7, attack: 0.002 },
      { tone: 523.25, gain: 0.8, fade: 0.75, attack: 0.002, at: 0.07 },
      { tone: 783.99, gain: 0.7, fade: 0.8, attack: 0.002, at: 0.14 },
      { noise: 1500, q: 0.9, gain: 0.3, fade: 0.012 },
    ],
    back: [
      { tone: 329.63, gain: 0.7, fade: 0.16, attack: 0.002 },
      { noise: 700, q: 1, gain: 0.8, fade: 0.03 },
    ],
  },
};

/** Which sounds a pack makes. Only the mechanical ones have a key that comes back. */
export function kindsOf(pack: KeySoundPack): KeyKind[] {
  return Object.keys(VOICES[pack]) as KeyKind[];
}

/** The same seed always gives the same noise, so a sound can be tested. */
function random(seed: number): () => number {
  let state = (seed * 2654435761) >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  };
}

/** How loud a sound seems, counting its strongest 30 ms and hearing highs better than lows. */
export function loudness(samples: Float32Array): number {
  const window = Math.round(SAMPLE_RATE * 0.03);
  const smooth = Math.exp((-2 * Math.PI * 400) / SAMPLE_RATE);
  let low = 0;
  let sum = 0;
  let loudest = 0;
  const heard = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    low = samples[i] * (1 - smooth) + low * smooth;
    heard[i] = samples[i] - low * 0.6;
    sum += heard[i] ** 2 - (i >= window ? heard[i - window] ** 2 : 0);
    if (sum > loudest) loudest = sum;
  }
  return Math.sqrt(loudest / window);
}

/** Every sound is brought to this, so changing packs does not change the volume. */
const TARGET = 0.11;
const SOFTER: Partial<Record<KeyKind, number>> = { up: 0.4, back: 0.85 };

export function renderKeySound(pack: KeySoundPack, kind: KeyKind, take = 0): Float32Array {
  const parts = VOICES[pack][kind] ?? VOICES[pack].key;
  const length = Math.max(...parts.map((part) => (part.at ?? 0) + part.fade)) * 1.05;
  const out = new Float32Array(Math.ceil(length * SAMPLE_RATE));
  const chance = random(take * 97 + pack.length * 13 + kind.length + 1);

  for (const part of parts) {
    const start = Math.round((part.at ?? 0) * SAMPLE_RATE);
    // Falls by a factor of a thousand over `fade`.
    const decay = Math.exp(-6.9 / (part.fade * SAMPLE_RATE));
    const attack = Math.max(1, (part.attack ?? 0.0006) * SAMPLE_RATE);
    let level = part.gain;

    if ('noise' in part) {
      // A band-pass filter, struck a little differently on each take.
      const w = (2 * Math.PI * part.noise * (0.96 + chance() * 0.08)) / SAMPLE_RATE;
      const alpha = Math.sin(w) / (2 * part.q);
      const a0 = 1 + alpha;
      const b = alpha / a0;
      const a1 = (-2 * Math.cos(w)) / a0;
      const a2 = (1 - alpha) / a0;
      let x1 = 0;
      let x2 = 0;
      let y1 = 0;
      let y2 = 0;
      for (let i = start; i < out.length; i++) {
        const x = chance() * 2 - 1;
        const y = b * (x - x2) - a1 * y1 - a2 * y2;
        x2 = x1;
        x1 = x;
        y2 = y1;
        y1 = y;
        out[i] += y * level * Math.min(1, (i - start) / attack) * 2;
        level *= decay;
      }
    } else {
      const from = part.tone;
      const slide = (part.to ?? from) - from;
      let phase = 0;
      for (let i = start; i < out.length; i++) {
        const t = (i - start) / (part.fade * SAMPLE_RATE);
        phase += (2 * Math.PI * (from + slide * Math.min(1, t * 1.6))) / SAMPLE_RATE;
        out[i] += Math.sin(phase) * level * Math.min(1, (i - start) / attack);
        level *= decay;
      }
    }
  }

  const gain = (TARGET * (SOFTER[kind] ?? 1)) / (loudness(out) || 1);
  const tail = Math.round(SAMPLE_RATE * 0.004);
  for (let i = 0; i < out.length; i++) {
    // Rounds off the peaks instead of cutting them, and never ends on a step.
    out[i] = Math.tanh(out[i] * gain * 1.1) / 1.1;
    if (i >= out.length - tail) out[i] *= (out.length - 1 - i) / tail;
  }
  return out;
}

/** Two octaves without a wrong note: any text sounds in tune. */
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];

/** A small number that is always the same for the same key. */
export function keyNumber(key: string): number {
  let hash = 7;
  for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
  return hash;
}

/** Each key has its own voice, as on a real keyboard; on the kalimba, its own note. */
export function pitchOf(pack: KeySoundPack, kind: KeyKind, key: string): number {
  if (!key || (kind !== 'key' && kind !== 'up')) return 1;
  if (pack === 'kalimba') return 2 ** ((SCALE[keyNumber(key) % SCALE.length] - 5) / 12);
  return 0.94 + (keyNumber(key) % 13) / 100;
}

const ROWS = ['Digit1234567890', 'KeyQWERTYUIOP', 'KeyASDFGHJKL', 'KeyZXCVBNM'];

/** Where the key is on the keyboard, from -1 (left) to 1 (right). */
export function sideOf(code: string): number {
  for (const row of ROWS) {
    const name = row.startsWith('Digit') ? 'Digit' : 'Key';
    if (!code.startsWith(name) || code.length !== name.length + 1) continue;
    const at = row.slice(name.length).indexOf(code[name.length]);
    if (at >= 0) return (at + ROWS.indexOf(row) * 0.4) / 4.8 - 1;
  }
  return code === 'Backspace' || code === 'Enter' ? 1 : 0;
}
