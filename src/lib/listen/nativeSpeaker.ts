/** Android's voices, through PoreSpeechService: it goes on with the screen off. */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { About, Cast, Cue, Quiet, Sleep, Speaker, SpeakerEvents, SpeechVoice } from './speaker.ts';
import { isUnnamed, langTag, voiceLabel } from './voices.ts';
import type { PackHost, VoicePack } from './packs.ts';
import { WordFollower } from './words.ts';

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
  packs(): Promise<{ packs: VoicePack[] }>;
  installPack(options: { id: string; metered: boolean }): Promise<void>;
  cancelPack(options: { id: string }): Promise<void>;
  removePack(options: { id: string }): Promise<void>;
  addListener(eventName: 'speech', listenerFunc: (event: NativeEvent) => void): Promise<PluginListenerHandle>;
}

const PoreSpeech = registerPlugin<PoreSpeechContract>('PoreSpeech');

export const nativePacks: PackHost = {
  list: () => PoreSpeech.packs().then((r) => r.packs),
  install: (id, metered) => PoreSpeech.installPack({ id, metered }),
  cancel: (id) => PoreSpeech.cancelPack({ id }),
  remove: (id) => PoreSpeech.removePack({ id }),
};

export const openVoiceSettings = () => PoreSpeech.openSettings().then((r) => r.opened, () => false);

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
  private words = new WordFollower();

  constructor(events: SpeakerEvents) {
    this.events = events;
    this.handle = PoreSpeech.addListener('speech', (e) => this.on(e));
  }

  async voices(): Promise<SpeechVoice[]> {
    const { voices } = await PoreSpeech.voices();
    // The app's own voices always say which they are; the phone's, only when it has more than one engine.
    const own = (v: NativeVoice) => v.id.startsWith('pore|');
    const engines = new Set(voices.filter((v) => !own(v)).map((v) => v.engine));
    return voices.map((v) => ({
      id: v.id,
      label: isUnnamed(v.name) ? v.engine : voiceLabel(v.name),
      lang: langTag(v.lang),
      engine: (own(v) || engines.size > 1) && !isUnnamed(v.name) ? v.engine : '',
      online: v.online,
      quality: v.quality,
    }));
  }

  play(cues: Cue[], from: number, cast: Cast, about: About): void {
    this.words.stop();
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
    this.words.stop();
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
        this.words.follow(this.cues.find((c) => c.id === e.id)?.text ?? '', e.words, e.duration, (from, to) =>
          this.events.word(e.id, from, to),
        );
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
        this.words.stop();
        break;
      case 'quiet':
        this.words.stop();
        if (e.why === 'closed' || e.why === 'finished') this.held = false;
        this.events.quiet(e.why, e.message);
        break;
    }
  }
}
