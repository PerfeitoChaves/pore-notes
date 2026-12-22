import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EpubBook, EpubResources } from '../lib/epub';
import { readChapterAloud, type SpokenChapter } from '../lib/listen/chapter';
import { localPacks } from '../lib/listen/localVoice';
import { NativeSpeaker, nativePacks } from '../lib/listen/nativeSpeaker';
import { isArriving, keepsUp, type PackHost, type VoicePack } from '../lib/listen/packs';
import { ListenSession, SILENT, type ListenHost, type ListenState } from '../lib/listen/session';
import type { About, Sleep, SpeechVoice } from '../lib/listen/speaker';
import { castFor, clampRate, loadListenPrefs, saveListenPrefs, voicesFor, type ListenPrefs } from '../lib/listen/voices';
import { WebSpeaker } from '../lib/listen/webSpeaker';
import { speechLang } from '../lib/listen/spoken';
import { isNativeAndroid } from '../lib/poreNative';

export interface ListeningOptions {
  book: EpubBook | null;
  resources: () => EpubResources | null;
  /** The reader's own typefaces, which say nothing about the book's. */
  faces: readonly string[];
  chapterAt: (spine: number, share: number) => { index: number; label: string };
  about: () => Promise<About>;
  /** The voice went quiet for a reason worth telling. */
  onNotify: (message: string) => void;
  /** Nothing on this device can speak yet. */
  onNoVoice: () => void;
}

const SAMPLE: Record<string, string> = {
  pt: 'Oi! É assim que eu leio este livro para você.',
  en: 'Hi! This is how I read this book to you.',
  es: '¡Hola! Así es como te leo este libro.',
};

/** How often a voice on its way is looked at. */
const LOOK_MS = 800;

/** There is one voice: a book starting to be read quiets the one open beside it. */
let speaking: ListenSession | null = null;

/** Everything the reader needs to read a book aloud. The voice stops when the reader closes. */
export function useBookListening(options: ListeningOptions) {
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const { book } = options;
  const language = book?.language ?? 'pt-BR';

  const [state, setState] = useState<ListenState>(SILENT);
  const stateRef = useRef(state);
  const [prefs, setPrefsState] = useState<ListenPrefs>(loadListenPrefs);
  const prefsRef = useRef(prefs);
  /** null until the engines have answered. */
  const [voices, setVoices] = useState<SpeechVoice[] | null>(null);
  const voicesRef = useRef<SpeechVoice[]>([]);
  const loadVoicesRef = useRef<() => Promise<SpeechVoice[]>>(async () => []);
  const sessionRef = useRef<ListenSession | null>(null);
  const supported = isNativeAndroid() || WebSpeaker.available;

  /** Made at the first use: most of the time a book is only read. */
  const session = useCallback((): ListenSession | null => {
    if (!supported || !book) return null;
    if (sessionRef.current) return sessionRef.current;
    const kept = new Map<string, Promise<SpokenChapter>>();
    const host: ListenHost = {
      spineCount: book.spine.length,
      chapter: (spine) => {
        const { contrast } = prefsRef.current;
        const key = `${spine}|${contrast}`;
        const res = optionsRef.current.resources();
        const known = kept.get(key);
        if (known || !res) return known ?? Promise.resolve({ lines: [], length: 0, skip: false });
        // A chapter that cannot be opened is passed over, like one with only a picture.
        const made = readChapterAloud(book, res, spine, { faces: optionsRef.current.faces, contrast }).catch(
          () => ({ lines: [], length: 0, skip: false }),
        );
        kept.set(key, made);
        // A few chapters around are enough; a long book is many megabytes of script.
        if (kept.size > 8) kept.delete(kept.keys().next().value as string);
        return made;
      },
      chapterAt: (spine, share) => optionsRef.current.chapterAt(spine, share),
      about: () => optionsRef.current.about(),
      ready: async () => {
        const found = voicesRef.current.length > 0 ? voicesRef.current : await loadVoicesRef.current();
        if (found.length === 0) optionsRef.current.onNoVoice();
        return found.length > 0;
      },
      cast: () => castFor(prefsRef.current, voicesRef.current, book.language),
      changed: (next) => {
        stateRef.current = next;
        setState(next);
      },
      fellBack: (message) =>
        optionsRef.current.onNotify(
          message === 'network' ? 'Sem internet: usando a voz do aparelho' : 'A voz falhou: usando a do aparelho',
        ),
    };
    sessionRef.current = new ListenSession(host, (events) =>
      isNativeAndroid() ? new NativeSpeaker(events) : new WebSpeaker(events),
    );
    return sessionRef.current;
  }, [book, supported]);

  useEffect(
    () => () => {
      sessionRef.current?.destroy();
      if (speaking === sessionRef.current) speaking = null;
      sessionRef.current = null;
      stateRef.current = SILENT;
      setState(SILENT);
    },
    [book],
  );

  const loadVoices = useCallback(async (): Promise<SpeechVoice[]> => {
    const s = session();
    if (!s) return [];
    const found = await s.voices().catch(() => []);
    voicesRef.current = found;
    setVoices(found);
    return found;
  }, [session]);
  loadVoicesRef.current = loadVoices;

  const start = useCallback(
    async (spine: number, at: number, exact = false) => {
      const s = session();
      if (!s) {
        optionsRef.current.onNotify('Este navegador não lê em voz alta');
        return;
      }
      if (speaking !== s) speaking?.stop();
      speaking = s;
      if (!(await s.start(spine, at, exact))) optionsRef.current.onNotify('Não há mais texto para ler');
    },
    [session],
  );

  const setPrefs = useCallback((patch: Partial<ListenPrefs>) => {
    const next = { ...prefsRef.current, ...patch };
    next.rate = clampRate(next.rate);
    const rewritten = next.contrast !== prefsRef.current.contrast;
    prefsRef.current = next;
    setPrefsState(next);
    saveListenPrefs(next);
    if (rewritten) sessionRef.current?.rewrite();
    sessionRef.current?.recast();
  }, []);

  const langKey = language.slice(0, 2).toLowerCase() || 'pt';
  const fitting = useMemo(() => (voices ? voicesFor(voices, language) : null), [voices, language]);
  const cast = useMemo(() => castFor(prefs, voices ?? [], language), [prefs, voices, language]);

  /** Chooses a voice, and lets it be heard when nothing else is. */
  const chooseVoice = useCallback(
    (part: 'narrator' | 'dialogue', id: string) => {
      setPrefs({ [part]: { ...prefsRef.current[part], [langKey]: id } });
      if (stateRef.current.status === 'playing' || stateRef.current.status === 'loading') return;
      const chosen = castFor(prefsRef.current, voicesRef.current, language);
      const { voice, pitch } = chosen[part];
      sessionRef.current?.sample(SAMPLE[speechLang(language)] ?? SAMPLE.en, {
        ...chosen,
        narrator: { voice, pitch },
      });
    },
    [langKey, language, setPrefs],
  );

  const [packs, setPacks] = useState<VoicePack[]>([]);
  const packsRef = useRef<VoicePack[]>([]);
  const packHost: PackHost = isNativeAndroid() ? nativePacks : localPacks;

  /** Looks at the voices that can live in the app. One that has just arrived starts to read. */
  const loadPacks = useCallback(async () => {
    const before = packsRef.current;
    const found = await packHost.list().catch(() => []);
    packsRef.current = found;
    setPacks(found);
    const arrived = found.find((p) => p.state === 'ready' && before.some((b) => b.id === p.id && isArriving(b)));
    if (!arrived) return;
    const own = voicesFor(await loadVoices(), language).find((v) => v.id.startsWith(`pore|${arrived.id}/`));
    if (own && keepsUp(arrived, prefsRef.current.rate)) chooseVoice('narrator', own.id);
  }, [packHost, loadVoices, language, chooseVoice]);

  const changePack = useCallback(
    async (id: string, change: 'install' | 'cancel' | 'remove', metered = false) => {
      await (change === 'install' ? packHost.install(id, metered) : packHost[change](id)).catch(() => {});
      if (change === 'remove') {
        await loadVoices();
        sessionRef.current?.recast();
      }
      await loadPacks();
    },
    [packHost, loadPacks, loadVoices],
  );

  const arriving = packs.some(isArriving);
  useEffect(() => {
    if (!arriving) return;
    let timer = 0;
    const look = () => {
      timer = window.setTimeout(() => void loadPacks().then(look), LOOK_MS);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [arriving, loadPacks]);

  return {
    supported,
    packs,
    loadPacks,
    changePack,
    state,
    stateRef,
    prefs,
    setPrefs,
    voices: fitting,
    cast,
    loadVoices,
    chooseVoice,
    start,
    toggle: useCallback(() => sessionRef.current?.toggle(), []),
    skip: useCallback((way: 1 | -1) => void sessionRef.current?.skip(way), []),
    sleep: useCallback((when: Sleep) => sessionRef.current?.sleep(when), []),
    stop: useCallback(() => sessionRef.current?.stop(), []),
    chapterLeft: useCallback(() => sessionRef.current?.chapterLeft() ?? 0, []),
    speed: useCallback(() => sessionRef.current?.speed() ?? 15, []),
  };
}

export type BookListening = ReturnType<typeof useBookListening>;
