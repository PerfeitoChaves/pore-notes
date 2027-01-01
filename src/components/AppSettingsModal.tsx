import '../styles/app-settings.css';
import { AiSettingsTab } from './AiSettingsTab';
import { DiagnosticsCard } from './DiagnosticsCard';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ICON_ACCENT_OPTIONS,
  SHEET_STYLE_OPTIONS,
  SURFACE_DEFAULT_ICON_ACCENT,
  SURFACE_THEME_OPTIONS,
} from '../data/appearanceCatalog';
import { FONT_OPTIONS } from '../data/mediaCatalog';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useMediaUrl } from '../hooks/useMediaUrl';
import { usePresence } from '../hooks/usePresence';
import type { DriveStatus } from '../hooks/useDriveSync';
import { useCofre } from '../lib/cofre';
import { isAndroidAppRuntime } from '../lib/desktopSync';
import {
  inspectWorkspaceMedia,
  purgeOrphanMedia,
  type MediaDiagnosticItem,
  type MediaDiagnosticsReport,
} from '../lib/mediaDiagnostics';
import { downloadBlob, downloadMediaSrc, formatFileSize } from '../lib/mediaStore';
import { loadReaderPrefs, resetReaderPrefs, saveReaderPrefs } from '../lib/readerPrefs';
import { normalizeHexColor, parsePrefsBundle, serializePrefs } from '../lib/storage';
import type {
  EditorFont,
  EditorLineHeight,
  MotionLevel,
  MyDaySection,
  Note,
  PageWidth,
  RailItem,
  SheetStyle,
  SpellCheckLanguage,
  StartupView,
  SurfaceTone,
  ThemePreference,
  TypingAnimationStyle,
  UiDensity,
  UserPrefs,
  ViewMode,
  WidgetColorSource,
} from '../types/note';
import {
  AudioIcon,
  CloseIcon,
  CommandIcon,
  CropIcon,
  DownloadIcon,
  ImageIcon,
  MonitorIcon,
  PdfIcon,
  ShieldIcon,
  SidebarIcon,
  SmartphoneIcon,
  SparklesIcon,
  SunIcon,
  TodayIcon,
  TrashIcon,
  TypeIcon,
  UploadIcon,
  ZapIcon,
} from './Icons';
import { SegmentedControl } from './SegmentedControl';
import { previewKeySound } from '../lib/keySound/player';
import { KEY_SOUND_PACKS } from '../lib/keySound/voices';

export type AppSettingsSection =
  | 'appearance'
  | 'editor'
  | 'ai'
  | 'motion'
  | 'sidebar'
  | 'privacy'
  | 'myday'
  | 'media'
  | 'data'
  | 'shortcuts';

interface AppSettingsModalProps {
  open: boolean;
  initialSection?: AppSettingsSection;
  prefs: UserPrefs;
  readOnly?: boolean;
  stats: {
    activeCount: number;
    archivedCount: number;
    folderCount: number;
    trashedCount: number;
    unlockedProtectedCount: number;
  };
  allNotes?: Note[];
  unlockedIds?: Set<string>;
  pwaCanInstall: boolean;
  pwaInstalled: boolean;
  onClose: () => void;
  onSelectNote?: (id: string) => void;
  onEditMediaInNote?: (noteId: string, mediaUrl: string, alt: string) => void;
  onUpdatePrefs: (patch: Partial<UserPrefs>) => void;
  onResetPrefs: () => void;
  onResetVisualPrefs?: () => void;
  onChangeThemePreference: (
    pref: ThemePreference,
    origin?: { x: number; y: number },
  ) => void;
  onChangeSurfaceTone?: (
    tone: SurfaceTone,
    origin?: { x: number; y: number },
  ) => void;
  onLockAll: () => void;
  onExportBackup: () => void;
  onImportBackup: () => void;
  onImportProject?: () => void;
  onImportVault?: () => void;
  driveStatus: DriveStatus;
  supabaseStatus?: import('../hooks/useSupabaseSync').SupabaseStatus;
  onOpenDesktopSync: () => void;
  onOpenAiStudio?: () => void;
  onInstallPwa: () => void;
  onEmptyTrash: () => void;
  onNotify: (msg: string) => void;
}

const SECTIONS: { id: AppSettingsSection; label: string }[] = [
  { id: 'appearance', label: 'Aparência' },
  { id: 'sidebar', label: 'Navegação' },
  { id: 'editor', label: 'Escrita' },
  { id: 'ai', label: 'IA' },
  { id: 'motion', label: 'Movimento e som' },
  { id: 'myday', label: 'Meu Dia' },
  { id: 'privacy', label: 'Privacidade' },
  { id: 'data', label: 'Dados & nuvem' },
  { id: 'shortcuts', label: 'Atalhos' },
];

/** Older section ids now live inside a broader tab. */
const TAB_OF: Record<AppSettingsSection, AppSettingsSection> = {
  appearance: 'appearance',
  motion: 'motion',
  editor: 'editor',
  ai: 'ai',
  sidebar: 'sidebar',
  myday: 'myday',
  privacy: 'privacy',
  media: 'data',
  data: 'data',
  shortcuts: 'shortcuts',
};

const RAIL_ITEM_OPTIONS: { id: RailItem; label: string }[] = [
  { id: 'books', label: 'Livros' },
  { id: 'gallery', label: 'Galeria' },
  { id: 'files', label: 'Arquivos' },
  { id: 'cofre', label: 'Cofre' },
  { id: 'myday', label: 'Meu Dia' },
  { id: 'calendar', label: 'Calendário' },
  { id: 'finances', label: 'Finanças' },
  { id: 'events', label: 'Eventos' },
  { id: 'graph', label: 'Galáxia' },
  { id: 'theme', label: 'Tema claro/escuro' },
];

const MY_DAY_SECTION_OPTIONS: { id: MyDaySection; label: string }[] = [
  { id: 'overdue', label: 'Atrasadas' },
  { id: 'agenda', label: 'Agenda de hoje' },
  { id: 'finances', label: 'Gastos & Assinaturas' },
  { id: 'events', label: 'Eventos & Prazos' },
  { id: 'reading', label: 'Lendo agora' },
  { id: 'study', label: 'Estudos' },
  { id: 'routine', label: 'Rotinas' },
  { id: 'matrix', label: 'Fazer agora' },
  { id: 'highlights', label: 'Checklists e Kanban' },
];

/** Adds or removes `id` in a "hidden" list. */
function toggleHidden<T extends string>(list: readonly T[], id: T): T[] {
  return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
}

function VisibilityChips<T extends string>({
  options,
  hidden,
  label,
  onChange,
}: {
  options: { id: T; label: string }[];
  hidden: readonly T[];
  label: string;
  onChange: (next: T[]) => void;
}) {
  return (
    <div className="app-settings-chips" role="group" aria-label={label}>
      {options.map((opt) => {
        const on = !hidden.includes(opt.id);
        return (
          <button
            key={opt.id}
            type="button"
            role="checkbox"
            aria-checked={on}
            className={`app-settings-chip${on ? ' is-on' : ''}`}
            onClick={() => onChange(toggleHidden(hidden, opt.id))}
          >
            <span className="app-settings-chip-box" aria-hidden="true" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

const WORD_GOALS = [
  { value: '0', label: 'Sem meta' },
  { value: '300', label: '300' },
  { value: '500', label: '500' },
  { value: '1000', label: '1000' },
  { value: '2000', label: '2000' },
];

const AUTO_LOCKS = [
  { value: '0', label: 'Off' },
  { value: '5', label: '5m' },
  { value: '15', label: '15m' },
  { value: '30', label: '30m' },
];

const SETTINGS_INDEX: Array<[AppSettingsSection, string, string, string]> = [
  ['appearance', 'theme', 'Tema do aplicativo', 'claro escuro sistema'],
  ['appearance', 'surfaceTone', 'Paleta de cores', 'cor fundo'],
  ['appearance', 'iconAccent', 'Cor de destaque', 'cor ícones personalizada acento'],
  ['appearance', 'widgetColors', 'Cor dos widgets', 'tela inicial celular widget claro escuro tema'],
  ['appearance', 'uiFont', 'Fonte da interface', 'tipografia'],
  ['appearance', 'uiDensity', 'Densidade visual', 'compacto espaçamento'],
  ['appearance', 'reduceTransparency', 'Superfícies sólidas', 'transparência vidro desfoque blur'],
  ['appearance', 'resetVisual', 'Restaurar aparência padrão', 'reset cores tema visual'],
  ['sidebar', 'railLabels', 'Nomes sob os ícones', 'rótulos barra lateral ícones'],
  ['sidebar', 'railHidden', 'Itens da barra de ícones', 'esconder mostrar galáxia calendário cofre'],
  ['sidebar', 'railBadge', 'Contador do Meu Dia', 'badge número pendentes'],
  ['sidebar', 'showTabsBar', 'Barra de abas abertas', 'guias'],
  ['sidebar', 'startupView', 'Ao iniciar o pore.', 'inicialização tela inicial'],
  ['sidebar', 'sidebarWidth', 'Largura da barra lateral', 'menu'],
  ['motion', 'motionLevel', 'Animações', 'animação movimento fluida mola física calma rápida nenhuma'],
  ['motion', 'caretAccent', 'Cursor na cor de destaque', 'caret cor'],
  ['motion', 'typingAnimation', 'Animação de digitação', 'cursor deslizante letras teclado escrever'],
  ['motion', 'typingAnimationStyle', 'O que se move', 'letras cursor rastro pulso deslize digitação'],
  ['motion', 'keySound', 'Som das teclas', 'teclado barulho áudio mecânico opera gx digitação'],
  ['motion', 'keySoundPack', 'Tipo de som', 'macio clique máquina de escrever gota kalimba teclado'],
  ['motion', 'keySoundVolume', 'Volume das teclas', 'som teclado alto baixo'],
  ['myday', 'myDayHidden', 'Cartões do Meu Dia', 'seções hoje esconder agenda estudos leitura'],
  ['myday', 'myDayStartup', 'Abrir o Meu Dia ao iniciar', 'inicialização tela inicial'],
  ['editor', 'viewMode', 'Modo padrão das notas', 'markdown blocos leitura'],
  ['editor', 'font', 'Fonte padrão das notas', 'tipografia'],
  ['editor', 'fontSize', 'Tamanho do texto', 'zoom'],
  ['editor', 'lineHeight', 'Altura de linha', 'espaçamento'],
  ['editor', 'defaultPageWidth', 'Largura padrão das páginas', 'margem'],
  ['editor', 'defaultSheetStyle', 'Estilo padrão da folha', 'papel'],
  ['editor', 'wordGoal', 'Meta de palavras', 'objetivo contagem rodapé escrita'],
  ['editor', 'spellCheck', 'Corretor ortográfico', 'sublinhado'],
  ['editor', 'spellLang', 'Idioma do corretor', 'linguagem'],
  ['editor', 'onlineGrammar', 'Revisão automática online', 'gramática LanguageTool nuvem privacidade'],
  ['editor', 'blockExtensionsOnLockedNotes', 'Bloquear extensões em páginas com PIN', 'grammarly'],
  ['editor', 'showFormatToolbar', 'Barra de formatação', 'ferramentas'],
  ['editor', 'showFooterBar', 'Barra inferior de status', 'rodapé'],
  ['editor', 'dimChromeWhenTyping', 'Foco suave ao digitar', 'escrita'],
  ['ai', 'aiProvider', 'Provedor de IA', 'inteligência artificial llm gemini openai claude openrouter deepseek groq ollama lm studio webgpu offline nuvem preço custo grátis'],
  ['ai', 'aiUse', 'Uso do seu texto pela IA', 'privacidade dados treino nuvem regras'],
  ['ai', 'aiKey', 'Chave da API', 'ia inteligência artificial key token senha'],
  ['ai', 'aiModel', 'Modelo da IA', 'inteligência artificial llm gemini gpt claude lista'],
  ['ai', 'aiTest', 'Testar a IA', 'conexão funciona inteligência artificial'],
  ['ai', 'aiTemperature', 'Criatividade da IA', 'temperatura'],
  ['ai', 'aiPrompt', 'Instruções do assistente', 'ia prompt sistema personalidade'],
  ['ai', 'aiLockedNotes', 'Enviar páginas com PIN à IA', 'privacidade protegidas nuvem'],
  ['privacy', 'autoLockMinutes', 'Trava automática', 'bloqueio senha PIN'],
  ['privacy', 'lockOnHide', 'Trancar ao sair da aba', 'bloqueio'],
  ['privacy', 'vaultSession', 'Páginas protegidas', 'trancar todas abertas PIN'],
  ['data', 'googleAccount', 'Entrar com o Google', 'conta login drive nuvem sincronização celular pc'],
  ['data', 'dataSync', 'Sincronização e backup', 'dados nuvem importar exportar drive pasta lixeira'],
  ['data', 'importProject', 'Importar projeto', 'projeto pasta caderno plano json zip poreproject exportar'],
  ['data', 'exportPrefs', 'Exportar configurações', 'arquivo copiar outro computador leitor'],
  ['data', 'importPrefs', 'Importar configurações', 'arquivo restaurar leitor'],
  ['data', 'resetAllPrefs', 'Restaurar todos os padrões', 'reset tudo privacidade leitor'],
  ['data', 'mediaDiagnostics', 'Mídias e espaço', 'armazenamento anexos imagens órfãos'],
  ['data', 'diagnostics', 'Diagnóstico', 'erros problemas log relatório versão exportar suporte'],
  ['shortcuts', 'shortcutsList', 'Atalhos de teclado', 'comandos teclas'],
];

function searchKey(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

const SHORTCUTS_LIST: { keys: string; desc: string }[] = [
  { keys: 'Ctrl + K', desc: 'Abrir paleta de comandos e busca rápida' },
  { keys: 'Ctrl + J', desc: 'IA inline no texto / trecho selecionado (ou digite /ia)' },
  { keys: 'Ctrl + Shift + A', desc: 'Abrir painel lateral da IA (chat RAG e flashcards)' },
  { keys: 'Ctrl + T / Ctrl + N', desc: 'Criar nova página (no navegador comum, use Alt + N)' },
  { keys: 'Ctrl + W', desc: 'Fechar a página aberta (no navegador comum, use Alt + W)' },
  { keys: 'Ctrl + Shift + T', desc: 'Reabrir aba fechada' },
  { keys: 'Ctrl + Tab / Ctrl + Shift + Tab', desc: 'Próxima / anterior aba (tb Ctrl + PgDn / PgUp)' },
  { keys: 'Ctrl + 1 … 8 / Ctrl + 9', desc: 'Ir para a aba N / para a última aba' },
  { keys: 'Ctrl + A', desc: 'Selecionar a página inteira (digitar substitui, Esc ou clique fora desfaz)' },
  { keys: 'Ctrl + S', desc: 'Salvar agora (o pore. já salva sozinho)' },
  { keys: 'Ctrl + Alt + F', desc: 'Busca e substituição em todo o espaço' },
  { keys: 'Ctrl + ,', desc: 'Abrir configurações globais do pore.' },
  { keys: 'Ctrl + Shift + P', desc: 'Configurações da página atual' },
  { keys: 'Alt + N', desc: 'Criar nova página livre' },
  { keys: 'Alt + H', desc: 'Abrir painel Meu Dia' },
  { keys: 'Alt + C', desc: 'Abrir Calendário' },
  { keys: 'Alt + F', desc: 'Abrir Central de Finanças' },
  { keys: 'Alt + ← / →', desc: 'Voltar e avançar no histórico de páginas' },
  { keys: 'Alt + W', desc: 'Fechar aba aberta atual' },
  { keys: 'Ctrl + \\', desc: 'Recolher / abrir painel lateral' },
  { keys: 'Ctrl + Shift + B', desc: 'Buscar em todas as páginas (painel lateral)' },
  { keys: 'Ctrl + E', desc: 'Alternar entre Escrever e Ler' },
  { keys: 'Ctrl + Z', desc: 'Desfazer alteração' },
  {
    keys: 'Ctrl + Y / Ctrl + Shift + C',
    desc: 'Refazer (Ctrl+Y ou Ctrl+Shift+Z evita conflito com DevTools no navegador)',
  },
  { keys: 'Ctrl + F / H', desc: 'Localizar e substituir na nota (fora de uma nota, busca em todas)' },
  { keys: 'Ctrl + Shift + O', desc: 'Sumário flutuante da nota (Outline)' },
  { keys: 'Ctrl + Shift + H', desc: 'Log de atividades e histórico de versões' },
  { keys: 'Ctrl + Shift + G', desc: 'Galáxia de notas (grafo de conexões)' },
  { keys: 'Ctrl + Shift + D', desc: 'Alternar tema claro / escuro' },
  { keys: 'Ctrl + Shift + F', desc: 'Entrar / sair do modo foco (Zen)' },
  { keys: 'Ctrl + Alt + N', desc: 'Captura rápida global (app desktop na bandeja)' },
];

const EMPTY_NOTES: Note[] = [];

function MediaThumb({ item }: { item: MediaDiagnosticItem }) {
  const { url } = useMediaUrl(item.kind === 'image' && !item.encrypted ? item.src : '');
  if (item.kind === 'image' && url) {
    return <img src={url} alt={item.name} className="media-diag-thumb-img" loading="lazy" />;
  }
  return (
    <div className="media-diag-thumb-icon" aria-hidden="true">
      {item.kind === 'image' ? (
        <ImageIcon size={16} />
      ) : item.kind === 'audio' ? (
        <AudioIcon size={16} />
      ) : (
        <PdfIcon size={16} />
      )}
    </div>
  );
}

/**
 * Full-featured global preferences & customization screen for `pore.`.
 */
export function AppSettingsModal({
  open,
  initialSection = 'appearance',
  prefs,
  readOnly = false,
  stats,
  allNotes = EMPTY_NOTES,
  unlockedIds,
  pwaCanInstall,
  pwaInstalled,
  onClose,
  onSelectNote,
  onEditMediaInNote,
  onUpdatePrefs,
  onResetPrefs,
  onResetVisualPrefs,
  onChangeThemePreference,
  onChangeSurfaceTone,
  onLockAll,
  onExportBackup,
  onImportBackup,
  onImportProject,
  onImportVault,
  driveStatus,
  supabaseStatus,
  onOpenDesktopSync,
  onOpenAiStudio,
  onInstallPwa,
  onEmptyTrash,
  onNotify,
}: AppSettingsModalProps) {
  const signedInAs =
    (supabaseStatus && supabaseStatus.phase !== 'off' && (supabaseStatus.accountEmail || 'Conectado')) ||
    (driveStatus.phase !== 'off' && (driveStatus.accountEmail || 'Google Drive')) ||
    null;
  const { mounted, stage } = usePresence(open, 190);
  const hasCofre = useCofre((c) => c.phase !== 'absent');
  const [rawSection, setSection] = useState<AppSettingsSection>(initialSection);
  const section = TAB_OF[rawSection];
  const [query, setQuery] = useState('');
  const [highlightedSetting, setHighlightedSetting] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [isNarrowViewport, setIsNarrowViewport] = useState<boolean>(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
    return window.matchMedia('(max-width: 767px)').matches;
  });
  const isPhone = isAndroidAppRuntime();
  const matches = SETTINGS_INDEX.filter(([, id, title, keywords]) =>
    (isPhone || id !== 'widgetColors') && searchKey(title + ' ' + keywords).includes(searchKey(query.trim())));
  const [mediaReport, setMediaReport] = useState<MediaDiagnosticsReport | null>(null);
  const [mediaFilter, setMediaFilter] = useState<'all' | 'image' | 'audio' | 'document' | 'orphan'>('all');
  const [mediaBusy, setMediaBusy] = useState(false);
  const [selectedMedia, setSelectedMedia] = useState<Set<string>>(() => new Set());
  const [mediaPageSize, setMediaPageSize] = useState(30);
  const scanSeq = useRef(0);
  const latestNotes = useRef(allNotes);
  latestNotes.current = allNotes;
  const visibleMedia = (mediaReport?.items ?? []).filter(item => {
    if (mediaFilter === 'all') return true;
    if (mediaFilter === 'orphan') return item.isOrphan;
    if (mediaFilter === 'audio') return item.kind === 'audio' || item.kind === 'video';
    return item.kind === mediaFilter;
  });
  const selectedItems = visibleMedia.filter(item => item.isOrphan && selectedMedia.has(item.id));
  const selectedSize = formatFileSize(selectedItems.reduce((sum, item) => sum + item.size, 0));
  const dialogRef = useRef<HTMLDivElement>(null);
  const prefsFileRef = useRef<HTMLInputElement>(null);
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsNarrowViewport(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const jumpToSetting = useCallback((targetSection: AppSettingsSection, settingId: string) => {
    setQuery('');
    setSection(targetSection);
    requestAnimationFrame(() => {
      const pane = dialogRef.current?.querySelector('.app-settings-content');
      const match = pane?.querySelector(`[data-setting-id="${settingId}"]`);
      if (match) {
        match.scrollIntoView({ block: 'center', behavior: 'smooth' });
        setHighlightedSetting(settingId);
        if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = window.setTimeout(() => setHighlightedSetting(null), 1400);
      } else {
        pane?.scrollTo(0, 0);
      }
    });
  }, []);

  const settingRowProps = (settingId: string) => ({
    'data-setting-id': settingId,
  });

  const hitClass = (settingId: string) =>
    highlightedSetting === settingId ? ' is-search-hit' : '';

  const loadMediaDiagnostics = useCallback(async () => {
    const seq = ++scanSeq.current;
    setMediaBusy(true);
    setMediaReport(null);
    setSelectedMedia(new Set());
    setMediaPageSize(30);
    try {
      const report = await inspectWorkspaceMedia(allNotes, unlockedIds ?? new Set());
      if (seq === scanSeq.current) setMediaReport(report);
    } catch {
      if (seq === scanSeq.current) onNotify('Não foi possível ler o armazenamento de mídias.');
    } finally {
      if (seq === scanSeq.current) setMediaBusy(false);
    }
  }, [allNotes, unlockedIds, onNotify]);

  const invalidateMediaScan = useCallback(() => {
    scanSeq.current++;
  }, []);

  useEffect(() => {
    if (open && section === 'data') {
      void loadMediaDiagnostics();
    }
    return invalidateMediaScan;
  }, [invalidateMediaScan, loadMediaDiagnostics, open, section]);

  const removeSelectedMedia = async () => {
    if (mediaBusy || readOnly || mediaFilter !== 'orphan' || !selectedItems.length) return;
    if (!window.confirm(`Excluir permanentemente ${selectedItems.length} arquivo(s) (${selectedSize})? Essa ação não pode ser desfeita.`)) return;
    const seq = scanSeq.current;
    setMediaBusy(true);
    try {
      const deleted = await purgeOrphanMedia(
        selectedItems.map(item => item.id), allNotes, unlockedIds ?? new Set(),
        () => seq === scanSeq.current && latestNotes.current === allNotes,
      );
      onNotify(`${deleted} arquivo(s) removido(s).`);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : 'Falha ao remover os arquivos.');
    } finally {
      if (seq === scanSeq.current) void loadMediaDiagnostics();
    }
  };

  useEffect(() => {
    if (open) {
      setQuery('');
      setSection(initialSection);
    }
  }, [initialSection, open]);

  // On a phone the tabs are in a line that is wider than the screen.
  useEffect(() => {
    dialogRef.current?.querySelector('.app-settings-nav .is-active')?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [mounted, section]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, open]);

  if (!mounted) return null;

  const activeSurfaceOption =
    SURFACE_THEME_OPTIONS.find((item) => item.id === prefs.surfaceTone) ??
    SURFACE_THEME_OPTIONS[0];
  const activeSheetOption =
    SHEET_STYLE_OPTIONS.find((item) => item.id === prefs.defaultSheetStyle) ??
    SHEET_STYLE_OPTIONS[0];
  const typingSuppressed = prefs.motionLevel === 'minimal' || prefs.motionLevel === 'calm';

  const renderNavIcon = (id: AppSettingsSection) => {
    switch (id) {
      case 'appearance':
        return <SunIcon size={14} />;
      case 'editor':
        return <TypeIcon size={14} />;
      case 'ai':
        return <SparklesIcon size={14} />;
      case 'motion':
        return <ZapIcon size={14} />;
      case 'sidebar':
        return <SidebarIcon size={14} />;
      case 'privacy':
        return <ShieldIcon size={14} />;
      case 'myday':
        return <TodayIcon size={14} />;
      case 'media':
        return <ImageIcon size={14} />;
      case 'data':
        return <MonitorIcon size={14} />;
      case 'shortcuts':
        return <CommandIcon size={14} />;
    }
  };

  return (
    <div
      className="page-settings-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="app-settings-modal"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="Configurações do aplicativo pore."
      >
        <div className="app-settings-head">
          <div className="app-settings-head-title">
            <h2>Configurações do pore.</h2>
            <span>Deixe o pore. do seu jeito: cores, navegação, escrita, movimento e dados</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fechar configurações"
          >
            <CloseIcon size={16} />
          </button>
        </div>

        <div className="app-settings-shell">
          <nav className="app-settings-nav" aria-label="Categorias de configurações">
            {SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`app-settings-nav-btn${section === item.id ? ' is-active' : ''}`}
                onClick={() => { setQuery(''); setSection(item.id); }}
              >
                {renderNavIcon(item.id)}
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="app-settings-content">
            <input type="search" aria-label="Buscar configuração" placeholder="Buscar configuração…"
              className="app-settings-search"
              value={query} onChange={event => setQuery(event.target.value)} />
            {query.trim() ? (
              <div className="page-settings-body">
                {!matches.length && <p role="status">Nenhuma configuração encontrada.</p>}
                {matches.map(([id, settingId, title]) => (
                  <button
                    type="button"
                    className="app-settings-nav-btn"
                    key={settingId}
                    onClick={() => jumpToSetting(id, settingId)}
                  >
                    {renderNavIcon(id)} {title}
                  </button>
                ))}
              </div>
            ) : (
              <>
            {section === 'appearance' && (
              <div className="page-settings-body">
                <div className="app-settings-preview" aria-label="Prévia da aparência">
                  <span className="app-settings-preview-title">Prévia do pore.</span>
                  <span className="app-settings-preview-body">
                    Assim ficam títulos, texto de apoio e destaques com as escolhas abaixo.
                  </span>
                  <span className="app-settings-preview-meta">
                    <span className="app-settings-preview-chip">#ideias</span>
                    <span>Editado agora</span>
                  </span>
                </div>
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('theme')}`} {...settingRowProps('theme')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Tema do aplicativo</span>
                      <span className="page-settings-row-sub">
                        {prefs.themePreference === 'system'
                          ? `Automático (${prefs.theme === 'dark' ? 'Escuro' : 'Claro'})`
                          : prefs.theme === 'dark'
                            ? 'Modo escuro ativo'
                            : 'Modo claro ativo'}
                      </span>
                    </div>
                    <SegmentedControl<ThemePreference>
                      options={[
                        { value: 'light', label: 'Claro' },
                        { value: 'dark', label: 'Escuro' },
                        { value: 'system', label: 'Sistema' },
                      ]}
                      value={prefs.themePreference}
                      onChange={(nextPref) => onChangeThemePreference(nextPref)}
                      ariaLabel="Tema do aplicativo"
                    />
                  </div>

                  <div className={`page-settings-row page-settings-row--stacked${hitClass('surfaceTone')}`} {...settingRowProps('surfaceTone')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Paleta de cores</span>
                      <span className="page-settings-row-sub">
                        {activeSurfaceOption.label} · {activeSurfaceOption.desc}
                      </span>
                    </div>
                    <div
                      className="theme-swatch-grid"
                      role="group"
                      aria-label="Paleta de cores do aplicativo"
                    >
                      {SURFACE_THEME_OPTIONS.map((opt) => {
                        const swatch = prefs.theme === 'dark' ? opt.dark : opt.light;
                        const active = prefs.surfaceTone === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`theme-swatch-card${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            title={`${opt.label} — ${opt.desc}`}
                            onClick={(e) => {
                              const origin = { x: e.clientX, y: e.clientY };
                              if (onChangeSurfaceTone) {
                                onChangeSurfaceTone(opt.id, origin);
                              } else {
                                onUpdatePrefs({ surfaceTone: opt.id });
                              }
                            }}
                          >
                            <span
                              className="theme-swatch-window"
                              style={{
                                backgroundColor: swatch.bg,
                                borderColor: swatch.border,
                              }}
                              aria-hidden="true"
                            >
                              <span
                                className="theme-swatch-sidebar"
                                style={{
                                  backgroundColor: swatch.sidebar,
                                  borderRightColor: swatch.border,
                                }}
                              />
                              <span className="theme-swatch-lines">
                                <span
                                  className="theme-swatch-line theme-swatch-line--title"
                                  style={{ backgroundColor: swatch.accent }}
                                />
                                <span
                                  className="theme-swatch-line"
                                  style={{ backgroundColor: swatch.ink, opacity: 0.45 }}
                                />
                                <span
                                  className="theme-swatch-line theme-swatch-line--short"
                                  style={{ backgroundColor: swatch.ink, opacity: 0.28 }}
                                />
                              </span>
                            </span>
                            <span className="theme-swatch-label">{opt.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className={`page-settings-row page-settings-row--stacked${hitClass('iconAccent')}`} {...settingRowProps('iconAccent')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Cor de destaque</span>
                      <span className="page-settings-row-sub">
                        {prefs.iconAccent === 'custom'
                          ? `Sua cor · ${prefs.customAccent}`
                          : `${(ICON_ACCENT_OPTIONS.find((x) => x.id === prefs.iconAccent) ?? ICON_ACCENT_OPTIONS[0]).label} · ${(ICON_ACCENT_OPTIONS.find((x) => x.id === prefs.iconAccent) ?? ICON_ACCENT_OPTIONS[0]).desc}`}
                      </span>
                    </div>
                    <div className="icon-accent-pills" role="group" aria-label="Cor de destaque dos ícones">
                      {ICON_ACCENT_OPTIONS.map((opt) => {
                        const active = prefs.iconAccent === opt.id;
                        const themeSurfaceColor =
                          SURFACE_DEFAULT_ICON_ACCENT[prefs.surfaceTone] ?? SURFACE_DEFAULT_ICON_ACCENT.pure;
                        const dotColor =
                          opt.id === 'theme'
                            ? prefs.theme === 'dark'
                              ? themeSurfaceColor.dark
                              : themeSurfaceColor.light
                            : prefs.theme === 'dark'
                              ? opt.dark
                              : opt.light;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`icon-accent-pill${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            title={`${opt.label} — ${opt.desc}`}
                            onClick={() => onUpdatePrefs({ iconAccent: opt.id })}
                          >
                            <span
                              className="icon-accent-dot"
                              style={{ backgroundColor: dotColor }}
                              aria-hidden="true"
                            />
                            <span>{opt.label}</span>
                          </button>
                        );
                      })}
                      <label
                        className={`icon-accent-pill icon-accent-pill--custom${prefs.iconAccent === 'custom' ? ' is-active' : ''}`}
                        title="Escolher qualquer cor"
                      >
                        <span
                          className="icon-accent-dot"
                          style={{ backgroundColor: prefs.customAccent }}
                          aria-hidden="true"
                        />
                        <span>Sua cor</span>
                        <input
                          type="color"
                          className="icon-accent-custom-input"
                          aria-label="Escolher cor de destaque personalizada"
                          value={prefs.customAccent}
                          onClick={() => {
                            if (prefs.iconAccent !== 'custom') onUpdatePrefs({ iconAccent: 'custom' });
                          }}
                          onChange={(e) => {
                            const hex = normalizeHexColor(e.target.value);
                            if (hex) onUpdatePrefs({ iconAccent: 'custom', customAccent: hex });
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  {isPhone && (
                    <div className={`page-settings-row${hitClass('widgetColors')}`} {...settingRowProps('widgetColors')}>
                      <div className="page-settings-row-info">
                        <span className="page-settings-row-title">Cor dos widgets</span>
                        <span className="page-settings-row-sub">
                          {prefs.widgetColors === 'app'
                            ? 'Na tela inicial, a mesma paleta e destaque daqui. Precisa do Android 12'
                            : 'Na tela inicial, claros ou escuros como o celular estiver'}
                        </span>
                      </div>
                      <SegmentedControl<WidgetColorSource>
                        options={[
                          { value: 'device', label: 'Do aparelho' },
                          { value: 'app', label: 'Do pore.' },
                        ]}
                        value={prefs.widgetColors}
                        onChange={(widgetColors) => onUpdatePrefs({ widgetColors })}
                        ariaLabel="Cor dos widgets"
                      />
                    </div>
                  )}

                  <div className={`page-settings-row${hitClass('uiFont')}`} {...settingRowProps('uiFont')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Fonte da interface</span>
                      <span className="page-settings-row-sub">
                        Menus, barra lateral e cartões
                      </span>
                    </div>
                    <select
                      className="page-settings-select-inline"
                      value={prefs.uiFont}
                      aria-label="Fonte da interface"
                      onChange={(e) => onUpdatePrefs({ uiFont: e.target.value as EditorFont })}
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={`page-settings-row${hitClass('uiDensity')}`} {...settingRowProps('uiDensity')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Densidade visual</span>
                      <span className="page-settings-row-sub">
                        Espaçamento de menus e listas
                      </span>
                    </div>
                    <SegmentedControl<UiDensity>
                      options={[
                        { value: 'compact', label: 'Compacta' },
                        { value: 'comfortable', label: 'Padrão' },
                        { value: 'spacious', label: 'Ampla' },
                      ]}
                      value={prefs.uiDensity}
                      onChange={(uiDensity) => onUpdatePrefs({ uiDensity })}
                      ariaLabel="Densidade visual"
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('reduceTransparency')}`} {...settingRowProps('reduceTransparency')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Superfícies sólidas</span>
                      <span className="page-settings-row-sub">
                        Menus e janelas sem efeito de vidro desfocado
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.reduceTransparency}
                      aria-label="Alternar superfícies sólidas"
                      className={`pore-switch${prefs.reduceTransparency ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ reduceTransparency: !prefs.reduceTransparency })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>
                </div>

                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('resetVisual')}`} {...settingRowProps('resetVisual')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Restaurar aparência padrão</span>
                      <span className="page-settings-row-sub">
                        Volta tema, cores, fonte da interface e densidade para o padrão; privacidade e notas não mudam
                      </span>
                    </div>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      disabled={readOnly}
                      title={readOnly ? 'Indisponível em aba somente leitura' : undefined}
                      onClick={() => {
                        if (readOnly) return;
                        if (onResetVisualPrefs) onResetVisualPrefs();
                        else onResetPrefs();
                        onNotify('Aparência padrão restaurada');
                      }}
                    >
                      <span>Restaurar aparência</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {section === 'editor' && (
              <div className="page-settings-body">
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('viewMode')}`} {...settingRowProps('viewMode')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Modo padrão das notas</span>
                      <span className="page-settings-row-sub">
                        Visualização ao abrir páginas livres
                      </span>
                    </div>
                    <SegmentedControl<ViewMode>
                      options={[
                        { value: 'blocks', label: 'Escrever' },
                        { value: 'markdown', label: 'Markdown' },
                      ]}
                      value={prefs.viewMode}
                      onChange={(viewMode) => onUpdatePrefs({ viewMode })}
                      ariaLabel="Modo padrão de visualização"
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('font')}`} {...settingRowProps('font')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Fonte padrão das notas</span>
                      <span className="page-settings-row-sub">
                        Páginas sem fonte individual usam esta
                      </span>
                    </div>
                    <select
                      className="page-settings-select-inline"
                      value={prefs.font}
                      aria-label="Fonte padrão das notas"
                      onChange={(e) => onUpdatePrefs({ font: e.target.value as EditorFont })}
                    >
                      {FONT_OPTIONS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label} ({f.category})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className={`page-settings-row${hitClass('fontSize')}`} {...settingRowProps('fontSize')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Tamanho do texto</span>
                      <span className="page-settings-row-sub">Escala global (13px–24px)</span>
                    </div>
                    <div className="app-settings-slider-group">
                      <input
                        type="range"
                        min={13}
                        max={24}
                        step={1}
                        value={prefs.fontSize}
                        aria-label="Tamanho base do texto"
                        className="pore-range"
                        onChange={(e) => onUpdatePrefs({ fontSize: Number(e.target.value) })}
                      />
                      <span className="app-settings-readout">{prefs.fontSize}px</span>
                    </div>
                  </div>

                  <div className={`page-settings-row${hitClass('lineHeight')}`} {...settingRowProps('lineHeight')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Altura de linha</span>
                      <span className="page-settings-row-sub">Ritmo vertical da leitura</span>
                    </div>
                    <SegmentedControl<EditorLineHeight>
                      options={[
                        { value: 'compact', label: 'Firme' },
                        { value: 'relaxed', label: 'Conforto' },
                        { value: 'airy', label: 'Ampla' },
                      ]}
                      value={prefs.lineHeight}
                      onChange={(lineHeight) => onUpdatePrefs({ lineHeight })}
                      ariaLabel="Altura de linha do editor"
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('defaultPageWidth')}`} {...settingRowProps('defaultPageWidth')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Largura padrão das páginas</span>
                      <span className="page-settings-row-sub">
                        Usada quando a página não define outra
                      </span>
                    </div>
                    <SegmentedControl<PageWidth>
                      options={[
                        { value: 'normal', label: 'Padrão' },
                        { value: 'wide', label: 'Larga' },
                        { value: 'full', label: 'Cheia' },
                      ]}
                      value={prefs.defaultPageWidth}
                      onChange={(defaultPageWidth) => onUpdatePrefs({ defaultPageWidth })}
                      ariaLabel="Largura padrão das páginas"
                    />
                  </div>

                  <div className={`page-settings-row page-settings-row--stacked${hitClass('defaultSheetStyle')}`} {...settingRowProps('defaultSheetStyle')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Estilo padrão da folha</span>
                      <span className="page-settings-row-sub">
                        {activeSheetOption.label} · {activeSheetOption.desc}
                      </span>
                    </div>
                    <div
                      className="sheet-style-grid"
                      role="group"
                      aria-label="Estilo padrão da folha"
                    >
                      {SHEET_STYLE_OPTIONS.map((opt) => {
                        const active = prefs.defaultSheetStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            className={`sheet-style-card${active ? ' is-active' : ''}`}
                            aria-pressed={active}
                            title={`${opt.label} — ${opt.desc}`}
                            onClick={() =>
                              onUpdatePrefs({ defaultSheetStyle: opt.id as SheetStyle })
                            }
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
                </div>

                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('wordGoal')}`} {...settingRowProps('wordGoal')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Meta de palavras</span>
                      <span className="page-settings-row-sub">
                        {prefs.wordGoal > 0
                          ? `Meta ativa: ${prefs.wordGoal} palavras por nota (exibida no rodapé)`
                          : 'Defina uma meta diária ou por texto (exibida no rodapé)'}
                      </span>
                    </div>
                    <SegmentedControl
                      options={WORD_GOALS}
                      value={String(prefs.wordGoal)}
                      ariaLabel="Meta de palavras"
                      role="group"
                      onChange={(goal) => onUpdatePrefs({ wordGoal: Number(goal) })}
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('spellCheck')}`} {...settingRowProps('spellCheck')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Corretor ortográfico</span>
                      <span className="page-settings-row-sub">
                        Sublinhado do sistema e sugestões locais
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.spellCheck}
                      aria-label="Alternar corretor ortográfico"
                      className={`pore-switch${prefs.spellCheck ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ spellCheck: !prefs.spellCheck })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('spellLang')}`} {...settingRowProps('spellLang')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Idioma do corretor</span>
                      <span className="page-settings-row-sub">
                        Define o atributo de idioma para o sistema e extensões
                      </span>
                    </div>
                    <select
                      className="page-settings-select-inline"
                      value={prefs.spellLang}
                      aria-label="Idioma do corretor ortográfico"
                      onChange={(e) =>
                        onUpdatePrefs({ spellLang: e.target.value as SpellCheckLanguage })
                      }
                    >
                      <option value="pt-BR">Português (Brasil)</option>
                      <option value="en-US">English (US)</option>
                      <option value="es-ES">Español</option>
                      <option value="auto">Automático do sistema</option>
                    </select>
                  </div>

                  <div className={`page-settings-row${hitClass('onlineGrammar')}`} {...settingRowProps('onlineGrammar')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Revisão automática online</span>
                      <span className="page-settings-row-sub">
                        {!prefs.spellCheck
                          ? 'Ative o corretor ortográfico acima para usar a revisão automática online.'
                          : 'Envia trechos do editor ao LanguageTool enquanto você escreve. Desativada com PIN ou em tela dividida.'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-label="Revisão automática online"
                      aria-checked={prefs.spellCheck && prefs.onlineGrammar}
                      disabled={!prefs.spellCheck}
                      className={`pore-switch${prefs.spellCheck && prefs.onlineGrammar ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ onlineGrammar: !prefs.onlineGrammar })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('blockExtensionsOnLockedNotes')}`} {...settingRowProps('blockExtensionsOnLockedNotes')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">
                        Bloquear extensões em páginas com PIN
                      </span>
                      <span className="page-settings-row-sub">
                        Impede que extensões externas na nuvem (QuillBot, Grammarly, LanguageTool)
                        leiam notas protegidas por senha
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.blockExtensionsOnLockedNotes}
                      aria-label="Bloquear extensões em páginas protegidas por PIN"
                      className={`pore-switch${
                        prefs.blockExtensionsOnLockedNotes ? ' is-on' : ''
                      }`}
                      onClick={() =>
                        onUpdatePrefs({
                          blockExtensionsOnLockedNotes: !prefs.blockExtensionsOnLockedNotes,
                        })
                      }
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('showFormatToolbar')}`} {...settingRowProps('showFormatToolbar')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Barra de formatação</span>
                      <span className="page-settings-row-sub">
                        Atalhos de estilo e blocos no topo do editor
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.showFormatToolbar}
                      aria-label="Alternar barra de formatação"
                      className={`pore-switch${prefs.showFormatToolbar ? ' is-on' : ''}`}
                      onClick={() =>
                        onUpdatePrefs({ showFormatToolbar: !prefs.showFormatToolbar })
                      }
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('showFooterBar')}`} {...settingRowProps('showFooterBar')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Barra inferior de status</span>
                      <span className="page-settings-row-sub">
                        Contagem de palavras, fonte e exportação rápida
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.showFooterBar}
                      aria-label="Alternar barra inferior"
                      className={`pore-switch${prefs.showFooterBar ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ showFooterBar: !prefs.showFooterBar })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('dimChromeWhenTyping')}`} {...settingRowProps('dimChromeWhenTyping')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Foco suave ao digitar</span>
                      <span className="page-settings-row-sub">
                        Esmaece as barras enquanto você escreve
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.dimChromeWhenTyping}
                      aria-label="Alternar foco suave ao digitar"
                      className={`pore-switch${prefs.dimChromeWhenTyping ? ' is-on' : ''}`}
                      onClick={() =>
                        onUpdatePrefs({ dimChromeWhenTyping: !prefs.dimChromeWhenTyping })
                      }
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>
                </div>
              </div>
            )}

            {section === 'motion' && (
              <div className="page-settings-body">
                <h4 className="app-settings-subhead">Movimento e cursor</h4>
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('motionLevel')}`} {...settingRowProps('motionLevel')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Animações</span>
                      <span className="page-settings-row-sub">
                        {prefs.motionLevel === 'fluid'
                          ? 'Física de molas: tudo segue o toque e assenta suave'
                          : prefs.motionLevel === 'calm'
                            ? 'Só esmaecimentos curtos, sem movimento'
                            : prefs.motionLevel === 'snappy'
                              ? 'As mesmas molas, mais firmes e rápidas'
                              : 'Tudo aparece na hora'}
                      </span>
                    </div>
                    <SegmentedControl<MotionLevel>
                      options={[
                        { value: 'fluid', label: 'Fluida' },
                        { value: 'calm', label: 'Calma' },
                        { value: 'snappy', label: 'Rápida' },
                        { value: 'minimal', label: 'Nenhuma' },
                      ]}
                      value={prefs.motionLevel}
                      onChange={(motionLevel) => onUpdatePrefs({ motionLevel })}
                      ariaLabel="Animações"
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('caretAccent')}`} {...settingRowProps('caretAccent')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Cursor na cor de destaque</span>
                      <span className="page-settings-row-sub">
                        O cursor de texto usa a cor escolhida em Aparência
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.caretAccent}
                      aria-label="Alternar cursor na cor de destaque"
                      className={`pore-switch${prefs.caretAccent ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ caretAccent: !prefs.caretAccent })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('typingAnimation')}`} {...settingRowProps('typingAnimation')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Animação de digitação</span>
                      <span className="page-settings-row-sub">
                        {typingSuppressed
                          ? `Pausada enquanto Animações estiver em “${prefs.motionLevel === 'minimal' ? 'Nenhuma' : 'Calma'}”`
                          : 'O texto se move enquanto você escreve'}
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      disabled={typingSuppressed}
                      aria-checked={!typingSuppressed && prefs.typingAnimation}
                      aria-label="Alternar animação de digitação"
                      className={`pore-switch${!typingSuppressed && prefs.typingAnimation ? ' is-on' : ''}`}
                      onClick={() =>
                        onUpdatePrefs({ typingAnimation: !prefs.typingAnimation })
                      }
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  {prefs.typingAnimation && !typingSuppressed && (
                    <div className={`page-settings-row${hitClass('typingAnimationStyle')}`} {...settingRowProps('typingAnimationStyle')}>
                      <div className="page-settings-row-info">
                        <span className="page-settings-row-title">O que se move</span>
                        <span className="page-settings-row-sub">
                          {prefs.typingAnimationStyle === 'comet'
                            ? 'As letras nascem na cor de destaque e o cursor deixa rastro'
                            : 'Só o cursor desliza; as letras aparecem na hora'}
                        </span>
                      </div>
                      <SegmentedControl<TypingAnimationStyle>
                        options={[
                          { value: 'comet', label: 'Letras e cursor' },
                          { value: 'glide', label: 'Só o cursor' },
                        ]}
                        value={prefs.typingAnimationStyle}
                        onChange={(typingAnimationStyle) =>
                          onUpdatePrefs({ typingAnimationStyle })
                        }
                        ariaLabel="O que se move ao digitar"
                      />
                    </div>
                  )}
                </div>

                <h4 className="app-settings-subhead">Som</h4>
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('keySound')}`} {...settingRowProps('keySound')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Som das teclas</span>
                      <span className="page-settings-row-sub">
                        Toca a cada tecla nos campos de texto do pore.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.keySound}
                      aria-label="Alternar som das teclas"
                      className={`pore-switch${prefs.keySound ? ' is-on' : ''}`}
                      onClick={() => {
                        if (!prefs.keySound) previewKeySound(prefs.keySoundPack, prefs.keySoundVolume);
                        onUpdatePrefs({ keySound: !prefs.keySound });
                      }}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  {prefs.keySound && (
                    <>
                      <div className={`page-settings-row page-settings-row--stacked${hitClass('keySoundPack')}`} {...settingRowProps('keySoundPack')}>
                        <div className="page-settings-row-info">
                          <span className="page-settings-row-title">Tipo de som</span>
                          <span className="page-settings-row-sub">
                            {KEY_SOUND_PACKS.find((pack) => pack.id === prefs.keySoundPack)?.about}
                          </span>
                        </div>
                        <div className="app-settings-chips" role="radiogroup" aria-label="Tipo de som">
                          {KEY_SOUND_PACKS.map((pack) => (
                            <button
                              key={pack.id}
                              type="button"
                              role="radio"
                              aria-checked={prefs.keySoundPack === pack.id}
                              className={`app-settings-chip${prefs.keySoundPack === pack.id ? ' is-on' : ''}`}
                              onClick={() => {
                                previewKeySound(pack.id, prefs.keySoundVolume);
                                onUpdatePrefs({ keySoundPack: pack.id });
                              }}
                            >
                              {pack.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className={`page-settings-row${hitClass('keySoundVolume')}`} {...settingRowProps('keySoundVolume')}>
                        <div className="page-settings-row-info">
                          <span className="page-settings-row-title">Volume das teclas</span>
                          <span className="page-settings-row-sub">Além do volume do aparelho</span>
                        </div>
                        <div className="app-settings-slider-group">
                          <input
                            type="range"
                            min={5}
                            max={100}
                            step={5}
                            value={prefs.keySoundVolume}
                            aria-label="Volume das teclas"
                            className="pore-range"
                            onChange={(e) => onUpdatePrefs({ keySoundVolume: Number(e.target.value) })}
                            onPointerUp={() => previewKeySound(prefs.keySoundPack, prefs.keySoundVolume)}
                            onKeyUp={() => previewKeySound(prefs.keySoundPack, prefs.keySoundVolume)}
                          />
                          <span className="app-settings-readout">{prefs.keySoundVolume}%</span>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {section === 'sidebar' && (
              <div className="page-settings-body">
                {isNarrowViewport && (
                  <p className="app-settings-context-note" role="note">
                    Opções da barra de ícones, abas e largura lateral aplicam-se em telas maiores / desktop.
                  </p>
                )}
                <h4 className="app-settings-subhead">Barra de ícones</h4>
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('railLabels')}`} {...settingRowProps('railLabels')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Nomes sob os ícones</span>
                      <span className="page-settings-row-sub">
                        Mostra “Hoje”, “Agenda”, “Buscar”… abaixo de cada ícone
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.railLabels}
                      aria-label="Alternar nomes sob os ícones"
                      className={`pore-switch${prefs.railLabels ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ railLabels: !prefs.railLabels })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row page-settings-row--stacked${hitClass('railHidden')}`} {...settingRowProps('railHidden')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Itens da barra de ícones</span>
                      <span className="page-settings-row-sub">
                        Os atalhos de teclado continuam funcionando para os itens escondidos
                      </span>
                    </div>
                    <VisibilityChips<RailItem>
                      options={RAIL_ITEM_OPTIONS.filter(({ id }) => id !== 'cofre' || hasCofre)}
                      hidden={prefs.railHidden}
                      label="Itens visíveis na barra de ícones"
                      onChange={(railHidden) => onUpdatePrefs({ railHidden })}
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('railBadge')}`} {...settingRowProps('railBadge')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Contador do Meu Dia</span>
                      <span className="page-settings-row-sub">
                        Número de pendências sobre o ícone de Meu Dia
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.railBadge}
                      aria-label="Alternar contador do Meu Dia"
                      className={`pore-switch${prefs.railBadge ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ railBadge: !prefs.railBadge })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>
                </div>

                <h4 className="app-settings-subhead">Páginas e abas</h4>
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('showTabsBar')}`} {...settingRowProps('showTabsBar')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Barra de abas abertas</span>
                      <span className="page-settings-row-sub">
                        Alternar páginas abertas e abrir lado a lado
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.showTabsBar}
                      aria-label="Alternar barra de abas abertas"
                      className={`pore-switch${prefs.showTabsBar ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ showTabsBar: !prefs.showTabsBar })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('startupView')}`} {...settingRowProps('startupView')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Ao iniciar o pore.</span>
                      <span className="page-settings-row-sub">
                        Tela exibida ao abrir o aplicativo
                      </span>
                    </div>
                    <SegmentedControl<StartupView>
                      options={[
                        { value: 'last', label: 'Última nota' },
                        { value: 'myday', label: 'Meu Dia' },
                        { value: 'new', label: 'Nova nota' },
                      ]}
                      value={prefs.startupView}
                      onChange={(startupView) => onUpdatePrefs({ startupView })}
                      ariaLabel="Tela inicial ao abrir"
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('sidebarWidth')}`} {...settingRowProps('sidebarWidth')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Largura da barra lateral</span>
                      <span className="page-settings-row-sub">
                        <button
                          type="button"
                          className="page-settings-inline-link"
                          onClick={() => onUpdatePrefs({ sidebarWidth: 268 })}
                        >
                          Restaurar padrão (268px)
                        </button>
                      </span>
                    </div>
                    <div className="app-settings-slider-group">
                      <input
                        type="range"
                        min={220}
                        max={380}
                        step={4}
                        value={prefs.sidebarWidth}
                        aria-label="Largura da barra lateral"
                        className="pore-range"
                        onChange={(e) =>
                          onUpdatePrefs({ sidebarWidth: Number(e.target.value) })
                        }
                      />
                      <span className="app-settings-readout">{prefs.sidebarWidth}px</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {section === 'myday' && (
              <div className="page-settings-body">
                <div className="page-settings-card">
                  <div className={`page-settings-row page-settings-row--stacked${hitClass('myDayHidden')}`} {...settingRowProps('myDayHidden')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Cartões do Meu Dia</span>
                      <span className="page-settings-row-sub">
                        Escolha o que aparece na visão de hoje. Cartões vazios já ficam ocultos.
                      </span>
                    </div>
                    <VisibilityChips<MyDaySection>
                      options={MY_DAY_SECTION_OPTIONS}
                      hidden={prefs.myDayHidden}
                      label="Cartões visíveis no Meu Dia"
                      onChange={(myDayHidden) => onUpdatePrefs({ myDayHidden })}
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('myDayStartup')}`} {...settingRowProps('myDayStartup')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Tela inicial ao abrir</span>
                      <span className="page-settings-row-sub">
                        {prefs.startupView === 'myday'
                          ? 'O pore. já abre direto no Meu Dia'
                          : prefs.startupView === 'new'
                            ? 'Atual: abrir em uma nova nota'
                            : 'Atual: reabrir a última nota'}
                      </span>
                    </div>
                    {prefs.startupView !== 'myday' ? (
                      <button
                        type="button"
                        className="spec-ghost-btn"
                        onClick={() => onUpdatePrefs({ startupView: 'myday' })}
                      >
                        <span>Abrir no Meu Dia</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="spec-ghost-btn"
                        onClick={() => jumpToSetting('sidebar', 'startupView')}
                      >
                        <span>Alterar em Navegação</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}

            {section === 'privacy' && (
              <div className="page-settings-body">
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('autoLockMinutes')}`} {...settingRowProps('autoLockMinutes')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Trava automática (PIN / Senha)</span>
                      <span className="page-settings-row-sub">
                        Bloqueia páginas protegidas após inatividade
                      </span>
                    </div>
                    <SegmentedControl
                      options={AUTO_LOCKS}
                      value={String(prefs.autoLockMinutes)}
                      ariaLabel="Trava automática"
                      role="group"
                      onChange={(minutes) => onUpdatePrefs({ autoLockMinutes: Number(minutes) })}
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('lockOnHide')}`} {...settingRowProps('lockOnHide')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Trancar ao sair da aba</span>
                      <span className="page-settings-row-sub">
                        Protege {hasCofre ? 'as páginas e o Cofre ' : ''}imediatamente ao trocar de janela
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={prefs.lockOnHide}
                      aria-label="Trancar páginas protegidas ao sair da aba"
                      className={`pore-switch${prefs.lockOnHide ? ' is-on' : ''}`}
                      onClick={() => onUpdatePrefs({ lockOnHide: !prefs.lockOnHide })}
                    >
                      <span className="pore-switch-thumb" />
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('vaultSession')}`} {...settingRowProps('vaultSession')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Páginas protegidas</span>
                      <span className="page-settings-row-sub">
                        {stats.unlockedProtectedCount === 0
                          ? 'Nenhuma página protegida aberta no momento'
                          : `${stats.unlockedProtectedCount} ${
                              stats.unlockedProtectedCount === 1
                                ? 'página protegida aberta'
                                : 'páginas protegidas abertas'
                            }`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      disabled={stats.unlockedProtectedCount === 0}
                      onClick={() => {
                        onLockAll();
                        onClose();
                      }}
                    >
                      <span>Trancar todas</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {section === 'data' && (
              <div className="page-settings-body">
                <div
                  className={`page-settings-card${hitClass('googleAccount')}`}
                  {...settingRowProps('googleAccount')}
                >
                  <button
                    type="button"
                    className="cascade-item google-row"
                    onClick={() => {
                      onClose();
                      onOpenDesktopSync();
                    }}
                  >
                    <img src="/google-g.svg" alt="" />
                    <span>{signedInAs ? 'Sua conta' : 'Entrar com o Google'}</span>
                    <span className="cascade-item-hint">{signedInAs ?? 'Notas iguais no PC e no celular'}</span>
                  </button>
                </div>

                <div className={`page-settings-card${hitClass('dataSync')}`} {...settingRowProps('dataSync')}>
                  <div className="app-settings-stats-grid">
                    <div className="app-settings-stat">
                      <strong>{stats.activeCount}</strong>
                      <span>Páginas ativas</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{stats.folderCount}</strong>
                      <span>Pastas</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{stats.archivedCount}</strong>
                      <span>Arquivadas</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{stats.trashedCount}</strong>
                      <span>Na lixeira</span>
                    </div>
                  </div>
                </div>

                <div className="page-settings-card">
                  <button
                    type="button"
                    className="cascade-item"
                    onClick={() => {
                      onClose();
                      onExportBackup();
                    }}
                  >
                    <DownloadIcon size={14} />
                    <span>Exportar backup completo (.zip / .pore / .json)</span>
                  </button>

                  {!readOnly && (
                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() => {
                        onClose();
                        onImportBackup();
                      }}
                    >
                      <UploadIcon size={14} />
                      <span>Importar backup (.json / .zip / .pore)</span>
                    </button>
                  )}

                  {!readOnly && onImportProject && (
                    <button
                      type="button"
                      className={`cascade-item${hitClass('importProject')}`}
                      {...settingRowProps('importProject')}
                      onClick={() => {
                        onClose();
                        onImportProject();
                      }}
                    >
                      <UploadIcon size={14} />
                      <span>Importar projeto (.json / .zip / .poreproject)</span>
                    </button>
                  )}

                  {!readOnly && onImportVault && (
                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() => {
                        onClose();
                        onImportVault();
                      }}
                    >
                      <UploadIcon size={14} />
                      <span>Importar cofre Obsidian / Notion (.zip, .md, .csv)</span>
                    </button>
                  )}

                  {/* The phone's WebView has no folder to mirror to. */}
                  {!isAndroidAppRuntime() && (
                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() => {
                        onClose();
                        onOpenDesktopSync();
                      }}
                    >
                      <MonitorIcon size={14} />
                      <span>Espelhar numa pasta do computador</span>
                    </button>
                  )}

                  {pwaCanInstall ? (
                    <button
                      type="button"
                      className="cascade-item"
                      onClick={() => {
                        onClose();
                        onInstallPwa();
                      }}
                    >
                      <SmartphoneIcon size={14} />
                      <span>Instalar pore. como aplicativo (PWA)</span>
                    </button>
                  ) : (
                    <div className="sidebar-pwa-status">
                      <SmartphoneIcon size={12} />
                      <span>
                        {pwaInstalled
                          ? 'Instalado como aplicativo'
                          : 'Pronto para uso offline no desktop e navegador'}
                      </span>
                    </div>
                  )}

                  {!readOnly && stats.trashedCount > 0 && (
                    <button
                      type="button"
                      className="cascade-item cascade-item--danger"
                      onClick={onEmptyTrash}
                    >
                      <TrashIcon size={14} />
                      <span>Esvaziar lixeira ({stats.trashedCount})</span>
                    </button>
                  )}
                </div>

                <h4 className="app-settings-subhead">Configurações</h4>
                <div className="page-settings-card">
                  <div className={`page-settings-row${hitClass('exportPrefs')}`} {...settingRowProps('exportPrefs')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Exportar configurações</span>
                      <span className="page-settings-row-sub">
                        Salva preferências do aplicativo e do leitor num arquivo, para levar a outro aparelho
                      </span>
                    </div>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      onClick={() => {
                        const blob = new Blob([serializePrefs(prefs, loadReaderPrefs())], { type: 'application/json' });
                        void downloadBlob(blob, 'pore-configuracoes.json').then((ok) => {
                          onNotify(ok ? 'Configurações exportadas' : 'Não foi possível exportar as configurações');
                        });
                      }}
                    >
                      <span>Exportar</span>
                    </button>
                  </div>

                  <div className={`page-settings-row${hitClass('importPrefs')}`} {...settingRowProps('importPrefs')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Importar configurações</span>
                      <span className="page-settings-row-sub">
                        Aplica preferências do aplicativo e do leitor de um arquivo; suas notas não mudam
                      </span>
                    </div>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      disabled={readOnly}
                      title={readOnly ? 'Indisponível em aba somente leitura' : undefined}
                      onClick={() => {
                        if (readOnly) return;
                        prefsFileRef.current?.click();
                      }}
                    >
                      <span>Importar</span>
                    </button>
                    <input
                      ref={prefsFileRef}
                      type="file"
                      accept="application/json,.json"
                      hidden
                      disabled={readOnly}
                      onChange={async (e) => {
                        if (readOnly) return;
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;
                        const bundle = parsePrefsBundle(await file.text());
                        if (!bundle) {
                          onNotify('Esse arquivo não tem configurações do pore.');
                          return;
                        }
                        onUpdatePrefs({ ...bundle.prefs, onlineGrammar: false });
                        if (bundle.readerPrefs) saveReaderPrefs(bundle.readerPrefs);
                        onNotify(
                          bundle.readerPrefs
                            ? 'Configurações do app e do leitor importadas'
                            : 'Configurações importadas',
                        );
                      }}
                    />
                  </div>

                  <div className={`page-settings-row${hitClass('resetAllPrefs')}`} {...settingRowProps('resetAllPrefs')}>
                    <div className="page-settings-row-info">
                      <span className="page-settings-row-title">Restaurar todos os padrões</span>
                      <span className="page-settings-row-sub">
                        Reinicia aparência, navegação, escrita, movimento, privacidade e leitor; suas notas continuam intactas
                      </span>
                    </div>
                    <button
                      type="button"
                      className="spec-ghost-btn"
                      disabled={readOnly}
                      title={readOnly ? 'Indisponível em aba somente leitura' : undefined}
                      onClick={() => {
                        if (readOnly) return;
                        if (
                          !window.confirm(
                            'Restaurar todas as configurações (incluindo privacidade, navegação e leitor) para o padrão? Suas notas não serão alteradas.',
                          )
                        ) {
                          return;
                        }
                        onResetPrefs();
                        resetReaderPrefs();
                        onNotify('Todas as configurações foram restauradas para o padrão');
                      }}
                    >
                      <span>Restaurar tudo</span>
                    </button>
                  </div>
                </div>

                <h4 className={`app-settings-subhead${hitClass('mediaDiagnostics')}`} {...settingRowProps('mediaDiagnostics')}>Mídias e espaço</h4>
                <div className="page-settings-card">
                  <div className="app-settings-stats-grid">
                    <div className="app-settings-stat">
                      <strong>{mediaReport?.totalCount ?? 0}</strong>
                      <span>Arquivos salvos</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{formatFileSize(mediaReport?.totalBytes ?? 0)}</strong>
                      <span>Uso de mídia</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{formatFileSize(mediaReport?.imageBytes ?? 0)}</strong>
                      <span>Em imagens</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{mediaReport?.orphanCount ?? 0}</strong>
                      <span>Órfãs removíveis</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{formatFileSize(mediaReport?.audioVideoBytes ?? 0)}</strong>
                      <span>Áudio e vídeo</span>
                    </div>
                    <div className="app-settings-stat">
                      <strong>{formatFileSize(mediaReport?.docBytes ?? 0)}</strong>
                      <span>Documentos</span>
                    </div>
                  </div>
                  {mediaReport?.quotaUsedBytes !== undefined && mediaReport.quotaTotalBytes ? (
                    <div className="media-diag-quota">
                      Uso total do navegador: {formatFileSize(mediaReport.quotaUsedBytes)} de{' '}
                      {formatFileSize(mediaReport.quotaTotalBytes)}
                    </div>
                  ) : null}
                  {mediaReport && (
                    <div className="media-diag-quota" role="status">
                      {mediaReport.historyCount} versões no histórico.{' '}
                      {mediaReport.unsaid
                        ? 'Limpeza pausada: abra uma vez cada página com PIN, para o pore. saber que arquivos ela usa.'
                        : 'Arquivos usados no histórico e na lixeira são preservados.'}
                    </div>
                  )}
                </div>

                <div className="page-settings-card">
                  <div className="media-diag-toolbar">
                    <div className="activity-log-cats">
                      {(
                        [
                          ['all', 'Todas'],
                          ['image', 'Imagens'],
                          ['audio', 'Áudio/Vídeo'],
                          ['document', 'Docs'],
                          ['orphan', 'Órfãs'],
                        ] as const
                      ).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          className={`spec-chip${mediaFilter === id ? ' is-active' : ''}`}
                          aria-pressed={mediaFilter === id}
                          onClick={() => {
                            setMediaFilter(id);
                            setSelectedMedia(new Set());
                            setMediaPageSize(30);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    {!readOnly && mediaFilter === 'orphan' && !!mediaReport?.orphanCount && (
                      <button type="button" className="spec-chip"
                        disabled={mediaBusy || !selectedItems.length}
                        onClick={() => void removeSelectedMedia()}>
                        <TrashIcon size={12} />
                        <span>Excluir selecionados ({selectedItems.length} · {selectedSize})</span>
                      </button>
                    )}
                  </div>

                  {!mediaReport ? (
                    <div className="picker-empty" role="status">
                      {mediaBusy ? 'Analisando armazenamento de mídias…' : (
                        <button type="button" className="spec-chip" onClick={() => void loadMediaDiagnostics()}>
                          Falha ao analisar mídias. Tentar novamente
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="media-diag-list">
                      {visibleMedia.slice(0, mediaPageSize).map((item) => {
                          const firstNote = item.referencedByNotes[0];
                          return (
                            <div key={item.id} className="media-diag-row">
                              <div className="media-diag-thumb">
                                <MediaThumb item={item} />
                              </div>
                              <div className="media-diag-info">
                                <div className="media-diag-name">
                                  {item.name}
                                  {item.isOrphan && (
                                    <span className="media-diag-badge is-orphan">Órfã</span>
                                  )}
                                  {item.referencedInSnapshots && item.referencedByNotes.length === 0 && (
                                    <span className="media-diag-badge">No histórico</span>
                                  )}
                                </div>
                                <div className="media-diag-meta">
                                  {formatFileSize(item.size)} ·{' '}
                                  {firstNote
                                    ? `Usado em: ${firstNote.title}`
                                    : item.inLibrary
                                      ? 'Biblioteca (Galeria / Arquivos)'
                                      : item.inSystem
                                        ? 'Sistema (Finanças)'
                                        : item.encrypted
                                          ? 'Protegida em nota trancada'
                                          : 'Sem referência em notas'}
                                </div>
                              </div>
                              <div className="media-diag-actions">
                                {mediaFilter === 'orphan' && item.isOrphan && !readOnly && (
                                  <input type="checkbox" disabled={mediaBusy}
                                    aria-label={`Selecionar ${item.name} para excluir`}
                                    checked={selectedMedia.has(item.id)}
                                    onChange={() => setSelectedMedia(prev => {
                                      const next = new Set(prev);
                                      if (next.has(item.id)) next.delete(item.id);
                                      else next.add(item.id);
                                      return next;
                                    })} />
                                )}
                                {firstNote && onSelectNote && (
                                  <button
                                    type="button"
                                    className="spec-chip"
                                    onClick={() => {
                                      onSelectNote(firstNote.id);
                                      onClose();
                                    }}
                                  >
                                    Ir à nota
                                  </button>
                                )}
                                {firstNote && item.kind === 'image' && !item.encrypted && onEditMediaInNote && (
                                  <button
                                    type="button"
                                    className="spec-chip"
                                    onClick={() => {
                                      onClose();
                                      onEditMediaInNote(firstNote.id, item.src, item.name);
                                    }}
                                    title="Abrir no Estúdio de Imagem"
                                  >
                                    <CropIcon size={12} />
                                  </button>
                                )}
                                {(!item.encrypted || firstNote) && (
                                  <button
                                    type="button"
                                    className="spec-chip"
                                    onClick={() => void downloadMediaSrc(item.src, item.name)}
                                    aria-label={`Baixar ${item.name}`}
                                  >
                                    <DownloadIcon size={12} />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      {visibleMedia.length === 0 && (
                        <div className="picker-empty">Nenhum arquivo neste filtro.</div>
                      )}
                      {visibleMedia.length > mediaPageSize && (
                        <button type="button" className="spec-chip"
                          onClick={() => setMediaPageSize(limit => limit + 30)}>
                          Mostrar mais ({visibleMedia.length - mediaPageSize} restantes)
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className={hitClass('diagnostics').trim() || undefined} {...settingRowProps('diagnostics')}>
                  <DiagnosticsCard onNotify={onNotify} />
                </div>
              </div>
            )}

            {section === 'ai' && (
              <AiSettingsTab
                searchHit={highlightedSetting}
                onNotify={onNotify}
                onOpenAiStudio={
                  onOpenAiStudio
                    ? () => {
                        onClose();
                        onOpenAiStudio();
                      }
                    : undefined
                }
              />
            )}

            {section === 'shortcuts' && (
              <div className="page-settings-body">
                {isNarrowViewport && (
                  <p className="app-settings-context-note" role="note">
                    Atalhos de teclado disponíveis no desktop ou com teclado físico conectado.
                  </p>
                )}
                <div className={`page-settings-card${hitClass('shortcutsList')}`} {...settingRowProps('shortcutsList')}>
                  <div className="cascade-section-label">Atalhos de teclado</div>
                  <div className="app-settings-shortcuts">
                    {SHORTCUTS_LIST.map((s) => (
                      <div key={s.keys} className="app-settings-shortcut-row">
                        <span>{s.desc}</span>
                        <kbd>{s.keys}</kbd>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
