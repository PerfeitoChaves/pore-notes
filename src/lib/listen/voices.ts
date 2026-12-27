/** Names, order and choice of voices. Engines describe theirs in very different ways. */
import type { Cast, SpeechVoice } from './speaker.ts';
import type { Part } from './script.ts';
import { isLocalVoice } from './localVoice.ts';

export interface ListenPrefs {
  /** Chosen voice of the narrator and of the characters, by language ('pt'). */
  narrator: Record<string, string>;
  dialogue: Record<string, string>;
  rate: number;
  /** Characters and messages sound unlike the narrator. */
  contrast: boolean;
}

export const DEFAULT_LISTEN_PREFS: ListenPrefs = { narrator: {}, dialogue: {}, rate: 1, contrast: true };
export const RATE = { min: 0.6, max: 2.4, step: 0.1 };
const KEY = 'pore.listen.prefs.v1';

export const clampRate = (rate: number) =>
  Math.round(Math.min(RATE.max, Math.max(RATE.min, Number.isFinite(rate) ? rate : 1)) * 10) / 10;

const words = (v: unknown): Record<string, string> =>
  v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).filter((e): e is [string, string] => typeof e[1] === 'string'))
    : {};

export function loadListenPrefs(): ListenPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<ListenPrefs>;
    return {
      narrator: words(raw.narrator),
      dialogue: words(raw.dialogue),
      rate: clampRate(raw.rate ?? 1),
      contrast: raw.contrast !== false,
    };
  } catch {
    return DEFAULT_LISTEN_PREFS;
  }
}

export function saveListenPrefs(prefs: ListenPrefs): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    // The choice holds until the app closes.
  }
}

/** 'pt_BR', 'por-BRA' and 'pt-br' are all pt-BR. */
export function langTag(raw: string): string {
  const [lang = '', region = ''] = raw.replace(/_/g, '-').split('-');
  const short: Record<string, string> = { por: 'pt', eng: 'en', spa: 'es', fra: 'fr', deu: 'de', ita: 'it' };
  const land: Record<string, string> = { BRA: 'BR', PRT: 'PT', USA: 'US', GBR: 'GB', ESP: 'ES', MEX: 'MX' };
  const l = short[lang.toLowerCase()] ?? lang.toLowerCase();
  const r = land[region.toUpperCase()] ?? region.toUpperCase();
  return r && /^[A-Z]{2}$/.test(r) ? `${l}-${r}` : l;
}

/** Google's voices for Android are only told apart by a code. */
const GOOGLE_ANDROID: Record<string, string> = {
  'pt-br-x-afs': 'Feminina 1',
  'pt-br-x-pte': 'Feminina 2',
  'pt-br-x-ptd': 'Masculina',
};

/** Engines with a single voice name it after its language: 'pt', 'por'. That says nothing to anybody. */
const isUnnamed = (name: string) => /^[a-z]{2,3}(?:[-_][a-zA-Z]{2,3})?(?:-language)?$/.test(name.trim());

export function voiceLabel(name: string): string {
  const code = /^([a-z]{2,3}-[a-z]{2,3}-x-[a-z]+)/i.exec(name)?.[1].toLowerCase();
  if (code) return GOOGLE_ANDROID[code] ?? `Voz ${code.split('-x-')[1].toUpperCase()}`;
  const bare = name
    .replace(/^(?:Microsoft|Google|Apple)\s+/i, '')
    .replace(/\s*(?:Online)?\s*\(Natural\)/gi, ' ')
    .replace(/\bMultilingual\b/gi, ' ')
    .replace(/\s+-\s+.*$/, '')
    .replace(/[-_](?:local|network|language)$/i, '')
    // 'pt-supertonic-F3' is Supertonic F3.
    .replace(/^[a-z]{2,3}(?:[-_][A-Z]{2})?[-_](?![A-Z]{2}$)(\p{L})(.*)$/u, (_, first: string, rest: string) => first.toUpperCase() + rest.replace(/[-_]+/g, ' '))
    .replace(/\s{2,}/g, ' ')
    .trim();
  return /^portugu[eê]s do brasil$/i.test(bare) ? 'Google' : bare || name;
}

/** Android's voices by the name to show, and by engine where that tells one from another. */
export function namedVoices<V extends { id: string; name: string; engine: string }>(voices: readonly V[]): Array<V & { label: string }> {
  const engineOf = (v: V) => (/\bGoogle\b/.test(v.engine) ? 'Google' : v.engine);
  // The app's own always say which they are; the phone's, only when it has more than one engine.
  const engines = new Set(voices.filter((v) => !isLocalVoice(v.id)).map(engineOf));
  const naming = new Set(voices.filter((v) => !isUnnamed(v.name)).map(engineOf));
  return voices.map((v) => {
    const engine = engineOf(v);
    // Next to others with a name, the one without is whichever was set in Android's settings.
    const label = !isUnnamed(v.name) ? voiceLabel(v.name) : naming.has(engine) ? 'Padrão' : engine;
    return { ...v, label, engine: label !== engine && (isLocalVoice(v.id) || engines.size > 1) ? engine : '' };
  });
}

/** The book's language first, then its region, then how good the voice is. */
export function voicesFor(voices: readonly SpeechVoice[], bookLang: string): SpeechVoice[] {
  const want = langTag(bookLang || 'pt-BR');
  const lang = want.split('-')[0];
  // A Brazilian ear minds a Portuguese accent more than a plainer voice, and the other way round.
  const region = want.includes('-') ? want : lang === 'pt' ? 'pt-BR' : want;
  return voices
    .filter((v) => langTag(v.lang).split('-')[0] === lang)
    .sort(
      (a, b) =>
        Number(langTag(b.lang) === region) - Number(langTag(a.lang) === region) ||
        b.quality - a.quality ||
        Number(a.online) - Number(b.online) ||
        a.label.localeCompare(b.label),
    );
}

/** What shows of the voices before the rest is asked for. One that was downloaded for the app always does, however slow it is here. */
export const firstVoices = (voices: readonly SpeechVoice[], few: number, chosen: string) =>
  voices.filter((v, i) => i < few || v.id === chosen || isLocalVoice(v.id));

/** Pitches that set the parts apart when one voice plays them all. */
const PITCH: Record<Part, number> = { narrator: 1, dialogue: 1.09, message: 0.92 };

export function castFor(prefs: ListenPrefs, voices: readonly SpeechVoice[], bookLang: string): Cast {
  const fitting = voicesFor(voices, bookLang);
  const lang = langTag(bookLang || 'pt-BR').split('-')[0];
  const known = (id: string | undefined) => (id && fitting.some((v) => v.id === id) ? id : '');
  const narrator = known(prefs.narrator[lang]) || fitting[0]?.id || '';
  const chosen = prefs.contrast ? known(prefs.dialogue[lang]) : '';
  const dialogue = chosen || narrator;
  const pitch = (part: Part) => (prefs.contrast && (part === 'message' || dialogue === narrator) ? PITCH[part] : 1);
  return {
    lang: fitting.find((v) => v.id === narrator)?.lang ?? langTag(bookLang || 'pt-BR'),
    rate: prefs.rate,
    narrator: { voice: narrator, pitch: 1 },
    dialogue: { voice: dialogue, pitch: pitch('dialogue') },
    message: { voice: narrator, pitch: pitch('message') },
  };
}
