/**
 * What the reader asks of a voice, whoever provides it: the browser on a
 * computer (`webSpeaker`), Android's engines on a phone (`nativeSpeaker`).
 */
import type { Part } from './script.ts';

export interface SpeechVoice {
  /** Unique across engines. */
  id: string;
  label: string;
  /** Tag such as pt-BR. */
  lang: string;
  /** The app or company behind it, when there is more than one. */
  engine: string;
  /** Needs the internet to speak. */
  online: boolean;
  /** 0 to 100; how good it is expected to sound. */
  quality: number;
}

export interface CueVoice {
  /** '' lets the engine choose for the book's language. */
  voice: string;
  /** 1 is the voice's own. */
  pitch: number;
}

/** The voice of each part, and how fast they all speak. */
export interface Cast extends Record<Part, CueVoice> {
  lang: string;
  rate: number;
}

/** One line in the speaker's queue. */
export interface Cue {
  /** Grows by one from line to line; the first of a session is 0. */
  id: number;
  text: string;
  part: Part;
  pause: number;
  paragraph: number;
  /** The last line of a chapter. */
  chapterEnd: boolean;
  /** What the lock screen says is being read. */
  chapter: string;
}

export interface About {
  title: string;
  author: string;
  /** A small picture, as a data: URL, or ''. */
  cover: string;
}

/** When to stop by itself: after so many ms, or at the end of the chapter. */
export type Sleep = number | 'chapter' | null;

/** Why the voice went quiet. */
export type Quiet =
  /** Somebody paused it, here or on the lock screen. */
  | 'paused'
  /** Another app took the sound, or the headphones came off. */
  | 'interrupted'
  | 'sleep'
  /** The queue ran out. */
  | 'finished'
  /** Closed from outside the app. */
  | 'closed'
  | 'error';

export interface SpeakerEvents {
  /** This line is being said from now on. */
  line(id: number): void;
  /** Characters `from` to `to` of the line's text are being said. */
  word(id: number, from: number, to: number): void;
  playing(): void;
  /** The next line is taking a while: a slow engine, or a slow connection. */
  waiting(): void;
  /** The chosen voice failed and the phone's own took over. */
  fallback(message: string): void;
  quiet(why: Quiet, message?: string): void;
}

export interface Speaker {
  voices(): Promise<SpeechVoice[]>;
  /** Forgets what was queued and reads `cues` from the one with id `from`. */
  play(cues: Cue[], from: number, cast: Cast, about: About): void;
  append(cues: Cue[]): void;
  pause(): void;
  /** Goes on from the start of the line it was in. */
  resume(): void;
  /** To the line with this id, speaking or not as before. */
  seek(id: number): void;
  /** Changes the voices; the line being said starts over in the new one. */
  recast(cast: Cast): void;
  sleep(when: Sleep): void;
  stop(): void;
  /** Says a sentence on its own, to try a voice. Whatever was being read is paused. */
  sample(text: string, cast: Cast): void;
  /** Stops for good. */
  destroy(): void;
}

/** Where a jump of one paragraph lands: back to this one's start first, as music players do. */
export function paragraphStep(cues: readonly Cue[], at: number, way: 1 | -1): number {
  const i = cues.findIndex((c) => c.id === at);
  if (i < 0) return at;
  const first = (k: number) => {
    while (k > 0 && cues[k - 1].paragraph === cues[k].paragraph) k--;
    return k;
  };
  if (way === 1) {
    let k = i;
    while (k < cues.length && cues[k].paragraph === cues[i].paragraph) k++;
    return k < cues.length ? cues[k].id : at;
  }
  const start = first(i);
  return cues[start < i ? start : first(Math.max(0, start - 1))].id;
}
