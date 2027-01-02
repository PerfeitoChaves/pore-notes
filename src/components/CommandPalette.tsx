import {
  addDays as calAddDays,
  expandRepeat,
  formatLongDate as calFormatLongDate,
  parseCalendarData,
  todayIso as calTodayIso,
} from '../lib/calendar';
import { withMirror } from '../lib/calendarMirror';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  SHEET_STYLE_OPTIONS,
  SURFACE_THEME_OPTIONS,
} from '../data/appearanceCatalog';
import {
  FONT_OPTIONS,
  HIGHLIGHT_COLORS,
  TEXT_COLORS,
  UNDERLINE_STYLES,
} from '../data/mediaCatalog';
import { NOTE_TEMPLATES, type NoteTemplate } from '../data/noteTemplates';
import { SAMPLE_NOTEBOOKS, type SampleNotebook } from '../data/sampleNotebooks';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  PAGE_TYPE_LIST,
  getNotePageType,
  getNoteSearchableText,
} from '../lib/pageTypes';
import { isAndroidAppRuntime } from '../lib/desktopSync';
import { parsePromptHeader } from '../lib/markdown';
import { getSearchSnippet, matchesSearch } from '../lib/search';
import { getFolderPath } from '../lib/storage';
import { getBookSummaryFromNote } from '../lib/bookLibrary';
import { listReadingNow } from '../lib/bookLinks';
import { lockCofre, useCofre } from '../lib/cofre';
import type {
  EditorFont,
  LibraryScreen,
  Note,
  PageType,
  SheetStyle,
  SurfaceTone,
  UserPrefs,
  ViewMode,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import type { InlineFormatAction, InsertBlockAction } from './FormatToolbar';
import { BookCover } from './BookCover';
import { NoteIcon } from './NoteIcon';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  AudioIcon,
  BookOpenIcon,
  CalendarGridIcon,
  CalendarIcon,
  CanvasBoardIcon,
  CodeIcon,
  CloudIcon,
  CopyIcon,
  CreditCardIcon,
  DatabaseIcon,
  DownloadIcon,
  DumbbellIcon,
  EventsIcon,
  MailIcon,
  FileDocIcon,
  FilePlusIcon,
  FlashcardsIcon,
  FocusIcon,
  FolderIcon,
  FolderPlusIcon,
  GifIcon,
  HashFeedIcon,
  HistoryIcon,
  ImageIcon,
  KanbanIcon,
  LayersIcon,
  LinkIcon,
  ListChecksIcon,
  ListTreeIcon,
  LockIcon,
  MonitorIcon,
  MoonIcon,
  PdfIcon,
  PinIcon,
  PlusIcon,
  PromptIcon,
  QuadrantIcon,
  RedoIcon,
  ReplaceAllIcon,
  SafeIcon,
  SearchIcon,
  SettingsIcon,
  SheetIcon,
  SidebarIcon,
  SmartphoneIcon,
  SmileIcon,
  SparklesIcon,
  SpellCheckIcon,
  StickyNoteIcon,
  SunIcon,
  TableIcon,
  TodayIcon,
  TrashIcon,
  TypeIcon,
  UndoIcon,
  UnlockIcon,
  UploadIcon,
  VideoIcon,
  ZapIcon,
} from './Icons';
import { canReadGoogle } from '../lib/googleService';

interface CommandPaletteProps {
  open: boolean;
  notes: Note[];
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  activeNote: Note | null;
  activeFolder?: WorkspaceFolder | null;
  unlockedIds: Set<string>;
  isActiveProtected: boolean;
  isActiveLocked: boolean;
  isActiveArchived: boolean;
  prefs: UserPrefs;
  focusMode: boolean;
  onClose: () => void;
  onSelectNote: (id: string) => void;
  onSelectFolder: (id: string) => void;
  onCreateFolderPrompt: () => void;
  onCreateCategoryPrompt: () => void;
  onCreateNote: () => void;
  onCreatePageOfType: (type: PageType) => void;
  onCreateSubpage: () => void;
  onToggleSidebar: () => void;
  onToggleFocus: () => void;
  onToggleTheme: () => void;
  onChangeViewMode: (mode: ViewMode) => void;
  onChangeFont: (font: EditorFont) => void;
  onStepFontSize: (delta: number) => void;
  onInsertBlock: (action: InsertBlockAction) => void;
  onOpenPinModal: (mode: 'set' | 'change' | 'remove') => void;
  onLockNote: () => void;
  onLockAll: () => void;
  onTogglePin: (id: string) => void;
  onArchiveNote: (id: string) => void;
  onUnarchiveNote: (id: string) => void;
  onDuplicateNote: (id: string) => void;
  onExportNote: () => void;
  onPrintNote: () => void;
  onImportNote: () => void;
  onDeleteNote: (id: string) => void;
  onOpenMyDay: () => void;
  onOpenFinances?: () => void;
  onOpenEvents?: () => void;
  /** Opens the full Books, Gallery, Files or Cofre screen. */
  onOpenLibrary?: (screen: LibraryScreen) => void;
  onOpenStudyDeck?: () => void;
  onToggleStudyRecall?: () => void;
  onOpenStudyPdfPicker?: () => void;
  /** Opens a calendar page focused on one of its items. */
  onOpenCalendarItem?: (noteId: string, itemId: string, date: string) => void;
  onCreateFromTemplate?: (template: NoteTemplate) => void;
  /** Adds a ready-made study notebook (folder, categories and pages). */
  onCreateSampleNotebook?: (notebook: SampleNotebook) => void;
  onOpenFind?: () => void;
  onToggleOutline?: () => void;
  onOpenHistory?: () => void;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenWorkspaceSearch?: () => void;
  onOpenReviewer?: () => void;
  onOpenAiStudio?: (tab?: 'chat' | 'actions' | 'flashcards') => void;
  onOpenAiSettings?: () => void;
  onOpenDesktopSync?: () => void;
  /** The notes are already on someone's Google Drive. */
  signedIn?: boolean;
  onExportBackup: () => void;
  onImportBackup: () => void;
  onImportProject?: () => void;
  onExportProject?: (folderId: string) => void;
  trashedCount?: number;
  onEmptyTrash?: () => void;
  onToggleLockOnHide?: () => void;
  onToggleTypingAnimation?: () => void;
  onToggleKeySound?: () => void;
  onOpenPageSettings?: () => void;
  onOpenAppSettings?: () => void;
  onOpenGraph?: () => void;
  onOpenSideBySide?: (noteId: string) => void;
  onChangeSurfaceTone?: (tone: SurfaceTone) => void;
  onChangeActiveSheet?: (sheet: SheetStyle) => void;
  onFormatInline?: (action: InlineFormatAction) => void;
  readOnly?: boolean;
  pwaCanInstall: boolean;
  onInstallPwa: () => void;
}

interface PaletteEntry {
  id: string;
  section: 'Ações' | 'Templates' | 'Pastas' | 'Inserir' | 'Tipografia' | 'Eventos' | 'Notas';
  label: string;
  snippet?: { before: string; match: string; after: string } | null;
  shortcut?: string;
  keywords: string;
  customIcon?: string;
  bookCover?: { src: string; title: string };
  icon:
    | 'plus'
    | 'folderPlus'
    | 'categoryPlus'
    | 'folder'
    | 'safe'
    | 'subpage'
    | 'sidebar'
    | 'focus'
    | 'theme'
    | 'pin'
    | 'copy'
    | 'download'
    | 'upload'
    | 'archive'
    | 'unarchive'
    | 'trash'
    | 'table'
    | 'code'
    | 'postit'
    | 'prompt'
    | 'callout'
    | 'lock'
    | 'unlock'
    | 'emoji'
    | 'animated'
    | 'gif'
    | 'image'
    | 'audio'
    | 'video'
    | 'link'
    | 'pdf'
    | 'docx'
    | 'excel'
    | 'md'
    | 'font'
    | 'note'
    | 'database'
    | 'flashcards'
    | 'agenda'
    | 'kanban'
    | 'matrix'
    | 'checklist'
    | 'routine'
    | 'calendar'
    | 'finances'
    | 'events'
    | 'mail'
    | 'library'
    | 'book'
    | 'stream'
    | 'canvas'
    | 'myday'
    | 'smartphone'
    | 'history'
    | 'outline'
    | 'search'
    | 'settings'
    | 'monitor'
    | 'cloud'
    | 'zap'
    | 'undo'
    | 'redo'
    | 'replace'
    | 'spellcheck'
    | 'sparkle';
  run: () => void;
}

export function CommandPalette({
  open,
  notes,
  folders,
  categories,
  activeNote,
  activeFolder = null,
  unlockedIds,
  isActiveProtected,
  isActiveLocked,
  isActiveArchived,
  prefs,
  focusMode,
  onClose,
  onSelectNote,
  onSelectFolder,
  onCreateFolderPrompt,
  onCreateCategoryPrompt,
  onCreateNote,
  onCreatePageOfType,
  onCreateSubpage,
  onToggleSidebar,
  onToggleFocus,
  onToggleTheme,
  onChangeViewMode,
  onChangeFont,
  onStepFontSize,
  onInsertBlock,
  onOpenPinModal,
  onLockNote,
  onLockAll,
  onTogglePin,
  onArchiveNote,
  onUnarchiveNote,
  onDuplicateNote,
  onExportNote,
  onPrintNote,
  onImportNote,
  onDeleteNote,
  onOpenMyDay,
  onOpenFinances,
  onOpenEvents,
  onOpenLibrary,
  onOpenStudyDeck,
  onToggleStudyRecall,
  onOpenStudyPdfPicker,
  onOpenCalendarItem,
  onCreateFromTemplate,
  onCreateSampleNotebook,
  onOpenFind,
  onToggleOutline,
  onOpenHistory,
  onUndo,
  onRedo,
  onOpenWorkspaceSearch,
  onOpenReviewer,
  onOpenAiStudio,
  onOpenAiSettings,
  onOpenDesktopSync,
  signedIn = false,
  onExportBackup,
  onImportBackup,
  onImportProject,
  onExportProject,
  trashedCount = 0,
  onEmptyTrash,
  onToggleLockOnHide,
  onToggleTypingAnimation,
  onToggleKeySound,
  onOpenPageSettings,
  onOpenAppSettings,
  onOpenGraph,
  onOpenSideBySide,
  onChangeSurfaceTone,
  onChangeActiveSheet,
  onFormatInline,
  readOnly = false,
  pwaCanInstall,
  onInstallPwa,
}: CommandPaletteProps) {
  const { mounted, stage } = usePresence(open, 190);
  const cofre = useCofre((c) => c.phase);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  useFocusTrap(dialogRef, open);

  // Cleared before it is drawn, not after: what is typed as it opens would go too.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setQuery('');
      setSelectedIndex(0);
    }
  }

  // Focus once the dialog is actually in the DOM: on a reopen, `usePresence` mounts it one
  // render after `open` flips, so focusing right away would find no input.
  useEffect(() => {
    if (open && mounted) window.requestAnimationFrame(() => inputRef.current?.focus());
  }, [open, mounted]);

  // While open, the palette is modal: if the page behind grabs focus (a note title focusing
  // itself after loading, a sidebar item restoring focus), bring it back to the search box.
  useEffect(() => {
    if (!open) return;
    const onFocusIn = (e: FocusEvent) => {
      const dialog = dialogRef.current;
      if (dialog && e.target instanceof Node && !dialog.contains(e.target)) {
        inputRef.current?.focus();
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, [open]);

  const entries = useMemo<PaletteEntry[]>(() => {
    const isStandardNote = !activeNote || getNotePageType(activeNote) === 'note';

    const pageTypeActions: PaletteEntry[] = PAGE_TYPE_LIST.filter(
      (meta) => meta.type !== 'note',
    ).map((meta) => ({
      id: `action-new-${meta.type}`,
      section: 'Ações',
      label: `Nova página: ${meta.label}`,
      keywords: `criar nova pagina ${meta.label} ${meta.description}`,
      icon: meta.type,
      run: () => onCreatePageOfType(meta.type),
    }));

    const modeEntries: PaletteEntry[] = isStandardNote
      ? [
          {
            id: 'action-mode-blocks',
            section: 'Ações',
            label: 'Modo Escrever (formatação aplicada)',
            shortcut: prefs.viewMode === 'markdown' ? 'Ctrl+E' : undefined,
            keywords: 'modo escrever editar blocos arrastar',
            icon: 'note',
            run: () => onChangeViewMode('blocks'),
          },
          {
            id: 'action-mode-markdown',
            section: 'Ações',
            label: 'Modo Markdown (ver códigos de formatação)',
            shortcut: prefs.viewMode !== 'markdown' ? 'Ctrl+E' : undefined,
            keywords: 'modo markdown texto puro codigo fonte',
            icon: 'note',
            run: () => onChangeViewMode('markdown'),
          },
        ]
      : [];

    const actions: PaletteEntry[] = [
      {
        id: 'action-myday',
        section: 'Ações',
        label: 'Abrir Meu Dia (visão global de hoje)',
        shortcut: 'Alt+H',
        keywords: 'meu dia hoje agenda treinos prioridades resumo',
        icon: 'myday',
        run: onOpenMyDay,
      },
      ...(onOpenFinances
        ? [
            {
              id: 'action-finances',
              section: 'Ações' as const,
              label: 'Abrir Finanças (assinaturas, contas e metas)',
              shortcut: 'Alt+F',
              keywords: 'financas dinheiro gastos assinaturas receitas contas cartoes metas orcamento',
              icon: 'finances' as const,
              run: onOpenFinances,
            },
          ]
        : []),
      ...(onOpenEvents
        ? [
            {
              id: 'action-events',
              section: 'Ações' as const,
              label: 'Abrir Eventos (casamento, datas, fornecedores e orçamento)',
              shortcut: 'Alt+E',
              keywords: 'eventos casamento festa cronograma fornecedores convidados rsvp datas orcamento',
              icon: 'events' as const,
              run: onOpenEvents,
            },
          ]
        : []),
      ...(onOpenLibrary && canReadGoogle()
        ? [
            {
              id: 'action-mail',
              section: 'Ações' as const,
              label: 'Abrir E-mails (o seu Gmail)',
              keywords: 'abrir emails e-mail gmail correio mensagens caixa de entrada tags',
              icon: 'mail' as const,
              run: () => onOpenLibrary('mail'),
            },
          ]
        : []),
      ...(onOpenLibrary
        ? [
            {
              id: 'action-books',
              section: 'Ações' as const,
              label: 'Abrir Livros (estante com capas)',
              keywords: 'livros estante epub biblioteca capas leitura',
              icon: 'book' as const,
              run: () => onOpenLibrary('books'),
            },
            {
              id: 'action-gallery',
              section: 'Ações' as const,
              label: 'Abrir Galeria (todas as imagens)',
              keywords: 'galeria imagens fotos figuras biblioteca',
              icon: 'image' as const,
              run: () => onOpenLibrary('gallery'),
            },
            {
              id: 'action-files',
              section: 'Ações' as const,
              label: 'Abrir Arquivos (livros, PDFs, áudios)',
              keywords: 'arquivos anexos pdf epub livros audio video biblioteca',
              icon: 'folder' as const,
              run: () => onOpenLibrary('files'),
            },
          ]
        : []),
      ...(onOpenLibrary && cofre !== 'absent'
        ? [
            {
              id: 'action-cofre',
              section: 'Ações' as const,
              label: 'Abrir o Cofre',
              keywords: 'cofre senha arquivos secretos privados íntimos escondidos trancados pasta segura',
              icon: 'safe' as const,
              run: () => onOpenLibrary('cofre'),
            },
          ]
        : []),
      ...(cofre === 'open'
        ? [
            {
              id: 'action-cofre-lock',
              section: 'Ações' as const,
              label: 'Trancar o Cofre',
              keywords: 'cofre fechar trancar bloquear privacidade',
              icon: 'lock' as const,
              run: lockCofre,
            },
          ]
        : []),
      ...(!readOnly
        ? [
            {
              id: 'action-new',
              section: 'Ações' as const,
              label: 'Nova nota',
              shortcut: 'Ctrl+T',
              keywords: 'criar nova nota adicionar',
              icon: 'plus' as const,
              run: onCreateNote,
            },
            {
              id: 'action-new-folder',
              section: 'Ações' as const,
              label: 'Nova pasta / projeto',
              keywords: 'criar pasta projeto organizacao agrupar',
              icon: 'folderPlus' as const,
              run: onCreateFolderPrompt,
            },
            {
              id: 'action-new-category',
              section: 'Ações' as const,
              label: 'Nova categoria',
              keywords: 'criar categoria secao grupo barra lateral',
              icon: 'categoryPlus' as const,
              run: onCreateCategoryPrompt,
            },
            ...pageTypeActions,
            ...(activeNote
              ? [
                  {
                    id: 'action-subpage',
                    section: 'Ações' as const,
                    label: 'Criar subpágina nesta nota',
                    keywords: 'subpagina pagina filha aninhada hierarquia',
                    icon: 'subpage' as const,
                    run: onCreateSubpage,
                  },
                ]
              : []),
          ]
        : []),
      {
        id: 'action-theme',
        section: 'Ações',
        label: prefs.theme === 'light' ? 'Ativar modo escuro' : 'Ativar modo claro',
        shortcut: 'Ctrl+Shift+D',
        keywords: 'tema escuro claro dark light monocromatico',
        icon: 'theme',
        run: onToggleTheme,
      },
      {
        id: 'action-focus',
        section: 'Ações',
        label: focusMode ? 'Sair do modo foco' : 'Entrar no modo foco (zen)',
        shortcut: 'Ctrl+Shift+F',
        keywords: 'foco zen tela cheia concentracao',
        icon: 'focus',
        run: onToggleFocus,
      },
      ...(onToggleTypingAnimation
        ? [
            {
              id: 'action-toggle-typing-motion',
              section: 'Ações' as const,
              label: prefs.typingAnimation
                ? 'Desativar animação de digitação'
                : 'Ativar animação de digitação',
              keywords: 'animacao digitacao cursor fluido rapido hyperos movimento escrita',
              icon: 'zap' as const,
              run: onToggleTypingAnimation,
            },
          ]
        : []),
      ...(onToggleKeySound
        ? [
            {
              id: 'action-toggle-key-sound',
              section: 'Ações' as const,
              label: prefs.keySound ? 'Desligar som das teclas' : 'Ligar som das teclas',
              keywords: 'som teclado tecla barulho audio digitar mecanico maquina escrever gx',
              icon: 'zap' as const,
              run: onToggleKeySound,
            },
          ]
        : []),
      ...(onOpenStudyDeck
        ? [
            {
              id: 'action-study-deck',
              section: 'Ações' as const,
              label: 'Estudar Flashcards (Repetição Espaçada SRS)',
              keywords: 'estudar flashcards anki revisao espacada srs memoria cartoes',
              icon: 'flashcards' as const,
              run: onOpenStudyDeck,
            },
          ]
        : []),
      ...(onToggleStudyRecall
        ? [
            {
              id: 'action-study-recall',
              section: 'Ações' as const,
              label: 'Modo Revisão Ativa / Teste Cego nesta nota',
              shortcut: 'Ctrl+Shift+R',
              keywords: 'revisao ativa teste cego estudo ocultar respostas lacunas cornell feynman',
              icon: 'flashcards' as const,
              run: onToggleStudyRecall,
            },
          ]
        : []),
      ...(onOpenStudyPdfPicker
        ? [
            {
              id: 'action-study-pdf',
              section: 'Ações' as const,
              label: 'Estudar PDF lado a lado com fichamento…',
              keywords: 'estudar pdf lado a lado livro artigo fichamento citacao',
              icon: 'pdf' as const,
              run: onOpenStudyPdfPicker,
            },
          ]
        : []),
      {
        id: 'action-sidebar',
        section: 'Ações',
        label: prefs.sidebarOpen ? 'Recolher barra lateral' : 'Abrir barra lateral',
        shortcut: 'Ctrl+\\',
        keywords: 'barra lateral sidebar menu lista',
        icon: 'sidebar',
        run: onToggleSidebar,
      },
      ...(onOpenAppSettings
        ? [
            {
              id: 'action-app-settings',
              section: 'Ações' as const,
              label: 'Configurações globais do pore. (personalizar app)',
              shortcut: 'Ctrl+,',
              keywords:
                'configuracoes preferencias app tema superficie densidade fonte editor sidebar privacidade atalhos',
              icon: 'settings' as const,
              run: onOpenAppSettings,
            },
          ]
        : []),
      ...(onOpenGraph
        ? [
            {
              id: 'action-knowledge-graph',
              section: 'Ações' as const,
              label: 'Galáxia de notas (grafo de conexões)',
              shortcut: 'Ctrl+Shift+G',
              keywords: 'galaxia estrelas constelacao grafo conexoes wikilinks mapa conhecimento rede',
              icon: 'search' as const,
              run: onOpenGraph,
            },
          ]
        : []),
      ...(onOpenSideBySide && activeNote
        ? [
            {
              id: 'action-side-by-side',
              section: 'Ações' as const,
              label: 'Abrir esta página no painel lado a lado',
              keywords: 'dividir lado a lado segunda janela split comparacao',
              icon: 'note' as const,
              run: () => onOpenSideBySide(activeNote.id),
            },
          ]
        : []),
      ...(!readOnly ? modeEntries : []),
      ...(!readOnly && onImportProject
        ? [
            {
              id: 'action-project-import',
              section: 'Ações' as const,
              label: 'Importar projeto (.json / .zip / .poreproject)',
              keywords: 'importar projeto pasta caderno plano estudos json zip poreproject',
              icon: 'upload' as const,
              run: onImportProject,
            },
          ]
        : []),
      ...(() => {
        if (!onExportProject) return [];
        const exportFolder =
          activeFolder ??
          (activeNote?.folderId
            ? folders.find((f) => f.id === activeNote.folderId && !f.archived) ?? null
            : null);
        if (!exportFolder) return [];
        return [
          {
            id: 'action-project-export',
            section: 'Ações' as const,
            label: `Exportar projeto: ${exportFolder.name}`,
            keywords: `exportar projeto pasta caderno compartilhar json zip poreproject ${exportFolder.name}`,
            icon: 'download' as const,
            run: () => onExportProject(exportFolder.id),
          },
        ];
      })(),
      ...(!readOnly
        ? [
            {
              id: 'action-import',
              section: 'Ações' as const,
              label: 'Importar notas ou cofre Obsidian / Notion (.zip, .md, .csv)',
              keywords: 'importar abrir markdown arquivo txt zip cofre obsidian notion csv',
              icon: 'upload' as const,
              run: onImportNote,
            },
          ]
        : []),
      {
        id: 'action-backup-export',
        section: 'Ações',
        label: 'Exportar backup completo (.zip / .pore)',
        keywords: 'backup exportar json zip pore criptografado restaurar salvar espaço completo',
        icon: 'download',
        run: onExportBackup,
      },
      ...(onOpenDesktopSync
        ? [
            {
              id: 'action-google-drive',
              section: 'Ações' as const,
              label: signedIn ? 'Sua conta' : 'Entrar com o Google',
              shortcut: 'Ctrl+Shift+S',
              keywords: 'entrar conta login google drive sincronização sincronizar nuvem cloud backup celular pc',
              icon: 'cloud' as const,
              run: onOpenDesktopSync,
            },
          ]
        : []),
      // The phone's WebView has no folder to mirror to.
      ...(onOpenDesktopSync && !isAndroidAppRuntime()
        ? [
            {
              id: 'action-desktop-sync',
              section: 'Ações' as const,
              label: 'Espelhar numa pasta do computador',
              keywords: 'sincronização sincronizar backup desktop pc pasta local markdown',
              icon: 'monitor' as const,
              run: onOpenDesktopSync,
            },
          ]
        : []),
      ...(!readOnly
        ? [
            {
              id: 'action-backup-import',
              section: 'Ações' as const,
              label: 'Importar backup (.json / .zip / .pore)',
              keywords: 'backup importar restaurar json zip pore espaço completo',
              icon: 'upload' as const,
              run: onImportBackup,
            },
          ]
        : []),
      ...(onToggleLockOnHide
        ? [
            {
              id: 'action-lock-on-hide',
              section: 'Ações' as const,
              label: prefs.lockOnHide
                ? 'Desativar trava ao sair da aba'
                : 'Ativar trava ao sair da aba',
              keywords: 'trancar ocultar aba privacidade pin senha automatico',
              icon: 'lock' as const,
              run: onToggleLockOnHide,
            },
          ]
        : []),
      ...(!readOnly && trashedCount > 0 && onEmptyTrash
        ? [
            {
              id: 'action-empty-trash',
              section: 'Ações' as const,
              label: `Esvaziar lixeira (${trashedCount})`,
              keywords: 'lixeira esvaziar excluir permanente limpar',
              icon: 'trash' as const,
              run: onEmptyTrash,
            },
          ]
        : []),
      ...(pwaCanInstall
        ? [
            {
              id: 'action-pwa-install',
              section: 'Ações' as const,
              label: 'Instalar pore. como aplicativo (PWA)',
              keywords: 'instalar app pwa offline desktop celular',
              icon: 'smartphone' as const,
              run: onInstallPwa,
            },
          ]
        : []),
    ];

    if (onOpenWorkspaceSearch) {
      actions.push({
        id: 'action-workspace-search',
        section: 'Ações',
        label: 'Buscar e substituir em todo o espaço',
        shortcut: 'Ctrl+Alt+F',
        keywords: 'buscar procurar substituir massa espaco global grep',
        icon: 'replace',
        run: onOpenWorkspaceSearch,
      });
    }

    if (onOpenReviewer && activeNote && !isActiveLocked && getNotePageType(activeNote) === 'note') {
      actions.push({
        id: 'action-writing-reviewer',
        section: 'Ações',
        label: 'Revisar ortografia e gramática da nota',
        shortcut: 'Ctrl+Shift+L',
        keywords: 'ortografia gramatica corretor revisor quillbot texto acentos crase',
        icon: 'spellcheck',
        run: onOpenReviewer,
      });
    }

    if (onOpenAiStudio) {
      actions.push({
        id: 'action-ai-studio',
        section: 'Ações',
        label: 'Abrir Estúdio de IA (chat com notas, ações rápidas, flashcards)',
        shortcut: 'Ctrl+Shift+A',
        keywords: 'ia ai assistente chat gemini openai ollama lm studio webgpu offline resumo',
        icon: 'sparkle',
        run: () => onOpenAiStudio('chat'),
      });
      if (activeNote && !isActiveLocked) {
        actions.push({
          id: 'action-ai-flashcards',
          section: 'Ações',
          label: 'Gerar flashcards desta página com IA',
          keywords: 'ia ai gerar flashcards baralho fsrs estudo resumo',
          icon: 'sparkle',
          run: () => onOpenAiStudio('flashcards'),
        });
      }
    }

    if (onOpenAiSettings) {
      actions.push({
        id: 'action-ai-settings',
        section: 'Ações',
        label: 'Configurar IA (Gemini, OpenAI, Ollama, WebGPU offline)',
        keywords: 'ia ai configurar chave api gemini openai ollama lm studio webgpu modelo',
        icon: 'settings',
        run: onOpenAiSettings,
      });
    }

    if (activeNote) {
      if (onOpenPageSettings) {
        actions.push({
          id: 'action-page-settings',
          section: 'Ações',
          label: 'Configurações da página (largura, tema, senha, vínculos, compartilhar)',
          shortcut: 'Ctrl+Shift+P',
          keywords: 'configuracoes pagina largura tema senha pin compartilhar vinculos backlinks travar',
          icon: 'settings',
          run: onOpenPageSettings,
        });
      }
      if (!readOnly && !isActiveLocked) {
        if (!isActiveProtected) {
          actions.push({
            id: 'action-pin-set',
            section: 'Ações',
            label: 'Proteger página com PIN ou senha',
            keywords: 'pin senha cadeado proteger bloquear privacidade',
            icon: 'lock',
            run: () => onOpenPinModal('set'),
          });
        } else {
          actions.push(
            {
              id: 'action-lock-now',
              section: 'Ações',
              label: 'Bloquear página agora',
              keywords: 'bloquear trancar cadeado pin sair',
              icon: 'lock',
              run: onLockNote,
            },
            {
              id: 'action-pin-change',
              section: 'Ações',
              label: 'Alterar PIN ou senha da página',
              keywords: 'alterar trocar mudar pin senha',
              icon: 'unlock',
              run: () => onOpenPinModal('change'),
            },
            {
              id: 'action-pin-remove',
              section: 'Ações',
              label: 'Remover proteção da página',
              keywords: 'remover tirar desativar pin senha',
              icon: 'unlock',
              run: () => onOpenPinModal('remove'),
            },
          );
        }
      }

      if (notes.some((n) => n.lock && unlockedIds.has(n.id))) {
        actions.push({
          id: 'action-lock-all',
          section: 'Ações',
          label: 'Bloquear todas as páginas protegidas',
          keywords: 'bloquear todas trancar pin',
          icon: 'lock',
          run: onLockAll,
        });
      }

      if (!readOnly) {
        actions.push({
          id: 'action-pin',
          section: 'Ações',
          label: activeNote.pinned ? 'Desafixar nota atual' : 'Fixar nota atual',
          keywords: 'fixar desafixar pin topo',
          icon: 'pin',
          run: () => onTogglePin(activeNote.id),
        });
      }

      if (!isActiveLocked) {
        if (isStandardNote && onOpenFind) {
          actions.push({
            id: 'action-find-in-note',
            section: 'Ações',
            label: 'Localizar e substituir na nota atual',
            shortcut: 'Ctrl+F',
            keywords: 'localizar buscar substituir encontrar texto nota',
            icon: 'search',
            run: onOpenFind,
          });
        }
        if (isStandardNote && onToggleOutline) {
          actions.push({
            id: 'action-outline',
            section: 'Ações',
            label: 'Abrir / fechar sumário da nota (Outline)',
            shortcut: 'Ctrl+Shift+O',
            keywords: 'sumario indice outline topicos titulos navegar',
            icon: 'outline',
            run: onToggleOutline,
          });
        }
        if (onUndo && !readOnly) {
          actions.push({
            id: 'action-undo',
            section: 'Ações',
            label: 'Desfazer última alteração',
            shortcut: 'Ctrl+Z',
            keywords: 'desfazer undo voltar editar anterior',
            icon: 'undo',
            run: onUndo,
          });
        }
        if (onRedo && !readOnly) {
          actions.push({
            id: 'action-redo',
            section: 'Ações',
            label: 'Refazer alteração desfeita (voltar)',
            shortcut: 'Ctrl+Shift+C',
            keywords: 'refazer redo avancar restaurar desfeito',
            icon: 'redo',
            run: onRedo,
          });
        }
        if (onOpenHistory) {
          actions.push({
            id: 'action-version-history',
            section: 'Ações',
            label: 'Abrir Log e História',
            shortcut: 'Ctrl+Shift+H',
            keywords: 'log historia versoes auditoria snapshot restaurar diff',
            icon: 'history',
            run: onOpenHistory,
          });
        }
        if (!readOnly) {
          actions.push({
            id: 'action-duplicate',
            section: 'Ações',
            label: 'Duplicar nota atual',
            keywords: 'duplicar copiar nota',
            icon: 'copy',
            run: () => onDuplicateNote(activeNote.id),
          });
        }
        actions.push(
          {
            id: 'action-export',
            section: 'Ações',
            label: 'Exportar nota atual (.md)',
            keywords: 'exportar baixar salvar markdown arquivo',
            icon: 'download',
            run: onExportNote,
          },
          {
            id: 'action-print-pdf',
            section: 'Ações',
            label: 'Exportar nota como PDF (Imprimir)',
            keywords: 'exportar imprimir salvar pdf',
            icon: 'pdf',
            run: onPrintNote,
          },
        );
      }

      if (!readOnly) {
        actions.push(
          isActiveArchived
            ? {
                id: 'action-unarchive',
                section: 'Ações',
                label: 'Restaurar página arquivada',
                keywords: 'desarquivar restaurar arquivo recuperar',
                icon: 'unarchive',
                run: () => onUnarchiveNote(activeNote.id),
              }
            : {
                id: 'action-archive',
                section: 'Ações',
                label: 'Arquivar página atual',
                keywords: 'arquivar ocultar guardar',
                icon: 'archive',
                run: () => onArchiveNote(activeNote.id),
              },
          {
            id: 'action-delete',
            section: 'Ações',
            label: 'Mover nota atual para lixeira',
            keywords: 'excluir apagar remover lixeira',
            icon: 'trash',
            run: () => onDeleteNote(activeNote.id),
          },
        );
      }
    }

    const insertEntries: PaletteEntry[] =
      !readOnly && activeNote && !isActiveLocked && isStandardNote
        ? [
            {
              id: 'ins-prompt',
              section: 'Inserir',
              label: 'Inserir bloco de prompt',
              keywords: 'inserir prompt ia texto titulo copiar expansivel',
              icon: 'prompt',
              run: () => onInsertBlock('prompt'),
            },
          {
            id: 'ins-table',
            section: 'Inserir',
            label: 'Inserir tabela',
            keywords: 'inserir tabela linhas colunas grade',
            icon: 'table',
            run: () => onInsertBlock('table'),
          },
          {
            id: 'ins-code',
            section: 'Inserir',
            label: 'Inserir bloco de código',
            keywords: 'inserir bloco codigo snippet typescript python',
            icon: 'code',
            run: () => onInsertBlock('code'),
          },
          {
            id: 'ins-postit',
            section: 'Inserir',
            label: 'Inserir post-it',
            keywords: 'inserir postit post-it lembrete adesivo',
            icon: 'postit',
            run: () => onInsertBlock('postit'),
          },
          {
            id: 'ins-callout',
            section: 'Inserir',
            label: 'Inserir bloco de destaque',
            keywords: 'inserir caixa destaque callout aviso',
            icon: 'callout',
            run: () => onInsertBlock('callout'),
          },
          {
            id: 'ins-emoji',
            section: 'Inserir',
            label: 'Inserir emoji',
            keywords: 'inserir emoji icone',
            icon: 'emoji',
            run: () => onInsertBlock('emoji'),
          },
          {
            id: 'ins-animated',
            section: 'Inserir',
            label: 'Inserir emoji animado',
            keywords: 'inserir emoji animado movimento',
            icon: 'animated',
            run: () => onInsertBlock('animatedEmoji'),
          },
          {
            id: 'ins-gif',
            section: 'Inserir',
            label: 'Inserir GIF animado',
            keywords: 'inserir gif animacao',
            icon: 'gif',
            run: () => onInsertBlock('gif'),
          },
          {
            id: 'ins-image',
            section: 'Inserir',
            label: 'Inserir imagem (ou arraste para a nota)',
            keywords: 'inserir imagem foto png jpg webp',
            icon: 'image',
            run: () => onInsertBlock('image'),
          },
          {
            id: 'ins-diagram',
            section: 'Inserir',
            label: 'Inserir diagrama / fluxograma (Mermaid)',
            keywords: 'inserir diagrama mermaid fluxograma grafo sequencia',
            icon: 'canvas',
            run: () => onInsertBlock('diagram'),
          },
          {
            id: 'ins-math',
            section: 'Inserir',
            label: 'Inserir fórmula matemática (LaTeX)',
            keywords: 'inserir formula matematica equacao latex',
            icon: 'code',
            run: () => onInsertBlock('math'),
          },
          {
            id: 'ins-voice',
            section: 'Inserir',
            label: 'Gravar nota de voz ao vivo',
            keywords: 'gravar voz microfone nota audio onda',
            icon: 'audio',
            run: () => onInsertBlock('voice'),
          },
          {
            id: 'ins-audio',
            section: 'Inserir',
            label: 'Inserir áudio ou gravar voz',
            keywords: 'inserir audio mp3 wav som gravar microfone',
            icon: 'audio',
            run: () => onInsertBlock('audio'),
          },
          {
            id: 'ins-video',
            section: 'Inserir',
            label: 'Inserir vídeo (arquivo, YouTube, Vimeo)',
            keywords: 'inserir video mp4 youtube vimeo',
            icon: 'video',
            run: () => onInsertBlock('video'),
          },
          {
            id: 'ins-link',
            section: 'Inserir',
            label: 'Inserir link ou cartão de link',
            shortcut: 'Ctrl+Shift+K',
            keywords: 'inserir link url bookmark site',
            icon: 'link',
            run: () => onInsertBlock('link'),
          },
          {
            id: 'ins-pdf',
            section: 'Inserir',
            label: 'Anexar PDF (.pdf)',
            keywords: 'anexar pdf documento visualizar',
            icon: 'pdf',
            run: () => onInsertBlock('pdf'),
          },
          {
            id: 'ins-docx',
            section: 'Inserir',
            label: 'Anexar Word (.docx)',
            keywords: 'anexar docx word documento',
            icon: 'docx',
            run: () => onInsertBlock('docx'),
          },
          {
            id: 'ins-excel',
            section: 'Inserir',
            label: 'Anexar Excel (.xlsx / .csv)',
            keywords: 'anexar excel xlsx csv planilha',
            icon: 'excel',
            run: () => onInsertBlock('excel'),
          },
          {
            id: 'ins-md',
            section: 'Inserir',
            label: 'Anexar Markdown (.md)',
            keywords: 'anexar md markdown arquivo',
            icon: 'md',
            run: () => onInsertBlock('md'),
          },
        ]
      : [];

    const typographyEntries: PaletteEntry[] = isStandardNote
      ? [
          {
            id: 'font-size-up',
            section: 'Tipografia',
            label: 'Aumentar tamanho da fonte',
            keywords: 'tamanho fonte maior zoom aumentar',
            icon: 'font',
            run: () => onStepFontSize(1),
          },
          {
            id: 'font-size-down',
            section: 'Tipografia',
            label: 'Diminuir tamanho da fonte',
            keywords: 'tamanho fonte menor diminuir',
            icon: 'font',
            run: () => onStepFontSize(-1),
          },
          ...FONT_OPTIONS.map((f) => ({
            id: `font-${f.id}`,
            section: 'Tipografia' as const,
            label: `Fonte: ${f.label} (${f.category})`,
            keywords: `fonte tipografia ${f.label} ${f.category} ${f.preview}`,
            icon: 'font' as const,
            run: () => onChangeFont(f.id),
          })),
          ...(onChangeSurfaceTone
            ? SURFACE_THEME_OPTIONS.map((opt) => ({
                id: `theme-palette-${opt.id}`,
                section: 'Ações' as const,
                label: `Paleta de tema: ${opt.label}${prefs.surfaceTone === opt.id ? ' (atual)' : ''}`,
                keywords: `tema paleta cor superficie ${opt.label} ${opt.desc}`,
                icon: 'theme' as const,
                run: () => onChangeSurfaceTone(opt.id),
              }))
            : []),
          ...(onChangeActiveSheet && isStandardNote
            ? SHEET_STYLE_OPTIONS.map((opt) => ({
                id: `sheet-style-${opt.id}`,
                section: 'Ações' as const,
                label: `Estilo de folha: ${opt.label}`,
                keywords: `folha papel pauta estilo ${opt.label} ${opt.desc}`,
                icon: 'note' as const,
                run: () => onChangeActiveSheet(opt.id),
              }))
            : []),
          ...(onFormatInline && activeNote && !isActiveLocked && isStandardNote
            ? [
                ...TEXT_COLORS.map((c) => ({
                  id: `fmt-color-${c.id}`,
                  section: 'Tipografia' as const,
                  label: `Cor do texto: ${c.label}`,
                  keywords: `cor texto colorir tinta ${c.label}`,
                  icon: 'font' as const,
                  run: () => onFormatInline({ kind: 'textColor', color: c.id }),
                })),
                {
                  id: 'fmt-color-clear',
                  section: 'Tipografia' as const,
                  label: 'Cor do texto: padrão (remover)',
                  keywords: 'cor texto remover limpar padrao',
                  icon: 'font' as const,
                  run: () => onFormatInline({ kind: 'textColor', color: null }),
                },
                ...HIGHLIGHT_COLORS.map((h) => ({
                  id: `fmt-hl-${h.id}`,
                  section: 'Tipografia' as const,
                  label: `Grifar texto: ${h.label}`,
                  keywords: `grifar marca-texto destaque cor ${h.label}`,
                  icon: 'font' as const,
                  run: () => onFormatInline({ kind: 'highlight', color: h.id }),
                })),
                ...UNDERLINE_STYLES.map((u) => ({
                  id: `fmt-u-${u.id}`,
                  section: 'Tipografia' as const,
                  label: `Sublinhado: ${u.label}`,
                  keywords: `sublinhar sublinhado linha ${u.label} ${u.desc}`,
                  icon: 'font' as const,
                  run: () => onFormatInline({ kind: 'underline', style: u.id }),
                })),
                {
                  id: 'fmt-spoiler',
                  section: 'Tipografia' as const,
                  label: 'Formatar: Spoiler / Texto oculto (||texto||)',
                  keywords: 'spoiler oculto revelar esconder texto',
                  icon: 'font' as const,
                  run: () => onFormatInline({ kind: 'wrap', prefix: '||' }),
                },
                {
                  id: 'fmt-clear-all',
                  section: 'Tipografia' as const,
                  label: 'Limpar formatação do trecho selecionado',
                  keywords: 'limpar remover formatacao texto puro',
                  icon: 'font' as const,
                  run: () => onFormatInline({ kind: 'clear' }),
                },
              ]
            : []),
        ]
      : [];

    const folderMap = new Map(folders.map((f) => [f.id, f]));
    const catMap = new Map(categories.map((c) => [c.id, c]));

    const folderEntries: PaletteEntry[] = folders.map((folder) => {
      const pathLabel = getFolderPath(folders, folder.id)
        .map((f) => f.name)
        .join(' / ');
      return {
        id: `folder-${folder.id}`,
        section: 'Pastas',
        label: pathLabel || folder.name,
        keywords: `pasta projeto ${pathLabel}`,
        customIcon: folder.icon,
        icon: 'folder',
        run: () => onSelectFolder(folder.id),
      };
    });

    const q = query.trim();
    const noteEntries: PaletteEntry[] = notes.map((note) => {
      const locked = Boolean(note.lock) && !unlockedIds.has(note.id);
      const hideTitle = locked && Boolean(note.lock?.hideTitle);
      const pType = getNotePageType(note);
      const cat = note.categoryId ? catMap.get(note.categoryId) ?? null : null;
      const folderId = cat ? cat.folderId : note.folderId ?? null;
      const folder = folderId ? folderMap.get(folderId) ?? null : null;
      const loc = [folder?.name, cat?.name].filter(Boolean).join(' / ');
      const title = hideTitle ? 'Página privada' : note.title.trim() || 'Sem título';
      let promptExtras = '';
      if (!locked && pType === 'note' && note.content.includes(':::prompt')) {
        const extraParts: string[] = [];
        for (const line of note.content.split('\n')) {
          if (!line.trimStart().startsWith(':::prompt')) continue;
          const ph = parsePromptHeader(line);
          if (!ph) continue;
          if (ph.title) extraParts.push(ph.title);
          if (ph.model) extraParts.push(ph.model);
          if (ph.tags.length > 0) extraParts.push(ph.tags.join(' '));
        }
        promptExtras = extraParts.join(' ');
      }
      const searchable = locked ? '' : getNoteSearchableText(note);
      const snippet = q && !locked ? getSearchSnippet(searchable, q, 40) : null;
      const bookInfo =
        !locked && !note.icon && pType === 'book'
          ? getBookSummaryFromNote(note, unlockedIds)
          : null;
      return {
        id: `note-${note.id}`,
        section: 'Notas',
        label: loc ? `${loc} / ${title}` : title,
        snippet,
        keywords: locked
          ? hideTitle
            ? loc
            : `${note.title} ${loc}`
          : `${note.title} ${loc} ${promptExtras} ${searchable}`,
        customIcon: !hideTitle ? note.icon : undefined,
        bookCover: bookInfo ? { src: bookInfo.coverSrc, title: bookInfo.title } : undefined,
        icon: note.lock ? (locked ? 'lock' : 'unlock') : pType,
        run: () => onSelectNote(note.id),
      };
    });

    const eventEntries: PaletteEntry[] = [];
    if (q.length >= 2 && onOpenCalendarItem) {
      const today = calTodayIso();
      for (const note of notes) {
        if (note.trashedAt || note.archived || (note.lock && !unlockedIds.has(note.id))) continue;
        if (getNotePageType(note) !== 'calendar') continue;
        const data = withMirror(parseCalendarData(note.content));
        const calName = new Map(data.calendars.map((c) => [c.id, c.name]));
        const people = new Map(data.contacts.map((c) => [c.id, c.name]));
        for (const item of data.items) {
          const keywords = [
            item.title,
            item.location,
            item.locationAddress,
            item.notes,
            item.link,
            calName.get(item.calendarId),
            ...(item.people ?? []).map((id) => people.get(id)),
          ]
            .filter(Boolean)
            .join(' ');
          if (!matchesSearch(item.title, q) && !matchesSearch(keywords, q)) continue;
          // Repeating items jump to their next occurrence.
          let date = item.date;
          if (item.repeat) {
            const ahead = expandRepeat(item.date, item.repeat, today, calAddDays(today, 800));
            const ex = new Set(item.exdates ?? []);
            date = ahead.find((d) => !ex.has(d)) ?? item.date;
          }
          const when = `${calFormatLongDate(date)}${item.allDay || !item.start ? '' : ` · ${item.start}`}`;
          eventEntries.push({
            id: `evt-${note.id}-${item.id}`,
            section: 'Eventos',
            label: `${item.title || 'Sem título'} — ${when}`,
            snippet: matchesSearch(item.title, q) ? null : getSearchSnippet(keywords, q, 40),
            keywords,
            icon: 'calendar',
            run: () => onOpenCalendarItem(note.id, item.id, date),
          });
          if (eventEntries.length >= 30) break;
        }
      }
    }

    const templateEntries: PaletteEntry[] =
      !readOnly && onCreateFromTemplate
        ? NOTE_TEMPLATES.map((tpl) => ({
            id: `tpl-${tpl.id}`,
            section: 'Templates',
            label: `Template: ${tpl.label}`,
            keywords: `template modelo ${tpl.label} ${tpl.description}`,
            customIcon: tpl.icon,
            icon: 'animated',
            run: () => onCreateFromTemplate(tpl),
          }))
        : [];
    if (!readOnly && onCreateSampleNotebook) {
      for (const nb of SAMPLE_NOTEBOOKS) {
        templateEntries.unshift({
          id: `sample-${nb.id}`,
          section: 'Templates',
          label: `Caderno de exemplo: ${nb.label}`,
          keywords: `caderno exemplo estudos curso pasta modelo ${nb.label} ${nb.description}`,
          icon: 'folder',
          run: () => onCreateSampleNotebook(nb),
        });
      }
    }

    // Books in progress: pick up where you stopped, from anywhere.
    const readingEntries: PaletteEntry[] = listReadingNow(
      notes.filter(
        (n) =>
          !n.trashedAt &&
          !n.archived &&
          getNotePageType(n) === 'book' &&
          (!n.lock || unlockedIds.has(n.id)),
      ),
      5,
    ).map((book) => ({
      id: `read-${book.noteId}`,
      section: 'Ações',
      label: `Continuar leitura: ${book.title} — ${Math.round(book.progress * 100)}%`,
      keywords: `continuar leitura ler livro epub retomar ${book.author}`,
      bookCover: { src: book.coverSrc, title: book.title },
      icon: 'book',
      run: () => onSelectNote(book.noteId),
    }));

    const combined = [
      ...readingEntries,
      ...actions,
      ...templateEntries,
      ...folderEntries,
      ...insertEntries,
      ...typographyEntries,
      ...eventEntries,
      ...noteEntries,
    ];
    if (!q) return combined;

    const matched = combined.filter(
      (entry) => matchesSearch(entry.label, q) || matchesSearch(entry.keywords, q),
    );
    return matched.sort((a, b) => {
      const aLabel = matchesSearch(a.label, q) ? 0 : 1;
      const bLabel = matchesSearch(b.label, q) ? 0 : 1;
      return aLabel - bLabel;
    });
  }, [
    onOpenFinances,
    onOpenEvents,
    onOpenCalendarItem,
    onCreateSampleNotebook,
    notes,
    folders,
    categories,
    activeNote,
    activeFolder,
    unlockedIds,
    isActiveProtected,
    isActiveLocked,
    isActiveArchived,
    prefs.theme,
    prefs.surfaceTone,
    prefs.sidebarOpen,
    prefs.viewMode,
    prefs.lockOnHide,
    prefs.typingAnimation,
    prefs.keySound,
    onToggleTypingAnimation,
    onToggleKeySound,
    onOpenReviewer,
    onOpenPageSettings,
    focusMode,
    query,
    readOnly,
    trashedCount,
    onEmptyTrash,
    onToggleLockOnHide,
    onOpenAppSettings,
    onOpenAiStudio,
    onOpenAiSettings,
    onOpenGraph,
    onOpenSideBySide,
    onChangeSurfaceTone,
    onChangeActiveSheet,
    onFormatInline,
    onCreateNote,
    onCreateFolderPrompt,
    onCreateCategoryPrompt,
    onCreatePageOfType,
    onCreateSubpage,
    onToggleTheme,
    onToggleFocus,
    onToggleSidebar,
    onChangeViewMode,
    onChangeFont,
    onStepFontSize,
    onInsertBlock,
    onOpenPinModal,
    onLockNote,
    onLockAll,
    onImportNote,
    onTogglePin,
    onArchiveNote,
    onUnarchiveNote,
    onDuplicateNote,
    onExportNote,
    onPrintNote,
    onDeleteNote,
    onOpenMyDay,
    onOpenLibrary,
    cofre,
    onOpenStudyDeck,
    onToggleStudyRecall,
    onOpenStudyPdfPicker,
    onCreateFromTemplate,
    onOpenFind,
    onToggleOutline,
    onOpenHistory,
    onUndo,
    onRedo,
    onOpenWorkspaceSearch,
    onOpenDesktopSync,
    signedIn,
    onExportBackup,
    onImportBackup,
    onImportProject,
    onExportProject,
    pwaCanInstall,
    onInstallPwa,
    onSelectNote,
    onSelectFolder,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (selectedIndex >= entries.length && entries.length > 0) {
      setSelectedIndex(entries.length - 1);
    }
  }, [entries.length, selectedIndex]);

  useEffect(() => {
    itemRefs.current[selectedIndex]?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!mounted) return null;

  const executeEntry = (entry: PaletteEntry) => {
    onClose();
    entry.run();
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (entries.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % entries.length);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (entries.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + entries.length) % entries.length);
      }
      return;
    }

    if (e.key === 'Enter' && entries[selectedIndex]) {
      e.preventDefault();
      executeEntry(entries[selectedIndex]);
    }
  };

  const renderIcon = (icon: PaletteEntry['icon']) => {
    switch (icon) {
      case 'plus':
        return <PlusIcon size={14} />;
      case 'folderPlus':
        return <FolderPlusIcon size={14} />;
      case 'categoryPlus':
        return <LayersIcon size={14} />;
      case 'folder':
        return <FolderIcon size={14} />;
      case 'safe':
        return <SafeIcon size={14} />;
      case 'subpage':
        return <FilePlusIcon size={14} />;
      case 'sidebar':
        return <SidebarIcon size={14} />;
      case 'focus':
        return <FocusIcon size={14} />;
      case 'theme':
        return prefs.theme === 'light' ? <MoonIcon size={14} /> : <SunIcon size={14} />;
      case 'pin':
        return <PinIcon size={14} />;
      case 'copy':
        return <CopyIcon size={14} />;
      case 'download':
        return <DownloadIcon size={14} />;
      case 'upload':
        return <UploadIcon size={14} />;
      case 'archive':
        return <ArchiveIcon size={14} />;
      case 'unarchive':
        return <ArchiveRestoreIcon size={14} />;
      case 'trash':
        return <TrashIcon size={14} />;
      case 'table':
        return <TableIcon size={14} />;
      case 'code':
        return <CodeIcon size={14} />;
      case 'postit':
        return <StickyNoteIcon size={14} />;
      case 'prompt':
        return <PromptIcon size={14} />;
      case 'lock':
        return <LockIcon size={14} />;
      case 'unlock':
        return <UnlockIcon size={14} />;
      case 'callout':
        return <ZapIcon size={14} />;
      case 'emoji':
        return <SmileIcon size={14} />;
      case 'animated':
      case 'sparkle':
        return <SparklesIcon size={14} />;
      case 'gif':
        return <GifIcon size={14} />;
      case 'image':
        return <ImageIcon size={14} />;
      case 'audio':
        return <AudioIcon size={14} />;
      case 'video':
        return <VideoIcon size={14} />;
      case 'link':
        return <LinkIcon size={14} />;
      case 'pdf':
        return <PdfIcon size={14} />;
      case 'docx':
        return <FileDocIcon size={14} />;
      case 'excel':
        return <SheetIcon size={14} />;
      case 'md':
        return <FilePlusIcon size={14} />;
      case 'font':
        return <TypeIcon size={14} />;
      case 'database':
        return <DatabaseIcon size={14} />;
      case 'flashcards':
        return <FlashcardsIcon size={14} />;
      case 'agenda':
        return <CalendarIcon size={14} />;
      case 'kanban':
        return <KanbanIcon size={14} />;
      case 'matrix':
        return <QuadrantIcon size={14} />;
      case 'checklist':
        return <ListChecksIcon size={14} />;
      case 'routine':
        return <DumbbellIcon size={14} />;
      case 'stream':
        return <HashFeedIcon size={14} />;
      case 'canvas':
        return <CanvasBoardIcon size={14} />;
      case 'book':
        return <BookOpenIcon size={14} />;
      case 'calendar':
        return <CalendarGridIcon size={14} />;
      case 'finances':
        return <CreditCardIcon size={14} />;
      case 'events':
        return <EventsIcon size={14} />;
      case 'mail':
        return <MailIcon size={14} />;
      case 'library':
        return <FolderIcon size={14} />;
      case 'myday':
        return <TodayIcon size={14} />;
      case 'smartphone':
        return <SmartphoneIcon size={14} />;
      case 'history':
        return <HistoryIcon size={14} />;
      case 'outline':
        return <ListTreeIcon size={14} />;
      case 'search':
        return <SearchIcon size={14} />;
      case 'settings':
        return <SettingsIcon size={14} />;
      case 'monitor':
        return <MonitorIcon size={14} />;
      case 'cloud':
        return <CloudIcon size={14} />;
      case 'zap':
        return <ZapIcon size={14} />;
      case 'undo':
        return <UndoIcon size={14} />;
      case 'redo':
        return <RedoIcon size={14} />;
      case 'replace':
        return <ReplaceAllIcon size={14} />;
      case 'spellcheck':
        return <SpellCheckIcon size={14} />;
      case 'note':
        return <FileDocIcon size={14} />;
    }
  };

  let lastSection: string | null = null;

  return (
    <div
      className="palette-overlay"
      data-motion={stage}
      onClick={onClose}
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
    >
      <div
        ref={dialogRef}
        className="palette-dialog"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="palette-input-row">
          <span className="sidebar-search-icon">
            <SearchIcon size={16} />
          </span>
          <input
            ref={inputRef}
            type="text"
            className="palette-input"
            placeholder="Digite um comando, fonte, inserção ou nota…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Buscar comando ou nota"
          />
          <span className="kbd-hint">Esc</span>
        </div>

        <div className="palette-list" role="listbox">
          {entries.length === 0 ? (
            <div className="palette-empty">Nenhum comando ou nota correspondente.</div>
          ) : (
            entries.map((entry, idx) => {
              const showSection = entry.section !== lastSection;
              lastSection = entry.section;
              const isSelected = idx === selectedIndex;

              return (
                <div key={entry.id}>
                  {showSection && (
                    <div className="palette-section-label">{entry.section}</div>
                  )}
                  <button
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-opens="*command"
                    className={`palette-item${isSelected ? ' palette-item--active' : ''}`}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => executeEntry(entry)}
                  >
                    <span className="palette-item-main">
                      {entry.customIcon ? (
                        <NoteIcon value={entry.customIcon} size={14} />
                      ) : entry.bookCover ? (
                        <BookCover src={entry.bookCover.src} title={entry.bookCover.title} size="xs" />
                      ) : (
                        renderIcon(entry.icon)
                      )}
                      <span className="palette-item-text-col">
                        <span className="palette-item-label">{entry.label}</span>
                        {entry.snippet && (
                          <span className="palette-item-snippet">
                            {entry.snippet.before}
                            <mark className="search-hit">{entry.snippet.match}</mark>
                            {entry.snippet.after}
                          </span>
                        )}
                      </span>
                    </span>
                    {entry.shortcut && <span className="kbd-hint">{entry.shortcut}</span>}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
