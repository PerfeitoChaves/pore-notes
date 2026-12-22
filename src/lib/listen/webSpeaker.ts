/** The browser's own voices (Web Speech). In Edge and in the Windows app these include Microsoft's. */
import type { About, Cast, Cue, Quiet, Sleep, Speaker, SpeakerEvents, SpeechVoice } from './speaker.ts';
import { langTag, voiceLabel } from './voices.ts';

const quality = (v: SpeechSynthesisVoice) =>
  /natural/i.test(v.name) ? 90 : /enhanced|premium|siri/i.test(v.name) ? 80 : /google/i.test(v.name) ? 60 : v.localService ? 40 : 50;

const engineOf = (v: SpeechSynthesisVoice) => /^(Microsoft|Google|Apple|eSpeak)/i.exec(v.name)?.[1] ?? '';

export class WebSpeaker implements Speaker {
  private events: SpeakerEvents;
  private cues: Cue[] = [];
  private at = 0;
  private cast: Cast | null = null;
  private speaking = false;
  private timer = 0;
  private sleepTimer = 0;
  private sleepAtChapter = false;
  /** What is being said; events of anything else come too late. (Kept also because Chrome would
      otherwise collect the utterance, and its `end` never come.) */
  private current: SpeechSynthesisUtterance | null = null;

  constructor(events: SpeakerEvents) {
    this.events = events;
  }

  static get available(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  }

  async voices(): Promise<SpeechVoice[]> {
    const list = await this.browserVoices();
    const engines = new Set(list.map(engineOf));
    return list.map((v) => ({
      id: v.voiceURI,
      label: voiceLabel(v.name),
      lang: langTag(v.lang),
      engine: engines.size > 1 ? engineOf(v) : '',
      online: !v.localService,
      quality: quality(v),
    }));
  }

  /** The list is empty until the browser has loaded it, and nothing says when there is none. */
  private browserVoices(): Promise<SpeechSynthesisVoice[]> {
    const synth = window.speechSynthesis;
    const now = synth.getVoices();
    if (now.length > 0) return Promise.resolve(now);
    return new Promise((resolve) => {
      const done = () => {
        synth.removeEventListener('voiceschanged', done);
        window.clearTimeout(limit);
        resolve(synth.getVoices());
      };
      const limit = window.setTimeout(done, 2500);
      synth.addEventListener('voiceschanged', done);
    });
  }

  play(cues: Cue[], from: number, cast: Cast, _about: About): void {
    this.cues = [...cues];
    this.cast = cast;
    this.at = Math.max(0, this.cues.findIndex((c) => c.id === from));
    this.speaking = true;
    this.events.playing();
    this.say();
  }

  append(cues: Cue[]): void {
    this.cues.push(...cues);
  }

  pause(): void {
    this.quiet('paused');
  }

  resume(): void {
    if (this.speaking || this.at >= this.cues.length) return;
    this.speaking = true;
    this.events.playing();
    this.say();
  }

  seek(id: number): void {
    const i = this.cues.findIndex((c) => c.id === id);
    if (i < 0) return;
    this.at = i;
    if (this.speaking) this.say();
    else this.events.line(id);
  }

  recast(cast: Cast): void {
    this.cast = cast;
    if (this.speaking) this.say();
  }

  sleep(when: Sleep): void {
    window.clearTimeout(this.sleepTimer);
    this.sleepAtChapter = when === 'chapter';
    if (typeof when === 'number') this.sleepTimer = window.setTimeout(() => this.quiet('sleep'), when);
  }

  stop(): void {
    this.sleep(null);
    this.hush();
    this.speaking = false;
    this.cues = [];
    this.at = 0;
  }

  destroy(): void {
    this.stop();
  }

  sample(text: string, cast: Cast): void {
    if (this.speaking) this.quiet('paused');
    this.hush();
    window.speechSynthesis.speak(this.utter(text, cast, 'narrator'));
  }

  private hush(): void {
    window.clearTimeout(this.timer);
    this.current = null;
    window.speechSynthesis.cancel();
  }

  private quiet(why: Quiet, message?: string): void {
    if (!this.speaking) return;
    this.speaking = false;
    if (why === 'sleep') this.sleep(null);
    this.hush();
    this.events.quiet(why, message);
  }

  private utter(text: string, cast: Cast, part: Cue['part']): SpeechSynthesisUtterance {
    const u = new SpeechSynthesisUtterance(text);
    const { voice, pitch } = cast[part];
    const found = window.speechSynthesis.getVoices().find((v) => v.voiceURI === voice);
    if (found) u.voice = found;
    u.lang = found?.lang ?? cast.lang;
    u.rate = cast.rate;
    u.pitch = pitch;
    this.current = u;
    return u;
  }

  private say(): void {
    this.hush();
    const cue = this.cues[this.at];
    if (!cue || !this.cast) {
      this.quiet('finished');
      return;
    }
    const u = this.utter(cue.text, this.cast, cue.part);
    const mine = () => this.current === u;
    u.onboundary = (e) => {
      if (!mine() || (e.name && e.name !== 'word')) return;
      const length = e.charLength || (/^\S+/.exec(cue.text.slice(e.charIndex))?.[0].length ?? 1);
      this.events.word(cue.id, e.charIndex, e.charIndex + length);
    };
    u.onend = () => {
      if (!mine()) return;
      this.at++;
      if (this.sleepAtChapter && cue.chapterEnd) {
        this.sleepAtChapter = false;
        this.quiet('sleep');
        return;
      }
      this.timer = window.setTimeout(() => this.say(), cue.pause / (this.cast?.rate ?? 1));
    };
    u.onerror = (e) => {
      if (!mine() || e.error === 'canceled' || e.error === 'interrupted') return;
      this.quiet('error', e.error === 'network' ? 'network' : '');
    };
    this.events.line(cue.id);
    window.speechSynthesis.speak(u);
  }
}
