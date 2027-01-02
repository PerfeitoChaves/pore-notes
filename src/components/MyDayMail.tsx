import { useCallback, useState, useSyncExternalStore } from 'react';
import { useGoogleMail } from '../hooks/useGoogleMail';
import { getMailList, goToMail, onMail, readMailList } from '../lib/googleMail';
import { INBOX, mailUrl, mailWhen, type Mail } from '../lib/mailList';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { GoogleProblem, GoogleSignIn } from './GoogleSignIn';
import { MoreHorizontalIcon, PlusIcon } from './Icons';
import { MailClip } from './MailClip';
import { SegmentedControl } from './SegmentedControl';

/** What is worth a look here. The rest is in the screen of the e-mails. */
const FIRST = 5;

const TABS = [
  { value: 'unread', label: 'Não lidos' },
  { value: 'starred', label: 'Com estrela' },
] as const;
const QUERIES = { unread: { ...INBOX, unread: true }, starred: { ...INBOX, box: 'starred' } };

const EMPTY = {
  unread: 'Nada novo na caixa de entrada. Promoções e Social ficam de fora.',
  starred: 'Os e-mails que você marca com estrela no Gmail aparecem aqui.',
};

interface MyDayMailProps {
  /** To the screen of the e-mails, which is where one is read. */
  onOpen: () => void;
  /** Takes the card out of the Meu Dia, for who does not want it. */
  onHide: () => void;
  onCreateTask?: (mail: Mail, url: string) => void;
  onCreatePage?: (mail: Mail, url: string) => void;
}

export function MyDayMail({ onOpen, onHide, onCreateTask, onCreatePage }: MyDayMailProps) {
  const [tab, setTab] = useState<(typeof TABS)[number]['value']>('unread');
  const query = QUERIES[tab];
  const list = useSyncExternalStore(onMail, () => getMailList(query));
  const readAll = useCallback(() => readMailList(query, { size: FIRST }), [query]);
  const readAt = useCallback(() => getMailList(query)?.readAt ?? 0, [query]);
  const { link, isIn, error, read, connect, disconnect, signIn } = useGoogleMail(readAll, readAt);
  const menuButton = useMenuButton();
  const contextMenu = useContextMenu();

  if (!isIn) {
    return (
      <section className="day-section day-mail-off">
        <h2>E-mails</h2>
        <p className="day-empty">
          {link?.expired
            ? 'O Google pede para você conectar o Gmail de novo.'
            : 'Veja aqui os não lidos e os com estrela do seu Gmail, e leia sem sair do pore.'}
        </p>
        <GoogleSignIn {...signIn} />
        {!signIn.busy && (
          <button type="button" className="day-row-source" onClick={onHide}>
            Não mostrar
          </button>
        )}
      </section>
    );
  }

  const open = (thread: string) => {
    goToMail({ query, thread });
    onOpen();
  };
  const openAll = () => {
    goToMail({ query: { ...query, unread: false }, thread: null });
    onOpen();
  };
  const create = (mail: Mail): MenuEntry[] => {
    const url = mailUrl(mail.thread, link?.email);
    return [
      ...(onCreateTask ? [{ label: 'Criar tarefa para hoje', onSelect: () => onCreateTask(mail, url) }] : []),
      ...(onCreatePage ? [{ label: 'Criar página', onSelect: () => onCreatePage(mail, url) }] : []),
    ];
  };

  return (
    <section className="day-section">
      <h2>
        E-mails
        <span className="day-mail-tools">
          <button type="button" className="day-row-source" onClick={openAll}>
            Ver todos
          </button>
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
      <SegmentedControl options={TABS} value={tab} onChange={setTab} ariaLabel="Quais e-mails mostrar" role="group" />
      {error && <GoogleProblem error={error} onRetry={() => void read()} />}
      {!list ? (
        !error && <p className="day-empty" role="status">Lendo os seus e-mails…</p>
      ) : list.mails.length === 0 ? (
        <p className="day-empty">{EMPTY[tab]}</p>
      ) : (
        <ul className="day-list">
          {list.mails.slice(0, FIRST).map((mail) => {
            const entries = create(mail);
            return (
              <li
                key={mail.thread}
                className="day-mail"
                onContextMenu={contextMenu(() => [{ label: 'Abrir', onSelect: () => open(mail.thread) }, ...entries])}
              >
                <button type="button" className="day-mail-open" onClick={() => open(mail.thread)}>
                  <span className="day-mail-from">{mail.from}</span>
                  <span className="day-mail-when">
                    <MailClip mail={mail} />
                    <time dateTime={new Date(mail.at).toISOString()}>{mailWhen(mail.at)}</time>
                  </span>
                  <span className="day-mail-subject">{mail.subject}</span>
                </button>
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
    </section>
  );
}
