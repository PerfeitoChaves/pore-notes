import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import {
  PAGE_TYPE_LIST,
  getNoteExcerpt,
  getNotePageType,
  getNoteSearchableText,
  getPageTypeMeta,
} from '../lib/pageTypes';
import { getBookSummaryFromNote } from '../lib/bookLibrary';
import { computeProjectProgress } from '../lib/projectProgress';
import { matchesSearch } from '../lib/search';
import { formatRelativeTime, getNotesInFolder } from '../lib/storage';
import { STUDY_UPDATED_EVENT } from '../lib/studySystem';
import type {
  Note,
  PageType,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import { BookCover } from './BookCover';
import {
  ArchiveIcon,
  ArrowLeftIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  DownloadIcon,
  EditIcon,
  FlashcardsIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  KanbanIcon,
  LayersIcon,
  ListChecksIcon,
  LockIcon,
  MoreHorizontalIcon,
  PinIcon,
  PlusIcon,
  SearchIcon,
  SparklesIcon,
  TrashIcon,
  UnlockIcon,
  UploadIcon,
} from './Icons';
import { EmptyStateArt } from './EmptyStateArt';
import { NoteIcon } from './NoteIcon';
import { PageTypeIcon } from './PageTypeIcon';

interface FolderOverviewProps {
  folder: WorkspaceFolder;
  allFolders: WorkspaceFolder[];
  allCategories: WorkspaceCategory[];
  allNotes: Note[];
  unlockedIds: Set<string>;
  onRenameFolder: (id: string, name: string) => void;
  onOpenFolderIconPicker?: (folderId: string) => void;
  onSelectFolder: (id: string) => void;
  onSelectNote: (id: string) => void;
  onCreatePageInFolder: (
    pageType: PageType,
    folderId: string,
    categoryId: string | null,
  ) => void;
  onOpenCreatePageInCategory: (categoryId: string, folderId: string) => void;
  onCreateSubfolder: (name: string, parentFolderId: string) => void;
  onCreateCategory: (name: string, folderId: string) => void;
  onToggleCategoryCollapse: (id: string) => void;
  onToggleNotePin: (id: string) => void;
  onArchiveNote: (id: string) => void;
  onDeleteNote: (id: string) => void;
  onArchiveFolder: (id: string) => void;
  onDeleteFolder: (id: string) => void;
  onExportProject?: (folderId: string) => void;
  onImportProjectHere?: (parentFolderId: string) => void;
  onReviewFolderFlashcards?: (folderId: string) => void;
  onAskAiAboutFolder?: (folderId: string) => void;
  onOpenPageSettings?: (noteId: string, rect: DOMRect) => void;
}

export function FolderOverview({
  folder,
  allFolders,
  allCategories,
  allNotes,
  unlockedIds,
  onRenameFolder,
  onOpenFolderIconPicker,
  onSelectFolder,
  onSelectNote,
  onCreatePageInFolder,
  onOpenCreatePageInCategory,
  onCreateSubfolder,
  onCreateCategory,
  onToggleCategoryCollapse,
  onToggleNotePin,
  onArchiveNote,
  onDeleteNote,
  onArchiveFolder,
  onDeleteFolder,
  onExportProject,
  onImportProjectHere,
  onReviewFolderFlashcards,
  onAskAiAboutFolder,
  onOpenPageSettings,
}: FolderOverviewProps) {
  const [titleDraft, setTitleDraft] = useState(folder.name);
  const [typeFilter, setTypeFilter] = useState<'all' | PageType>('all');
  const [query, setQuery] = useState('');
  const [draftMode, setDraftMode] = useState<'subfolder' | 'category' | null>(null);
  const [draftName, setDraftName] = useState('');
  const [openMenu, setOpenMenu] = useState<'add' | 'more' | 'type' | null>(null);
  const [studyTick, setStudyTick] = useState(0);

  useEffect(() => {
    const onStudy = () => setStudyTick((t) => t + 1);
    window.addEventListener(STUDY_UPDATED_EVENT, onStudy);
    return () => window.removeEventListener(STUDY_UPDATED_EVENT, onStudy);
  }, []);

  const projectProgress = useMemo(
    () =>
      computeProjectProgress(
        folder.id,
        allNotes,
        allFolders,
        allCategories,
        unlockedIds,
      ),
    // studyTick refreshes inline SRS due counts when reviews happen elsewhere
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allCategories, allFolders, allNotes, folder.id, studyTick, unlockedIds],
  );
  // Android's back closes the open menu, like Escape, before the folder.
  useBackLayer(openMenu !== null, () => setOpenMenu(null));
  // It also cancels the inline subfolder or category form, like Escape.
  useBackLayer(draftMode !== null, () => {
    setDraftMode(null);
    setDraftName('');
  });

  const titleInputRef = useRef<HTMLInputElement>(null);
  const addMenuRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);
  const typeMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTitleDraft(folder.name);
    setTypeFilter('all');
    setQuery('');
    setDraftMode(null);
    setDraftName('');
    setOpenMenu(null);
  }, [folder.id, folder.name]);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        addMenuRef.current?.contains(target) ||
        moreMenuRef.current?.contains(target) ||
        typeMenuRef.current?.contains(target)
      ) {
        return;
      }
      setOpenMenu(null);
    };
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenu(null);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [openMenu]);

  const commitTitle = () => {
    const clean = titleDraft.trim();
    if (!clean) {
      setTitleDraft(folder.name);
      return;
    }
    if (clean !== folder.name) {
      onRenameFolder(folder.id, clean);
    }
  };

  const handleTitleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setTitleDraft(folder.name);
      e.currentTarget.blur();
    }
  };

  const parentFolder = useMemo(
    () => (folder.parentId ? allFolders.find((f) => f.id === folder.parentId) ?? null : null),
    [allFolders, folder.parentId],
  );

  const folderMap = useMemo(
    () => new Map(allFolders.map((f) => [f.id, f])),
    [allFolders],
  );

  const childFolders = useMemo(
    () =>
      allFolders
        .filter((f) => f.parentId === folder.id && !f.archived)
        .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [allFolders, folder.id],
  );

  const childCategories = useMemo(
    () =>
      allCategories
        .filter((c) => c.folderId === folder.id)
        .sort((a, b) => a.createdAt - b.createdAt),
    [allCategories, folder.id],
  );

  const recursiveNotes = useMemo(
    () => getNotesInFolder(allNotes, allFolders, allCategories, folder.id, true),
    [allNotes, allFolders, allCategories, folder.id],
  );

  const noteIdSet = useMemo(() => new Set(allNotes.map((n) => n.id)), [allNotes]);
  const validCatIds = useMemo(
    () => new Set(childCategories.map((c) => c.id)),
    [childCategories],
  );

  const directNotes = useMemo(
    () =>
      allNotes.filter(
        (n) =>
          (!n.parentId || !noteIdSet.has(n.parentId)) &&
          n.folderId === folder.id &&
          (!n.categoryId || !validCatIds.has(n.categoryId)),
      ),
    [allNotes, folder.id, noteIdSet, validCatIds],
  );

  const notesByCategory = useMemo(() => {
    const map = new Map<string, Note[]>();
    for (const cat of childCategories) {
      map.set(cat.id, []);
    }
    for (const n of allNotes) {
      if (n.parentId && noteIdSet.has(n.parentId)) continue;
      if (n.categoryId && map.has(n.categoryId)) {
        map.get(n.categoryId)!.push(n);
      }
    }
    return map;
  }, [allNotes, childCategories, noteIdSet]);

  const availableTypes = useMemo(() => {
    const counts = new Map<PageType, number>();
    for (const note of recursiveNotes) {
      const pType = getNotePageType(note);
      counts.set(pType, (counts.get(pType) ?? 0) + 1);
    }
    return PAGE_TYPE_LIST.filter((meta) => (counts.get(meta.type) ?? 0) > 0).map((meta) => ({
      meta,
      count: counts.get(meta.type) ?? 0,
    }));
  }, [recursiveNotes]);

  const hasActiveFilter = typeFilter !== 'all' || query.trim().length > 0;

  const filteredRecursiveNotes = useMemo(() => {
    const q = query.trim();
    return recursiveNotes.filter((note) => {
      if (typeFilter !== 'all' && getNotePageType(note) !== typeFilter) return false;
      if (!q) return true;
      const locked = Boolean(note.lock) && !unlockedIds.has(note.id);
      const titleHidden = locked && Boolean(note.lock?.hideTitle);
      if (!titleHidden && matchesSearch(note.title, q)) return true;
      if (locked) return false;
      return matchesSearch(getNoteSearchableText(note), q);
    });
  }, [recursiveNotes, typeFilter, query, unlockedIds]);

  const activeTypeEntry =
    typeFilter === 'all'
      ? null
      : availableTypes.find((entry) => entry.meta.type === typeFilter) ?? null;

  const handleSubmitInlineCreate = (e: FormEvent) => {
    e.preventDefault();
    const clean = draftName.trim();
    if (!clean || !draftMode) {
      setDraftMode(null);
      setDraftName('');
      return;
    }
    if (draftMode === 'subfolder') {
      onCreateSubfolder(clean, folder.id);
    } else {
      onCreateCategory(clean, folder.id);
    }
    setDraftMode(null);
    setDraftName('');
  };

  const renderPageCard = (note: Note, showLocationHint = false) => {
    const pageType = getNotePageType(note);
    const typeMeta = getPageTypeMeta(pageType);
    const isProtected = Boolean(note.lock);
    const isLocked = isProtected && !unlockedIds.has(note.id);
    const hideTitle = isLocked && Boolean(note.lock?.hideTitle);
    const excerpt = isLocked ? 'Conteúdo protegido por senha/PIN' : getNoteExcerpt(note, 110);
    const subCount = allNotes.filter((child) => child.parentId === note.id && !child.trashedAt).length;

    const noteCat = note.categoryId
      ? allCategories.find((c) => c.id === note.categoryId) ?? null
      : null;
    const ownerFolderId = noteCat ? noteCat.folderId : note.folderId ?? null;
    const ownerFolder =
      ownerFolderId && ownerFolderId !== folder.id ? folderMap.get(ownerFolderId) ?? null : null;
    const locLabel = [ownerFolder?.name, noteCat?.name].filter(Boolean).join(' · ');
    const bookInfo =
      pageType === 'book' && !isLocked && !hideTitle
        ? getBookSummaryFromNote(note, unlockedIds)
        : null;

    return (
      <div
        key={note.id}
        role="button"
        tabIndex={0}
        className={`folder-page-card${bookInfo ? ' folder-page-card--book' : ''}`}
        data-opens={`note:${note.id}`}
        onClick={() => onSelectNote(note.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectNote(note.id);
          }
        }}
      >
        <div className="folder-page-card-top">
          <span className="folder-page-card-type">
            {!hideTitle && note.icon ? (
              <span className="folder-page-card-emoji" aria-hidden="true">
                <NoteIcon value={note.icon} size={12} />
              </span>
            ) : (
              <PageTypeIcon type={pageType} size={12} />
            )}
            <span>{typeMeta.shortLabel}</span>
            {isProtected && (
              <span
                className="folder-page-card-lock"
                title={isLocked ? 'Protegida por PIN' : 'Desbloqueada'}
              >
                {isLocked ? <LockIcon size={12} /> : <UnlockIcon size={12} />}
              </span>
            )}
          </span>

          <div className="folder-page-card-actions">
            <button
              type="button"
              className={`folder-card-act-btn${note.pinned ? ' is-pinned' : ''}`}
              title={note.pinned ? 'Desafixar' : 'Fixar'}
              aria-label={note.pinned ? 'Desafixar página' : 'Fixar página'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleNotePin(note.id);
              }}
            >
              <PinIcon size={12} filled={note.pinned} />
            </button>
            <button
              type="button"
              className="folder-card-act-btn"
              title="Arquivar página"
              aria-label="Arquivar página"
              onClick={(e) => {
                e.stopPropagation();
                onArchiveNote(note.id);
              }}
            >
              <ArchiveIcon size={12} />
            </button>
            <button
              type="button"
              className="folder-card-act-btn"
              title="Excluir página"
              aria-label="Excluir página"
              onClick={(e) => {
                e.stopPropagation();
                onDeleteNote(note.id);
              }}
            >
              <TrashIcon size={12} />
            </button>
            {onOpenPageSettings && (
              <button
                type="button"
                className="folder-card-act-btn"
                data-page-dots-trigger={note.id}
                title="Opções da página"
                aria-label="Opções da página"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenPageSettings(note.id, e.currentTarget.getBoundingClientRect());
                }}
              >
                <MoreHorizontalIcon size={12} />
              </button>
            )}
          </div>
        </div>

        {bookInfo ? (
          <div className="folder-page-card-book-body">
            <BookCover
              src={bookInfo.coverSrc}
              title={bookInfo.title}
              author={bookInfo.author}
              size="sm"
            />
            <div className="folder-page-card-book-text">
              <div className="folder-page-card-title">
                {note.title.trim() || bookInfo.title || 'Sem título'}
              </div>
              <div className="folder-page-card-excerpt">
                {excerpt || 'Página vazia'}
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="folder-page-card-title">
              {hideTitle ? 'Página privada' : note.title.trim() || 'Sem título'}
            </div>

            <div className="folder-page-card-excerpt">
              {excerpt || 'Página vazia'}
            </div>
          </>
        )}

        <div className="folder-page-card-foot">
          <span>{formatRelativeTime(note.updatedAt)}</span>
          <span className="folder-page-card-meta-right">
            {showLocationHint && locLabel ? locLabel : null}
            {subCount > 0
              ? `${subCount} ${subCount === 1 ? 'subpágina' : 'subpáginas'}`
              : null}
          </span>
        </div>
      </div>
    );
  };

  const isEmptyProject =
    directNotes.length === 0 &&
    childCategories.length === 0 &&
    childFolders.length === 0;

  return (
    <div className="folder-overview">
      <div className="folder-overview-inner">
        <header className="folder-overview-header">
          {parentFolder && (
            <button
              type="button"
              className="folder-parent-back"
              data-opens={`folder:${parentFolder.id}`}
              onClick={() => onSelectFolder(parentFolder.id)}
            >
              <ArrowLeftIcon size={12} />
              <span>{parentFolder.name}</span>
            </button>
          )}

          <div className="folder-overview-title-row">
            {onOpenFolderIconPicker ? (
              <button
                type="button"
                className="folder-icon-trigger"
                title={folder.icon ? 'Alterar ícone da pasta' : 'Escolher ícone da pasta'}
                aria-label="Escolher ícone da pasta"
                onClick={() => onOpenFolderIconPicker(folder.id)}
              >
                {folder.icon ? (
                  <NoteIcon value={folder.icon} size={28} />
                ) : (
                  <FolderOpenIcon size={28} />
                )}
              </button>
            ) : (
              <span className="folder-overview-icon" aria-hidden="true">
                {folder.icon ? (
                  <NoteIcon value={folder.icon} size={28} />
                ) : (
                  <FolderOpenIcon size={28} />
                )}
              </span>
            )}
            <input
              ref={titleInputRef}
              type="text"
              className="folder-overview-title"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={handleTitleKeyDown}
              placeholder="Nome do projeto"
              aria-label="Nome do projeto"
            />

            <div className="folder-header-actions">
              <div className="cascade-wrap" ref={addMenuRef}>
                <button
                  type="button"
                  className="primary-mono-btn folder-add-btn"
                  aria-expanded={openMenu === 'add'}
                  aria-haspopup="menu"
                  onClick={() =>
                    setOpenMenu((prev) => (prev === 'add' ? null : 'add'))
                  }
                >
                  <PlusIcon size={14} />
                  <span>Adicionar</span>
                  <ChevronDownIcon size={12} />
                </button>

                {openMenu === 'add' && (
                  <div
                    className="cascade-menu cascade-menu--right"
                    role="menu"
                    aria-label={`Adicionar em ${folder.name}`}
                  >
                    <div className="cascade-section-label">Nova página</div>
                    {PAGE_TYPE_LIST.map((meta) => (
                      <button
                        key={meta.type}
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        title={meta.description}
                        onClick={() => {
                          setOpenMenu(null);
                          onCreatePageInFolder(meta.type, folder.id, null);
                        }}
                      >
                        <PageTypeIcon type={meta.type} size={14} />
                        <span>{meta.label}</span>
                      </button>
                    ))}
                    <div className="cascade-sep" role="separator" />
                    <div className="cascade-section-label">Organizar</div>
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setDraftMode('category');
                        setDraftName('');
                      }}
                    >
                      <LayersIcon size={14} />
                      <span>Nova categoria</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setOpenMenu(null);
                        setDraftMode('subfolder');
                        setDraftName('');
                      }}
                    >
                      <FolderPlusIcon size={14} />
                      <span>Nova subpasta</span>
                    </button>
                    {onImportProjectHere && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setOpenMenu(null);
                          onImportProjectHere(folder.id);
                        }}
                      >
                        <UploadIcon size={14} />
                        <span>Importar projeto aqui…</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="cascade-wrap" ref={moreMenuRef}>
                <button
                  type="button"
                  className={`icon-btn${openMenu === 'more' ? ' icon-btn--active' : ''}`}
                  aria-label="Opções do projeto"
                  aria-expanded={openMenu === 'more'}
                  aria-haspopup="menu"
                  title="Opções do projeto"
                  onClick={() =>
                    setOpenMenu((prev) => (prev === 'more' ? null : 'more'))
                  }
                >
                  <MoreHorizontalIcon size={16} />
                </button>

                {openMenu === 'more' && (
                  <div
                    className="cascade-menu cascade-menu--right cascade-menu--compact"
                    role="menu"
                    aria-label="Opções do projeto"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setOpenMenu(null);
                        window.requestAnimationFrame(() => {
                          titleInputRef.current?.focus();
                          titleInputRef.current?.select();
                        });
                      }}
                    >
                      <EditIcon size={14} />
                      <span>Renomear projeto</span>
                    </button>
                    {onOpenFolderIconPicker && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setOpenMenu(null);
                          onOpenFolderIconPicker(folder.id);
                        }}
                      >
                        <SparklesIcon size={14} />
                        <span>Escolher ícone…</span>
                      </button>
                    )}
                    {onAskAiAboutFolder && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setOpenMenu(null);
                          onAskAiAboutFolder(folder.id);
                        }}
                      >
                        <SparklesIcon size={14} />
                        <span>Perguntar à IA sobre este projeto</span>
                      </button>
                    )}
                    {onExportProject && (
                      <button
                        type="button"
                        role="menuitem"
                        className="cascade-item"
                        onClick={() => {
                          setOpenMenu(null);
                          onExportProject(folder.id);
                        }}
                      >
                        <DownloadIcon size={14} />
                        <span>Exportar projeto</span>
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item"
                      onClick={() => {
                        setOpenMenu(null);
                        onArchiveFolder(folder.id);
                      }}
                    >
                      <ArchiveIcon size={14} />
                      <span>Arquivar pasta</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="cascade-item cascade-item--danger"
                      onClick={() => {
                        setOpenMenu(null);
                        onDeleteFolder(folder.id);
                      }}
                    >
                      <TrashIcon size={14} />
                      <span>Remover pasta</span>
                      <span className="cascade-item-hint">mantém páginas</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>

          <div className="folder-overview-stats">
            <span>
              {recursiveNotes.length}{' '}
              {recursiveNotes.length === 1 ? 'página' : 'páginas'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {childCategories.length}{' '}
              {childCategories.length === 1 ? 'categoria' : 'categorias'}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {childFolders.length}{' '}
              {childFolders.length === 1 ? 'subpasta' : 'subpastas'}
            </span>
          </div>

          {projectProgress.hasAnyMetric && (
            <section className="folder-progress-bar" aria-label="Progresso do projeto">
              {projectProgress.overallPct !== null && (
                <div className="folder-progress-track-wrap">
                  <div className="folder-progress-track" aria-hidden="true">
                    <span style={{ width: `${projectProgress.overallPct}%` }} />
                  </div>
                  <strong className="folder-progress-pct">{projectProgress.overallPct}%</strong>
                </div>
              )}

              <div className="folder-progress-metrics">
                {projectProgress.checklists.total > 0 && (
                  <span className="folder-progress-chip">
                    <ListChecksIcon size={12} />
                    <span>
                      Checklists: {projectProgress.checklists.done}/{projectProgress.checklists.total} ({projectProgress.checklists.pct}%)
                    </span>
                  </span>
                )}
                {projectProgress.kanban.total > 0 && (
                  <span className="folder-progress-chip">
                    <KanbanIcon size={12} />
                    <span>
                      Kanban: {projectProgress.kanban.doing > 0 ? `${projectProgress.kanban.doing} em andamento · ` : ''}
                      {projectProgress.kanban.done}/{projectProgress.kanban.total} concluídas
                    </span>
                  </span>
                )}
                {projectProgress.flashcards.total > 0 && (
                  <span className={`folder-progress-chip${projectProgress.flashcards.due > 0 ? ' is-due' : ''}`}>
                    <FlashcardsIcon size={12} />
                    <span>
                      {projectProgress.flashcards.due > 0
                        ? `${projectProgress.flashcards.due} ${projectProgress.flashcards.due === 1 ? 'flashcard pendente' : 'flashcards pendentes'} de ${projectProgress.flashcards.total}`
                        : `${projectProgress.flashcards.total} flashcards em dia`}
                    </span>
                  </span>
                )}

                {projectProgress.flashcards.total > 0 && onReviewFolderFlashcards && (
                  <button
                    type="button"
                    className="folder-progress-review-btn"
                    onClick={() => onReviewFolderFlashcards(folder.id)}
                  >
                    <FlashcardsIcon size={12} />
                    <span>Revisar flashcards deste projeto</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </header>

        {draftMode && (
          <form className="folder-inline-create" onSubmit={handleSubmitInlineCreate}>
            <input
              type="text"
              autoFocus
              placeholder={
                draftMode === 'subfolder'
                  ? 'Nome da subpasta...'
                  : 'Nome da categoria...'
              }
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setDraftMode(null);
                  setDraftName('');
                }
              }}
            />
            <button type="submit" className="primary-mono-btn folder-inline-save">
              Criar
            </button>
            <button
              type="button"
              className="spec-chip"
              onClick={() => {
                setDraftMode(null);
                setDraftName('');
              }}
            >
              Cancelar
            </button>
          </form>
        )}

        {recursiveNotes.length > 0 && (
          <div className="folder-filter-bar">
            <div className="folder-search-box">
              <SearchIcon size={14} />
              <input
                type="text"
                placeholder={`Filtrar em ${folder.name}…`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label={`Filtrar páginas em ${folder.name}`}
              />
            </div>

            {availableTypes.length > 1 && (
              <div className="cascade-wrap folder-type-wrap" ref={typeMenuRef}>
                <button
                  type="button"
                  className={`folder-type-trigger${typeFilter !== 'all' ? ' is-filtered' : ''}`}
                  aria-expanded={openMenu === 'type'}
                  aria-haspopup="menu"
                  onClick={() =>
                    setOpenMenu((prev) => (prev === 'type' ? null : 'type'))
                  }
                >
                  {activeTypeEntry ? (
                    <>
                      <PageTypeIcon type={activeTypeEntry.meta.type} size={12} />
                      <span>
                        {activeTypeEntry.meta.shortLabel} ({activeTypeEntry.count})
                      </span>
                    </>
                  ) : (
                    <span>Tipo: Todas</span>
                  )}
                  <ChevronDownIcon size={12} />
                </button>

                {openMenu === 'type' && (
                  <div
                    className="cascade-menu cascade-menu--right cascade-menu--compact"
                    role="menu"
                    aria-label="Filtrar por tipo de página"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      className={`cascade-item${typeFilter === 'all' ? ' is-selected' : ''}`}
                      onClick={() => {
                        setTypeFilter('all');
                        setOpenMenu(null);
                      }}
                    >
                      <span className="cascade-item-check">
                        {typeFilter === 'all' && <CheckIcon size={14} />}
                      </span>
                      <span>Todas ({recursiveNotes.length})</span>
                    </button>
                    {availableTypes.map(({ meta, count }) => (
                      <button
                        key={meta.type}
                        type="button"
                        role="menuitem"
                        className={`cascade-item${typeFilter === meta.type ? ' is-selected' : ''}`}
                        onClick={() => {
                          setTypeFilter(meta.type);
                          setOpenMenu(null);
                        }}
                      >
                        <PageTypeIcon type={meta.type} size={14} />
                        <span>
                          {meta.shortLabel} ({count})
                        </span>
                        {typeFilter === meta.type && (
                          <span className="cascade-item-hint">
                            <CheckIcon size={14} />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {hasActiveFilter ? (
          <section className="folder-section">
            <div className="folder-section-head">
              <span>Resultados ({filteredRecursiveNotes.length})</span>
            </div>
            {filteredRecursiveNotes.length === 0 ? (
              <div className="folder-empty-box">
                <EmptyStateArt kind="search-empty" size={88} />
                <p className="folder-empty-title">Nenhuma página encontrada</p>
                <p className="folder-empty-sub">
                  Tente ajustar o termo de busca ou o filtro de tipo de página.
                </p>
              </div>
            ) : (
              <div className="folder-card-grid">
                {filteredRecursiveNotes.map((n) => renderPageCard(n, true))}
              </div>
            )}
          </section>
        ) : isEmptyProject ? (
          <div className="folder-empty-box">
            <EmptyStateArt kind="project-folder" size={106} />
            <p className="folder-empty-title">
              Projeto "{folder.name}" pronto para uso.
            </p>
            <p className="folder-empty-sub">
              Adicione notas, bases de dados, agendas, quadros Kanban ou categorias em um único lugar.
            </p>
            <button
              type="button"
              className="spec-chip folder-empty-add-btn"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={() => setOpenMenu('add')}
            >
              <PlusIcon size={12} />
              <span>Adicionar</span>
            </button>
          </div>
        ) : (
          <div className="folder-sections">
            {childFolders.length > 0 && (
              <section className="folder-section">
                <div className="folder-section-head">
                  <span>Subpastas ({childFolders.length})</span>
                </div>
                <div className="folder-sub-grid">
                  {childFolders.map((sub) => {
                    const count = getNotesInFolder(
                      allNotes,
                      allFolders,
                      allCategories,
                      sub.id,
                      true,
                    ).length;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        className="folder-sub-card"
                        data-opens={`folder:${sub.id}`}
                        onClick={() => onSelectFolder(sub.id)}
                      >
                        <span className="folder-sub-card-main">
                          {sub.icon ? (
                            <NoteIcon value={sub.icon} size={16} />
                          ) : (
                            <FolderIcon size={16} />
                          )}
                          <span className="folder-sub-card-name">{sub.name}</span>
                        </span>
                        <span className="folder-sub-card-count">
                          {count} {count === 1 ? 'pág.' : 'págs.'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {childCategories.map((cat) => {
              const catNotes = notesByCategory.get(cat.id) ?? [];
              const collapsed = Boolean(cat.collapsed);
              return (
                <section key={cat.id} className="folder-section">
                  <div className="folder-section-head">
                    <button
                      type="button"
                      className="folder-cat-toggle"
                      onClick={() => onToggleCategoryCollapse(cat.id)}
                      aria-expanded={!collapsed}
                    >
                      {collapsed ? (
                        <ChevronRightIcon size={14} />
                      ) : (
                        <ChevronDownIcon size={14} />
                      )}
                      <span>{cat.name}</span>
                      <span className="folder-section-count">{catNotes.length}</span>
                    </button>
                    <button
                      type="button"
                      className="folder-cat-add-btn"
                      onClick={() => onOpenCreatePageInCategory(cat.id, folder.id)}
                      title={`Nova página em ${cat.name}`}
                    >
                      <PlusIcon size={12} />
                      <span>Adicionar</span>
                    </button>
                  </div>

                  {!collapsed && (
                    catNotes.length === 0 ? (
                      <div className="folder-cat-empty">
                        <span>Categoria vazia.</span>
                        <button
                          type="button"
                          className="folder-cat-empty-link"
                          onClick={() => onOpenCreatePageInCategory(cat.id, folder.id)}
                        >
                          Criar primeira página
                        </button>
                      </div>
                    ) : (
                      <div className="folder-card-grid">
                        {catNotes.map((n) => renderPageCard(n, false))}
                      </div>
                    )
                  )}
                </section>
              );
            })}

            {directNotes.length > 0 && (
              <section className="folder-section">
                <div className="folder-section-head">
                  <span>Páginas na pasta ({directNotes.length})</span>
                </div>
                <div className="folder-card-grid">
                  {directNotes.map((n) => renderPageCard(n, false))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
