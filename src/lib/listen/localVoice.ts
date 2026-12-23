/** The app's own voices on a computer, spoken by the local server (desktop/neural-voice.mjs). */
import type { PackHost, VoicePack } from './packs.ts';
import type { SpeechVoice } from './speaker.ts';

interface Told {
  packs: VoicePack[];
  voices: SpeechVoice[];
}

const HEADERS = { 'x-pore-client': '1', 'Content-Type': 'application/json' };

/** No server, as in a page opened from the web: there are no such voices. */
async function ask(route: string, body?: object): Promise<Told> {
  const res = await fetch(`/__pore_voice/${route}`, {
    method: body ? 'POST' : 'GET',
    headers: HEADERS,
    body: body && JSON.stringify(body),
  });
  if (!res.ok || !res.headers.get('Content-Type')?.includes('json')) throw new Error('no voices');
  return (await res.json()) as Told;
}

export const isLocalVoice = (id: string) => id.startsWith('pore|');

export async function localVoices(): Promise<SpeechVoice[]> {
  const { voices } = await ask('packs');
  return voices.map(({ id, name, lang, engine, online, quality }: SpeechVoice & { name?: string }) => ({
    id,
    label: name ?? '',
    lang,
    engine,
    online,
    quality,
  }));
}

export const localPacks: PackHost = {
  list: () => ask('packs').then((r) => r.packs),
  install: (id) => ask('install', { id }).then(() => {}),
  cancel: (id) => ask('cancel', { id }).then(() => {}),
  remove: (id) => ask('remove', { id }).then(() => {}),
};

export interface Line {
  voice: string;
  text: string;
}

const keyOf = (line: Line) => `${line.voice}\n${line.text}`;

/**
 * Lines made before they are needed. One request at a time: a browser only opens six to the
 * same server, and saving the notes must not wait behind a long sentence.
 */
export class LocalLines {
  /** null for one that failed. */
  private made = new Map<string, ArrayBuffer | null>();
  private wanted: Line[] = [];
  private making: { key: string; abort: AbortController } | null = null;
  private listeners = new Map<string, Array<(audio: ArrayBuffer | null) => void>>();

  /** The lines to come, the most urgent first. Any other is let go. */
  want(lines: Line[]): void {
    this.wanted = lines;
    const keys = new Set(lines.map(keyOf));
    for (const key of this.made.keys()) if (!keys.has(key)) this.made.delete(key);
    for (const key of this.listeners.keys()) if (!keys.has(key)) this.listeners.delete(key);
    if (this.making && !keys.has(this.making.key)) this.making.abort.abort();
    this.next();
  }

  /** One of the wanted lines, when it is ready; null when the voice failed. */
  get(line: Line): Promise<ArrayBuffer | null> {
    const key = keyOf(line);
    const known = this.made.get(key);
    if (known !== undefined) return Promise.resolve(known);
    return new Promise((resolve) => {
      this.listeners.set(key, [...(this.listeners.get(key) ?? []), resolve]);
    });
  }

  /** Lines that failed are worth another try. */
  forgive(): void {
    for (const [key, audio] of this.made) if (!audio) this.made.delete(key);
  }

  isReady(line: Line): boolean {
    return this.made.has(keyOf(line));
  }

  private next(): void {
    if (this.making) return;
    const line = this.wanted.find((l) => !this.made.has(keyOf(l)));
    if (!line) return;
    const key = keyOf(line);
    const abort = new AbortController();
    this.making = { key, abort };
    void fetch('/__pore_voice/say', {
      method: 'POST',
      headers: HEADERS,
      body: JSON.stringify({ id: line.voice, text: line.text }),
      signal: abort.signal,
    })
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .catch(() => null)
      .then((audio) => {
        this.making = null;
        if (!abort.signal.aborted) {
          this.made.set(key, audio);
          for (const tell of this.listeners.get(key) ?? []) tell(audio);
          this.listeners.delete(key);
        }
        this.next();
      });
  }
}

/**
 * The same voice in another tone. A sound file says how many samples make a second: told a
 * higher number, it plays higher and faster, and the player gives the time back.
 */
export function retuned(wav: ArrayBuffer, pitch: number): ArrayBuffer {
  if (pitch === 1) return wav;
  const out = wav.slice(0);
  const view = new DataView(out);
  const rate = Math.round(view.getUint32(24, true) * pitch);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  return out;
}
