/**
 * Plays a sound for each key typed into a text field.
 *
 * The page may only make noise after the person touches it, and an open audio
 * device costs battery. So the device is opened by the first key, and put to
 * sleep after a pause in the typing.
 */
import {
  SAMPLE_RATE,
  keyNumber,
  kindsOf,
  pitchOf,
  renderKeySound,
  sideOf,
  type KeyKind,
  type KeySoundPack,
} from './voices.ts';

const TAKES = 3;
const SLEEP_AFTER = 20_000;
/** An Android keyboard reports one touch in several events. */
const SAME_TOUCH = 28;
const REPEAT_GAP = 70;

const FIELD =
  'textarea, [contenteditable="true"], [contenteditable=""], input:not([type="checkbox"], [type="radio"], [type="range"], [type="color"], [type="file"], [type="button"], [type="submit"], [type="reset"], [type="image"])';

const samples = new Map<KeySoundPack, Map<KeyKind, Float32Array[]>>();

/** Draws every sound of a pack: a few milliseconds of work, done once. */
function samplesOf(pack: KeySoundPack): Map<KeyKind, Float32Array[]> {
  let made = samples.get(pack);
  if (!made) {
    made = new Map(
      kindsOf(pack).map((kind) => [kind, Array.from({ length: TAKES }, (_, take) => renderKeySound(pack, kind, take))]),
    );
    samples.set(pack, made);
  }
  return made;
}

let context: AudioContext | null = null;
let output: GainNode | null = null;
let buffers = new WeakMap<Float32Array, AudioBuffer>();
let sleepTimer = 0;

function open(): AudioContext | null {
  if (typeof AudioContext === 'undefined') return null;
  if (!context || context.state === 'closed') {
    try {
      context = new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return null;
    }
    buffers = new WeakMap();
    output = context.createGain();
    // Many fast keys add up; this keeps them from distorting.
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.08;
    output.connect(limiter).connect(context.destination);
  }
  if (context.state === 'suspended') void context.resume().catch(() => undefined);
  window.clearTimeout(sleepTimer);
  sleepTimer = window.setTimeout(() => void context?.suspend().catch(() => undefined), SLEEP_AFTER);
  return context;
}

interface Strike {
  kind: KeyKind;
  /** Names the key, for its own pitch. Empty in password fields: a sound must not give the key away. */
  key?: string;
  /** -1 (left) to 1 (right). */
  side?: number;
  gain?: number;
  /** Seconds from now. */
  after?: number;
}

/** Loudness is heard in steps, not in proportion: half the slider should sound like half. */
const level = (volume: number) => Math.max(0, Math.min(100, volume) / 100) ** 1.7 * 2.2;

function strike(pack: KeySoundPack, volume: number, { kind, key = '', side = 0, gain = 1, after = 0 }: Strike): void {
  const takes = samplesOf(pack).get(kind);
  if (!takes || volume <= 0) return;
  const audio = open();
  if (!audio || !output) return;
  const data = takes[Math.floor(Math.random() * takes.length)];
  let buffer = buffers.get(data);
  if (!buffer) {
    buffer = audio.createBuffer(1, data.length, SAMPLE_RATE);
    buffer.getChannelData(0).set(data);
    buffers.set(data, buffer);
  }
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = pitchOf(pack, kind, key) * (pack === 'kalimba' ? 1 : 0.985 + Math.random() * 0.03);
  const loud = audio.createGain();
  loud.gain.value = level(volume) * gain * (0.88 + Math.random() * 0.24);
  const pan = audio.createStereoPanner();
  pan.pan.value = side * 0.35;
  source.connect(loud).connect(pan).connect(output);
  source.start(audio.currentTime + after);
}

/** A few keys in a natural rhythm, to choose a pack by ear. */
export function previewKeySound(pack: KeySoundPack, volume: number): void {
  let after = 0.02;
  for (const [code, gap] of [
    ['KeyP', 0.12], ['KeyO', 0.1], ['KeyR', 0.13], ['KeyE', 0.2], ['Space', 0.17], ['Enter', 0],
  ] as const) {
    const kind = kindOf(code);
    strike(pack, volume, { kind, key: code, side: sideOf(code), after });
    if (kindsOf(pack).includes('up')) strike(pack, volume, { kind: 'up', key: code, side: sideOf(code), after: after + 0.07 });
    after += gap;
  }
}

function kindOf(key: string): KeyKind {
  if (key === 'Enter' || key === 'NumpadEnter') return 'enter';
  if (key === ' ' || key === 'Space') return 'space';
  if (key === 'Backspace' || key === 'Delete') return 'back';
  return 'key';
}

/** Turns the sounds on until the returned function is called. */
export function startKeySound(pack: KeySoundPack, volume: number): () => void {
  samplesOf(pack);
  const down = new Set<string>();
  let last = 0;
  let pressedAt = -1000;
  /** Until when the text of the key just struck may still arrive. */
  let owed = 0;
  let composed = '';

  const fieldOf = (target: EventTarget | null): HTMLElement | null =>
    target instanceof HTMLElement && target.matches(FIELD) && !(target as HTMLInputElement).readOnly ? target : null;
  /** Shown or not, a password must not be given away by the sound of its keys. */
  const isSecret = (field: HTMLElement) => field.matches('[type="password"], [data-secret]');

  const onKeyDown = (e: KeyboardEvent) => {
    const field = fieldOf(e.target);
    if (!field) return;
    // Touch keyboards do not say which key it was; their sound comes from onBeforeInput.
    const named = e.key !== 'Unidentified' && (e.keyCode !== 229 || e.key === 'Dead' || e.key === 'Process');
    if (!named) return;
    pressedAt = performance.now();
    const altGr = e.getModifierState('AltGraph');
    if ((e.ctrlKey || e.metaKey || e.altKey) && !altGr) return;
    const types = e.key.length === 1 || ['Enter', 'Backspace', 'Delete', 'Dead', 'Process', 'Tab'].includes(e.key);
    if (!types) return;
    if (e.repeat && pressedAt - last < REPEAT_GAP) return;
    last = pressedAt;
    owed = pressedAt + 500;
    const secret = isSecret(field);
    if (!secret) down.add(e.code);
    strike(pack, volume, {
      kind: secret ? 'key' : kindOf(e.key),
      key: secret ? '' : e.code,
      side: secret ? 0 : sideOf(e.code),
      gain: e.repeat ? 0.55 : 1,
    });
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (down.delete(e.code)) strike(pack, volume, { kind: 'up', key: e.code, side: sideOf(e.code) });
  };

  const onBeforeInput = (e: InputEvent) => {
    const field = fieldOf(e.target);
    const now = performance.now();
    if (!field) return;
    // A key that sounded when it went down is followed by its text, late when the app is busy
    // (the first sound opens the audio): that is not a second touch.
    const ofTheKey = now < owed || now - pressedAt < 60;
    owed = 0;
    if (ofTheKey) return;
    const data = e.data ?? '';
    let kind: KeyKind;
    let key = data.slice(-1).toLowerCase();
    if (e.inputType === 'insertCompositionText') {
      // The whole word so far comes each time; the same word again is only being confirmed.
      const same = data === composed;
      kind = data.length < composed.length ? 'back' : 'key';
      composed = data;
      if (same) return;
    } else if (e.inputType === 'insertText' && data.length <= 2) {
      kind = kindOf(data);
      composed = '';
    } else if (/^insert(Paragraph|LineBreak)$/.test(e.inputType)) kind = 'enter';
    else if (e.inputType.startsWith('deleteContent')) kind = 'back';
    else return;
    if (now - last < SAME_TOUCH) return;
    last = now;
    if (isSecret(field)) {
      kind = 'key';
      key = '';
    }
    strike(pack, volume, { kind, key, side: key ? ((keyNumber(key) % 9) - 4) / 8 : 0 });
  };

  const onCompositionEnd = () => {
    composed = '';
  };
  const onBlur = () => down.clear();

  const during = { capture: true } as const;
  window.addEventListener('keydown', onKeyDown, during);
  window.addEventListener('keyup', onKeyUp, during);
  window.addEventListener('beforeinput', onBeforeInput, during);
  window.addEventListener('compositionend', onCompositionEnd, during);
  window.addEventListener('blur', onBlur);
  return () => {
    window.removeEventListener('keydown', onKeyDown, during);
    window.removeEventListener('keyup', onKeyUp, during);
    window.removeEventListener('beforeinput', onBeforeInput, during);
    window.removeEventListener('compositionend', onCompositionEnd, during);
    window.removeEventListener('blur', onBlur);
  };
}

/** Lets go of the audio device: the sounds were turned off. */
export function closeKeySound(): void {
  window.clearTimeout(sleepTimer);
  void context?.close().catch(() => undefined);
  context = null;
  output = null;
}
