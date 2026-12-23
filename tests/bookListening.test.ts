import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SpokenChapter } from '../src/lib/listen/chapter.ts';
import { wordTimes } from '../src/lib/listen/words.ts';
import { linesOf, type Block } from '../src/lib/listen/script.ts';
import { ListenSession, type ListenHost, type ListenState } from '../src/lib/listen/session.ts';
import { paragraphStep, type Cue, type Speaker, type SpeakerEvents, type SpeechVoice } from '../src/lib/listen/speaker.ts';
import { romanToNumber, sentences, sourceRange, speak, speechLang } from '../src/lib/listen/spoken.ts';
import { castFor, clampRate, DEFAULT_LISTEN_PREFS, firstVoices, langTag, namedVoices, voiceLabel, voicesFor } from '../src/lib/listen/voices.ts';

const block = (from: number, to: number, more: Partial<Block> = {}): Block => ({
  from, to, heading: false, message: false, apartBefore: false, apartAfter: false, cuts: [], gaps: [], ...more,
});
/** Paragraphs as a chapter's text has them, one after the other with nothing between. */
function chapterOf(paragraphs: Array<string | [string, Partial<Block>]>): { text: string; blocks: Block[] } {
  let text = '';
  const blocks = paragraphs.map((p) => {
    const [words, more] = typeof p === 'string' ? [p, {}] : p;
    const from = text.length;
    text += words;
    return block(from, text.length, more);
  });
  return { text, blocks };
}
const script = (paragraphs: Array<string | [string, Partial<Block>]>, contrast = true) => {
  const { text, blocks } = chapterOf(paragraphs);
  return linesOf(text, blocks, 'pt', contrast).map((l) => ({ ...l, written: text.slice(l.start, l.end), said: l.spoken.text }));
};
const say = (text: string) => speak(text, 0, text.length, 'pt', [], [], false).text;

describe('what the voice says', () => {
  it('ends a sentence at its full stop, not at an abbreviation, a number or an ellipsis that goes on', () => {
    const cut = (text: string) => sentences(text).map(([a, b]) => text.slice(a, b).trim());
    assert.deepEqual(cut('O Sr. Lima chegou às 3.40 com a Dra. Rute. Ninguém viu.'), ['O Sr. Lima chegou às 3.40 com a Dra. Rute.', 'Ninguém viu.']);
    assert.deepEqual(cut('Eu… não sei. “Vai?” Fui.'), ['Eu… não sei.', '“Vai?”', 'Fui.']);
  });

  it('never leaves out a letter between sentences', () => {
    const text = `Uma. Duas! ${'palavra, '.repeat(80)}fim? Sim.`;
    let at = 0;
    for (const [a, b] of sentences(text)) {
      assert.equal(text.slice(at, a).trim(), '');
      assert.ok(b - a <= 300, `a stretch of ${b - a}`);
      at = b;
    }
    assert.equal(text.slice(at).trim(), '');
  });

  it('reads abbreviations and numerals as people do', () => {
    assert.match(say('O Dr. Reis saiu.'), /^O doutor Reis/i);
    assert.match(say('Dom Pedro II reinou.'), /Pedro (segundo|2)/i);
    assert.match(say('vc vem? pq não?'), /você vem\? por ?que não\?/i);
  });

  it('knows a word in the voice’s text by its place in the book', () => {
    const text = 'O Dr. Reis saiu cedo.';
    const spoken = speak(text, 0, text.length, 'pt', [], [], false);
    const at = spoken.text.indexOf('saiu');
    const range = sourceRange(spoken, at, at + 4);
    assert.ok(range);
    assert.equal(text.slice(...range), 'saiu');
    const doctor = sourceRange(spoken, spoken.text.toLowerCase().indexOf('doutor'), spoken.text.toLowerCase().indexOf('doutor') + 6);
    assert.ok(doctor);
    assert.match(text.slice(...doctor), /^Dr/);
    // Some engines also tell when they get to the end, where there is no word.
    const end = spoken.text.length;
    assert.equal(sourceRange(spoken, end, end + 1), null);
    assert.equal(sourceRange(spoken, end, end), null);
  });

  it('counts in Roman, and only in Roman', () => {
    assert.deepEqual(['IV', 'XIX', 'XLII', 'IIII', 'VX', ''].map(romanToNumber), [4, 19, 42, 0, 0, 0]);
    assert.deepEqual(['pt-BR', 'en', 'es_MX', 'ja'].map(speechLang), ['pt', 'en', 'es', 'other']);
  });
});

describe('who says it', () => {
  it('gives a line of dialogue to the character and the rest of it to the narrator', () => {
    const lines = script(['A porta abriu.', '— Entre logo — disse Marta, sem olhar. — Está frio.']);
    assert.deepEqual(lines.map((l) => [l.part, l.written.replace(/[—\s]+/g, ' ').trim()]), [
      ['narrator', 'A porta abriu.'],
      ['dialogue', 'Entre logo'],
      ['narrator', 'disse Marta, sem olhar.'],
      ['dialogue', 'Está frio.'],
    ]);
    assert.ok(lines.every((l) => !l.said.includes('—')), 'the dash is never spoken');
    assert.deepEqual(lines.map((l) => l.paragraph), [0, 1, 1, 1]);
  });

  it('keeps one voice when told to, with the same words', () => {
    const paragraphs = ['— Entre logo — disse Marta. — Está frio.', ['Chego às 8', { message: true }] as [string, Partial<Block>]];
    const one = script(paragraphs, false);
    assert.ok(one.every((l) => l.part === 'narrator'));
    const letters = (lines: Array<{ said: string }>) => lines.map((l) => l.said).join(' ').replace(/[^\p{L}\d]+/gu, '');
    assert.equal(letters(one), letters(script(paragraphs)));
  });

  it('rests longer after a title and between scenes than between paragraphs', () => {
    const [title, first, second, third] = script([
      ['A partida', { heading: true }], 'O dia começou.', ['E acabou assim.', { apartAfter: true }], 'Meses depois, choveu.',
    ]);
    assert.ok(title.pause > second.pause / 2 && title.pause > first.pause);
    assert.ok(second.pause > first.pause);
    assert.ok(third.pause > 0);
    assert.equal(title.heading, true);
  });

  it('skips what the page marks as not for reading', () => {
    const text = 'Era tarde.12 Fomos embora.';
    const lines = linesOf(text, [block(0, text.length, { cuts: [[10, 12]] })], 'pt', true);
    assert.ok(!lines.some((l) => /12|doze/.test(l.spoken.text)));
  });
});

const voice = (id: string, lang: string, more: Partial<SpeechVoice> = {}): SpeechVoice => ({
  id, label: id, lang, engine: '', online: false, quality: 50, ...more,
});

describe('voices', () => {
  const all = [voice('zira', 'en-US'), voice('raquel', 'pt-PT', { quality: 90 }), voice('maria', 'pt-BR'), voice('faber', 'pt-BR', { quality: 80 })];

  it('offers those of the book’s language, its own country first and the best of them on top', () => {
    assert.deepEqual(voicesFor(all, 'pt-BR').map((v) => v.id), ['faber', 'maria', 'raquel']);
    assert.deepEqual(voicesFor(all, 'en').map((v) => v.id), ['zira']);
  });

  it('never leaves one that was downloaded for the app behind those of the phone, however slow it is', () => {
    const phone = ['a', 'b', 'c', 'd', 'e'].map((id) => voice(id, 'pt-BR', { quality: 80 }));
    const mine = voice('pore|faber/faber', 'pt-BR', { quality: 45 });
    const fitting = voicesFor([mine, ...phone], 'pt-BR');
    assert.deepEqual(firstVoices(fitting, 2, 'd').map((v) => v.id), ['a', 'b', 'd', mine.id]);
  });

  it('calls each voice of Android by a name', () => {
    const names = (...voices: Array<[engine: string, name: string]>) =>
      namedVoices(voices.map(([engine, name]) => ({ id: `${engine}|${name}`, name, engine }))).map((v) => [v.label, v.engine]);
    // One an engine has no name for is the only one it has, or the one set in Android's settings.
    assert.deepEqual(names(['RHVoice', 'pt']), [['RHVoice', '']]);
    assert.deepEqual(names(['Google', 'pt-br-x-afs-local'], ['Google', 'pt-BR-language']), [['Feminina 1', ''], ['Padrão', '']]);
    // With more than one engine, each says whose it is.
    assert.deepEqual(names(['Google', 'Ana'], ['Google', 'pt-BR-language'], ['RHVoice', 'pt']), [['Ana', 'Google'], ['Padrão', 'Google'], ['RHVoice', '']]);
    assert.deepEqual(names(['pore', 'Faber'], ['Google', 'Ana']), [['Faber', 'pore'], ['Ana', '']]);
    // Google's own name for its engine is longer than a phone is wide.
    assert.deepEqual(names(['Speech Recognition and Synthesis from Google', 'Ana'], ['RHVoice', 'pt']), [['Ana', 'Google'], ['RHVoice', '']]);
  });

  it('casts the chosen voice, and lets characters differ by tone when they have none of their own', () => {
    const prefs = { ...DEFAULT_LISTEN_PREFS, narrator: { pt: 'maria' }, rate: 1.4 };
    const cast = castFor(prefs, all, 'pt-BR');
    assert.equal(cast.narrator.voice, 'maria');
    assert.equal(cast.dialogue.voice, 'maria');
    assert.notEqual(cast.dialogue.pitch, cast.narrator.pitch);
    assert.equal(cast.rate, 1.4);
    assert.equal(castFor({ ...prefs, narrator: { pt: 'gone' } }, all, 'pt-BR').narrator.voice, 'faber', 'a voice since removed');
  });

  it('tidies names, languages and speeds', () => {
    assert.equal(voiceLabel('Microsoft Francisca Online (Natural) - Portuguese (Brazil)'), 'Francisca');
    assert.deepEqual(['pt-supertonic-F3', 'pt-br-x-ptd-local', 'Luciana'].map(voiceLabel), ['Supertonic F3', 'Masculina', 'Luciana']);
    assert.deepEqual(['pt', 'por', 'pt-BR', 'pt-BR-language', 'Ana', 'faber-medium'].map((name) => namedVoices([{ id: name, name, engine: 'E' }])[0].label), ['E', 'E', 'E', 'E', 'Ana', 'faber-medium']);
    assert.equal(langTag('pt_BR'), 'pt-BR');
    assert.deepEqual([0.1, 1.04, 9].map(clampRate), [0.6, 1, 2.4]);
  });

  it('spreads the words over the sound when the engine tells no times', () => {
    const text = 'Um dois três';
    const guessed = wordTimes(text, [], 1200);
    assert.deepEqual(guessed.map(([from, to]) => text.slice(from, to)), ['Um', 'dois', 'três']);
    assert.ok(guessed.every(([, , at], i) => at >= (guessed[i - 1]?.[2] ?? 0) && at < 1200));
    assert.deepEqual(wordTimes(text, [0, 2, 0, 3, 7, 400], 1200), [[0, 2, 0], [3, 7, 400]]);
  });
});

const cue = (id: number, paragraph: number): Cue => ({ id, text: 'x', part: 'narrator', pause: 0, paragraph, chapterEnd: false, chapter: '' });

it('a jump back lands on the start of the paragraph first, then on the one before', () => {
  const cues = [cue(0, 0), cue(1, 1), cue(2, 1), cue(3, 2)];
  assert.deepEqual([paragraphStep(cues, 2, -1), paragraphStep(cues, 1, -1), paragraphStep(cues, 0, -1)], [1, 0, 0]);
  assert.deepEqual([paragraphStep(cues, 1, 1), paragraphStep(cues, 3, 1)], [3, 3]);
});

/** A speaker that only writes down what it is asked, and speaks when told to. */
class Puppet implements Speaker {
  asked: string[] = [];
  cues: Cue[] = [];
  events: SpeakerEvents;
  constructor(events: SpeakerEvents) { this.events = events; }
  voices() { return Promise.resolve([]); }
  play(cues: Cue[], from: number) { this.cues = [...cues]; this.asked.push(`play ${from}`); this.events.playing(); this.events.line(from); }
  append(cues: Cue[]) { this.cues.push(...cues); this.asked.push(`append ${cues.length}`); }
  pause() { this.events.quiet('paused'); }
  resume() { this.asked.push('resume'); this.events.playing(); }
  seek(id: number) { this.asked.push(`seek ${id}`); this.events.line(id); }
  recast() { this.asked.push('recast'); }
  sleep() { this.asked.push('sleep'); }
  stop() { this.asked.push('stop'); }
  sample() {}
  destroy() { this.asked.push('destroy'); }
}

describe('a book being read aloud', () => {
  const file = (paragraphs: string[], skip = false): SpokenChapter => {
    const { text, blocks } = chapterOf(paragraphs);
    return { lines: linesOf(text, blocks, 'pt', true), length: text.length, skip };
  };
  const open = (files: SpokenChapter[], voices = Promise.resolve(true)) => {
    const states: ListenState[] = [];
    let puppet!: Puppet;
    const host: ListenHost = {
      spineCount: files.length,
      chapter: (i) => Promise.resolve(files[i]),
      chapterAt: (spine) => ({ index: spine, label: `Capítulo ${spine + 1}` }),
      about: () => Promise.resolve({ title: '', author: '', cover: '' }),
      ready: () => voices,
      cast: () => castFor(DEFAULT_LISTEN_PREFS, [], 'pt-BR'),
      changed: (s) => states.push(s),
      fellBack: () => {},
    };
    const session = new ListenSession(host, (events) => (puppet = new Puppet(events)));
    return { session, puppet, states };
  };
  const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
  const book = () => [file(['Todos os direitos reservados.'], true), file(['Primeiro aqui.', 'Depois ali.', 'Por fim, lá.']), file([]), file(['Outro capítulo começa.'])];

  it('passes over the copyright page and goes on into the next chapter without being asked', async () => {
    const { session, puppet } = open(book());
    await session.start(0, 0);
    await settled();
    assert.deepEqual(puppet.asked, ['play 0', 'append 1']);
    assert.deepEqual(puppet.cues.map((c) => c.id), [0, 1, 2, 3]);
    assert.deepEqual(puppet.cues.map((c) => c.chapterEnd), [false, false, true, true]);
    assert.deepEqual(puppet.cues.map((c) => c.chapter), ['Capítulo 2', 'Capítulo 2', 'Capítulo 2', 'Capítulo 4']);
    puppet.events.line(3);
    assert.deepEqual([session.state.line?.spine, session.state.line?.start], [3, 0]);
  });

  it('starts at the sentence asked for, even on a page it would pass over', async () => {
    const { session, puppet } = open(book());
    await session.start(1, 'Primeiro aqui.'.length + 3);
    assert.equal(puppet.asked[0], 'play 1');
    await session.start(0, 0, true);
    assert.equal(session.state.line?.spine, 0);
  });

  it('tells the page which word is being said, and drops one of a line already gone', async () => {
    const { session, puppet } = open(book());
    await session.start(1, 0);
    puppet.events.line(1);
    puppet.events.word(1, 0, 6);
    const at = 'Primeiro aqui.'.length;
    assert.deepEqual(session.state.word, [at, at + 6]);
    puppet.events.line(2);
    puppet.events.word(1, 0, 6);
    assert.equal(session.state.word, null);
  });

  it('goes back from the first paragraph into the chapter before', async () => {
    const { session, puppet } = open(book());
    await session.start(3, 0);
    await session.skip(-1);
    assert.deepEqual([session.state.line?.spine, puppet.cues[session.state.line!.id].text], [1, 'Por fim, lá.']);
  });

  it('pauses, goes on, and makes the script anew only if it changed meanwhile', async () => {
    const { session, puppet } = open(book());
    await session.start(1, 0);
    await settled();
    session.toggle();
    assert.deepEqual([session.state.status, session.state.quiet], ['paused', 'paused']);
    session.toggle();
    assert.equal(puppet.asked.at(-1), 'resume');
    session.toggle();
    session.rewrite();
    session.toggle();
    await settled();
    assert.ok(puppet.asked.slice(3).some((a) => a.startsWith('play')));
  });

  it('ends with the book, and says that it was the end', async () => {
    const { session, puppet } = open(book());
    await session.start(3, 0);
    puppet.events.quiet('finished');
    assert.deepEqual([session.state.status, session.state.quiet, session.state.line], ['off', 'finished', null]);
  });

  it('a second start wins over one still opening its chapter', async () => {
    const { session } = open(book());
    await Promise.all([session.start(1, 0), session.start(3, 0)]);
    assert.equal(session.state.line?.spine, 3);
  });

  it('shows at once that it is starting, and lets go when told to before it began', async () => {
    let arrive!: (some: boolean) => void;
    const { session, puppet } = open(book(), new Promise((resolve) => (arrive = resolve)));
    const starting = session.start(1, 0);
    assert.equal(session.state.status, 'loading');
    session.toggle();
    arrive(true);
    await starting;
    assert.equal(session.state.status, 'off');
    assert.ok(!puppet.asked.some((a) => a.startsWith('play')));
  });

  it('stays quiet on a phone without voices', async () => {
    const { session, puppet } = open(book(), Promise.resolve(false));
    await session.start(1, 0);
    assert.deepEqual([session.state.status, puppet.asked], ['off', ['stop']]);
  });

  it('knows how long the chapter still takes', async () => {
    const { session, puppet } = open(book());
    await session.start(1, 0);
    const whole = session.chapterLeft();
    puppet.events.line(2);
    assert.ok(session.chapterLeft() < whole && session.chapterLeft() > 0);
  });
});
