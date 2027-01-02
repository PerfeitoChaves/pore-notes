import '../styles/mail.css';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode } from 'react';
import { useGoogleMail } from '../hooks/useGoogleMail';
import {
  getLetters,
  getMail,
  getMailList,
  getMailPlace,
  getMailTags,
  goToMail,
  inboxUrl,
  onMail,
  readLetters,
  readMailFile,
  readMailList,
  readMailTags,
} from '../lib/googleMail';
import { bringPictures, safeMail, type SafeMail } from '../lib/mailHtml';
import { foldQuotes, INBOX, isInText, MAIL_BOXES, mailUrl, mailWhen, type Letter, type Mail, type MailFile, type MailQuery, type MailTag } from '../lib/mailList';
import { isSafeLinkUrl } from '../lib/mediaSafety';
import { downloadBlob, formatFileSize } from '../lib/mediaStore';
import { BackLayer } from './BackLayer';
import { useMenuButton } from './ContextMenu';
import { GoogleProblem, GoogleSignIn } from './GoogleSignIn';
import {
  ArrowLeftIcon,
  CheckSquareIcon,
  CloseIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FilePlusIcon,
  LinesIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  RefreshCwIcon,
  RowsIcon,
  SearchIcon,
  StarIcon,
} from './Icons';
import { MailClip } from './MailClip';
import { MailChips, MailFileName, MailFileTile, viewedFile } from './MailFiles';
import { useKept } from './MediaLibraryParts';
import { MediaViewer, type ViewedFile } from './MediaViewer';
import { SegmentedControl } from './SegmentedControl';

const PICTURES = ['ask', 'always'] as const;
/** All of each e-mail, with the one that is open at its side; a line for each, as wide as there is room for; or only the files. */
const VIEWS = ['full', 'lines', 'files'] as const;
const VIEW_OPTIONS = [
  { value: 'full', label: 'Completa', icon: <RowsIcon size={16} /> },
  { value: 'lines', label: 'Compacta', icon: <LinesIcon size={16} /> },
  { value: 'files', label: 'Só os anexos', icon: <PaperclipIcon size={16} /> },
] as const;
/** Typing a search asks Gmail only when it stops. */
const TYPING_MS = 400;

const openOutside = (url: string) => window.open(url, '_blank', 'noopener,noreferrer');
const errorOf = (err: unknown) => (err instanceof Error ? err : new Error(String(err)));

interface MailScreenProps {
  dark: boolean;
  onCreateTask?: (mail: Mail, url: string) => void;
  onCreatePage?: (mail: Mail, url: string) => void;
  onNotify: (message: string, durationMs?: number) => void;
}

/** The person's Gmail: the boxes, the tags, the search, and what each e-mail says. Only to read. */
export function MailScreen({ dark, onCreateTask, onCreatePage, onNotify }: MailScreenProps) {
  const { query: asked, thread } = useSyncExternalStore(onMail, getMailPlace);
  const [view, setView] = useKept('pore.mail.view', VIEWS, 'full');
  const query = useMemo(() => (view === 'files' ? { ...asked, files: true } : asked), [asked, view]);
  const list = useSyncExternalStore(onMail, () => getMailList(query));
  const tags = useSyncExternalStore(onMail, getMailTags);
  const mail = useSyncExternalStore(onMail, () => getMail(thread));
  const [pictures, setPictures] = useKept('pore.mail.pictures', PICTURES, 'always');
  const [asking, setAsking] = useState(false);
  const [seen, setSeen] = useState<{ files: ViewedFile[]; index: number } | null>(null);
  const menuButton = useMenuButton();
  const listRef = useRef<HTMLUListElement>(null);

  const readAll = useCallback(async () => {
    setAsking(true);
    try {
      await Promise.all([readMailList(query), readMailTags()]);
    } finally {
      setAsking(false);
    }
  }, [query]);
  const readAt = useCallback(() => getMailList(query)?.readAt ?? 0, [query]);
  const { link, isIn, error, read, connect, disconnect, signIn } = useGoogleMail(readAll, readAt);

  const look = (next: Partial<MailQuery>) => goToMail({ query: { ...asked, ...next }, thread: null });
  /** All of it, as at Gmail: the filters are of the box before. */
  const goTo = (box: string) => look({ ...INBOX, box });
  const close = () => {
    const row = listRef.current?.querySelector<HTMLElement>('[aria-current="true"]');
    goToMail({ thread: null });
    // On a phone the list was hidden, and only now can it take the focus.
    window.requestAnimationFrame(() => row?.focus());
  };

  if (!isIn) {
    return (
      <div className="spec-page-scroll">
        <section className="mail-off">
          <h1>E-mails</h1>
          <p>
            {link?.expired
              ? 'O Google pede para você conectar o Gmail de novo.'
              : 'Veja, procure e leia aqui os e-mails do seu Gmail, com as caixas e as tags que você já usa.'}
          </p>
          <GoogleSignIn {...signIn} />
          <p className="mail-off-note">
            O pore. só lê: não envia, não apaga e não marca nada como lido. Nenhum e-mail fica gravado neste aparelho nem vai para a nuvem do pore.
          </p>
        </section>
      </div>
    );
  }

  const boxName = MAIL_BOXES.find(({ id }) => id === query.box)?.name ?? tags?.find(({ id }) => id === query.box)?.name ?? 'Tag';
  const filtered = asked.unread || asked.files || asked.search !== '';
  const open = (one: Mail) => goToMail({ thread: one.thread });
  const files = view === 'files' ? list?.mails.flatMap((one) => one.files.map((file) => ({ one, file }))) ?? [] : [];
  return (
    <div className="mail-screen">
      <div className={`mail-places${view === 'full' ? '' : ' is-wide'}${view === 'lines' ? ' is-lines' : ''}${mail ? ' is-reading' : ''}`}>
        <div className="mail-side">
          <header className="mail-head">
            <h1>E-mails</h1>
            <button type="button" className={`icon-btn${asking ? ' is-asking' : ''}`} aria-label="Atualizar os e-mails" title="Atualizar os e-mails" onClick={() => void read()}>
              <RefreshCwIcon size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="Opções dos e-mails"
              title="Opções dos e-mails"
              onClick={menuButton(() => [
                link?.email ? { kind: 'label', label: link.email } : null,
                { label: 'Abrir o Gmail', onSelect: () => openOutside(inboxUrl()) },
                { label: 'Sempre mostrar imagens', checked: pictures === 'always', onSelect: () => setPictures(pictures === 'always' ? 'ask' : 'always') },
                { kind: 'separator' },
                { label: 'Trocar de conta', onSelect: () => void connect(true) },
                { label: 'Desconectar o Gmail', onSelect: disconnect },
              ])}
            >
              <MoreHorizontalIcon size={16} />
            </button>
          </header>
          <nav className="mail-boxes" aria-label="Caixas e tags">
            {MAIL_BOXES.map(({ id, name }) => (
              <BoxButton key={id} active={id === query.box} onClick={() => goTo(id)}>{name}</BoxButton>
            ))}
            {tags && tags.length > 0 && <h2>Tags</h2>}
            {tags?.map((tag) => (
              <BoxButton key={tag.id} active={tag.id === query.box} onClick={() => goTo(tag.id)}>
                <TagDot tag={tag} />
                <span>{tag.name}</span>
              </BoxButton>
            ))}
          </nav>
        </div>

        <section className="mail-column" aria-label={boxName}>
          <div className="mail-ask">
            <Search key={query.box} value={query.search} where={boxName} onSearch={(search) => look({ search })} />
            <div className="mail-filters">
              <div role="group" aria-label="Filtros">
                <FilterButton active={asked.unread} onClick={() => look({ unread: !asked.unread })}>Não lidos</FilterButton>
                {view !== 'files' && <FilterButton active={asked.files} onClick={() => look({ files: !asked.files })}>Com anexo</FilterButton>}
              </div>
              <SegmentedControl className="mail-views" role="group" ariaLabel="Forma de ver" options={VIEW_OPTIONS} value={view} onChange={setView} />
            </div>
          </div>
          {error && <GoogleProblem error={error} onRetry={() => void read()} />}
          {!list ? (
            !error && <p className="mail-empty" role="status">Lendo os seus e-mails…</p>
          ) : (view === 'files' ? files.length === 0 && !list.next : list.mails.length === 0) ? (
            <div className="mail-empty" role="status">
              <p>{view === 'files' ? 'Nenhum anexo por aqui.' : filtered ? 'Nenhum e-mail com esses filtros.' : 'Nada por aqui.'}</p>
              {query.search && query.box !== 'all' && (
                <button type="button" className="drive-btn" onClick={() => look({ box: 'all' })}>Buscar em todos</button>
              )}
              {filtered && (
                <button type="button" className="drive-btn" onClick={() => goTo(query.box)}>Limpar os filtros</button>
              )}
            </div>
          ) : (
            <>
              {view === 'files' ? (
                <ul className="files-grid mail-grid" ref={listRef} aria-label="Anexos">
                  {files.map(({ one, file }, index) => (
                    <MailFileTile
                      key={file.key}
                      mail={one}
                      file={file}
                      active={one.thread === thread}
                      onLook={() => setSeen({ files: files.map((each) => viewedFile(each.file, each.one.at)), index })}
                      onOpen={() => open(one)}
                    />
                  ))}
                </ul>
              ) : (
                <ul className="mail-list" ref={listRef} onKeyDown={walk}>
                  {list.mails.map((one) => (
                    <li key={one.thread}>
                      <div className="mail-item">
                        <MailRow mail={one} tags={tags} box={query.box} active={one.thread === thread} clip={view === 'lines'} onOpen={() => open(one)} />
                        {view === 'full' && one.files.length > 0 && (
                          <MailChips mail={one} onLook={(index) => setSeen({ files: one.files.map((file) => viewedFile(file, one.at)), index })} />
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {list.next && <More onMore={() => read(() => readMailList(query, { more: true }))} />}
            </>
          )}
        </section>

        <section className="mail-reader" aria-label="E-mail aberto">
          {mail ? (
            <>
              <BackLayer onBack={close} />
              <Reader
                key={mail.thread}
                mail={mail}
                tags={tags}
                pictures={pictures === 'always'}
                dark={dark}
                url={mailUrl(mail.thread, link?.email)}
                onClose={close}
                onLook={(files, index) => setSeen({ files, index })}
                onCreateTask={onCreateTask}
                onCreatePage={onCreatePage}
                onNotify={onNotify}
              />
            </>
          ) : (
            <p className="mail-empty">Escolha um e-mail para ler.</p>
          )}
        </section>
      </div>
      {seen && (
        <MediaViewer
          items={seen.files}
          index={seen.index}
          onIndex={(index) => setSeen({ ...seen, index })}
          onClose={() => setSeen(null)}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}

/** Up and down go through the list, as in any list of e-mails. */
function walk(e: KeyboardEvent<HTMLUListElement>): void {
  const way = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!way) return;
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('.mail-row')];
  const next = rows[rows.indexOf(document.activeElement as HTMLElement) + way];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

function BoxButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // On a phone the boxes are one line that runs off the side.
    if (active) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [active]);
  return (
    <button ref={ref} type="button" className="mail-box" aria-current={active} onClick={onClick}>
      {children}
    </button>
  );
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className="mail-filter" aria-pressed={active} onClick={onClick}>
      {children}
    </button>
  );
}

const TagDot = ({ tag }: { tag: MailTag }) => <span className="mail-tag-dot" style={tag.color ? { backgroundColor: tag.color } : undefined} aria-hidden="true" />;

function Search({ value, where, onSearch }: { value: string; where: string; onSearch: (value: string) => void }) {
  const [text, setText] = useState(value);
  const [was, setWas] = useState(value);
  if (was !== value) {
    setWas(value);
    // The filters were cleared from outside.
    if (!value) setText('');
  }
  const search = useRef(onSearch);
  search.current = onSearch;
  useEffect(() => {
    if (text.trim() === value) return;
    const timer = window.setTimeout(() => search.current(text.trim()), TYPING_MS);
    return () => window.clearTimeout(timer);
  }, [text, value]);
  return (
    <label className="mail-search">
      <SearchIcon size={14} />
      <input
        type="search"
        value={text}
        placeholder={`Buscar em ${where}`}
        aria-label={`Buscar em ${where}`}
        enterKeyHint="search"
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') search.current(text.trim());
        }}
      />
      {text && (
        <button type="button" className="icon-btn" aria-label="Limpar a busca" onClick={() => { setText(''); search.current(''); }}>
          <CloseIcon size={12} />
        </button>
      )}
    </label>
  );
}

function tagsOf(mail: Mail, tags: MailTag[] | null, but?: string): MailTag[] {
  return tags?.filter(({ id }) => id !== but && mail.labels.includes(id)) ?? [];
}

const Tags = ({ tags }: { tags: MailTag[] }) =>
  tags.length > 0 && (
    <span className="mail-tags">
      {tags.map((tag) => (
        <span key={tag.id} className="mail-tag"><TagDot tag={tag} />{tag.name}</span>
      ))}
    </span>
  );

function MailRow({ mail, tags, box, active, clip, onOpen }: {
  mail: Mail;
  tags: MailTag[] | null;
  box: string;
  active: boolean;
  /** Its files are not told of under it. */
  clip: boolean;
  onOpen: () => void;
}) {
  return (
    <button type="button" className={`mail-row${mail.unread ? ' is-unread' : ''}`} aria-current={active} onClick={onOpen}>
      <span className="mail-row-who">
        {mail.unread && <span className="sr-only">Não lido. </span>}
        <span>{mail.who}</span>
        {mail.count > 1 && <span className="mail-row-count" aria-label={`, ${mail.count} mensagens`}>{mail.count}</span>}
      </span>
      <span className="mail-row-when">
        {clip && <MailClip mail={mail} />}
        {mail.starred && <span className="mail-star" role="img" aria-label="Com estrela"><StarIcon size={12} filled /></span>}
        <time dateTime={new Date(mail.at).toISOString()}>{mailWhen(mail.at)}</time>
      </span>
      <span className="mail-row-subject">{mail.subject}</span>
      {mail.snippet && <span className="mail-row-snippet">{mail.snippet}</span>}
      <Tags tags={tagsOf(mail, tags, box)} />
    </button>
  );
}

function More({ onMore }: { onMore: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="mail-more"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void onMore().finally(() => setBusy(false));
      }}
    >
      {busy ? 'Buscando mais…' : 'Mostrar mais'}
    </button>
  );
}

/* ───────────────────────── one conversation ───────────────────────── */

/** On a phone there is only room for what it makes. Who hears it always hears the whole name. */
const ActionName = ({ long, short }: { long: string; short: string }) => (
  <>
    <span className="mail-action-long">{long}</span>
    <span className="mail-action-short" aria-hidden="true">{short}</span>
  </>
);

function Reader({ mail, tags, pictures, url, dark, onClose, onLook, onCreateTask, onCreatePage, onNotify }: MailScreenProps & {
  mail: Mail;
  tags: MailTag[] | null;
  /** The person always wants the pictures from outside. */
  pictures: boolean;
  url: string;
  onClose: () => void;
  onLook: (files: ViewedFile[], index: number) => void;
}) {
  const [letters, setLetters] = useState(() => getLetters(mail));
  const [error, setError] = useState<Error | null>(null);
  const [again, setAgain] = useState(0);
  const [shown, setShown] = useState(false);
  /** The ones the person opened or closed. The others are as they come. */
  const [turned, setTurned] = useState<ReadonlyMap<string, boolean>>(new Map());
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let here = true;
    setError(null);
    readLetters(mail).then((all) => here && setLetters(all), (err) => here && setError(errorOf(err)));
    return () => {
      here = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the same version says the same
  }, [mail.thread, mail.version, again]);

  useEffect(() => {
    // On a phone it takes the place of the list, and the focus goes with it.
    if (!document.querySelector('.mail-column')?.checkVisibility()) titleRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <div className="mail-actions">
        <button type="button" className="icon-btn mail-back" aria-label="Voltar para a lista" title="Voltar para a lista" onClick={onClose}>
          <ArrowLeftIcon size={20} />
        </button>
        {onCreateTask && (
          <button type="button" className="mail-action" onClick={() => onCreateTask(mail, url)}>
            <CheckSquareIcon size={16} />
            <ActionName long="Criar tarefa" short="Tarefa" />
          </button>
        )}
        {onCreatePage && (
          <button type="button" className="mail-action" onClick={() => onCreatePage(mail, url)}>
            <FilePlusIcon size={16} />
            <ActionName long="Criar página" short="Página" />
          </button>
        )}
        <a className="mail-action" href={url} target="_blank" rel="noopener noreferrer">
          <ExternalLinkIcon size={16} />
          <ActionName long="Abrir no Gmail" short="Gmail" />
        </a>
      </div>
      <div className="mail-open">
        <h2 ref={titleRef} tabIndex={-1}>{mail.subject}</h2>
        <Tags tags={tagsOf(mail, tags)} />
        {error && <GoogleProblem error={error} onRetry={() => setAgain((n) => n + 1)} />}
        {!letters ? (
          !error && <p className="mail-empty" role="status">Abrindo…</p>
        ) : letters.length === 0 ? (
          <p className="mail-empty">Esta conversa não está mais no Gmail.</p>
        ) : (
          letters.map((letter, i) => {
            const open = turned.get(letter.id) ?? (letter.unread || i === letters.length - 1);
            return (
              <article key={letter.id} className="letter">
                <button type="button" className="letter-head" aria-expanded={open} onClick={() => setTurned(new Map(turned).set(letter.id, !open))}>
                  <span className="letter-from">
                    {letter.from.name}
                    {letter.from.name !== letter.from.address && <span className="letter-address">{letter.from.address}</span>}
                  </span>
                  <time className="letter-when" dateTime={new Date(letter.at).toISOString()}>
                    {new Date(letter.at).toLocaleString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                  </time>
                  {letter.to && <span className="letter-to">para {letter.to}</span>}
                </button>
                {open && <LetterBody letter={letter} fold={i > 0} remote={pictures || shown} onRemote={() => setShown(true)} dark={dark} onLook={onLook} onNotify={onNotify} />}
              </article>
            );
          })
        )}
      </div>
    </>
  );
}

const NO_PICTURES: ReadonlyMap<string, string> = new Map();

/** The pictures that came in the e-mail and stand in its text, by the name it calls them. Null while they come. */
function usePicturesOf(letter: Letter): ReadonlyMap<string, string> | null {
  const wanted = useMemo(() => letter.files.filter((file) => isInText(letter, file)), [letter]);
  const [urls, setUrls] = useState<ReadonlyMap<string, string> | null>(wanted.length ? null : NO_PICTURES);
  useEffect(() => {
    if (!wanted.length) return setUrls(NO_PICTURES);
    let here = true;
    const made = new Map<string, string>();
    void Promise.allSettled(wanted.map(async (file) => {
      const blob = await readMailFile(file);
      if (here) made.set(file.cid!, URL.createObjectURL(blob));
    })).then(() => here && setUrls(made));
    return () => {
      here = false;
      for (const url of made.values()) URL.revokeObjectURL(url);
    };
  }, [letter, wanted]);
  return urls;
}

function LetterBody({ letter, fold, remote, onRemote, dark, onLook, onNotify }: {
  letter: Letter;
  /** It answers another that is above it: what it repeats of that one is folded away. */
  fold: boolean;
  remote: boolean;
  onRemote: () => void;
  dark: boolean;
  onLook: (files: ViewedFile[], index: number) => void;
  onNotify: MailScreenProps['onNotify'];
}) {
  const pictures = usePicturesOf(letter);
  const pieces = useMemo(
    () => pictures && letter.texts.map(({ html, text }) => (html ? safeMail(text, { pictures, remote, fold, dark }) : text)),
    [letter, pictures, remote, fold, dark],
  );
  const files = letter.files.filter((file) => !isInText(letter, file));
  const blocked = pieces?.some((piece) => typeof piece !== 'string' && piece.blocked);
  return (
    <div className="letter-body">
      {blocked && (
        <p className="letter-blocked">
          <span>As imagens de fora estão bloqueadas: carregar avisa quem enviou que você abriu.</span>
          <button type="button" className="drive-btn" onClick={onRemote}>Mostrar imagens</button>
        </p>
      )}
      {!pieces ? (
        <p className="mail-empty" role="status">Abrindo…</p>
      ) : pieces.length === 0 ? (
        <p className="letter-none">Este e-mail não tem texto.</p>
      ) : (
        pieces.map((piece, i) =>
          typeof piece === 'string'
            ? <PlainText key={i} text={piece} fold={fold} />
            : <MailFrame key={i} mail={piece} title={`E-mail de ${letter.from.name}`} />)
      )}
      {files.length > 0 && (
        <ul className="letter-files" aria-label="Anexos">
          {files.map((file, i) => (
            <LetterFile key={file.key} file={file} onLook={() => onLook(files.map((one) => viewedFile(one, letter.at)), i)} onNotify={onNotify} />
          ))}
        </ul>
      )}
    </div>
  );
}

function LetterFile({ file, onLook, onNotify }: { file: MailFile; onLook: () => void; onNotify: MailScreenProps['onNotify'] }) {
  const [busy, setBusy] = useState(false);
  const size = formatFileSize(file.size);
  const save = async () => {
    setBusy(true);
    try {
      await downloadBlob(await readMailFile(file), file.name);
    } catch (err) {
      onNotify(`Não deu para baixar ${file.name}. ${errorOf(err).message}`, 6000);
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="letter-file">
      <button type="button" className="letter-file-open" aria-label={`Ver ${file.name}, ${size}`} title={file.name} onClick={onLook}>
        <MailFileName file={file}><span className="letter-file-size">{busy ? 'Baixando…' : size}</span></MailFileName>
      </button>
      <button type="button" className="icon-btn" disabled={busy} aria-label={`Baixar ${file.name}`} title="Baixar" onClick={() => void save()}>
        <DownloadIcon size={16} />
      </button>
    </li>
  );
}

const LINK = /(https?:\/\/[^\s<>"]*[^\s<>"'.,;:!?)\]}])/g;
const withLinks = (text: string) =>
  text.split(LINK).map((piece, i) => (i % 2 ? <a key={i} href={piece} target="_blank" rel="noopener noreferrer">{piece}</a> : piece));

function PlainText({ text, fold }: { text: string; fold: boolean }) {
  return (
    <div className="letter-text">
      {(fold ? foldQuotes(text) : [{ quoted: false, text: text.trim() }]).map((piece, i) =>
        piece.quoted && i > 0 ? (
          <details key={i}>
            <summary aria-label="Mensagem anterior">•••</summary>
            {withLinks(piece.text)}
          </details>
        ) : (
          <p key={i}>{withLinks(piece.text)}</p>
        ))}
    </div>
  );
}

/** What a stranger wrote, in a frame that runs nothing. It is as tall as what is in it, and as wide as there is room for. */
function MailFrame({ mail: { page, outside, plain }, title }: { mail: SafeMail; title: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const watching = useRef<ResizeObserver | null>(null);
  useLayoutEffect(() => () => watching.current?.disconnect(), []);

  const start = () => {
    const frame = ref.current;
    const doc = frame?.contentDocument;
    if (!frame || !doc?.body) return;
    const { documentElement: root, body } = doc;
    const fitHeight = () => {
      // In the dark it has a border, which is part of its height.
      frame.style.height = `${Math.ceil(root.getBoundingClientRect().height) + frame.offsetHeight - frame.clientHeight}px`;
    };
    /** One made for a wide screen is drawn smaller, instead of going off the side. */
    const fitWidth = () => {
      body.style.setProperty('zoom', '1');
      bringPictures(doc, outside);
      if (root.scrollWidth > root.clientWidth + 1) body.style.setProperty('zoom', String(Math.max(0.35, root.clientWidth / root.scrollWidth)));
      fitHeight();
    };
    let width = 0;
    watching.current?.disconnect();
    watching.current = new ResizeObserver(() => {
      if (frame.clientWidth === width) return fitHeight();
      width = frame.clientWidth;
      fitWidth();
    });
    watching.current.observe(frame);
    watching.current.observe(body);
    // Pictures come later, and what was folded may be wider.
    for (const event of ['load', 'toggle']) doc.addEventListener(event, fitWidth, true);
    doc.addEventListener('click', (e) => {
      const url = (e.target as Element | null)?.closest?.('[data-pore-external]')?.getAttribute('data-pore-external');
      if (!url) return;
      e.preventDefault();
      if (isSafeLinkUrl(url)) openOutside(url);
    });
  };
  return <iframe ref={ref} className={`letter-frame${plain ? ' is-plain' : ''}`} title={title} sandbox="allow-same-origin" srcDoc={page} onLoad={start} />;
}
