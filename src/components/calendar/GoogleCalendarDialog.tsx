import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { GoogleOffError } from '../../lib/driveShared';
import {
  connectGoogleCalendar,
  disconnectGoogleCalendar,
  getGoogleCalendarLink,
  listGoogleCalendars,
  onGoogleCalendarLink,
  readGoogleCalendars,
  type GoogleCalendarChoice,
} from '../../lib/googleCalendar';
import type { GoogleCalendarInfo } from '../../lib/googleEvents';
import { GoogleSignIn } from '../GoogleSignIn';
import { CheckIcon } from '../Icons';
import { Sheet } from './IcsDialogs';

const errorOf = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

/** Connects the person's Google calendar, and says which of its calendars show in this page. */
export function GoogleCalendarDialog({
  followed,
  onFollow,
  onClose,
}: {
  /** The ones that the page has now. */
  followed: GoogleCalendarInfo[];
  onFollow: (chosen: GoogleCalendarInfo[]) => void;
  onClose: () => void;
}) {
  const link = useSyncExternalStore(onGoogleCalendarLink, getGoogleCalendarLink);
  const connected = Boolean(link && !link.expired);
  const [choices, setChoices] = useState<GoogleCalendarChoice[] | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(followed.map((c) => c.id)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const leaving = useRef<AbortController | null>(null);
  const before = useRef(followed);

  const load = useCallback(async () => {
    setError(null);
    setChoices(null);
    try {
      const found = await listGoogleCalendars();
      const mine = new Set(found.map((c) => c.id));
      // From an account that is in another device: they stay until the person takes them out.
      const others = before.current.filter((c) => !mine.has(c.id)).map((c) => ({ ...c, suggested: false }));
      setChoices([...found, ...others]);
      if (before.current.length === 0) setTicked(new Set(found.filter((c) => c.suggested).map((c) => c.id)));
    } catch (err) {
      setError(errorOf(err));
    }
  }, []);

  useEffect(() => {
    if (connected) void load();
  }, [connected, load]);
  // Closing the window while Google's page is open is giving up on it.
  useEffect(() => () => leaving.current?.abort(), []);

  const connect = async (chooseAccount: boolean) => {
    const controller = new AbortController();
    leaving.current = controller;
    setBusy(true);
    setError(null);
    try {
      await connectGoogleCalendar({ chooseAccount, onAuthUrl: setAuthUrl, signal: controller.signal });
      if (connected) await load();
    } catch (err) {
      if (!controller.signal.aborted) setError(errorOf(err));
    } finally {
      leaving.current = null;
      setAuthUrl(null);
      setBusy(false);
    }
  };

  const save = async () => {
    const chosen = (choices ?? []).filter((c) => ticked.has(c.id)).map(({ id, name, color }) => ({ id, name, color }));
    setBusy(true);
    setError(null);
    try {
      if (chosen.length > 0) await readGoogleCalendars(chosen.map((c) => c.id));
      onFollow(chosen);
    } catch (err) {
      setError(errorOf(err));
      setBusy(false);
    }
  };

  const disconnect = async () => {
    setBusy(true);
    await disconnectGoogleCalendar();
    onFollow([]);
  };

  const toggle = (id: string) =>
    setTicked((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const asksToConnect = !connected || authUrl !== null;
  return (
    <Sheet
      title="Google Agenda"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="cal-btn" onClick={onClose}>
            {asksToConnect ? 'Fechar' : 'Cancelar'}
          </button>
          {!asksToConnect && (
            <button
              type="button"
              className="cal-btn cal-btn--primary"
              disabled={busy || !choices || (ticked.size === 0 && followed.length === 0)}
              onClick={() => void save()}
            >
              {busy ? 'Lendo os eventos…' : followed.length > 0 ? 'Salvar' : 'Trazer para cá'}
            </button>
          )}
        </>
      }
    >
      {asksToConnect ? (
        <div className="cal-google">
          <p className="drive-text">
            {link?.expired
              ? 'O Google pede para você conectar de novo. Os eventos que já vieram continuam aqui.'
              : 'Os eventos da sua conta aparecem neste calendário e no Meu Dia, sempre atualizados. O pore. só lê: para mudar um evento, use o Google Agenda.'}
          </p>
          <GoogleSignIn
            label="Conectar com o Google"
            busy={busy}
            authUrl={authUrl}
            error={error}
            onEnter={() => void connect(false)}
            onCancel={() => leaving.current?.abort()}
          />
        </div>
      ) : (
        <div className="cal-google">
          <div className="cal-google-account">
            <span>{link?.email ?? 'Conta do Google'}</span>
            <button type="button" className="drive-link" disabled={busy} onClick={() => void connect(true)}>
              Trocar de conta
            </button>
            <button type="button" className="drive-link" disabled={busy} onClick={() => void disconnect()}>
              Desconectar
            </button>
          </div>
          {choices ? (
            <fieldset className="cal-google-list" disabled={busy}>
              <legend>Agendas que aparecem aqui</legend>
              {choices.map((c) => (
                <label key={c.id} className="cal-source">
                  <input type="checkbox" checked={ticked.has(c.id)} onChange={() => toggle(c.id)} />
                  <span
                    className={`cal-source-box${ticked.has(c.id) ? '' : ' is-off'}`}
                    style={{ '--cal-color': c.color } as CSSProperties}
                  >
                    {ticked.has(c.id) && <CheckIcon size={12} />}
                  </span>
                  <span className="cal-source-name">{c.name}</span>
                </label>
              ))}
            </fieldset>
          ) : (
            !error && <p className="drive-text" role="status">Lendo as suas agendas…</p>
          )}
          {error && (
            <p className="drive-error" role="alert">
              {error.message}{' '}
              {error instanceof GoogleOffError && (
                <>
                  <a className="drive-link" href={error.url} target="_blank" rel="noopener noreferrer">
                    Ligue na página do Google
                  </a>
                  {' e espere uns minutos. '}
                </>
              )}
              <button type="button" className="drive-link" onClick={() => void (choices ? save() : load())}>
                Tentar de novo
              </button>
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}
