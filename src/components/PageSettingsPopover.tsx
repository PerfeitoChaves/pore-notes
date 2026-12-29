import '../styles/app-settings.css';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  PAGE_COVER_OPTIONS,
  PAGE_THEME_OPTIONS,
  SHEET_STYLE_OPTIONS,
} from '../data/appearanceCatalog';
import { FONT_OPTIONS } from '../data/mediaCatalog';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLatestValue, usePresence } from '../hooks/usePresence';
import { getNotePageType, getPageTypeMeta } from '../lib/pageTypes';
import {
  canUseNativeShare,
  exportNoteAsShareableHtml,
  getNoteShareMarkdown,
  getNoteSharePlainText,
  shareNoteViaSystem,
} from '../lib/pageShare';
import {
  extractWikiLinks,
  formatRelativeTime,
  getDescendantIds,
  getNoteBacklinks,
  getTextStats,
  resolveWikiLinkNote,
} from '../lib/storage';
import type {
  EditorFont,
  IconAccent,
  Note,
  PageCoverId,
  PageTheme,
  PageWidth,
  SheetStyle,
  SurfaceTone,
  ThemeMode,
  ViewMode,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  DownloadIcon,
  LinkIcon,
  LockIcon,
  PdfIcon,
  PlusIcon,
  SearchIcon,
  ShareIcon,
  UnlockIcon,
} from './Icons';
import { NoteIcon } from './NoteIcon';
import { PoreCoverArtwork } from './PageCoverBanner';
import { PageTypeIcon } from './PageTypeIcon';
import type { PinModalMode } from './PinModal';
import { SegmentedControl } from './SegmentedControl';

export interface PageSettingsAnchor {
  noteId: string;
  initialTab?: 'general' | 'links' | 'share';
}

type SettingsTab = 'general' | 'links' | 'share';

interface PageSettingsPopoverProps {
  anchor: PageSettingsAnchor | null;
  note: Note | null;
  allNotes: Note[];
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  unlockedIds: Set<string>;
  globalTheme: ThemeMode;
  globalSurface?: SurfaceTone;
  globalSheet?: SheetStyle;
  globalPageWidth?: PageWidth;
  globalIconAccent?: IconAccent;
  globalCustomAccent?: string;
  globalFont: EditorFont;
  readOnly?: boolean;
  viewMode?: ViewMode;
  onChangeViewMode?: (mode: ViewMode) => void;
  studyRecallMode?: boolean;
  onToggleStudyRecall?: () => void;
  onClose: () => void;
  onUpdateNote: (
    id: string,
    patch: Partial<
      Pick<
        Note,
        | 'pageWidth'
        | 'pageTheme'
        | 'pageSheet'
        | 'pageCover'
        | 'pageFont'
        | 'lockedEdit'
        | 'pinned'
        | 'parentId'
        | 'folderId'
        | 'categoryId'
        | 'content'
      >
    >,
  ) => void;
  onSelectNote: (id: string) => void;
  onCreateSubpage: (parentId: string) => void;
  onCreateLinkedNote: (title: string) => void;
  onDuplicateNote: (id: string) => void;
  onPickIcon: (noteId: string) => void;
  onOpenPinModal: (noteId: string, mode: PinModalMode) => void;
  onLockNote: (noteId: string) => void;
  onOpenHistory: (noteId: string) => void;
  onArchiveNote?: (id: string) => void;
  onUnarchiveNote?: (id: string) => void;
  onDeleteNote?: (id: string) => void;
  onExportMarkdown: (note: Note) => void;
  onPrintNote: (noteId: string) => void;
  onOpenGraph?: () => void;
  onNotify: (msg: string) => void;
}

type PageWidthChoice = 'default' | PageWidth;

const WIDTH_OPTIONS: { value: PageWidthChoice; label: string }[] = [
  { value: 'default', label: 'Espaço' },
  { value: 'normal', label: 'Normal' },
  { value: 'wide', label: 'Larga' },
  { value: 'full', label: 'Cheia' },
];

type PageThemeChoice = 'system' | PageTheme;

function getLockSummary(note: Note, isLocked: boolean): string {
  if (!note.lock) return 'Sem senha';
  const kind =
    note.lock.mode === 'passphrase'
      ? 'Senha alfanumérica'
      : note.lock.mode === 'pin6'
        ? 'PIN de 6 dígitos'
        : 'PIN de 4 dígitos';
  return isLocked ? `${kind} · Bloqueada` : `${kind} · Aberta`;
}

function getLocationSelectValue(note: Note): string {
  if (note.categoryId) return `cat:${note.categoryId}`;
  if (note.folderId) return `folder:${note.folderId}`;
  return 'root';
}

export function PageSettingsPopover({
  anchor,
  note,
  allNotes,
  folders,
  categories,
  unlockedIds,
  globalTheme,
  globalSurface = 'pure',
  globalSheet = 'plain',
  globalPageWidth = 'normal',
  globalIconAccent,
  globalCustomAccent,
  globalFont,
  readOnly = false,
  viewMode = 'blocks',
  onChangeViewMode,
  studyRecallMode = false,
  onToggleStudyRecall,
  onClose,
  onUpdateNote,
  onSelectNote,
  onCreateSubpage,
  onCreateLinkedNote,
  onDuplicateNote,
  onPickIcon,
  onOpenPinModal,
  onLockNote,
  onOpenHistory,
  onExportMarkdown,
  onPrintNote,
  onOpenGraph,
  onNotify,
}: PageSettingsPopoverProps) {
  const open = Boolean(anchor && note);
  const { mounted, stage } = usePresence(open, 190);
  const latestNote = useLatestValue(note);

  const [tab, setTab] = useState<SettingsTab>('general');
  const [linkQuery, setLinkQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const popoverRef = useRef<HTMLDivElement>(null);
  useFocusTrap(popoverRef, open);

  useEffect(() => {
    if (anchor) {
      setTab(anchor.initialTab ?? 'general');
      setLinkQuery('');
      setCopiedId(null);
    }
  }, [anchor]);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
    };
  }, [onClose, open]);

  const activeNote = note ?? latestNote;

  const isProtected = Boolean(activeNote?.lock);
  const isLocked = Boolean(activeNote?.lock && !unlockedIds.has(activeNote.id));
  const hideTitle = Boolean(isLocked && activeNote?.lock?.hideTitle);
  const pageType = getNotePageType(activeNote);
  const typeMeta = getPageTypeMeta(pageType);

  const descendantIds = useMemo(() => {
    if (!activeNote) return new Set<string>();
    return new Set([activeNote.id, ...getDescendantIds(allNotes, activeNote.id)]);
  }, [activeNote, allNotes]);

  const parentNote = useMemo(() => {
    if (!activeNote?.parentId) return null;
    return allNotes.find((n) => n.id === activeNote.parentId && !n.trashedAt) ?? null;
  }, [activeNote?.parentId, allNotes]);

  const childSubpages = useMemo(() => {
    if (!activeNote) return [];
    return allNotes.filter((n) => n.parentId === activeNote.id && !n.trashedAt);
  }, [activeNote, allNotes]);

  const backlinks = useMemo(() => {
    if (!activeNote || isLocked) return [];
    return getNoteBacklinks(activeNote, allNotes);
  }, [activeNote, allNotes, isLocked]);

  const outgoingLinks = useMemo(() => {
    if (!activeNote || isLocked) return [];
    return extractWikiLinks(activeNote.content).map((raw) => ({
      raw,
      resolved: resolveWikiLinkNote(raw, allNotes),
    }));
  }, [activeNote, allNotes, isLocked]);

  const candidateLinkTargets = useMemo(() => {
    if (!activeNote || isLocked) return [];
    const q = linkQuery.trim().toLowerCase();
    return allNotes
      .filter((n) => {
        if (n.id === activeNote.id || n.trashedAt || n.archived) return false;
        const hidden = Boolean(n.lock?.hideTitle && !unlockedIds.has(n.id));
        if (hidden) return false;
        const label = n.title.trim() || 'Sem título';
        return !q || label.toLowerCase().includes(q);
      })
      .slice(0, 6);
  }, [activeNote, allNotes, isLocked, linkQuery, unlockedIds]);

  const validParentOptions = useMemo(() => {
    if (!activeNote) return [];
    return allNotes.filter(
      (n) => !n.trashedAt && !n.archived && !descendantIds.has(n.id),
    );
  }, [activeNote, allNotes, descendantIds]);

  const folderLocationOptions = useMemo(() => {
    const activeFolders = folders.filter((f) => !f.archived);
    const catByFolder = new Map<string, WorkspaceCategory[]>();
    for (const c of categories) {
      if (!c.folderId) continue;
      const list = catByFolder.get(c.folderId) ?? [];
      list.push(c);
      catByFolder.set(c.folderId, list);
    }
    const items: { value: string; label: string }[] = [
      { value: 'root', label: 'Páginas avulsas (raiz)' },
    ];
    for (const cat of categories.filter((c) => !c.folderId)) {
      items.push({ value: `cat:${cat.id}`, label: `Categoria: ${cat.name}` });
    }
    for (const folder of activeFolders) {
      items.push({ value: `folder:${folder.id}`, label: `Pasta: ${folder.name}` });
      for (const cat of catByFolder.get(folder.id) ?? []) {
        items.push({ value: `cat:${cat.id}`, label: `${folder.name} / ${cat.name}` });
      }
    }
    return items;
  }, [categories, folders]);

  const totalLinksCount =
    (parentNote ? 1 : 0) + childSubpages.length + backlinks.length + outgoingLinks.length;

  const stats = useMemo(() => {
    if (!activeNote || isLocked) return null;
    return getTextStats(activeNote.title, activeNote.content);
  }, [activeNote, isLocked]);

  if (!mounted || !activeNote) return null;

  const displayTitle = hideTitle
    ? 'Página privada'
    : activeNote.title.trim() || 'Sem título';

  const currentWidthChoice: PageWidthChoice = activeNote.pageWidth ?? 'default';
  const widthLabelOf = (w: PageWidth) =>
    w === 'full' ? 'Cheia' : w === 'wide' ? 'Larga · 1040px' : 'Normal · 740px';
  const currentThemeChoice: PageThemeChoice = activeNote.pageTheme ?? 'system';
  const currentThemeMeta = PAGE_THEME_OPTIONS.find((item) => item.id === currentThemeChoice);
  const currentSheetChoice: SheetStyle | 'default' = activeNote.pageSheet ?? 'default';
  const globalSheetLabel =
    SHEET_STYLE_OPTIONS.find((item) => item.id === globalSheet)?.label ?? 'Lisa';
  const currentSheetLabel =
    currentSheetChoice === 'default'
      ? `Padrão (${globalSheetLabel})`
      : SHEET_STYLE_OPTIONS.find((item) => item.id === currentSheetChoice)?.label ??
        currentSheetChoice;
  const currentFont: EditorFont | 'default' = activeNote.pageFont ?? 'default';
  const globalFontLabel = FONT_OPTIONS.find((f) => f.id === globalFont)?.label ?? globalFont;

  const copyTextWithBadge = async (id: string, text: string, feedback: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1400);
      onNotify(feedback);
    } catch {
      onNotify('Não foi possível copiar para a área de transferência');
    }
  };

  const handleLinkTargetClick = async (target: Note) => {
    if (readOnly) return;
    const targetTitle = target.title.trim() || 'Sem título';
    const token = `[[${targetTitle}]]`;
    if (pageType === 'note' && !activeNote.lockedEdit) {
      const base = activeNote.content.trimEnd();
      const nextContent = base ? `${base}\n${token}` : token;
      onUpdateNote(activeNote.id, { content: nextContent });
      onNotify(`Vínculo ${token} adicionado`);
      return;
    }
    await copyTextWithBadge(`quick-${target.id}`, token, `Vínculo ${token} copiado`);
  };

  const tabs: { value: SettingsTab; label: string }[] = [
    { value: 'general', label: 'Geral' },
    {
      value: 'links',
      label: !isLocked && totalLinksCount > 0 ? `Vínculos (${totalLinksCount})` : 'Vínculos',
    },
    { value: 'share', label: 'Compartilhar' },
  ];

  return (
    <div
      className="page-settings-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={popoverRef}
        className="page-settings-popover"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Configurações de ${displayTitle}`}
      >
        <div className="page-settings-head">
          <button
            type="button"
            className="page-settings-icon-btn"
            disabled={readOnly || isLocked}
            title={isLocked ? 'Desbloqueie para alterar ícone' : 'Alterar ícone da página'}
            onClick={() => {
              onClose();
              onPickIcon(activeNote.id);
            }}
          >
            {!hideTitle && activeNote.icon ? (
              <NoteIcon value={activeNote.icon} size={16} />
            ) : (
              <PageTypeIcon type={pageType} size={16} />
            )}
          </button>

          <div className="page-settings-title-wrap">
            <div className="page-settings-title">{displayTitle}</div>
            <div className="page-settings-subline">
              <span>{typeMeta.label}</span>
              {stats && (
                <>
                  <span>·</span>
                  <span>
                    {stats.words} {stats.words === 1 ? 'palavra' : 'palavras'} (~
                    {stats.readingMinutes} min)
                  </span>
                </>
              )}
              {isProtected && (
                <>
                  <span>·</span>
                  <span>{isLocked ? 'Protegida' : 'Desbloqueada'}</span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fechar configurações da página"
          >
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="page-settings-tabs">
          <SegmentedControl
            options={tabs}
            value={tab}
            onChange={setTab}
            ariaLabel="Seções de configuração da página"
          />
        </div>

        <div className="page-settings-scroll">
          {tab === 'general' && (
            <div className="page-settings-body">
              {isLocked && (
                <div className="page-settings-locked-msg">
                  <LockIcon size={16} />
                  <span>
                    Página trancada. Desbloqueie antes de alterar aparência, organização ou edição.
                  </span>
                </div>
              )}

              {!isLocked && (
              <div className="page-settings-card">
                <div className="page-settings-row">
                  <div className="page-settings-row-info">
                    <span className="page-settings-row-title">Largura da página</span>
                    <span className="page-settings-row-sub">
                      {currentWidthChoice === 'default'
                        ? `Segue o espaço (${widthLabelOf(globalPageWidth)})`
                        : widthLabelOf(currentWidthChoice)}
                    </span>
                  </div>
                  <SegmentedControl<PageWidthChoice>
                    options={WIDTH_OPTIONS}
                    value={currentWidthChoice}
                    onChange={(nextWidth) => {
                      if (readOnly) return;
                      onUpdateNote(activeNote.id, {
                        pageWidth: nextWidth === 'default' ? undefined : nextWidth,
                      });
                    }}
                    ariaLabel="Largura da página"
                  />
                </div>

                <div className="page-settings-row page-settings-row--stacked">
                  <div className="page-settings-row-info">
                    <span className="page-settings-row-title">Tema da página</span>
                    <span className="page-settings-row-sub">
                      {currentThemeChoice === 'system'
                        ? `Segue o espaço (${globalTheme === 'dark' ? 'Escuro' : 'Claro'})`
                        : `${currentThemeMeta?.label ?? currentThemeChoice} · ${
                            currentThemeMeta?.desc ?? 'Tema exclusivo desta página'
                          }`}
                    </span>
                  </div>
                  <div
                    className="page-theme-chip-grid"
                    role="group"
                    aria-label="Tema da página"
                  >
                    {PAGE_THEME_OPTIONS.map((item) => {
                      const active = currentThemeChoice === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={readOnly}
                          aria-pressed={active}
                          className={`page-theme-chip${active ? ' is-active' : ''}`}
                          title={`${item.label} — ${item.desc}`}
                          onClick={() => {
                            if (readOnly) return;
                            onUpdateNote(activeNote.id, {
                              pageTheme: item.id === 'system' ? undefined : item.id,
                            });
                          }}
                        >
                          <span
                            className={`page-theme-dot${
                              item.id === 'system' ? ' page-theme-dot--system' : ''
                            }`}
                            style={
                              item.swatch
                                ? {
                                    backgroundColor: item.swatch.bg,
                                    borderColor: item.swatch.border,
                                    color: item.swatch.ink,
                                  }
                                : undefined
                            }
                            aria-hidden="true"
                          />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {pageType === 'note' && !isLocked && (
                  <div className="page-settings-row page-settings-row--stacked">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Estilo da folha</span>
                      <span className="page-settings-row-sub">{currentSheetLabel}</span>
                    </div>
                    <div
                      className="sheet-style-grid sheet-style-grid--compact"
                      role="group"
                      aria-label="Estilo da folha desta página"
                    >
                      <button
                        type="button"
                        disabled={readOnly}
                        aria-pressed={currentSheetChoice === 'default'}
                        className={`sheet-style-card${
                          currentSheetChoice === 'default' ? ' is-active' : ''
                        }`}
                        title={`Usa o estilo padrão do espaço (${globalSheetLabel})`}
                        onClick={() => {
                          if (readOnly) return;
                          onUpdateNote(activeNote.id, { pageSheet: undefined });
                        }}
                      >
                        <span
                          className="sheet-mini-preview"
                          data-sheet-preview="default"
                          aria-hidden="true"
                        />
                        <span className="sheet-style-label">Espaço</span>
                      </button>

                      {SHEET_STYLE_OPTIONS.map((opt) => {
                        const active = currentSheetChoice === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={readOnly}
                            aria-pressed={active}
                            className={`sheet-style-card${active ? ' is-active' : ''}`}
                            title={`${opt.label} — ${opt.desc}`}
                            onClick={() => {
                              if (readOnly) return;
                              onUpdateNote(activeNote.id, { pageSheet: opt.id });
                            }}
                          >
                            <span
                              className="sheet-mini-preview"
                              data-sheet-preview={opt.id}
                              aria-hidden="true"
                            />
                            <span className="sheet-style-label">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {pageType === 'note' && !readOnly && (
                  <div className="page-settings-row">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Tipografia</span>
                      <span className="page-settings-row-sub">Fonte exclusiva da página</span>
                    </div>
                    <select
                      className="page-settings-select-inline"
                      value={currentFont}
                      aria-label="Tipografia desta página"
                      onChange={(e) => {
                        const val = e.target.value;
                        onUpdateNote(activeNote.id, {
                          pageFont: val === 'default' ? undefined : (val as EditorFont),
                        });
                      }}
                    >
                      <option value="default">Padrão ({globalFontLabel})</option>
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {pageType === 'note' && !isLocked && (
                  <div className="page-settings-row page-settings-row--stacked">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Capa da página</span>
                      <span className="page-settings-row-sub">
                        {activeNote.pageCover
                          ? PAGE_COVER_OPTIONS.find((c) => c.id === activeNote.pageCover)?.label ??
                            activeNote.pageCover
                          : 'Sem capa'}
                      </span>
                    </div>
                    <div className="page-cover-chip-grid" role="group" aria-label="Capa da página">
                      <button
                        type="button"
                        disabled={readOnly}
                        className={`page-cover-chip${!activeNote.pageCover ? ' is-active' : ''}`}
                        onClick={() =>
                          !readOnly && onUpdateNote(activeNote.id, { pageCover: undefined })
                        }
                      >
                        Sem capa
                      </button>
                      {PAGE_COVER_OPTIONS.map((cover) => (
                        <button
                          key={cover.id}
                          type="button"
                          disabled={readOnly}
                          title={cover.label}
                          className={`page-cover-chip page-cover-chip--swatch${
                            activeNote.pageCover === cover.id ? ' is-active' : ''
                          }`}
                          style={{ backgroundImage: cover.cssBackground }}
                          onClick={() =>
                            !readOnly &&
                            onUpdateNote(activeNote.id, {
                              pageCover: cover.id as PageCoverId,
                            })
                          }
                          aria-label={`Capa ${cover.label}`}
                        >
                          <PoreCoverArtwork coverId={cover.id} />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
              )}

              <div className="page-settings-card">
                <div className="page-settings-row">
                  <div className="page-settings-row-info">
                    <span className="page-settings-row-title">Senha e privacidade</span>
                    <span className="page-settings-row-sub">
                      {getLockSummary(activeNote, isLocked)}
                    </span>
                  </div>
                  {!readOnly && (
                    <div className="page-settings-btn-row">
                      {!isProtected ? (
                        <button
                          type="button"
                          className="spec-ghost-btn"
                          onClick={() => {
                            onClose();
                            onOpenPinModal(activeNote.id, 'set');
                          }}
                        >
                          <LockIcon size={12} />
                          <span>Definir</span>
                        </button>
                      ) : isLocked ? (
                        <button
                          type="button"
                          className="spec-primary-btn"
                          onClick={() => {
                            onClose();
                            onSelectNote(activeNote.id);
                          }}
                        >
                          <UnlockIcon size={12} />
                          <span>Desbloquear</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="spec-ghost-btn"
                            onClick={() => {
                              onClose();
                              onLockNote(activeNote.id);
                            }}
                          >
                            <span>Trancar</span>
                          </button>
                          <button
                            type="button"
                            className="spec-ghost-btn"
                            onClick={() => {
                              onClose();
                              onOpenPinModal(activeNote.id, 'change');
                            }}
                          >
                            <span>Alterar</span>
                          </button>
                          <button
                            type="button"
                            className="spec-ghost-btn"
                            onClick={() => {
                              onClose();
                              onOpenPinModal(activeNote.id, 'remove');
                            }}
                          >
                            <span>Remover</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {!readOnly && !isLocked && pageType === 'note' && onChangeViewMode && (
                  <div className="page-settings-row">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Modo Markdown</span>
                      <span className="page-settings-row-sub">
                        Editar texto puro .md
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={viewMode === 'markdown'}
                      aria-label="Modo Markdown"
                      className={`pore-switch${viewMode === 'markdown' ? ' is-on' : ''}`}
                      onClick={() => {
                        onChangeViewMode(viewMode === 'markdown' ? 'blocks' : 'markdown');
                        onClose();
                      }}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>
                )}

                {!readOnly && !isLocked && pageType === 'note' && onToggleStudyRecall && (
                  <div className="page-settings-row">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Revisão Ativa</span>
                      <span className="page-settings-row-sub">
                        Ocultar trechos para teste cego
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={studyRecallMode}
                      aria-label="Modo Revisão Ativa"
                      className={`pore-switch${studyRecallMode ? ' is-on' : ''}`}
                      onClick={() => {
                        onToggleStudyRecall();
                        onClose();
                      }}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>
                )}

                {!readOnly && !isLocked && (
                  <div className="page-settings-row">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Travar edição</span>
                      <span className="page-settings-row-sub">
                        Protege contra alterações acidentais
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={Boolean(activeNote.lockedEdit)}
                      aria-label="Travar edição desta página"
                      disabled={isLocked}
                      className={`pore-switch${activeNote.lockedEdit ? ' is-on' : ''}`}
                      onClick={() => {
                        const next = !activeNote.lockedEdit;
                        onUpdateNote(activeNote.id, { lockedEdit: next });
                        onNotify(next ? 'Edição travada' : 'Edição destravada');
                      }}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>
                )}

                {!readOnly && !isLocked && (
                  <div className="page-settings-row">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Fixar página</span>
                      <span className="page-settings-row-sub">Mantém no topo da lista</span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={activeNote.pinned}
                      aria-label="Fixar página"
                      className={`pore-switch${activeNote.pinned ? ' is-on' : ''}`}
                      onClick={() =>
                        onUpdateNote(activeNote.id, { pinned: !activeNote.pinned })
                      }
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>
                )}

                {!readOnly && !isLocked && (
                  <div className="page-settings-row">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Localização</span>
                      <span className="page-settings-row-sub">Pasta ou categoria</span>
                    </div>
                    <select
                      className="page-settings-select-inline"
                      value={getLocationSelectValue(activeNote)}
                      aria-label="Pasta ou categoria da página"
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val === 'root') {
                          onUpdateNote(activeNote.id, {
                            folderId: null,
                            categoryId: null,
                            parentId: null,
                          });
                        } else if (val.startsWith('folder:')) {
                          onUpdateNote(activeNote.id, {
                            folderId: val.slice(7),
                            categoryId: null,
                            parentId: null,
                          });
                        } else if (val.startsWith('cat:')) {
                          const catId = val.slice(4);
                          const cat = categories.find((c) => c.id === catId);
                          onUpdateNote(activeNote.id, {
                            categoryId: catId,
                            folderId: cat?.folderId ?? null,
                            parentId: null,
                          });
                        }
                        onNotify('Localização atualizada');
                      }}
                    >
                      {folderLocationOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {!readOnly && !isLocked && (
                  <div className="page-settings-row">
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Histórico de versões</span>
                      <span className="page-settings-row-sub">
                        Snapshots locais restauráveis
                      </span>
                    </div>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      onClick={() => {
                        onClose();
                        onOpenHistory(activeNote.id);
                      }}
                    >
                      <span>Ver versões</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'links' && (
            <div className="page-settings-body">
              {isLocked ? (
                <div className="page-settings-locked-msg">
                  <LockIcon size={16} />
                  <span>
                    Desbloqueie a página para visualizar e gerenciar vínculos internos.
                  </span>
                </div>
              ) : (
                <>
                  <div className="page-settings-card">
                    <div className="page-settings-row">
                      <div className="page-settings-row-info">
                        <span className="page-settings-row-title">Página mãe</span>
                        <span className="page-settings-row-sub">Hierarquia na árvore</span>
                      </div>
                      {parentNote ? (
                        <div className="page-settings-btn-row">
                          <button
                            type="button"
                            className="spec-ghost-btn"
                            onClick={() => {
                              onClose();
                              onSelectNote(parentNote.id);
                            }}
                          >
                            <span>{parentNote.title.trim() || 'Sem título'}</span>
                          </button>
                          {!readOnly && (
                            <button
                              type="button"
                              className="page-settings-inline-link"
                              onClick={() => onUpdateNote(activeNote.id, { parentId: null })}
                            >
                              Soltar
                            </button>
                          )}
                        </div>
                      ) : !readOnly && validParentOptions.length > 0 ? (
                        <select
                          className="page-settings-select-inline"
                          value=""
                          aria-label="Definir página mãe"
                          onChange={(e) => {
                            if (!e.target.value) return;
                            const chosen = allNotes.find((n) => n.id === e.target.value);
                            onUpdateNote(activeNote.id, {
                              parentId: e.target.value,
                              folderId: chosen?.folderId ?? activeNote.folderId ?? null,
                              categoryId: chosen?.categoryId ?? activeNote.categoryId ?? null,
                            });
                            onNotify('Subpágina vinculada');
                          }}
                        >
                          <option value="">Selecionar página…</option>
                          {validParentOptions.slice(0, 40).map((cand) => (
                            <option key={cand.id} value={cand.id}>
                              {cand.title.trim() || 'Sem título'}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="page-settings-value">Raiz</span>
                      )}
                    </div>

                    <div className="page-settings-block">
                      <div className="page-settings-label-row">
                        <span className="page-settings-label">
                          Subpáginas ({childSubpages.length})
                        </span>
                        <div className="page-settings-btn-row">
                          {onOpenGraph && (
                            <button
                              type="button"
                              className="page-settings-inline-link"
                              onClick={() => {
                                onClose();
                                onOpenGraph();
                              }}
                            >
                              Ver na galáxia
                            </button>
                          )}
                          {!readOnly && (
                            <button
                              type="button"
                              className="page-settings-inline-link"
                              onClick={() => {
                                onClose();
                                onCreateSubpage(activeNote.id);
                              }}
                            >
                              + Nova subpágina
                            </button>
                          )}
                        </div>
                      </div>
                      {childSubpages.length === 0 ? (
                        <div className="page-settings-empty-hint">Nenhuma subpágina ainda.</div>
                      ) : (
                        <div className="page-settings-link-list">
                          {childSubpages.map((child) => (
                            <button
                              key={child.id}
                              type="button"
                              className="page-settings-link-row"
                              onClick={() => {
                                onClose();
                                onSelectNote(child.id);
                              }}
                            >
                              {child.icon ? (
                                <NoteIcon value={child.icon} size={14} />
                              ) : (
                                <PageTypeIcon type={getNotePageType(child)} size={14} />
                              )}
                              <span className="page-settings-link-title">
                                {child.title.trim() || 'Sem título'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="page-settings-card">
                    <div className="page-settings-block">
                      <div className="page-settings-label-row">
                        <span className="page-settings-label">
                          Mencionada em ({backlinks.length})
                        </span>
                      </div>
                      {backlinks.length === 0 ? (
                        <div className="page-settings-empty-hint">
                          Nenhuma página cita [[{activeNote.title.trim() || 'esta página'}]]
                          ainda.
                        </div>
                      ) : (
                        <div className="page-settings-link-list">
                          {backlinks.map((src) => (
                            <button
                              key={src.id}
                              type="button"
                              className="page-settings-link-row"
                              onClick={() => {
                                onClose();
                                onSelectNote(src.id);
                              }}
                            >
                              <PageTypeIcon type={getNotePageType(src)} size={14} />
                              <span className="page-settings-link-title">
                                {src.title.trim() || 'Sem título'}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="page-settings-block">
                      <div className="page-settings-label-row">
                        <span className="page-settings-label">
                          Citadas aqui ({outgoingLinks.length})
                        </span>
                      </div>
                      {outgoingLinks.length === 0 ? (
                        <div className="page-settings-empty-hint">
                          Use [[Título]] no texto para conectar páginas.
                        </div>
                      ) : (
                        <div className="page-settings-link-list">
                          {outgoingLinks.map(({ raw, resolved }) => (
                            <div key={raw} className="page-settings-link-row-wrap">
                              {resolved ? (
                                <button
                                  type="button"
                                  className="page-settings-link-row"
                                  onClick={() => {
                                    onClose();
                                    onSelectNote(resolved.id);
                                  }}
                                >
                                  <LinkIcon size={12} />
                                  <span className="page-settings-link-title">
                                    {resolved.title.trim() || raw}
                                  </span>
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="page-settings-link-row page-settings-link-row--missing"
                                  disabled={readOnly}
                                  onClick={() => {
                                    onClose();
                                    onCreateLinkedNote(raw);
                                  }}
                                >
                                  <PlusIcon size={12} />
                                  <span className="page-settings-link-title">
                                    Criar [[{raw}]]
                                  </span>
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {!readOnly && (
                    <div className="page-settings-card">
                      <div className="page-settings-block">
                        <span className="page-settings-label">
                          {pageType === 'note' && !activeNote.lockedEdit
                            ? 'Inserir vínculo nesta página'
                            : 'Copiar vínculo de outra página'}
                        </span>
                        <div className="page-settings-search-box">
                          <SearchIcon size={14} />
                          <input
                            type="text"
                            value={linkQuery}
                            onChange={(e) => setLinkQuery(e.target.value)}
                            placeholder="Buscar página para vincular…"
                            aria-label="Buscar página para vincular"
                          />
                        </div>
                        <div className="page-settings-link-list">
                          {candidateLinkTargets.map((cand) => (
                            <button
                              key={cand.id}
                              type="button"
                              className="page-settings-link-row"
                              onClick={() => void handleLinkTargetClick(cand)}
                            >
                              <PlusIcon size={12} />
                              <span className="page-settings-link-title">
                                {cand.title.trim() || 'Sem título'}
                              </span>
                              <span className="page-settings-value">
                                {copiedId === `quick-${cand.id}` ? 'Copiado' : '[[…]]'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {tab === 'share' && (
            <div className="page-settings-body">
              {!hideTitle && (
                <div className="page-settings-card">
                  <button
                    type="button"
                    className="cascade-item"
                    onClick={() =>
                      void copyTextWithBadge(
                        'wikilink',
                        `[[${activeNote.title.trim() || 'Sem título'}]]`,
                        'Vínculo interno [[…]] copiado',
                      )
                    }
                  >
                    {copiedId === 'wikilink' ? <CheckIcon size={14} /> : <LinkIcon size={14} />}
                    <span>
                      Copiar vínculo interno [[{activeNote.title.trim() || 'Sem título'}]]
                    </span>
                  </button>
                </div>
              )}

              {isLocked ? (
                <div className="page-settings-locked-msg">
                  <LockIcon size={16} />
                  <span>
                    Página protegida. Desbloqueie antes de copiar ou exportar o conteúdo.
                  </span>
                </div>
              ) : (
                <>
                  <div className="page-settings-card">
                    <div className="cascade-section-label">Copiar conteúdo</div>
                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() =>
                        void copyTextWithBadge(
                          'md',
                          getNoteShareMarkdown(activeNote),
                          'Markdown copiado para compartilhar',
                        )
                      }
                    >
                      {copiedId === 'md' ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                      <span>Copiar como Markdown</span>
                    </button>

                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() =>
                        void copyTextWithBadge(
                          'plain',
                          getNoteSharePlainText(activeNote),
                          'Texto limpo copiado para compartilhar',
                        )
                      }
                    >
                      {copiedId === 'plain' ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
                      <span>Copiar texto limpo (sem formatação)</span>
                    </button>

                    {canUseNativeShare() && (
                      <button
                        type="button"
                        className="cascade-item"
                        onClick={() => {
                          void shareNoteViaSystem(activeNote).then((status) => {
                            if (status === 'shared') {
                              onNotify('Página compartilhada');
                            } else if (status === 'unsupported') {
                              void copyTextWithBadge(
                                'plain',
                                getNoteSharePlainText(activeNote),
                                'Conteúdo copiado para compartilhar',
                              );
                            }
                          });
                        }}
                      >
                        <ShareIcon size={14} />
                        <span>Compartilhar pelo sistema…</span>
                      </button>
                    )}
                  </div>

                  <div className="page-settings-card">
                    <div className="cascade-section-label">Exportar para compartilhar</div>
                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() => {
                        exportNoteAsShareableHtml(
                          activeNote,
                          globalTheme,
                          globalSurface,
                          globalSheet,
                          globalPageWidth,
                          globalIconAccent,
                          globalCustomAccent,
                        );
                        onNotify('Página web (.html) exportada');
                      }}
                    >
                      <ShareIcon size={14} />
                      <span>Página web compartilhável (.html)</span>
                    </button>

                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() => onExportMarkdown(activeNote)}
                    >
                      <DownloadIcon size={14} />
                      <span>Arquivo Markdown (.md)</span>
                    </button>

                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() => {
                        onClose();
                        onPrintNote(activeNote.id);
                      }}
                    >
                      <PdfIcon size={14} />
                      <span>Imprimir / Salvar como PDF</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        <div className="page-settings-foot">
          <span>
            Editada {formatRelativeTime(activeNote.updatedAt)} · Criada em{' '}
            {new Date(activeNote.createdAt).toLocaleDateString('pt-BR')}
          </span>
          {!readOnly && !isLocked && (
            <button
              type="button"
              className="page-settings-inline-link"
              onClick={() => {
                onClose();
                onDuplicateNote(activeNote.id);
              }}
            >
              Duplicar página
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
