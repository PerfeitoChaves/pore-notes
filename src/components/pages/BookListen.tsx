import { useEffect, useState } from 'react';
import type { BookListening } from '../../hooks/useBookListening';
import { openVoiceSettings } from '../../lib/listen/nativeSpeaker';
import type { SpeechVoice } from '../../lib/listen/speaker';
import { RATE } from '../../lib/listen/voices';
import { isNativeAndroid } from '../../lib/poreNative';
import { CloseIcon, PauseIcon, PlayIcon, SkipBackIcon, SkipForwardIcon } from '../Icons';

export const rateLabel = (rate: number) => `${rate.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×`;

const timeLeft = (ms: number) => {
  const total = Math.max(1, Math.round(ms / 60_000));
  if (total === 1) return 'Falta 1 min';
  return total < 60 ? `Faltam ${total} min` : `Faltam ${Math.floor(total / 60)} h ${total % 60} min`;
};

/** The capsule that stays with the page while a book is read aloud. */
export function ListenBar({
  listening,
  chapter,
  astray,
  panelOpen,
  onOpenPanel,
  onFollow,
  onListenHere,
}: {
  listening: BookListening;
  chapter: string;
  /** The reader turned to a page that is not being read. */
  astray: boolean;
  panelOpen: boolean;
  onOpenPanel: () => void;
  onFollow: () => void;
  onListenHere: () => void;
}) {
  const { state } = listening;
  const active = state.status === 'playing' || state.status === 'loading';
  const status =
    state.quiet === 'error'
      ? state.message === 'network'
        ? 'Sem internet para esta voz'
        : 'A voz falhou. Escolha outra'
      : state.quiet === 'sleep'
        ? 'Parou no horário marcado'
        : state.status === 'loading'
          ? 'Preparando a voz…'
          : `${timeLeft(listening.chapterLeft())} · ${rateLabel(listening.prefs.rate)}`;
  return (
    <div className={`book-listen${active ? ' is-playing' : ''}`} role="group" aria-label="Leitura em voz alta">
      <button
        type="button"
        className="book-listen-main"
        aria-label={active ? 'Pausar leitura' : 'Continuar leitura'}
        title={active ? 'Pausar (espaço)' : 'Continuar (espaço)'}
        onClick={listening.toggle}
      >
        {active ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
      </button>
      {astray ? (
        <div className="book-listen-astray">
          <button type="button" onClick={onFollow}>
            Voltar à voz
          </button>
          <button type="button" onClick={onListenHere}>
            Ouvir daqui
          </button>
        </div>
      ) : (
        <>
          <button
            type="button"
            className="book-listen-info"
            aria-expanded={panelOpen}
            title="Voz, velocidade e timer"
            onClick={onOpenPanel}
          >
            <span className="book-listen-title">{chapter || 'Lendo em voz alta'}</span>
            <span className="book-listen-sub">{status}</span>
          </button>
          <button type="button" className="book-listen-btn" aria-label="Voltar um parágrafo" onClick={() => listening.skip(-1)}>
            <SkipBackIcon size={20} />
          </button>
          <button type="button" className="book-listen-btn" aria-label="Avançar um parágrafo" onClick={() => listening.skip(1)}>
            <SkipForwardIcon size={20} />
          </button>
        </>
      )}
      <button type="button" className="book-listen-btn" aria-label="Encerrar leitura em voz alta" onClick={listening.stop}>
        <CloseIcon size={16} />
      </button>
    </div>
  );
}

const SLEEP = [
  ['off', 'Não parar'],
  ['15', '15 min'],
  ['30', '30 min'],
  ['60', '1 h'],
  ['chapter', 'Fim do capítulo'],
] as const;

/** Where a voice is from, when it is not from where the book is. */
const LAND: Record<string, string> = { BR: 'Brasil', PT: 'Portugal', US: 'EUA', GB: 'Reino Unido', ES: 'Espanha', MX: 'México' };

function VoiceChips({
  voices,
  value,
  label,
  extra,
  few,
  onChoose,
}: {
  voices: SpeechVoice[];
  value: string;
  label: string;
  /** A first choice that is no voice of its own. */
  extra?: { id: string; label: string };
  /** How many show before the rest is asked for. */
  few: number;
  onChoose: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? voices : voices.filter((v, i) => i < few || v.id === value);
  const usual = voices[0]?.lang;
  return (
    <div className="book-voice-grid" role="radiogroup" aria-label={label}>
      {extra && (
        <button
          type="button"
          role="radio"
          aria-checked={value === extra.id}
          className={`book-voice${value === extra.id ? ' is-active' : ''}`}
          onClick={() => onChoose(extra.id)}
        >
          <span className="book-voice-name">{extra.label}</span>
        </button>
      )}
      {shown.map((v) => {
        const about = [v.lang !== usual ? (LAND[v.lang.split('-')[1]] ?? (v.lang.includes('-') ? v.lang : '')) : '', v.engine, v.online ? 'online' : '']
          .filter(Boolean)
          .join(' · ');
        return (
          <button
            key={v.id}
            type="button"
            role="radio"
            aria-checked={value === v.id}
            className={`book-voice${value === v.id ? ' is-active' : ''}`}
            onClick={() => onChoose(v.id)}
          >
            <span className="book-voice-name">{v.label}</span>
            {about && <span className="book-voice-about">{about}</span>}
          </button>
        );
      })}
      {!all && voices.length > shown.length && (
        <button type="button" className="book-voice book-voice--more" onClick={() => setAll(true)}>
          Mais {voices.length - shown.length}
        </button>
      )}
    </div>
  );
}

/** Voice, speed and when to stop. */
export function ListenPanel({ listening, onClose }: { listening: BookListening; onClose: () => void }) {
  const { state, prefs, setPrefs, voices, cast, loadVoices } = listening;
  // A voice may have been installed since the last look.
  useEffect(() => {
    void loadVoices();
  }, [loadVoices]);
  const android = isNativeAndroid();
  const sleep = state.sleep;
  const [chosenSleep, setChosenSleep] = useState('');
  const sleepValue = sleep === null ? 'off' : sleep === 'chapter' ? 'chapter' : chosenSleep;
  const step = (delta: number) => setPrefs({ rate: prefs.rate + delta });

  return (
    <div className="book-settings book-listen-panel" role="dialog" aria-label="Leitura em voz alta">
      <div className="book-panel-head">
        <span>Leitura em voz alta</span>
        <button type="button" className="book-icon-btn" aria-label="Fechar" onClick={onClose}>
          <CloseIcon size={14} />
        </button>
      </div>

      <div className="book-size-bar">
        <button
          type="button"
          className="book-size-btn"
          aria-label="Mais devagar"
          disabled={prefs.rate <= RATE.min}
          onClick={() => step(-RATE.step)}
        >
          <span style={{ fontSize: 18 }}>−</span>
        </button>
        <span className="book-size-val" aria-live="polite">
          {rateLabel(prefs.rate)}
        </span>
        <button
          type="button"
          className="book-size-btn"
          aria-label="Mais rápido"
          disabled={prefs.rate >= RATE.max}
          onClick={() => step(RATE.step)}
        >
          <span style={{ fontSize: 18 }}>+</span>
        </button>
      </div>

      <div className="book-set-block">
        <span className="book-set-label">Narrador</span>
        {voices === null ? (
          <p className="book-listen-hint">Procurando as vozes deste aparelho…</p>
        ) : voices.length === 0 ? (
          <p className="book-listen-hint">
            {android
              ? 'Nenhuma voz no idioma deste livro. Baixe uma nos ajustes de voz do Android.'
              : 'Nenhuma voz no idioma deste livro. No Windows, adicione uma em Configurações > Hora e idioma > Fala.'}
          </p>
        ) : (
          <VoiceChips
            label="Voz do narrador"
            few={6}
            voices={voices}
            value={cast.narrator.voice}
            onChoose={(id) => listening.chooseVoice('narrator', id)}
          />
        )}
      </div>

      <label className="book-set-check">
        <input type="checkbox" checked={prefs.contrast} onChange={(e) => setPrefs({ contrast: e.target.checked })} />
        <span>Falas e mensagens em outro tom</span>
      </label>

      {prefs.contrast && voices !== null && voices.length > 1 && (
        <div className="book-set-block">
          <span className="book-set-label">Personagens</span>
          <VoiceChips
            label="Voz dos personagens"
            few={4}
            voices={voices.filter((v) => v.id !== cast.narrator.voice)}
            value={cast.dialogue.voice === cast.narrator.voice ? '' : cast.dialogue.voice}
            extra={{ id: '', label: 'Mesma voz' }}
            onChoose={(id) => listening.chooseVoice('dialogue', id)}
          />
        </div>
      )}

      {state.status !== 'off' && (
        <div className="book-set-block">
          <span className="book-set-label">Parar de ler</span>
          <div className="book-voice-grid" role="radiogroup" aria-label="Parar de ler">
            {SLEEP.map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={sleepValue === id}
                className={`book-voice${sleepValue === id ? ' is-active' : ''}`}
                onClick={() => {
                  setChosenSleep(id);
                  listening.sleep(id === 'off' ? null : id === 'chapter' ? 'chapter' : Number(id) * 60_000);
                }}
              >
                <span className="book-voice-name">{label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {android && (
        <div className="book-set-footer">
          <button type="button" className="book-text-btn" onClick={() => void openVoiceSettings()}>
            Baixar vozes no Android
          </button>
        </div>
      )}
    </div>
  );
}
