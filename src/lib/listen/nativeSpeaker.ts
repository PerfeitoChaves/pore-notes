/** Android's voices, through PoreSpeechService: it goes on with the screen off. */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { About, Cast, Cue, Quiet, Sleep, Speaker, SpeakerEvents, SpeechVoice } from './speaker.ts';
import { isUnnamed, langTag, voiceLabel } from './voices.ts';

interface NativeVoice {
  id: string;
  name: string;
  lang: string;
  engine: string;
  online: boolean;
  quality: number;
}

type NativeEvent = { reading: number } & (
  | { type: 'line'; id: number; duration: number; words: number[] }
  | { type: 'playing' | 'waiting' | 'released' }
  | { type: 'fallback'; message: string }
  | { type: 'quiet'; why: Quiet; message: string }
);

// Field names must match PoreSpeechPlugin and PoreSpeechService (checked by tests/nativeBridge.test.ts).
interface PoreSpeechContract {
  voices(): Promise<{ voices: NativeVoice[] }>;
  play(options: { reading: number; cues: Cue[]; from: number; cast: Cast; about: About }): Promise<void>;
  append(options: { cues: Cue[] }): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  seek(options: { id: number }): Promise<void>;
  recast(options: { cast: Cast }): Promise<void>;
  sleep(options: { ms: number; chapter: boolean }): Promise<void>;
  stop(): Promise<void>;
  sample(options: { text: string; cast: Cast }): Promise<void>;
  openSettings(): Promise<{ opened: boolean }>;
  addListener(eventName: 'speech', listenerFunc: (event: NativeEvent) => void): Promise<PluginListenerHandle>;
}

const PoreSpeech = registerPlugin<PoreSpeechContract>('PoreSpeech');

export const openVoiceSettings = () => PoreSpeech.openSettings().then((r) => r.opened, () => false);

/**
 * When each word is said: `[from, to, ms, ...]`. Engines that do not tell are
 * guessed by the length of the words, which is close enough to follow along.
 */
export function wordTimes(text: string, words: readonly number[], duration: number): Array<[number, number, number]> {
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i + 2 < words.length; i += 3) out.push([words[i], words[i + 1], words[i + 2]]);
  if (out.length > 0 || duration <= 0) return out;
  const found = [...text.matchAll(/\S+/g)].map((m) => ({ from: m.index, word: m[0] }));
  // A word costs its letters, a little to begin, and the pause its punctuation asks for.
  const cost = (w: string) => w.length + 2 + (/[.!?…]$/.test(w) ? 7 : /[,;:]$/.test(w) ? 4 : 0);
  const total = found.reduce((sum, f) => sum + cost(f.word), 0);
  let spent = 0;
  for (const { from, word } of found) {
    out.push([from, from + word.length, (spent / total) * duration]);
    spent += cost(word);
  }
  return out;
}

/** Numbers every reading of the app, so that none takes another's events for its own. */
let readings = 0;

export class NativeSpeaker implements Speaker {
  private events: SpeakerEvents;
  private handle: Promise<PluginListenerHandle>;
  private cues: Cue[] = [];
  private cast: Cast | null = null;
  private about: About = { title: '', author: '', cover: '' };
  private reading = 0;
  private at = 0;
  /** The service has the lines. It lets go of them after a long pause. */
  private held = false;
  private wordTimer = 0;

  constructor(events: SpeakerEvents) {
    this.events = events;
    this.handle = PoreSpeech.addListener('speech', (e) => this.on(e));
  }

  async voices(): Promise<SpeechVoice[]> {
    const { voices } = await PoreSpeech.voices();
    const engines = new Set(voices.map((v) => v.engine));
    return voices.map((v) => ({
      id: v.id,
      label: isUnnamed(v.name) ? v.engine : voiceLabel(v.name),
      lang: langTag(v.lang),
      engine: engines.size > 1 && !isUnnamed(v.name) ? v.engine : '',
      online: v.online,
      quality: v.quality,
    }));
  }

  play(cues: Cue[], from: number, cast: Cast, about: About): void {
    this.hushWords();
    this.cues = [...cues];
    this.cast = cast;
    this.about = about;
    this.at = from;
    this.send();
  }

  private send(): void {
    if (!this.cast) return;
    this.reading = ++readings;
    this.held = true;
    const { reading, cues, at: from, cast, about } = this;
    PoreSpeech.play({ reading, cues, from, cast, about }).catch(() => {
      if (reading !== this.reading) return;
      this.held = false;
      this.events.quiet('error', '');
    });
  }

  append(cues: Cue[]): void {
    this.cues.push(...cues);
    if (this.held) void PoreSpeech.append({ cues }).catch(() => {});
  }

  pause(): void {
    void PoreSpeech.pause().catch(() => {});
  }

  resume(): void {
    if (this.held) void PoreSpeech.resume().catch(() => {});
    else this.send();
  }

  seek(id: number): void {
    this.at = id;
    if (this.held) void PoreSpeech.seek({ id }).catch(() => {});
    else this.events.line(id);
  }

  recast(cast: Cast): void {
    this.cast = cast;
    if (this.held) void PoreSpeech.recast({ cast }).catch(() => {});
  }

  sleep(when: Sleep): void {
    const ms = typeof when === 'number' ? Math.round(when) : 0;
    void PoreSpeech.sleep({ ms, chapter: when === 'chapter' }).catch(() => {});
  }

  stop(): void {
    this.hushWords();
    this.reading = ++readings;
    this.held = false;
    this.cues = [];
    void PoreSpeech.stop().catch(() => {});
  }

  sample(text: string, cast: Cast): void {
    void PoreSpeech.sample({ text, cast }).catch(() => {});
  }

  destroy(): void {
    this.stop();
    void this.handle.then((h) => h.remove(), () => {});
  }

  private on(e: NativeEvent): void {
    // Told by a reading that was already replaced.
    if (e.reading !== this.reading) return;
    switch (e.type) {
      case 'line':
        this.at = e.id;
        this.events.line(e.id);
        this.followWords(e.id, e.words, e.duration);
        break;
      case 'playing':
        this.events.playing();
        break;
      case 'waiting':
        this.events.waiting();
        break;
      case 'fallback':
        this.events.fallback(e.message);
        break;
      case 'released':
        this.held = false;
        this.hushWords();
        break;
      case 'quiet':
        this.hushWords();
        if (e.why === 'closed' || e.why === 'finished') this.held = false;
        this.events.quiet(e.why, e.message);
        break;
    }
  }

  private hushWords(): void {
    window.clearTimeout(this.wordTimer);
  }

  /** The service tells a line's words at once; here they come one by one, in time. */
  private followWords(id: number, words: number[], duration: number): void {
    this.hushWords();
    // Nobody is watching, and a sleeping page would only wake up for it.
    if (document.hidden) return;
    const times = wordTimes(this.cues.find((c) => c.id === id)?.text ?? '', words, duration);
    const start = performance.now();
    const step = (i: number) => {
      const next = times[i];
      if (!next) return;
      this.wordTimer = window.setTimeout(
        () => {
          this.events.word(id, next[0], next[1]);
          step(i + 1);
        },
        Math.max(0, next[2] - (performance.now() - start)),
      );
    };
    step(0);
  }
}
