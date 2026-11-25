import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import {
  FONT_OPTIONS,
} from '../data/mediaCatalog';
import {
  PAGE_TYPE_LIST,
  getNotePageType,
  getNoteSearchableText,
} from '../lib/pageTypes';
import { parsePromptHeader } from '../lib/markdown';
import { getFolderPath } from '../lib/storage';
import type {
  EditorFont,
  Note,
  PageType,
  UserPrefs,
  ViewMode,
  WorkspaceCategory,
  WorkspaceFolder,
} from '../types/note';
import type { InsertBlockAction } from './FormatToolbar';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  AudioIcon,
  CalendarIcon,
  CanvasBoardIcon,
  CodeIcon,
  CopyIcon,
  DownloadIcon,
  DumbbellIcon,
  FileDocIcon,
  FilePlusIcon,
  FocusIcon,
  FolderIcon,
  FolderPlusIcon,
  GifIcon,
  HashFeedIcon,
  ImageIcon,
  KanbanIcon,
  LayersIcon,
  LinkIcon,
  ListChecksIcon,
  LockIcon,
  MoonIcon,
  PdfIcon,
  PinIcon,
  PlusIcon,
  PromptIcon,
  QuadrantIcon,
  SearchIcon,
  SheetIcon,
  SidebarIcon,
  SmartphoneIcon,
  SmileIcon,
  SparklesIcon,
  StickyNoteIcon,
  SunHorizonIcon,
  SunIcon,
  TableIcon,
  TrashIcon,
  TypeIcon,
  UnlockIcon,
  UploadIcon,
  VideoIcon,
  ZapIcon,
} from './Icons';

interface CommandPaletteProps {
  open: boolean;
  notes: Note[];
  folders: WorkspaceFolder[];
  categories: WorkspaceCategory[];
  activeNote: Note | null;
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
  onImportNote: () => void;
  onDeleteNote: (id: string) => void;
  onOpenMyDay: () => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
  pwaCanInstall: boolean;
  onInstallPwa: () => void;
}

interface PaletteEntry {
  id: string;
  section: 'Ações' | 'Pastas' | 'Inserir' | 'Tipografia' | 'Notas';
  label: string;
  shortcut?: string;
  keywords: string;
  icon:
    | 'plus'
    | 'folderPlus'
    | 'categoryPlus'
    | 'folder'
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
    | 'agenda'
    | 'kanban'
    | 'matrix'
    | 'checklist'
    | 'routine'
    | 'stream'
    | 'canvas'
    | 'myday'
    | 'smartphone';
  run: () => void;
}

export function CommandPalette({
  open,
  notes,
  folders,
  categories,
  activeNote,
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
  onImportNote,
  onDeleteNote,
  onOpenMyDay,
  onExportBackup,
  onImportBackup,
  pwaCanInstall,
  onInstallPwa,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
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
            label: 'Modo Escrever (blocos interativos)',
            shortcut: prefs.viewMode === 'read' ? 'Ctrl+E' : undefined,
            keywords: 'modo escrever editar blocos arrastar',
            icon: 'note',
            run: () => onChangeViewMode('blocks'),
          },
          {
            id: 'action-mode-markdown',
            section: 'Ações',
            label: 'Modo Markdown puro',
            keywords: 'modo markdown texto puro codigo fonte',
            icon: 'note',
            run: () => onChangeViewMode('markdown'),
          },
          {
            id: 'action-mode-read',
            section: 'Ações',
            label: 'Modo Ler (preview)',
            shortcut: prefs.viewMode !== 'read' ? 'Ctrl+E' : undefined,
            keywords: 'modo ler leitura preview visualizar',
            icon: 'note',
            run: () => onChangeViewMode('read'),
          },
          {
            id: 'action-mode-split',
            section: 'Ações',
            label: 'Modo Dividir (editor + preview)',
            keywords: 'modo dividir split lado a lado',
            icon: 'note',
            run: () => onChangeViewMode('split'),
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
      {
        id: 'action-new',
        section: 'Ações',
        label: 'Nova nota',
        shortcut: 'Alt+N',
        keywords: 'criar nova nota adicionar',
        icon: 'plus',
        run: onCreateNote,
      },
      {
        id: 'action-new-folder',
        section: 'Ações',
        label: 'Nova pasta / projeto',
        keywords: 'criar pasta projeto organizacao agrupar',
        icon: 'folderPlus',
        run: onCreateFolderPrompt,
      },
      {
        id: 'action-new-category',
        section: 'Ações',
        label: 'Nova categoria',
        keywords: 'criar categoria secao grupo barra lateral',
        icon: 'categoryPlus',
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
      {
        id: 'action-sidebar',
        section: 'Ações',
        label: prefs.sidebarOpen ? 'Recolher barra lateral' : 'Abrir barra lateral',
        shortcut: 'Ctrl+\\',
        keywords: 'barra lateral sidebar menu lista',
        icon: 'sidebar',
        run: onToggleSidebar,
      },
      ...modeEntries,
      {
        id: 'action-import',
        section: 'Ações',
        label: 'Importar arquivo .md',
        keywords: 'importar abrir markdown arquivo txt',
        icon: 'upload',
        run: onImportNote,
      },
      {
        id: 'action-backup-export',
        section: 'Ações',
        label: 'Exportar backup completo (.json)',
        keywords: 'backup exportar json restaurar salvar espaço completo',
        icon: 'download',
        run: onExportBackup,
      },
      {
        id: 'action-backup-import',
        section: 'Ações',
        label: 'Importar backup (.json)',
        keywords: 'backup importar restaurar json espaço completo',
        icon: 'upload',
        run: onImportBackup,
      },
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

    if (activeNote) {
      if (!isActiveLocked) {
        if (!isActiveProtected) {
          actions.push({
            id: 'action-pin-set',
            section: 'Ações',
            label: 'Proteger página com PIN (4 dígitos)',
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
              label: 'Alterar PIN da página',
              keywords: 'alterar trocar mudar pin senha',
              icon: 'unlock',
              run: () => onOpenPinModal('change'),
            },
            {
              id: 'action-pin-remove',
              section: 'Ações',
              label: 'Remover PIN da página',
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
          keywords: 'bloquear todas trancar cofre pin',
          icon: 'lock',
          run: onLockAll,
        });
      }

      actions.push(
        {
          id: 'action-pin',
          section: 'Ações',
          label: activeNote.pinned ? 'Desafixar nota atual' : 'Fixar nota atual',
          keywords: 'fixar desafixar pin topo',
          icon: 'pin',
          run: () => onTogglePin(activeNote.id),
        },
      );

      if (!isActiveLocked) {
        actions.push(
          {
            id: 'action-duplicate',
            section: 'Ações',
            label: 'Duplicar nota atual',
            keywords: 'duplicar copiar nota',
            icon: 'copy',
            run: () => onDuplicateNote(activeNote.id),
          },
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
            run: () => window.print(),
          },
        );
      }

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
          label: 'Excluir nota atual',
          keywords: 'excluir apagar remover lixeira',
          icon: 'trash',
          run: () => onDeleteNote(activeNote.id),
        },
      );
    }

    const insertEntries: PaletteEntry[] =
      activeNote && !isActiveLocked && isStandardNote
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
        icon: 'folder',
        run: () => onSelectFolder(folder.id),
      };
    });

    const noteEntries: PaletteEntry[] = notes.map((note) => {
      const locked = Boolean(note.lock) && !unlockedIds.has(note.id);
      const pType = getNotePageType(note);
      const cat = note.categoryId ? catMap.get(note.categoryId) ?? null : null;
      const folderId = cat ? cat.folderId : note.folderId ?? null;
      const folder = folderId ? folderMap.get(folderId) ?? null : null;
      const loc = [folder?.name, cat?.name].filter(Boolean).join(' / ');
      const title = note.title.trim() || 'Sem título';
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
      return {
        id: `note-${note.id}`,
        section: 'Notas',
        label: loc ? `${loc} / ${title}` : title,
        keywords: locked
          ? `${note.title} ${loc}`
          : `${note.title} ${loc} ${promptExtras} ${getNoteSearchableText(note).slice(0, 140)}`,
        icon: note.lock ? (locked ? 'lock' : 'unlock') : pType,
        run: () => onSelectNote(note.id),
      };
    });

    const q = query.trim().toLowerCase();
    const combined = [
      ...actions,
      ...folderEntries,
      ...insertEntries,
      ...typographyEntries,
      ...noteEntries,
    ];
    if (!q) return combined;

    return combined.filter(
      (entry) =>
        entry.label.toLowerCase().includes(q) || entry.keywords.toLowerCase().includes(q),
    );
  }, [
    notes,
    folders,
    categories,
    activeNote,
    unlockedIds,
    isActiveProtected,
    isActiveLocked,
    isActiveArchived,
    prefs.theme,
    prefs.sidebarOpen,
    prefs.viewMode,
    focusMode,
    query,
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
    onDeleteNote,
    onOpenMyDay,
    onExportBackup,
    onImportBackup,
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

  if (!open) return null;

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
      case 'myday':
        return <SunHorizonIcon size={14} />;
      case 'smartphone':
        return <SmartphoneIcon size={14} />;
      case 'note':
        return <span aria-hidden="true">·</span>;
    }
  };

  let lastSection: string | null = null;

  return (
    <div
      className="palette-overlay"
      onClick={onClose}
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
      aria-label="Paleta de comandos"
    >
      <div className="palette-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input-row">
          <span className="sidebar-search-icon">
            <SearchIcon size={15} />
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
                    className={`palette-item${isSelected ? ' palette-item--active' : ''}`}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    onClick={() => executeEntry(entry)}
                  >
                    <span className="palette-item-main">
                      {renderIcon(entry.icon)}
                      <span className="palette-item-label">{entry.label}</span>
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
