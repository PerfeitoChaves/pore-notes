/** Following along: which word of a line is being said. */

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

/** Tells a line's words one by one, in time, from when it starts. */
export class WordFollower {
  private timer = 0;

  /** `duration` in ms, at the speed it is heard. */
  follow(text: string, words: readonly number[], duration: number, say: (from: number, to: number) => void): void {
    this.stop();
    // Nobody is watching, and a sleeping page would only wake up for it.
    if (document.hidden) return;
    const times = wordTimes(text, words, duration);
    const start = performance.now();
    const step = (i: number) => {
      const next = times[i];
      if (!next) return;
      this.timer = window.setTimeout(
        () => {
          say(next[0], next[1]);
          step(i + 1);
        },
        Math.max(0, next[2] - (performance.now() - start)),
      );
    };
    step(0);
  }

  stop(): void {
    window.clearTimeout(this.timer);
  }
}
