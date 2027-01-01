import '../styles/media-library.css';
import '../styles/cofre.css';
import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactNode,
} from 'react';
import {
  changeCofre,
  cofre,
  cofreFileUrl,
  cofreInUse,
  cofreThumbUrl,
  deleteFromCofre,
  findCofre,
  lockCofre,
  renameInCofre,
  showCofreFolder,
  useCofre,
  whyOf,
  type CofreItem,
  type CofreWork,
} from '../lib/cofre';
import {
  WAIT,
  canErase,
  canHaveThumb,
  canPickFolder,
  cofreReaderOf,
  eraseOriginals,
  isDrawing,
  makeThumb,
  pickFiles,
  pickFolder,
  plainArrival,
  saveInnerOutside,
  saveOutside,
  stopCofreWork,
  storeFiles,
  takeDrop,
  wholeOf,
  type Arrival,
  type Choice,
} from '../lib/cofreFiles';
import { extensionOf, type ReadableFile } from '../lib/fileKinds';
import { formatFileSize } from '../lib/mediaStore';
import { fade, springsOn } from '../lib/motion/runtime';
import { OnDemand, useOnDemand } from '../lib/onDemand';
import { plural } from '../lib/plural';
import { matchesSearch } from '../lib/search';
import {
  FILE_GROUP_LABELS,
  FILE_GROUP_ORDER,
  MEDIA_SORT_LABELS,
  fileBadgeOf,
  fileGroupOf,
  mediaDayLabel,
  sortMedia,
  type FileGroupId,
  type MediaSort,
} from '../lib/sidePanel';
import { useContextMenu, useMenuButton, type MenuEntry } from './ContextMenu';
import { CofreDoor, CofrePasswordDialog } from './CofreDoor';
import { FileGlyph, fileTint } from './FileGlyph';
import {
  CheckSquareIcon,
  ChevronDownIcon,
  CloseIcon,
  DownloadIcon,
  EditIcon,
  EyeIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  ImageIcon,
  LockIcon,
  MoreHorizontalIcon,
  PlayIcon,
  QuadrantIcon,
  RowsIcon,
  TrashIcon,
} from './Icons';
import { EmptyLibrary, LibraryFrame, MediaColumns, SORTS, useKept } from './MediaLibraryParts';
import { MediaViewer, type ViewedFile } from './MediaViewer';
import type { SegmentedOption } from './SegmentedControl';

type View = 'grid' | 'list';
const VIEWS: readonly SegmentedOption<View>[] = [
  { value: 'grid', label: 'Grade', icon: <QuadrantIcon size={16} /> },
  { value: 'list', label: 'Lista', icon: <RowsIcon size={16} /> },
];
const VIEW_IDS = VIEWS.map((view) => view.value);

/** The pages keep pictures apart, in the gallery. Here they are one more kind, and the first. */
type Kind = 'photos' | FileGroupId;
const KINDS: readonly Kind[] = ['photos', ...FILE_GROUP_ORDER];
const labelOf = (kind: Kind) => (kind === 'photos' ? 'Fotos' : FILE_GROUP_LABELS[kind]);

/** A file of the Cofre, as the viewer and the lists of the app take one. */
interface Kept extends ViewedFile {
  item: CofreItem;
  group: Kind;
  file: ReadableFile;
}

function keptOf(item: CofreItem, notify: (msg: string) => void): Kept {
  const reader = cofreReaderOf(item);
  const src = cofreFileUrl(item.id);
  const say = (told: string | null) => told && notify(told);
  return {
    item,
    group: reader === 'image' ? 'photos' : fileGroupOf({ mime: item.type, name: item.name }),
    id: item.id,
    src,
    name: item.name,
    mime: item.type,
    kind: reader === 'image' ? 'image' : 'document',
    size: item.size,
    createdAt: item.added,
    preview: item.thumb && cofreThumbUrl(item.id),
    encrypted: false,
    referencedByNotes: [],
    referencedInSnapshots: false,
    isOrphan: false,
    file: {
      key: item.id,
      name: item.name,
      mime: item.type,
      size: item.size,
      url: src,
      load: () => wholeOf(item),
      saveOutside: (inner) => void (inner ? saveInnerOutside(inner) : saveOutside([item])).then(say),
    },
  };
}

const verbOf = ({ group }: Kept) => (group === 'audio' || group === 'video' ? 'Tocar' : 'Ver');

/* ── One file ── */

/** What a line or a tile can ask for. The same object the whole time, so that they are only drawn again when they change. */
interface Acts {
  open: (file: Kept) => void;
  /** `range`: with Shift, everything from the last one picked to this. */
  pick: (file: Kept, range: boolean) => void;
  menu: (file: Kept) => (MenuEntry | false)[];
  rename: (file: Kept, name: string | null) => void;
}

interface OneProps {
  file: Kept;
  picked: boolean;
  /** With one picked, a click anywhere picks or drops the others too. */
  picking: boolean;
  renaming: boolean;
  act: Acts;
  thumbs: OnDemand<{ id: string; item: CofreItem }, true>;
}

/** Its small picture, made the first time it comes near the screen. */
function Look({ file, thumbs, size }: Pick<OneProps, 'file' | 'thumbs'> & { size: 'tile' | 'row' }) {
  const { item, group } = file;
  const ref = useRef<HTMLDivElement>(null);
  const drawing = isDrawing(item);
  useOnDemand(ref, thumbs, !item.thumb && canHaveThumb(item) ? { id: item.id, item } : null);
  const picture = drawing ? file.src : file.preview;
  const glyph = <FileGlyph item={file} size={size === 'tile' ? 36 : 20} />;
  return (
    <div
      ref={ref}
      className={size === 'tile' ? 'file-tile-look' : 'file-glyph'}
      data-look={picture ? 'photo' : 'glyph'}
      data-media-thumb={group === 'photos' ? item.id : undefined}
      aria-hidden="true"
    >
      {picture && (
        <img
          src={picture}
          alt=""
          draggable={false}
          decoding="async"
          className={drawing ? 'is-drawing' : group === 'pdf' ? 'is-page' : undefined}
        />
      )}
      {picture ? (
        group === 'video' && (
          <span className="cofre-play">
            <PlayIcon size={size === 'tile' ? 20 : 12} />
          </span>
        )
      ) : size === 'tile' ? (
        <span className="file-glyph file-glyph--lg">{glyph}</span>
      ) : (
        glyph
      )}
    </div>
  );
}

function Check({ file, picked, act }: Pick<OneProps, 'file' | 'picked' | 'act'>) {
  const shift = useRef(false);
  return (
    <input
      type="checkbox"
      className="task-checkbox cofre-check"
      aria-label={`Selecionar ${file.name}`}
      checked={picked}
      onClick={(e) => {
        shift.current = e.shiftKey;
      }}
      onChange={() => act.pick(file, shift.current)}
    />
  );
}

/** The name, which is the button of the whole line, or the field to change it. */
function Name({ file, picked, picking, renaming, act }: Omit<OneProps, 'thumbs'>) {
  const end = extensionOf(file.name);
  const base = end ? file.name.slice(0, -end.length - 1) : file.name;
  const done = useRef(false);
  if (renaming) {
    const finish = (value: string | null) => {
      if (done.current) return;
      done.current = true;
      const name = value?.trim();
      act.rename(file, name && name !== base ? (end ? `${name}.${end}` : name) : null);
    };
    return (
      <span className="cofre-rename">
        <input
          type="text"
          // Or Chrome writes the name down, to fill the field in again.
          autoComplete="off"
          autoFocus
          defaultValue={base}
          aria-label="Nome do arquivo"
          spellCheck={false}
          onFocus={(e) => {
            done.current = false;
            e.target.select();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') finish(e.currentTarget.value);
            else if (e.key === 'Escape') finish(null);
            else return;
            e.stopPropagation();
          }}
          onBlur={(e) => finish(e.target.value)}
        />
        {end && <span>.{end}</span>}
      </span>
    );
  }
  return (
    <button
      type="button"
      className="file-row-open"
      data-no-press=""
      title={file.name}
      aria-label={picking ? `${picked ? 'Tirar da seleção' : 'Pôr na seleção'}: ${file.name}` : `${verbOf(file)} ${file.name}`}
      onClick={(e: MouseEvent) => (picking || e.ctrlKey || e.metaKey || e.shiftKey ? act.pick(file, e.shiftKey) : act.open(file))}
    >
      {file.name}
    </button>
  );
}

function More({ file, act }: Pick<OneProps, 'file' | 'act'>) {
  const menuButton = useMenuButton();
  return (
    <button
      type="button"
      className="side-icon-btn file-row-more"
      aria-haspopup="menu"
      aria-label={`Opções de ${file.name}`}
      onClick={menuButton(() => act.menu(file))}
    >
      <MoreHorizontalIcon size={16} />
    </button>
  );
}

const tintOf = (group: Kind) => fileTint(group === 'photos' ? 'docs' : group);
const stateOf = ({ picked, picking }: OneProps) => `${picked ? ' is-picked' : ''}${picking ? ' is-picking' : ''}`;

const Tile = memo(function Tile(props: OneProps) {
  const { file, act, thumbs } = props;
  const menu = useContextMenu();
  return (
    <li className={`file-tile cofre-one${stateOf(props)}`} data-id={file.id} style={tintOf(file.group)} onContextMenu={menu(() => act.menu(file))}>
      <Look file={file} thumbs={thumbs} size="tile" />
      <Check {...props} />
      <div className="file-tile-foot">
        <span className="file-tile-glyph" aria-hidden="true">
          <FileGlyph item={file} size={16} />
        </span>
        <span className="file-row-main">
          <Name {...props} />
          <span className="file-tile-meta">
            {fileBadgeOf(file)} · {formatFileSize(file.size)}
          </span>
        </span>
        <More file={file} act={act} />
      </div>
    </li>
  );
});

const Row = memo(function Row(props: OneProps) {
  const { file, act, thumbs } = props;
  const menu = useContextMenu();
  return (
    <li className={`file-row cofre-one${stateOf(props)}`} data-id={file.id} style={tintOf(file.group)} onContextMenu={menu(() => act.menu(file))}>
      <Look file={file} thumbs={thumbs} size="row" />
      <Check {...props} />
      <span className="file-row-main">
        <Name {...props} />
        <span className="file-row-meta">
          {fileBadgeOf(file)}
          <span className="file-row-meta-phone">
            {' · '}
            {formatFileSize(file.size)} · {mediaDayLabel(file.createdAt)}
          </span>
        </span>
      </span>
      <span className="file-row-page cofre-folder" title={file.item.folder}>
        {file.item.folder}
      </span>
      <span className="file-row-date">{mediaDayLabel(file.createdAt)}</span>
      <span className="file-row-size">{formatFileSize(file.size)}</span>
      <More file={file} act={act} />
    </li>
  );
});

/* ── What is going on, at the foot of the screen ── */

const DOING: Record<CofreWork['way'], string> = { in: 'Guardando', out: 'Salvando fora', erase: 'Apagando originais' };

function Card({ children, onClose }: { children: ReactNode; onClose?: () => void }) {
  return (
    <div className="cofre-card">
      {children}
      {onClose && (
        <button type="button" className="side-icon-btn" onClick={onClose} aria-label="Fechar aviso">
          <CloseIcon size={14} />
        </button>
      )}
    </div>
  );
}

function Doing() {
  const work = useCofre((c) => c.work);
  if (!work) return null;
  const { way, name, at, count, done } = work;
  return (
    <Card>
      <div className="cofre-card-text">
        <strong>{count > 0 ? `${DOING[way]} ${at} de ${count}` : 'Vendo o que tem na pasta…'}</strong>
        <span className="cofre-card-name">{name}</span>
        <div
          className="cofre-bar"
          role="progressbar"
          aria-label={`${DOING[way]} ${name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(done * 100)}
          style={{ '--done': done } as CSSProperties}
        />
      </div>
      <button type="button" className="library-ghost-btn" onClick={stopCofreWork}>
        Cancelar
      </button>
    </Card>
  );
}

/** Lines of troubles shown before only counting the rest. */
const TROUBLES = 5;

function Told() {
  const notice = useCofre((c) => c.notice);
  const working = useCofre((c) => c.work !== null);
  const lost = useCofre((c) => c.lost);
  const erase = () => {
    const { originals } = notice!;
    const n = originals.length;
    const sure = window.confirm(
      `Apagar ${n === 1 ? '1 arquivo original' : `${n} arquivos originais`}, fora do Cofre?\n\nAntes de apagar cada um, o pore. confere a cópia que está no Cofre. Os originais não vão para a Lixeira, e isso não tem volta.`,
    );
    if (sure) eraseOriginals(originals).catch(() => {});
  };
  return (
    <>
      {lost.length > 0 && (
        <Card onClose={() => changeCofre({ lost: [] })}>
          <div className="cofre-card-text" role="status">
            <strong>{lost.length === 1 ? '1 arquivo sumiu da pasta do Cofre' : `${lost.length} arquivos sumiram da pasta do Cofre`}</strong>
            <p>Foi apagado ou movido no Windows, por fora do pore.: {lost.slice(0, TROUBLES).join(', ')}{lost.length > TROUBLES && ` e mais ${lost.length - TROUBLES}`}.</p>
          </div>
        </Card>
      )}
      {notice && !working && (
        <Card onClose={() => changeCofre({ notice: null })}>
          <div className="cofre-card-text" role="status">
            <p>{notice.text}</p>
            {notice.troubles.length > 0 && (
              <ul>
                {notice.troubles.slice(0, TROUBLES).map(({ name, why }, n) => (
                  <li key={n}>
                    <strong>{name}</strong>: {why}
                  </li>
                ))}
                {notice.troubles.length > TROUBLES && <li>e mais {notice.troubles.length - TROUBLES}</li>}
              </ul>
            )}
          </div>
          {canErase(notice.originals) && (
            <button type="button" className="library-ghost-btn is-danger" onClick={erase}>
              <TrashIcon size={14} />
              <span>{notice.originals.length === 1 ? 'Apagar o original' : `Apagar os originais (${notice.originals.length})`}</span>
            </button>
          )}
        </Card>
      )}
    </>
  );
}

/* ── The inside ── */

function CofreLibrary({ opening, onNotify }: { opening: boolean; onNotify: (msg: string) => void }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const items = useCofre((c) => c.items);
  const working = useCofre((c) => c.work !== null);
  const idleMs = useCofre((c) => c.idleMs);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<Kind | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const [sort, setSort] = useKept<MediaSort>('pore.cofre.sort', SORTS, 'newest');
  const [view, setView] = useKept<View>('pore.cofre.view', VIEW_IDS, 'grid');
  const [openId, setOpenId] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  const [thumbs] = useState(() => new OnDemand(makeThumb, 2));
  const menuButton = useMenuButton();

  // Whoever is using it keeps it open: a hand on the mouse or on the keys, or something playing.
  useEffect(() => {
    const signs = ['pointermove', 'pointerdown', 'keydown', 'wheel', 'timeupdate'] as const;
    for (const sign of signs) document.addEventListener(sign, cofreInUse, { capture: true, passive: true });
    cofreInUse();
    return () => {
      for (const sign of signs) document.removeEventListener(sign, cofreInUse, { capture: true });
    };
  }, []);

  /* What is on the screen */

  // The same object for as long as nothing of the file changes: of thousands, only what changed is drawn again.
  const keep = useMemo(() => {
    const known = new WeakMap<CofreItem, Kept>();
    return (item: CofreItem) => known.get(item) ?? known.set(item, keptOf(item, onNotify)).get(item)!;
  }, [onNotify]);
  const all = useMemo(() => items.map((item) => keep(item)), [items, keep]);
  const kinds = useMemo(
    () => KINDS.map((id) => ({ id, count: all.filter((file) => file.group === id).length })).filter(({ count }) => count > 0),
    [all],
  );
  const folders = useMemo(
    () => [...new Set(items.map((item) => item.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'pt-BR')),
    [items],
  );
  const activeKind = kinds.some(({ id }) => id === kind) ? kind : null;
  const activeFolder = folder && folders.includes(folder) ? folder : null;
  const visible = useMemo(() => {
    const words = query.trim();
    const fits = ({ item, group }: Kept) =>
      (!activeKind || group === activeKind) &&
      (!activeFolder || item.folder === activeFolder || item.folder.startsWith(`${activeFolder}/`)) &&
      (!words || matchesSearch(`${item.name} ${item.folder}`, words));
    return sortMedia(all.filter(fits), sort);
  }, [all, activeFolder, activeKind, query, sort]);
  const openIndex = openId ? visible.findIndex(({ id }) => id === openId) : -1;
  // What was picked and then left the screen is not taken along by surprise.
  const chosen = useMemo(() => visible.filter(({ id }) => picked.has(id)), [picked, visible]);
  const picking = chosen.length > 0;
  const total = items.reduce((sum, item) => sum + item.size, 0);

  /* What can be done */

  const attempt = useCallback(
    (doing: Promise<unknown>) => void doing.catch((error: unknown) => onNotify(whyOf(error))),
    [onNotify],
  );
  const drop = useCallback(() => setPicked(new Set()), []);

  // They stay picked: what left may be next to be deleted here.
  const takeOut = (files: Kept[]) => {
    void saveOutside(files.map(({ item }) => item)).then((told) => told && onNotify(told));
  };

  const remove = (files: Kept[]) => {
    const what = files.length === 1 ? `“${files[0].name}”` : `${files.length} arquivos`;
    if (!window.confirm(`Apagar ${what} do Cofre?\n\n${files.length === 1 ? 'Não vai' : 'Eles não vão'} para a Lixeira, e isso não tem volta.`)) return;
    attempt(deleteFromCofre(files.map(({ id }) => id)));
  };

  const store = (find: () => Promise<Arrival>) => {
    const { work } = cofre();
    if (work && work.way !== 'in') return onNotify(WAIT);
    attempt(storeFiles(find));
  };
  const ask = (choosing: Promise<Choice | null>, plain?: () => void) =>
    attempt(
      choosing.then((choice) => {
        if (choice === null) plain?.();
        else if (choice !== 'gaveUp') store(choice);
      }),
    );

  const lock = () => {
    if (cofre().work && !window.confirm('Ainda tem arquivo em andamento. Trancar agora corta no meio.')) return;
    lockCofre();
  };

  const lastPick = useRef<string | null>(null);
  const latest = useRef<Acts>(null!);
  latest.current = {
    open: (file) => setOpenId(file.id),
    pick: (file, range) => {
      const next = new Set(picked);
      const from = visible.findIndex(({ id }) => id === lastPick.current);
      const to = visible.indexOf(file);
      if (range && from >= 0) for (const { id } of visible.slice(Math.min(from, to), Math.max(from, to) + 1)) next.add(id);
      else if (!next.delete(file.id)) next.add(file.id);
      lastPick.current = file.id;
      setPicked(next);
    },
    menu: (file) => {
      const many = picked.has(file.id) && chosen.length > 1;
      const those = many ? chosen : [file];
      return [
        !many && { label: verbOf(file), icon: <EyeIcon size={14} />, onSelect: () => setOpenId(file.id) },
        {
          label: many ? `Salvar ${chosen.length} fora do Cofre` : 'Salvar fora do Cofre',
          icon: <DownloadIcon size={14} />,
          disabled: working,
          onSelect: () => takeOut(those),
        },
        !many && { label: 'Renomear', icon: <EditIcon size={14} />, onSelect: () => setRenaming(file.id) },
        !many && {
          label: picked.has(file.id) ? 'Tirar da seleção' : 'Selecionar',
          icon: <CheckSquareIcon size={14} />,
          onSelect: () => latest.current.pick(file, false),
        },
        { kind: 'separator' },
        {
          label: many ? `Apagar ${chosen.length}` : 'Apagar',
          icon: <TrashIcon size={14} />,
          danger: true,
          onSelect: () => remove(those),
        },
      ];
    },
    rename: (file, name) => {
      setRenaming(null);
      if (name) attempt(renameInCofre(file.id, name));
    },
  };
  const [act] = useState<Acts>(() => ({
    open: (file) => latest.current.open(file),
    pick: (file, range) => latest.current.pick(file, range),
    menu: (file) => latest.current.menu(file),
    rename: (file, name) => latest.current.rename(file, name),
  }));

  // Escape lets go of what is picked, unless something in front takes it first.
  useEffect(() => {
    if (!picking || openIndex >= 0 || changing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) drop();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changing, drop, openIndex, picking]);

  const propsOf = (file: Kept): OneProps => ({
    file,
    act,
    thumbs,
    picking,
    picked: picking && picked.has(file.id),
    renaming: renaming === file.id,
  });
  const minutes = Math.max(1, Math.round(idleMs / 60_000));

  return (
    <LibraryFrame
      title="Cofre"
      className={opening ? 'cofre-library is-opening' : 'cofre-library'}
      summary={items.length === 0 ? 'Só neste PC, embaralhado no disco' : `${plural(items.length, 'arquivo', 'arquivos')} · ${formatFileSize(total)}`}
      query={query}
      onQuery={setQuery}
      searchLabel="Buscar no Cofre"
      searchHint="Buscar no Cofre"
      view={view}
      views={VIEWS}
      onView={(next) => {
        if (next === view) return;
        if (contentRef.current && springsOn()) fade(contentRef.current, 0, 1, 220);
        setView(next);
      }}
      viewLabel={MEDIA_SORT_LABELS[sort]}
      viewMenu={() => [
        { kind: 'label', label: 'Ordem' },
        ...SORTS.map((key) => ({ label: MEDIA_SORT_LABELS[key], checked: key === sort, onSelect: () => setSort(key) })),
      ]}
      tools={
        <>
          <button type="button" className="library-ghost-btn" title="Trancar o Cofre" onClick={lock}>
            <LockIcon size={14} />
            <span>Trancar</span>
          </button>
          <button
            type="button"
            className="library-ghost-btn cofre-options"
            aria-haspopup="menu"
            aria-label="Opções do Cofre"
            title="Opções do Cofre"
            onClick={menuButton(() => [
              canPickFolder() && { label: 'Adicionar uma pasta', icon: <FolderPlusIcon size={14} />, onSelect: () => ask(pickFolder()) },
              { label: 'Trocar a senha', icon: <LockIcon size={14} />, onSelect: () => setChanging(true) },
              { label: 'Abrir a pasta do Cofre no Windows', icon: <FolderOpenIcon size={14} />, onSelect: () => attempt(showCofreFolder()) },
            ])}
          >
            <MoreHorizontalIcon size={16} />
          </button>
        </>
      }
      addLabel="Adicionar arquivos"
      dropHint="Vai uma cópia para o Cofre. O original continua onde está."
      readOnly={false}
      onPick={(plain) => ask(pickFiles(), plain)}
      onAddFiles={(files) => store(async () => plainArrival(files))}
      onDropData={(data) => store(() => takeDrop(data))}
      scrollRef={scrollRef}
    >
      {(openPicker) => (
        <>
          {(kinds.length > 1 || folders.length > 0) && (
            <div className="media-chips" role="group" aria-label="Filtrar">
              <button
                type="button"
                className={`media-chip${activeKind ? '' : ' is-active'}`}
                aria-pressed={!activeKind}
                onClick={() => setKind(null)}
              >
                <span className="media-chip-label">Todos</span>
                <span className="media-chip-count">{items.length}</span>
              </button>
              {kinds.map(({ id, count }) => (
                <button
                  key={id}
                  type="button"
                  className={`media-chip${activeKind === id ? ' is-active' : ''}`}
                  style={tintOf(id)}
                  aria-pressed={activeKind === id}
                  onClick={() => setKind(activeKind === id ? null : id)}
                >
                  {id === 'photos' ? <ImageIcon size={14} /> : <span className="media-chip-dot" aria-hidden="true" />}
                  <span className="media-chip-label">{labelOf(id)}</span>
                  <span className="media-chip-count">{count}</span>
                </button>
              ))}
              {folders.length > 0 && (
                <button
                  type="button"
                  className={`media-chip${activeFolder ? ' is-active' : ''}`}
                  aria-haspopup="menu"
                  onClick={menuButton(() => [
                    { label: 'Todas as pastas', checked: !activeFolder, onSelect: () => setFolder(null) },
                    { kind: 'separator' },
                    ...folders.map((name) => ({ label: name, checked: name === activeFolder, onSelect: () => setFolder(name) })),
                  ])}
                >
                  <FolderIcon size={14} />
                  <span className="media-chip-label">{activeFolder ?? 'Pastas'}</span>
                  <ChevronDownIcon size={12} />
                </button>
              )}
            </div>
          )}

          {items.length === 0 ? (
            <EmptyLibrary
              art="blank-page"
              title="O Cofre está vazio"
              hint={`Arraste arquivos ou pastas para cá. Ele tranca sozinho depois de ${minutes} min parado, e quando o pore. fecha.`}
              action="Escolher arquivos"
              onAction={openPicker}
            />
          ) : visible.length === 0 ? (
            <EmptyLibrary
              title="Nada com essa busca"
              hint="Tente outra parte do nome ou da pasta."
              action="Limpar filtros"
              onAction={() => {
                setQuery('');
                setKind(null);
                setFolder(null);
              }}
            />
          ) : (
            <div ref={contentRef} className="media-content">
              {view === 'grid' ? (
                <ul className="files-grid">
                  {visible.map((file) => (
                    <Tile key={file.id} {...propsOf(file)} />
                  ))}
                </ul>
              ) : (
                <div className="files-table">
                  <MediaColumns sort={sort} onSort={setSort} place="Pasta" />
                  <ul className="files-list">
                    {visible.map((file) => (
                      <Row key={file.id} {...propsOf(file)} />
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="cofre-dock">
            <Told />
            <Doing />
            {picking && (
              <Card>
                <strong className="cofre-card-text">{plural(chosen.length, 'selecionado', 'selecionados')}</strong>
                <button type="button" className="library-ghost-btn" disabled={working} onClick={() => takeOut(chosen)}>
                  <DownloadIcon size={14} />
                  <span>Salvar fora do Cofre</span>
                </button>
                <button type="button" className="library-ghost-btn is-danger" onClick={() => remove(chosen)}>
                  <TrashIcon size={14} />
                  <span>Apagar</span>
                </button>
                <button type="button" className="side-icon-btn" onClick={drop} aria-label="Limpar seleção" title="Limpar seleção (Esc)">
                  <CloseIcon size={14} />
                </button>
              </Card>
            )}
          </div>

          {openIndex >= 0 && (
            <MediaViewer
              items={visible}
              index={openIndex}
              onIndex={(i) => setOpenId(visible[i].id)}
              onClose={() => setOpenId(null)}
              onNotify={onNotify}
            />
          )}
          <CofrePasswordDialog
            open={changing}
            onClose={() => setChanging(false)}
            onDone={() => {
              setChanging(false);
              onNotify('Senha do Cofre trocada.');
            }}
          />
        </>
      )}
    </LibraryFrame>
  );
}

/** Files that stay scrambled on this PC: the door while they are locked, and what is inside once they are not. */
export function CofreScreen({ onNotify }: { onNotify: (msg: string) => void }) {
  const phase = useCofre((c) => c.phase);
  const [atTheDoor] = useState(phase !== 'open');
  // Made, or started over, in another window meanwhile.
  useEffect(() => void findCofre(), []);
  return phase === 'open' ? (
    <CofreLibrary opening={atTheDoor} onNotify={onNotify} />
  ) : (
    <CofreDoor key={phase} making={phase === 'new'} />
  );
}
