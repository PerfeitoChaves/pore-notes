/**
 * A computer's voices: the browser's (Web Speech; in Edge and in the Windows app these
 * include Microsoft's) and the app's own, which the local server speaks.
 */
import { isLocalVoice, LocalLines, localVoices, retuned } from './localVoice.ts';
import { paragraphStep, type About, type Cast, type Cue, type Quiet, type Sleep, type Speaker, type SpeakerEvents, type SpeechVoice } from './speaker.ts';
import { langTag, voiceLabel } from './voices.ts';
import { WordFollower } from './words.ts';

/** Lines of the app's own voices made ready beyond the one being said. */
const AHEAD = 6;
/** A line that takes longer than this to be ready is told about. */
const PATIENCE = 400;

const quality = (v: SpeechSynthesisVoice) =>
  /natural/i.test(v.name) ? 90 : /enhanced|premium|siri/i.test(v.name) ? 80 : /google/i.test(v.name) ? 60 : v.localService ? 40 : 50;

const engineOf = (v: SpeechSynthesisVoice) => /^(Microsoft|Google|Apple|eSpeak)/i.exec(v.name)?.[1] ?? '';

export class WebSpeaker implements Speaker {
  private events: SpeakerEvents;
  private cues: Cue[] = [];
  private at = 0;
  /** The line on the page: the last one heard, or jumped to. In the silence after one, `at` is already on the next. */
  private shown = 0;
  private cast: Cast | null = null;
  private speaking = false;
  private timer = 0;
  private sleepTimer = 0;
  private sleepAtChapter = false;
  /** What is being said; events of anything else come too late. (Kept also because Chrome would
      otherwise collect the utterance, and its `end` never come.) */
  private current: SpeechSynthesisUtterance | null = null;
  private lines = new LocalLines();
  private audio: HTMLAudioElement | null = null;
  /** Grows whenever something else is to be said: what was on its way comes too late. */
  private turn = 0;
  private words = new WordFollower();
  /** One of the app's voices that failed; the browser's take over until voices change. */
  private broken = '';
  private about: About | null = null;

  constructor(events: SpeakerEvents) {
    this.events = events;
  }

  static get available(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  }

  async voices(): Promise<SpeechVoice[]> {
    const own = await localVoices().catch(() => []);
    // Without the browser's there is still something to choose from: no need to insist.
    const list = await this.browserVoices(own.length > 0 ? 600 : 2500);
    const engines = new Set(list.map(engineOf));
    const browser = list.map((v) => ({
      id: v.voiceURI,
      label: voiceLabel(v.name),
      lang: langTag(v.lang),
      engine: engines.size > 1 ? engineOf(v) : '',
      online: !v.localService,
      quality: quality(v),
    }));
    return [...own, ...browser];
  }

  /** The list is empty until the browser has loaded it, and nothing says when there is none. */
  private browserVoices(patience: number): Promise<SpeechSynthesisVoice[]> {
    const synth = window.speechSynthesis;
    const now = synth.getVoices();
    if (now.length > 0) return Promise.resolve(now);
    return new Promise((resolve) => {
      const done = () => {
        synth.removeEventListener('voiceschanged', done);
        window.clearTimeout(limit);
        resolve(synth.getVoices());
      };
      const limit = window.setTimeout(done, patience);
      synth.addEventListener('voiceschanged', done);
    });
  }

  play(cues: Cue[], from: number, cast: Cast, about: About): void {
    this.cues = [...cues];
    this.cast = cast;
    this.about = about;
    this.broken = '';
    this.lines.forgive();
    this.at = Math.max(0, this.cues.findIndex((c) => c.id === from));
    this.shown = from;
    this.speaking = true;
    this.events.playing();
    this.say();
  }

  append(cues: Cue[]): void {
    this.cues.push(...cues);
    if (this.speaking) this.prepare();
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
    // The app's own voice may take a while to say it: the page goes there all the same.
    this.tell(id);
    if (this.speaking) this.say();
  }

  recast(cast: Cast): void {
    this.cast = cast;
    this.broken = '';
    this.lines.forgive();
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
    if (this.audio?.src) {
      if (this.audio.src.startsWith('blob:')) URL.revokeObjectURL(this.audio.src);
      this.audio.onended = null;
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.speaking = false;
    this.cues = [];
    this.at = 0;
    this.lines.want([]);
    this.forgetMediaKeys();
  }

  destroy(): void {
    this.stop();
  }

  sample(text: string, cast: Cast): void {
    if (this.speaking) this.quiet('paused');
    this.hush();
    const { voice, pitch } = cast.narrator;
    if (!isLocalVoice(voice)) {
      window.speechSynthesis.speak(this.utter(text, cast, 'narrator'));
      return;
    }
    const mine = this.turn;
    const line = { voice, text };
    this.lines.want([line]);
    void this.lines.get(line).then((audio) => {
      if (audio && mine === this.turn) void this.sound(audio, cast.rate, pitch).catch(() => {});
    });
  }

  private tell(id: number): void {
    this.shown = id;
    this.events.line(id);
  }

  private hush(): void {
    window.clearTimeout(this.timer);
    this.current = null;
    this.turn++;
    this.words.stop();
    this.audio?.pause();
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
    this.prepare();
    const own = this.cast[cue.part].voice;
    if (isLocalVoice(own) && own !== this.broken) {
      void this.sayOwn(cue, this.cast);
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
      if (mine()) this.said(cue);
    };
    u.onerror = (e) => {
      if (!mine() || e.error === 'canceled' || e.error === 'interrupted') return;
      this.quiet('error', e.error === 'network' ? 'network' : '');
    };
    this.tell(cue.id);
    window.speechSynthesis.speak(u);
  }
  /** The line ended; the next one comes after its pause. */
  private said(cue: Cue): void {
    this.at++;
    if (this.sleepAtChapter && cue.chapterEnd) {
      this.sleepAtChapter = false;
      this.quiet('sleep');
      return;
    }
    this.timer = window.setTimeout(() => this.say(), cue.pause / (this.cast?.rate ?? 1));
  }

  /** Has the next lines of the app's own voices made. */
  private prepare(): void {
    const { cast } = this;
    if (!cast) return;
    this.lines.want(
      this.cues
        .slice(this.at, this.at + AHEAD + 1)
        .map((c) => ({ voice: cast[c.part].voice, text: c.text }))
        .filter((l) => isLocalVoice(l.voice) && l.voice !== this.broken),
    );
  }

  private async sayOwn(cue: Cue, cast: Cast): Promise<void> {
    const mine = this.turn;
    const { voice, pitch } = cast[cue.part];
    const line = { voice, text: cue.text };
    if (!this.lines.isReady(line)) this.timer = window.setTimeout(() => this.events.waiting(), PATIENCE);
    const audio = await this.lines.get(line);
    if (mine !== this.turn) return;
    window.clearTimeout(this.timer);
    try {
      if (!audio) throw new Error('voice');
      const player = await this.sound(audio, cast.rate, pitch, () => {
        if (mine === this.turn) this.said(cue);
      });
      if (mine !== this.turn) return;
      this.tell(cue.id);
      this.answerMediaKeys(cue);
      const duration = (player.duration * 1000) / player.playbackRate;
      this.words.follow(cue.text, [], duration, (from, to) => this.events.word(cue.id, from, to));
    } catch {
      if (mine !== this.turn) return;
      this.broken = voice;
      this.events.fallback('');
      this.say();
    }
  }

  /** Plays a line at any speed and tone; answers once it is heard. */
  private async sound(wav: ArrayBuffer, rate: number, pitch: number, ended?: () => void): Promise<HTMLAudioElement> {
    const player = (this.audio ??= new Audio());
    const url = URL.createObjectURL(new Blob([retuned(wav, pitch)], { type: 'audio/wav' }));
    if (player.src) URL.revokeObjectURL(player.src);
    player.onended = ended ?? null;
    player.src = url;
    // The higher tone came with a higher speed: what is asked for is counted from there.
    player.defaultPlaybackRate = player.playbackRate = rate / pitch;
    player.preservesPitch = true;
    await player.play();
    return player;
  }

  /** The keyboard's media keys, and the system's own controls, answer to the reading. */
  private answerMediaKeys(cue: Cue): void {
    const session = navigator.mediaSession;
    if (!session || !this.about) return;
    const { title, author, cover } = this.about;
    session.metadata = new MediaMetadata({
      title: cue.chapter || title,
      artist: [title, author].filter(Boolean).join(' · '),
      artwork: cover ? [{ src: cover }] : [],
    });
    const jump = (way: 1 | -1) => this.seek(paragraphStep(this.cues, this.shown, way));
    session.setActionHandler('play', () => this.resume());
    session.setActionHandler('pause', () => this.pause());
    session.setActionHandler('previoustrack', () => jump(-1));
    session.setActionHandler('nexttrack', () => jump(1));
  }

  private forgetMediaKeys(): void {
    const session = navigator.mediaSession;
    if (!session || !this.audio) return;
    session.metadata = null;
    for (const key of ['play', 'pause', 'previoustrack', 'nexttrack'] as const) session.setActionHandler(key, null);
  }
}
