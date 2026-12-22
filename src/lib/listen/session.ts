/**
 * One book being read aloud: feeds the speaker chapter after chapter and
 * tells the page which words are being said. It knows nothing of the page.
 */
import type { SpokenChapter } from './chapter.ts';
import type { Line, Part } from './script.ts';
import { sourceRange } from './spoken.ts';
import { paragraphStep, type About, type Cast, type Cue, type Quiet, type Sleep, type Speaker, type SpeakerEvents } from './speaker.ts';

export interface SaidLine {
  id: number;
  spine: number;
  start: number;
  end: number;
  part: Part;
  /** Length of the text of the file it is in. */
  length: number;
}

export interface ListenState {
  status: 'off' | 'loading' | 'playing' | 'paused';
  line: SaidLine | null;
  /** The word being said, in the chapter's text, where the voice tells. */
  word: [number, number] | null;
  sleep: { until: number } | 'chapter' | null;
  /** Why it last went quiet. */
  quiet: Quiet | null;
  message: string;
}

export interface ListenHost {
  spineCount: number;
  chapter(spine: number): Promise<SpokenChapter>;
  /** The chapter a place belongs to; `share` is how far into the file it is. */
  chapterAt(spine: number, share: number): { index: number; label: string };
  about(): Promise<About>;
  /** Has the voices at hand; false when there are none. */
  ready(): Promise<boolean>;
  cast(): Cast;
  changed(state: ListenState): void;
  /** The chosen voice could not speak, and the phone's own does. */
  fellBack(message: string): void;
}

export const SILENT: ListenState = { status: 'off', line: null, word: null, sleep: null, quiet: null, message: '' };

/** Kept queued ahead: some twenty minutes, in case the phone puts the page to sleep. */
const AHEAD = 18_000;
/** How fast a voice goes through a text at rate 1, until this one has been timed. */
const CHARS_PER_SECOND = 14.5;

export class ListenSession {
  state: ListenState = SILENT;
  private host: ListenHost;
  private speaker: Speaker;
  private said: Array<SaidLine & { line: Line; chapter: number }> = [];
  private cues: Cue[] = [];
  /** The next file to queue. */
  private next = 0;
  private filling = false;
  /** Bumped at every start and stop: what was being prepared is then dropped. */
  private run = 0;
  /** The script was made with other settings: resuming makes it anew. */
  private stale = false;
  private pace = CHARS_PER_SECOND;
  private lineSince = 0;

  constructor(host: ListenHost, makeSpeaker: (events: SpeakerEvents) => Speaker) {
    this.host = host;
    this.speaker = makeSpeaker({
      line: (id) => this.onLine(id),
      word: (id, from, to) => this.onWord(id, from, to),
      playing: () => this.set({ status: 'playing', quiet: null, message: '' }),
      waiting: () => this.set({ status: 'loading' }),
      fallback: (message) => this.host.fellBack(message),
      quiet: (why, message = '') => this.onQuiet(why, message),
    });
  }

  private set(change: Partial<ListenState>): void {
    this.state = { ...this.state, ...change };
    this.host.changed(this.state);
  }

  voices() {
    return this.speaker.voices();
  }

  /**
   * Reads from a place on. Unless that very passage was asked for, pages like
   * the copyright notice are passed over. False when nothing is left to read.
   */
  async start(spine: number, at: number, exact = false): Promise<boolean> {
    const run = ++this.run;
    this.stale = false;
    this.lineSince = 0;
    this.set({ status: 'loading', word: null, quiet: null, message: '' });
    const [about, ready] = await Promise.all([this.host.about(), this.host.ready()]);
    if (run !== this.run) return true;
    if (!ready) {
      this.stop('error');
      return true;
    }
    for (let file = spine; file < this.host.spineCount; file++) {
      const chapter = await this.host.chapter(file);
      if (run !== this.run) return true;
      const from = file === spine ? chapter.lines.findIndex((l) => l.end > at) : 0;
      if (from < 0 || chapter.lines.length === 0 || (chapter.skip && !(exact && file === spine))) continue;
      this.said = [];
      this.cues = [];
      this.next = file + 1;
      this.filling = false;
      const cues = this.queue(file, chapter);
      this.speaker.play(cues, from, this.host.cast(), about);
      void this.fill();
      return true;
    }
    if (run === this.run) this.stop('finished');
    return false;
  }

  /** Adds a file's lines and says what they are to the speaker. */
  private queue(spine: number, chapter: SpokenChapter): Cue[] {
    const share = (at: number) => at / Math.max(1, chapter.length);
    const places = chapter.lines.map((l) => this.host.chapterAt(spine, share(l.start)));
    const after = spine + 1 < this.host.spineCount ? this.host.chapterAt(spine + 1, 0).index : -1;
    const base = this.said.length;
    const paragraphs = (this.cues[this.cues.length - 1]?.paragraph ?? -1) + 1;
    const cues = chapter.lines.map((line, i): Cue => ({
      id: base + i,
      text: line.spoken.text,
      part: line.part,
      pause: line.pause,
      paragraph: paragraphs + line.paragraph,
      chapterEnd: (places[i + 1]?.index ?? after) !== places[i].index,
      chapter: places[i].label,
    }));
    chapter.lines.forEach((line, i) => {
      const { start, end, part } = line;
      this.said.push({ id: base + i, spine, start, end, part, length: chapter.length, line, chapter: places[i].index });
    });
    this.cues.push(...cues);
    return cues;
  }

  /** Keeps the speaker supplied. */
  private async fill(): Promise<void> {
    if (this.filling) return;
    this.filling = true;
    const run = this.run;
    try {
      while (run === this.run && this.next < this.host.spineCount && this.charsAhead() < AHEAD) {
        const file = this.next;
        const chapter = await this.host.chapter(file);
        if (run !== this.run) return;
        this.next = file + 1;
        if (!chapter.skip && chapter.lines.length > 0) this.speaker.append(this.queue(file, chapter));
      }
    } finally {
      if (run === this.run) this.filling = false;
    }
  }

  private charsAhead(): number {
    let chars = 0;
    for (let i = this.state.line?.id ?? 0; i < this.cues.length && chars < AHEAD; i++) chars += this.cues[i].text.length;
    return chars;
  }

  toggle(): void {
    if (this.state.status === 'loading' && this.cues.length === 0) this.stop();
    else if (this.state.status === 'playing' || this.state.status === 'loading') this.speaker.pause();
    else if (this.state.status === 'paused') {
      const { line } = this.state;
      if (this.stale && line) void this.start(line.spine, line.start, true);
      else this.speaker.resume();
    }
  }

  pause(): void {
    if (this.state.status === 'playing') this.speaker.pause();
  }

  /** A paragraph on or back; from the first one of a file, into the one before. */
  async skip(way: 1 | -1): Promise<void> {
    const { line } = this.state;
    if (!line) return;
    this.lineSince = 0;
    const to = paragraphStep(this.cues, line.id, way);
    if (to !== line.id) {
      this.speaker.seek(to);
      return;
    }
    const first = this.said[0];
    if (way === 1 || first.id !== line.id) return;
    const run = this.run;
    for (let file = first.spine - 1; file >= 0; file--) {
      const chapter = await this.host.chapter(file);
      if (run !== this.run) return;
      const last = chapter.lines[chapter.lines.length - 1];
      if (!last || chapter.skip) continue;
      const start = chapter.lines.find((l) => l.paragraph === last.paragraph) ?? last;
      await this.start(file, start.start);
      return;
    }
  }

  /** Voice, speed or pitch changed. */
  recast(): void {
    this.lineSince = 0;
    if (this.state.status !== 'off') this.speaker.recast(this.host.cast());
  }

  /** The script itself changed, not only who reads it. */
  rewrite(): void {
    const { line, status } = this.state;
    if (status === 'playing' && line) void this.start(line.spine, line.start, true);
    else this.stale = true;
  }

  sleep(when: Sleep): void {
    this.speaker.sleep(when);
    this.set({ sleep: typeof when === 'number' ? { until: Date.now() + when } : when });
  }

  sample(text: string, cast: Cast): void {
    this.speaker.sample(text, cast);
  }

  destroy(): void {
    this.run++;
    this.speaker.destroy();
  }

  stop(why: Quiet = 'closed'): void {
    this.run++;
    this.said = [];
    this.cues = [];
    this.speaker.stop();
    this.set({ ...SILENT, quiet: why });
  }

  /** How long the rest of the chapter takes, in ms. */
  chapterLeft(): number {
    const { line } = this.state;
    if (!line) return 0;
    const chapter = this.said[line.id]?.chapter;
    let chars = 0;
    let silence = 0;
    for (let i = line.id; i < this.said.length && this.said[i].chapter === chapter; i++) {
      chars += this.cues[i].text.length;
      silence += this.cues[i].pause;
    }
    const { rate } = this.host.cast();
    return ((chars / this.pace) * 1000 + silence) / rate;
  }

  /** Characters of the book the voice goes through in a second, at the speed chosen. */
  speed(): number {
    return this.pace * this.host.cast().rate;
  }

  private onLine(id: number): void {
    const said = this.said[id];
    if (!said) return;
    const now = Date.now();
    const before = this.cues[id - 1];
    // Only a line heard from start to end says how fast the voice is.
    if (this.lineSince > 0 && this.state.line?.id === id - 1 && before && before.text.length > 40) {
      const { rate } = this.host.cast();
      const seconds = (now - this.lineSince - before.pause / rate) / 1000;
      const measured = before.text.length / Math.max(0.2, seconds) / rate;
      if (measured > 5 && measured < 40) this.pace += (measured - this.pace) * 0.2;
    }
    this.lineSince = this.state.status === 'playing' ? now : 0;
    const { spine, start, end, part, length } = said;
    const { status } = this.state;
    this.set({
      line: { id, spine, start, end, part, length },
      word: null,
      status: status === 'loading' ? 'playing' : status,
    });
    void this.fill();
  }

  private onWord(id: number, from: number, to: number): void {
    const said = this.said[id];
    if (!said || this.state.line?.id !== id) return;
    const word = sourceRange(said.line.spoken, from, to);
    if (word) this.set({ word });
  }

  private onQuiet(why: Quiet, message: string): void {
    this.lineSince = 0;
    if (why === 'closed' || why === 'finished') {
      this.stop(why);
      return;
    }
    this.set({ status: 'paused', quiet: why, message, ...(why === 'sleep' ? { sleep: null } : {}) });
  }
}
