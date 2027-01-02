import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  connectGoogleMail,
  disconnectGoogleMail,
  getGoogleMailLink,
  getMailLists,
  inboxUrl,
  onGoogleMailLink,
  onMailLists,
  readGoogleMail,
} from '../lib/googleMail';
import { mailUrl, mailWhen, type Mail } from '../lib/mailList';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { GoogleProblem, GoogleSignIn } from './GoogleSignIn';
import { MoreHorizontalIcon, PlusIcon } from './Icons';
import { SegmentedControl } from './SegmentedControl';

const EVERY_MS = 5 * 60_000;
/** Who comes back may have just read one of them at Gmail. */
const ON_RETURN_MS = 20_000;
const FIRST = 5;

const TABS = [
  { value: 'unread', label: 'Não lidos' },
  { value: 'starred', label: 'Com estrela' },
] as const;

const EMPTY = {
  unread: 'Nada novo na caixa de entrada. Promoções e Social ficam de fora.',
  starred: 'Os e-mails que você marca com estrela no Gmail aparecem aqui.',
};

const errorOf = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));
const openGmail = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');

interface MyDayMailProps {
  /** Takes the card out of the Meu Dia, for who does not want it. */
  onHide: () => void;
  onCreateTask?: (mail: Mail, url: string) => void;
  onCreatePage?: (mail: Mail, url: string) => void;
}

export function MyDayMail({ onHide, onCreateTask, onCreatePage }: MyDayMailProps) {
  const link = useSyncExternalStore(onGoogleMailLink, getGoogleMailLink);
  const lists = useSyncExternalStore(onMailLists, getMailLists);
  const connected = Boolean(link && !link.expired);
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  const [authUrl, setAuthUrl] = useState<string | null>(null);
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('unread');
  const [all, setAll] = useState(false);
  const leaving = useRef<AbortController | null>(null);
  const menuButton = useMenuButton();
  const contextMenu = useContextMenu();

  const read = useCallback(async () => {
    try {
      await readGoogleMail();
      setError(null);
    } catch (err) {
      // That it is over is what the whole card says by then.
      setError(getGoogleMailLink()?.expired ? null : errorOf(err));
    }
  }, []);

  useEffect(() => {
    if (!connected) return;
    const readAfter = (ms: number) => {
      if (document.visibilityState === 'visible' && Date.now() - (getMailLists()?.readAt ?? 0) >= ms) void read();
    };
    const onReturn = () => readAfter(ON_RETURN_MS);
    onReturn();
    const timer = window.setInterval(() => readAfter(EVERY_MS), EVERY_MS);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [connected, read]);
  // Going to another screen while Google's page is open is giving up on it.
  useEffect(() => () => leaving.current?.abort(), []);

  const connect = async (chooseAccount: boolean) => {
    const controller = new AbortController();
    leaving.current = controller;
    setBusy(true);
    setError(null);
    try {
      await connectGoogleMail({ chooseAccount, onAuthUrl: setAuthUrl, signal: controller.signal });
      await read();
    } catch (err) {
      if (!controller.signal.aborted) setError(errorOf(err));
    } finally {
      leaving.current = null;
      setAuthUrl(null);
      setBusy(false);
    }
  };

  const disconnect = () => {
    setError(null);
    void disconnectGoogleMail();
  };

  if (!connected || authUrl) {
    return (
      <section className="day-section day-mail-off">
        <h2>E-mails</h2>
        <p className="day-empty">
          {link?.expired
            ? 'O Google pede para você conectar o Gmail de novo.'
            : 'Veja aqui os não lidos e os com estrela do seu Gmail. O pore. recebe só o remetente, o assunto e a data.'}
        </p>
        <GoogleSignIn
          label="Conectar o Gmail"
          busy={busy}
          authUrl={authUrl}
          error={error}
          onEnter={() => void connect(false)}
          onCancel={() => leaving.current?.abort()}
        />
        {!busy && (
          <button type="button" className="day-row-source" onClick={onHide}>
            Não mostrar
          </button>
        )}
      </section>
    );
  }

  const create = (mail: Mail): MenuEntry[] => {
    const url = mailUrl(mail.thread, link?.email);
    return [
      ...(onCreateTask ? [{ label: 'Criar tarefa para hoje', onSelect: () => onCreateTask(mail, url) }] : []),
      ...(onCreatePage ? [{ label: 'Criar página', onSelect: () => onCreatePage(mail, url) }] : []),
    ];
  };
  const mails = lists?.[tab] ?? [];
  const shown = all ? mails : mails.slice(0, FIRST);

  return (
    <section className="day-section">
      <h2>
        E-mails
        <span className="day-mail-tools">
          <a className="day-row-source" href={inboxUrl()} target="_blank" rel="noopener noreferrer">
            Abrir o Gmail
          </a>
          <button
            type="button"
            className="icon-btn"
            aria-label="Opções dos e-mails"
            title="Opções dos e-mails"
            onClick={menuButton(() => [
              link?.email ? { kind: 'label', label: link.email } : null,
              { label: 'Atualizar agora', onSelect: () => void read() },
              { label: 'Trocar de conta', onSelect: () => void connect(true) },
              { kind: 'separator' },
              { label: 'Desconectar o Gmail', onSelect: disconnect },
            ])}
          >
            <MoreHorizontalIcon size={16} />
          </button>
        </span>
      </h2>
      <SegmentedControl
        options={TABS}
        value={tab}
        onChange={(next) => {
          setTab(next);
          setAll(false);
        }}
        ariaLabel="Quais e-mails mostrar"
        role="group"
      />
      {error && <GoogleProblem error={error} onRetry={() => void read()} />}
      {!lists ? (
        !error && <p className="day-empty" role="status">Lendo os seus e-mails…</p>
      ) : mails.length === 0 ? (
        <p className="day-empty">{EMPTY[tab]}</p>
      ) : (
        <ul className="day-list">
          {shown.map((mail) => {
            const url = mailUrl(mail.thread, link?.email);
            const entries = create(mail);
            return (
              <li
                key={mail.thread}
                className="day-mail"
                onContextMenu={contextMenu(() => [{ label: 'Abrir no Gmail', onSelect: () => openGmail(url) }, ...entries])}
              >
                <a className="day-mail-open" href={url} target="_blank" rel="noopener noreferrer">
                  <span className="day-mail-from">{mail.from}</span>
                  <time className="day-mail-when" dateTime={new Date(mail.at).toISOString()}>{mailWhen(mail.at)}</time>
                  <span className="day-mail-subject">{mail.subject}</span>
                </a>
                {entries.length > 0 && (
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={`Criar a partir de ${mail.subject}`}
                    title="Criar tarefa ou página"
                    onClick={menuButton(() => entries)}
                  >
                    <PlusIcon size={16} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {mails.length > shown.length && (
        <button type="button" className="day-row-source day-mail-more" onClick={() => setAll(true)}>
          Mostrar mais {mails.length - shown.length}
        </button>
      )}
    </section>
  );
}
