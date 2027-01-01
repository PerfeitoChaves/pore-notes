import {
  Suspense,
  forwardRef,
  lazy,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from 'react';
import { flushSync } from 'react-dom';

const InlineAiBar = lazy(() =>
  import('./InlineAiBar').then((m) => ({ default: m.InlineAiBar })),
);

type InlineAiAutoRun = { label: string; instruction: string };

type InlineAiAnchor =
  | { mode: 'selection'; blockId: string; start: number; end: number; line: string; autoRun?: InlineAiAutoRun }
  | { mode: 'group'; anchorBlockId: string; blockIds: string[]; text: string; autoRun?: InlineAiAutoRun }
  | { mode: 'block'; blockId: string; autoRun?: InlineAiAutoRun };

const SELECTION_AI_ITEMS: InlineAiAutoRun[] = [
  {
    label: 'Reescrever',
    instruction:
      'Reescreva o trecho selecionado com mais clareza, fluidez e naturalidade em português do Brasil, preservando o sentido original.',
  },
  {
    label: 'Resumir',
    instruction:
      'Resuma o trecho selecionado de forma bem concisa e direta, mantendo apenas a ideia central.',
  },
  {
    label: 'Explicar',
    instruction:
      'Explique o conteúdo do trecho selecionado de forma clara, simples e didática.',
  },
  {
    label: 'Corrigir',
    instruction:
      'Corrija ortografia, pontuação e gramática do trecho selecionado mantendo o estilo original.',
  },
  {
    label: 'Traduzir PT ↔ EN',
    instruction:
      'Se o trecho estiver em português, traduza naturalmente para inglês; se estiver em inglês ou outro idioma, traduza para português do Brasil.',
  },
];

const BLOCK_AI_ITEMS: InlineAiAutoRun[] = [
  {
    label: 'Reescrever',
    instruction:
      'Reescreva o conteúdo selecionado com mais clareza, organização e fluidez em português do Brasil.',
  },
  {
    label: 'Resumir',
    instruction:
      'Resuma o conteúdo selecionado em poucos pontos claros e objetivos em Markdown.',
  },
  {
    label: 'Explicar',
    instruction:
      'Explique de forma didática e acessível o conceito tratado no conteúdo selecionado.',
  },
  {
    label: 'Virar checklist',
    instruction:
      'Transforme o conteúdo selecionado em uma lista prática de tarefas em Markdown (`- [ ] ...`).',
  },
  {
    label: 'Organizar em tabela',
    instruction:
      'Organize os pontos do conteúdo selecionado em uma tabela Markdown clara e objetiva.',
  },
];
import {
  CALLOUT_KIND_OPTIONS,
  PAGE_COVER_OPTIONS,
} from '../data/appearanceCatalog';
import {
  HIGHLIGHT_COLORS,
  POSTIT_COLORS,
  TEXT_COLORS,
  UNDERLINE_STYLES,
} from '../data/mediaCatalog';
import { findAllFoldedMatches } from './NoteFindBar';
import { NOTE_TEMPLATES } from '../data/noteTemplates';
import { passageStart } from '../lib/aiAnswer';
import {
  applyFormatToLineContent,
  createBlockId,
  createDefaultCalloutBlock,
  createDefaultCodeBlock,
  createDefaultColumnsBlock,
  createDefaultPostitBlock,
  createDefaultPromptBlock,
  createDefaultTableBlock,
  createDefaultToggleBlock,
  blockContentOffsets,
  createEmptyLineBlock,
  createGifBlock,
  createLinkCardBlock,
  createSubpageBlock,
  parseContentToBlocks,
  reorderBlocks,
  serializeBlocksToContent,
  type EditorBlock,
} from '../lib/blocks';
import { isPreviewableUrl } from '../lib/linkPreview';
import {
  buildLinkMenu,
  buildTextFieldMenu,
  copyText,
  useContextMenu,
  type MenuEntry,
} from './ContextMenu';
import {
  clearInlineFormatting,
  getNextListPrefix,
  wrapBracketedStyle,
  wrapSelection,
  wrapWithTag,
} from '../lib/editorShortcuts';
import { fileToEditorBlock } from '../lib/fileBlocks';
import { getSafeActivityNoteLabel, recordActivity } from '../lib/activityLog';
import { isSafeLinkUrl, parseInline } from '../lib/markdown';
import { resolveSrcToBlob } from '../lib/mediaStore';
import { getNotePageType } from '../lib/pageTypes';
import { getNoteBacklinks } from '../lib/storage';
import type { CalloutKind, EditorFont, Note, PageCoverId, PostitColor } from '../types/note';
import { BackLayer } from './BackLayer';
import { CodeBlockView } from './CodeBlockView';
import type { InlineFormatAction } from './FormatToolbar';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  AudioIcon,
  BoldIcon,
  CheckIcon,
  CheckSquareIcon,
  ChevronRightIcon,
  CloseIcon,
  CodeIcon,
  ColumnsLayoutIcon,
  CopyIcon,
  CoverBannerIcon,
  EraserIcon,
  FileDocIcon,
  FilePlusIcon,
  GifIcon,
  GripIcon,
  HighlightIcon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  LockIcon,
  MicIcon,
  PdfIcon,
  PlusIcon,
  PromptIcon,
  ScissorsCutIcon,
  SheetIcon,
  SmileIcon,
  SparklesIcon,
  StickyNoteIcon,
  StrikethroughIcon,
  TableIcon,
  TagMarkIcon,
  TextColorIcon,
  TrashIcon,
  UnderlineIcon,
  UploadIcon,
  VideoIcon,
  ZapIcon,
} from './Icons';
import { MarkdownInline } from './MarkdownInline';
import {
  LINE_PREFIX_RE,
  RichLineEditor,
  isLineEditorElement,
  type LineEditorElement,
} from './RichLineEditor';
import { NoteIcon } from './NoteIcon';
import { PageCoverBanner } from './PageCoverBanner';
import { PageTypeIcon } from './PageTypeIcon';
import {
  AudioBlockView,
  FileBlockView,
  ImageBlockView,
  LinkBookmarkView,
  VideoBlockView,
} from './MediaBlockViews';
import type { MediaModalKind } from './MediaInsertModal';
import { PromptBlockView } from './PromptBlockView';
import { TableBlockEditor } from './TableBlockEditor';

export interface EditorCommandHandle {
  applyInlineFormat: (action: InlineFormatAction) => void;
  insertBlockKind: (
    kind:
      | 'table'
      | 'code'
      | 'diagram'
      | 'math'
      | 'postit'
      | 'prompt'
      | 'callout'
      | 'toggle'
      | 'columns',
  ) => void;
  insertBlock: (block: EditorBlock) => void;
  insertText: (text: string) => void;
  insertInlineLink: (label: string, url: string) => void;
  insertGif: (url: string, alt: string) => void;
  insertSubpageCard: (noteId: string) => void;
  undo: () => boolean;
  redo: () => boolean;
  scrollToLine?: (lineIndex: number) => void;
  /** Scrolls to a find match. Only `select` moves the caret there; while the find bar is
   *  being typed in, the focus must stay in it or the next keys land in the note. */
  revealMatch?: (start: number, end: number, opts?: { select?: boolean }) => void;
  /** Marks every match of `query` on the page, and `current` more strongly. */
  paintFind?: (query: string, current: { start: number; end: number } | null) => void;
}

/** Finds the block that holds a character offset of the page's serialized content. */
function locateContentOffset(blocks: EditorBlock[], offset: number) {
  const offsets = blockContentOffsets(blocks);
  for (let i = 0; i < blocks.length; i += 1) {
    if (offset <= offsets[i].start + offsets[i].length) {
      return { block: blocks[i], blockStart: offsets[i].start };
    }
  }
  return null;
}

type HighlightRegistry = Map<string, unknown>;
/** What was copied often ends in line breaks, and those are no lines of the note. */
function parsePasted(text: string): EditorBlock[] {
  return parseContentToBlocks(text.replace(/\n\s*$/, ''));
}

function getHighlightRegistry(): HighlightRegistry | null {
  const w = window as Window & { CSS?: { highlights?: HighlightRegistry }; Highlight?: unknown };
  return w.Highlight ? w.CSS?.highlights ?? null : null;
}
function makeHighlight(ranges: Range[]): unknown {
  const Ctor = (window as unknown as { Highlight: new (...r: Range[]) => unknown }).Highlight;
  return new Ctor(...ranges);
}

interface BlockEditorProps {
  note: Note;
  allNotes: Note[];
  unlockedIds?: Set<string>;
  font: EditorFont;
  fontSize: number;
  spellCheck?: boolean;
  spellLang?: string;
  disableExtensions?: boolean;
  focusTitleToken: number;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onUpdatePageCover?: (cover: PageCoverId | undefined) => void;
  onOpenImageStudio?: (gifIndex: number, url: string, alt: string) => void;
  onOpenIconPicker: () => void;
  onOpenEmojiPicker: (tab: 'icons' | 'static' | 'animated') => void;
  onOpenGifPicker: () => void;
  onOpenMediaModal: (kind: MediaModalKind) => void;
  onCreateSubpage: () => void;
  onCreateLinkedNote?: (title: string) => void;
  onOpenNewNote: (title: string, content: string) => void;
  onSelectNote: (id: string) => void;
  onSelectTag: (tag: string) => void;
  onTypingActivity: () => void;
  onNotify: (msg: string) => void;
}

interface SlashCommandItem {
  id: string;
  label: string;
  hint: string;
  keywords: string;
  run: (blockId: string) => void;
}

interface SelectionOverlayState {
  blockId: string;
  start: number;
  end: number;
}

interface MarqueeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface HistorySnap {
  blocks: EditorBlock[];
  focusedBlockId: string | null;
  selStart: number;
  selEnd: number;
}

interface EditorHistoryState {
  noteId: string;
  past: HistorySnap[];
  future: HistorySnap[];
  lastCoalesceKey: string | null;
  lastCommitAt: number;
}

const MAX_HISTORY_SNAPSHOTS = 100;
let lastCopiedBlocksMarkdown = '';

export const BlockEditor = forwardRef<EditorCommandHandle, BlockEditorProps>(
  function BlockEditor(
    {
      note,
      allNotes,
      unlockedIds,
      font,
      fontSize,
      spellCheck = true,
      spellLang,
      disableExtensions = false,
      focusTitleToken,
      onUpdateTitle,
      onUpdateContent,
      onUpdatePageCover,
      onOpenImageStudio,
      onOpenIconPicker,
      onOpenEmojiPicker,
      onOpenGifPicker,
      onOpenMediaModal,
      onCreateSubpage,
      onCreateLinkedNote,
      onOpenNewNote,
      onSelectNote,
      onSelectTag,
      onTypingActivity,
      onNotify,
    },
    ref,
  ) {
    const ctx = useContextMenu();
    const [blocks, setBlocks] = useState<EditorBlock[]>(() =>
      parseContentToBlocks(note.content),
    );
    const [focusedBlockId, setFocusedBlockId] = useState<string | null>(null);
    /** Goes up each time a line is asked for. One that lost the focus and is still open is `focusedBlockId`
        already: asking for it again would change nothing, and it would close without the caret. */
    const [focusRequests, setFocusRequests] = useState(0);
    const [selectedBlockIds, setSelectedBlockIds] = useState<string[]>([]);
    const [selectionOverlay, setSelectionOverlay] = useState<SelectionOverlayState | null>(null);
    const [selectionMenu, setSelectionMenu] = useState<
      'color' | 'highlight' | 'underline' | 'more' | 'ai' | null
    >(null);
    const selectionToolbarRef = useRef<HTMLDivElement>(null);
    const hasSelectionOverlay = Boolean(
      selectionOverlay && selectionOverlay.end > selectionOverlay.start,
    );

    useLayoutEffect(() => {
      if (!hasSelectionOverlay) return;
      let rafId: number | null = null;
      const updateBottom = () => {
        const el = selectionToolbarRef.current;
        if (!el) return;
        const vv = window.visualViewport;
        const kbInset = vv ? Math.max(0, window.innerHeight - (vv.height + vv.offsetTop)) : 0;
        const navEl = document.querySelector<HTMLElement>('.mobile-bottom-nav');
        const navH = navEl ? navEl.getBoundingClientRect().height : 0;
        if (kbInset > 0) {
          el.style.setProperty('--sel-bar-bottom', `${Math.round(kbInset + 8)}px`);
        } else if (navH > 0) {
          el.style.setProperty('--sel-bar-bottom', `${Math.round(navH + 8)}px`);
        } else {
          el.style.removeProperty('--sel-bar-bottom');
        }
      };
      const scheduleUpdate = () => {
        updateBottom();
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          updateBottom();
        });
      };
      scheduleUpdate();
      const vv = window.visualViewport;
      vv?.addEventListener('resize', scheduleUpdate);
      vv?.addEventListener('scroll', scheduleUpdate);
      window.addEventListener('resize', scheduleUpdate);
      return () => {
        if (rafId !== null) window.cancelAnimationFrame(rafId);
        vv?.removeEventListener('resize', scheduleUpdate);
        vv?.removeEventListener('scroll', scheduleUpdate);
        window.removeEventListener('resize', scheduleUpdate);
      };
    }, [hasSelectionOverlay, selectionOverlay?.blockId]);
    const [groupAiMenuOpen, setGroupAiMenuOpen] = useState(false);
    const [draggingIds, setDraggingIds] = useState<string[]>([]);
    const [dropTarget, setDropTarget] = useState<{
      index: number;
      position: 'before' | 'after';
    } | null>(null);
    const [coverPickerSignal, setCoverPickerSignal] = useState(0);
  const [slashState, setSlashState] = useState<{ blockId: string; query: string } | null>(null);
    const [slashIndex, setSlashIndex] = useState(0);
    const [wikiState, setWikiState] = useState<{
      blockId: string;
      startIndex: number;
      endIndex: number;
      query: string;
    } | null>(null);
    const [wikiIndex, setWikiIndex] = useState(0);
    const [marqueeRect, setMarqueeRect] = useState<MarqueeRect | null>(null);
    const [fileDropActive, setFileDropActive] = useState(false);
    const [autoFocusPromptId, setAutoFocusPromptId] = useState<string | null>(null);
    const [focusedRichBoxId, setFocusedRichBoxId] = useState<string | null>(null);
    const [inlineAi, setInlineAi] = useState<(InlineAiAnchor & { key: string }) | null>(null);
    /** A bar for each passage: what it answered about one is not for another. */
    const openInlineAi = (anchor: InlineAiAnchor) => setInlineAi({ ...anchor, key: JSON.stringify(anchor) });

    useEffect(() => {
      setInlineAi(null);
      setGroupAiMenuOpen(false);
    }, [note.id]);

    useEffect(() => {
      if (selectedBlockIds.length === 0) setGroupAiMenuOpen(false);
    }, [selectedBlockIds.length]);

    const fileDragDepthRef = useRef(0);
    const lastPointerInsideRootRef = useRef(true);
    const selectedBlockIdsRef = useRef(selectedBlockIds);
    selectedBlockIdsRef.current = selectedBlockIds;
    const draggingIdsRef = useRef<string[]>([]);

    useEffect(() => {
      const trackPointerOrigin = (e: PointerEvent) => {
        const root = document.getElementById('root');
        const target = e.target as Node | null;
        lastPointerInsideRootRef.current = Boolean(root && target && root.contains(target));
        selectionAtPressRef.current = selectedBlockIdsRef.current.length > 0;
      };
      window.addEventListener('pointerdown', trackPointerOrigin, true);
      return () => window.removeEventListener('pointerdown', trackPointerOrigin, true);
    }, []);

    const extAttrs = disableExtensions
      ? {
          'data-gramm': 'false',
          'data-gramm_editor': 'false',
          'data-enable-grammarly': 'false',
          'data-lt-active': 'false',
        }
      : {
          'data-gramm': spellCheck ? 'true' : 'false',
          'data-enable-grammarly': spellCheck ? 'true' : 'false',
          'data-lt-active': spellCheck ? 'true' : 'false',
        };

    const titleRef = useRef<HTMLInputElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const lineRefs = useRef<Record<string, LineEditorElement | null>>({});
    const blockRowRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const blocksRef = useRef(blocks);
    blocksRef.current = blocks;
    const handleLineChangeRef = useRef<(blockId: string, value: string) => void>(() => {});
    const blurTimersRef = useRef<Record<string, number>>({});
    useEffect(() => {
      const timers = blurTimersRef.current;
      return () => {
        Object.values(timers).forEach((timerId) => window.clearTimeout(timerId));
      };
    }, []);
    const lastEmittedContentRef = useRef<string>(note.content);
    const lastNoteIdRef = useRef<string>(note.id);
    const lastActiveBlockIdRef = useRef<string | null>(null);
    const lastGutterAnchorRef = useRef<string | null>(null);
    const pendingFocusRef = useRef<{ blockId: string; start: number; end: number } | null>(null);
    /** Click point on a line preview: the caret goes where the user clicked, not to the end. */
    const pendingClickPointRef = useRef<{ blockId: string; x: number; y: number } | null>(null);
    const freshBlockIdsRef = useRef<Set<string>>(new Set());
    const markFreshBlock = useCallback((blockId: string) => {
      freshBlockIdsRef.current.add(blockId);
      window.setTimeout(() => {
        freshBlockIdsRef.current.delete(blockId);
      }, 220);
    }, []);
    /** Empty lines that a click under the text opened. While nothing is written in or under them they are
        only on the screen: a click that came to nothing leaves the note as it was. */
    const openedLinesRef = useRef<Set<string>>(new Set());
    const withoutOpenedLines = useCallback((all: EditorBlock[]) => {
      let end = all.length;
      for (; end > 1; end -= 1) {
        const last = all[end - 1];
        if (last.type !== 'line' || last.text !== '' || !openedLinesRef.current.has(last.id)) break;
      }
      return end === all.length ? all : all.slice(0, end);
    }, []);
    /** Whether the press under way is one in the empty space, and not one that lets a selection or a menu go. */
    const blankPressRef = useRef(false);
    const selectionAtPressRef = useRef(false);
    const historyRef = useRef<EditorHistoryState>({
      noteId: note.id,
      past: [],
      future: [],
      lastCoalesceKey: null,
      lastCommitAt: 0,
    });

    const notesById = useMemo(
      () => new Map(allNotes.map((n) => [n.id, n])),
      [allNotes],
    );

    const childSubpages = useMemo(
      () => allNotes.filter((n) => n.parentId === note.id && !n.trashedAt),
      [allNotes, note.id],
    );

    const backlinks = useMemo(() => getNoteBacklinks(note, allNotes), [note, allNotes]);

    const filteredWikiOptions = useMemo(() => {
      if (!wikiState) return [];
      const q = wikiState.query.trim().toLowerCase();
      return allNotes
        .filter((candidate) => {
          if (candidate.id === note.id || candidate.archived || candidate.trashedAt) return false;
          const title = candidate.title.trim();
          if (!title) return false;
          return !q || title.toLowerCase().includes(q);
        })
        .slice(0, 8);
    }, [allNotes, note.id, wikiState]);

    // Sync from external note changes (switching notes, undo, split checkbox toggle)
    useEffect(() => {
      if (lastNoteIdRef.current !== note.id) {
        lastNoteIdRef.current = note.id;
        lastEmittedContentRef.current = note.content;
        freshBlockIdsRef.current.clear();
        openedLinesRef.current.clear();
        historyRef.current = {
          noteId: note.id,
          past: [],
          future: [],
          lastCoalesceKey: null,
          lastCommitAt: 0,
        };
        setBlocks(parseContentToBlocks(note.content));
        setFocusedBlockId(null);
        setSelectedBlockIds([]);
        setSelectionOverlay(null);
        setSlashState(null);
        setWikiState(null);
        return;
      }

      if (note.content !== lastEmittedContentRef.current) {
        lastEmittedContentRef.current = note.content;
        setBlocks((prev) => parseContentToBlocks(note.content, prev));
      }
    }, [note.id, note.content]);

    useEffect(() => {
      if (focusTitleToken > 0) {
        titleRef.current?.focus();
      }
    }, [focusTitleToken]);

    const focusBlockAt = useCallback((blockId: string, start = 0, end = start) => {
      pendingFocusRef.current = { blockId, start, end };
      setFocusedBlockId(blockId);
      setFocusRequests((n) => n + 1);
      lastActiveBlockIdRef.current = blockId;
    }, []);

    const captureCurrentSnap = useCallback((): HistorySnap => {
      const targetId = focusedBlockId ?? lastActiveBlockIdRef.current;
      const el = targetId ? lineRefs.current[targetId] : null;
      return {
        blocks,
        focusedBlockId,
        selStart: el ? el.selectionStart : 0,
        selEnd: el ? el.selectionEnd : 0,
      };
    }, [blocks, focusedBlockId]);

    const commitBlocks = useCallback(
      (nextBlocks: EditorBlock[], coalesceKey?: string) => {
        const now = Date.now();
        const hist = historyRef.current;
        if (hist.noteId !== note.id) {
          hist.noteId = note.id;
          hist.past = [];
          hist.future = [];
          hist.lastCoalesceKey = null;
          hist.lastCommitAt = 0;
        }
        const shouldCoalesce =
          Boolean(coalesceKey) &&
          coalesceKey === hist.lastCoalesceKey &&
          now - hist.lastCommitAt < 700;

        if (!shouldCoalesce) {
          hist.past.push(captureCurrentSnap());
          if (hist.past.length > MAX_HISTORY_SNAPSHOTS) {
            hist.past.shift();
          }
        }
        hist.future = [];
        hist.lastCoalesceKey = coalesceKey ?? null;
        hist.lastCommitAt = now;

        const ensured = nextBlocks.length === 0 ? [createEmptyLineBlock('')] : nextBlocks;
        setBlocks(ensured);
        const serialized = serializeBlocksToContent(withoutOpenedLines(ensured));
        lastEmittedContentRef.current = serialized;
        onUpdateContent(serialized);
        onTypingActivity();
      },
      [captureCurrentSnap, note.id, onUpdateContent, onTypingActivity, withoutOpenedLines],
    );

    const applyHistorySnapshot = useCallback(
      (snap: HistorySnap) => {
        const ensured = snap.blocks.length === 0 ? [createEmptyLineBlock('')] : snap.blocks;
        setBlocks(ensured);
        const serialized = serializeBlocksToContent(withoutOpenedLines(ensured));
        lastEmittedContentRef.current = serialized;
        onUpdateContent(serialized);
        onTypingActivity();
        setSlashState(null);
        setWikiState(null);
        setSelectedBlockIds([]);
        if (snap.focusedBlockId) {
          const target = ensured.find((b) => b.id === snap.focusedBlockId && b.type === 'line');
          if (target) {
            focusBlockAt(target.id, snap.selStart, snap.selEnd);
            return;
          }
        }
        setFocusedBlockId(null);
      },
      [focusBlockAt, onTypingActivity, onUpdateContent, withoutOpenedLines],
    );

    const handleUndo = useCallback((): boolean => {
      const hist = historyRef.current;
      const prevSnap = hist.past.pop();
      if (!prevSnap) return false;
      hist.future.push(captureCurrentSnap());
      hist.lastCoalesceKey = null;
      applyHistorySnapshot(prevSnap);
      return true;
    }, [applyHistorySnapshot, captureCurrentSnap]);

    const handleRedo = useCallback((): boolean => {
      const hist = historyRef.current;
      const nextSnap = hist.future.pop();
      if (!nextSnap) return false;
      hist.past.push(captureCurrentSnap());
      hist.lastCoalesceKey = null;
      applyHistorySnapshot(nextSnap);
      return true;
    }, [applyHistorySnapshot, captureCurrentSnap]);

    const handleCopyBlocks = useCallback(
      async (ids: string[], cut = false) => {
        if (ids.length === 0) return;
        const selectedSet = new Set(ids);
        const currentBlocks = blocksRef.current;
        const targetBlocks = currentBlocks.filter((b) => selectedSet.has(b.id));
        if (targetBlocks.length === 0) return;
        const markdown = serializeBlocksToContent(targetBlocks);
        lastCopiedBlocksMarkdown = markdown;

        if (cut) {
          commitBlocks(currentBlocks.filter((b) => !selectedSet.has(b.id)));
          setSelectedBlockIds([]);
          onNotify(
            targetBlocks.length === 1
              ? 'Bloco recortado (Ctrl+X)'
              : `${targetBlocks.length} blocos recortados (Ctrl+X)`,
          );
          recordActivity({
            category: 'edit',
            action: `${targetBlocks.length} bloco(s) recortado(s)`,
            noteId: note.id,
            noteTitle: getSafeActivityNoteLabel(note),
          });
        } else {
          onNotify(
            targetBlocks.length === 1
              ? 'Bloco copiado (Ctrl+C)'
              : `${targetBlocks.length} blocos copiados (Ctrl+C)`,
          );
        }

        let copiedBinary = false;
        try {
          if (
            targetBlocks.length === 1 &&
            targetBlocks[0].type === 'gif' &&
            typeof ClipboardItem !== 'undefined' &&
            navigator.clipboard?.write
          ) {
            const rawBlob = await resolveSrcToBlob(targetBlocks[0].url);
            if (rawBlob && rawBlob.type.startsWith('image/')) {
              const pngOrOrig =
                rawBlob.type === 'image/png' ? rawBlob : rawBlob;
              if (ClipboardItem.supports?.(pngOrOrig.type) ?? pngOrOrig.type === 'image/png') {
                await navigator.clipboard.write([
                  new ClipboardItem({
                    [pngOrOrig.type]: pngOrOrig,
                    'text/plain': new Blob([markdown], { type: 'text/plain' }),
                  }),
                ]);
                copiedBinary = true;
              }
            }
          }
        } catch {
          copiedBinary = false;
        }

        if (!copiedBinary && navigator.clipboard?.writeText) {
          try {
            await navigator.clipboard.writeText(markdown);
          } catch {
            // Keep internal lastCopiedBlocksMarkdown fallback
          }
        }
      },
      [commitBlocks, note, onNotify],
    );

    const selectAllBlocks = useCallback(() => {
      if (blocks.length === 0) return;
      setSlashState(null);
      setWikiState(null);
      setSelectedBlockIds(blocks.map((b) => b.id));
      // Leave the line so the next keys act on the selection, not on one line's text.
      window.getSelection()?.removeAllRanges();
      containerRef.current?.focus({ preventScroll: true });
    }, [blocks]);

    const replaceSelectionWith = (text: string) => {
      const selectedSet = new Set(selectedBlockIds);
      const firstIdx = blocks.findIndex((b) => selectedSet.has(b.id));
      if (firstIdx === -1) return;
      const fresh = createEmptyLineBlock(text);
      // The new line takes the place of the first selected block.
      const before = blocks.slice(0, firstIdx).filter((b) => !selectedSet.has(b.id));
      const after = blocks.slice(firstIdx + 1).filter((b) => !selectedSet.has(b.id));
      commitBlocks([...before, fresh, ...after]);
      setSelectedBlockIds([]);
      focusBlockAt(fresh.id, text.length, text.length);
    };

    useEffect(() => {
      const onSelectAll = (e: Event) => {
        const detail = (e as CustomEvent<{ noteId?: string }>).detail;
        if (detail?.noteId && detail.noteId !== note.id) return;
        selectAllBlocks();
      };
      window.addEventListener('pore:select-all', onSelectAll);
      return () => window.removeEventListener('pore:select-all', onSelectAll);
    }, [note.id, selectAllBlocks]);

    // A plain click anywhere but the group bar, a row's handle or an open menu drops
    // the block selection, the way clicking away drops a text selection.
    const hasBlockSelection = selectedBlockIds.length > 0;
    useEffect(() => {
      if (!hasBlockSelection) return;
      const onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey) return;
        const target = e.target as Element | null;
        if (!target || !(target instanceof Element)) return;
        if (target.closest('.group-action-bar, .block-gutter, .ai-inline-bar, [role="menu"], [role="dialog"]')) return;
        // A press on a scrollbar scrolls; it is not a click away.
        if (target instanceof HTMLElement && e.offsetX > target.clientWidth && target.clientWidth > 0) return;
        setSelectedBlockIds([]);
      };
      window.addEventListener('pointerdown', onPointerDown, true);
      return () => window.removeEventListener('pointerdown', onPointerDown, true);
    }, [hasBlockSelection]);

    const handleContainerKeyDownCapture = (e: KeyboardEvent<HTMLDivElement>) => {
      if (document.activeElement === titleRef.current) return;
      const activeEl = document.activeElement;
      if (activeEl instanceof Element && activeEl.closest('.ai-inline-bar')) return;
      const isEditingField =
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        isLineEditorElement(activeEl);
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();

      // Ctrl+A selects the whole page, from a line or from the page itself. Other fields
      // (code, tables, prompts) keep selecting just their own text.
      if (mod && !e.altKey && !e.shiftKey && key === 'a') {
        const inLine = isLineEditorElement(activeEl);
        if (inLine || !isEditingField) {
          e.preventDefault();
          e.stopPropagation();
          selectAllBlocks();
        }
        return;
      }

      if (selectedBlockIds.length > 0 && !isEditingField) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setSelectedBlockIds([]);
          return;
        }
        // Typing over a selection replaces it, as in any text editor.
        if (!mod && !e.altKey && !e.nativeEvent.isComposing && e.key.length === 1) {
          e.preventDefault();
          e.stopPropagation();
          replaceSelectionWith(e.key);
          return;
        }
        if (!mod && !e.altKey && e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          replaceSelectionWith('');
          return;
        }
      }

      if (!mod && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
        if (!isEditingField && selectedBlockIds.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          const selectedSet = new Set(selectedBlockIds);
          commitBlocks(blocks.filter((b) => !selectedSet.has(b.id)));
          setSelectedBlockIds([]);
          return;
        }
      }

      if (!mod || e.altKey) return;

      if (key === 'z' && !e.shiftKey) {
        if (handleUndo()) {
          e.preventDefault();
          e.stopPropagation();
          onNotify('Desfeito');
        } else if (isLineEditorElement(activeEl)) {
          // Native contenteditable undo would desync the styled DOM from the Markdown.
          e.preventDefault();
        }
        return;
      }

      if ((key === 'c' && e.shiftKey) || (key === 'z' && e.shiftKey) || key === 'y') {
        if (handleRedo()) {
          e.preventDefault();
          e.stopPropagation();
          onNotify('Refeito (Ctrl+Shift+C)');
        } else if (isLineEditorElement(activeEl)) {
          e.preventDefault();
        }
        return;
      }

      if (key === 'c' && !e.shiftKey && selectedBlockIds.length > 0 && !isEditingField) {
        e.preventDefault();
        e.stopPropagation();
        void handleCopyBlocks(selectedBlockIds, false);
        return;
      }

      if (key === 'x' && !e.shiftKey && selectedBlockIds.length > 0 && !isEditingField) {
        e.preventDefault();
        e.stopPropagation();
        void handleCopyBlocks(selectedBlockIds, true);
      }
    };

    useLayoutEffect(() => {
      const pending = pendingFocusRef.current;
      if (!pending) return;
      const el = lineRefs.current[pending.blockId];
      if (!el) return;
      pendingFocusRef.current = null;
      el.focus();
      const safeStart = Math.min(pending.start, el.value.length);
      const safeEnd = Math.min(pending.end, el.value.length);
      el.setSelectionRange(safeStart, safeEnd);
      const point = pendingClickPointRef.current;
      pendingClickPointRef.current = null;
      if (point && point.blockId === pending.blockId && typeof el.placeCaretAtPoint === 'function') {
        el.placeCaretAtPoint(point.x, point.y);
      }
    }, [blocks, focusedBlockId, focusRequests]);

    // Opened lines go once another line of the note is the one written in.
    useEffect(() => {
      if (!focusedBlockId || openedLinesRef.current.size === 0 || openedLinesRef.current.has(focusedBlockId)) return;
      setBlocks(withoutOpenedLines);
    }, [focusedBlockId, withoutOpenedLines]);

    // Auto-resize focused textarea
    useLayoutEffect(() => {
      if (!focusedBlockId) return;
      const el = lineRefs.current[focusedBlockId];
      if (!el || !(el instanceof HTMLTextAreaElement)) return;
      el.style.height = 'auto';
      // scrollHeight already holds one full line plus padding, so the edited
      // line keeps the exact height of its rendered preview (no jump on click).
      el.style.height = `${el.scrollHeight}px`;
    }, [focusedBlockId, blocks, font, fontSize]);

    const getInsertionIndex = useCallback((): number => {
      const targetId = focusedBlockId ?? lastActiveBlockIdRef.current;
      if (!targetId) return blocks.length;
      const idx = blocks.findIndex((b) => b.id === targetId);
      return idx === -1 ? blocks.length : idx + 1;
    }, [blocks, focusedBlockId]);

    const insertBlockAtTarget = useCallback(
      (newBlock: EditorBlock, replaceBlockId?: string) => {
        let nextBlocks: EditorBlock[];
        if (replaceBlockId) {
          const idx = blocks.findIndex((b) => b.id === replaceBlockId);
          if (idx !== -1) {
            nextBlocks = [...blocks.slice(0, idx), newBlock, ...blocks.slice(idx + 1)];
          } else {
            nextBlocks = [...blocks, newBlock];
          }
        } else {
          const idx = getInsertionIndex();
          nextBlocks = [...blocks.slice(0, idx), newBlock, ...blocks.slice(idx)];
        }
        markFreshBlock(newBlock.id);
        commitBlocks(nextBlocks);
        setSlashState(null);
        if (newBlock.type === 'line') {
          focusBlockAt(newBlock.id, newBlock.text.length);
        } else {
          setFocusedBlockId(null);
        }
      },
      [blocks, commitBlocks, focusBlockAt, getInsertionIndex, markFreshBlock],
    );

    const applyInlineActionToFocused = useCallback(
      (action: InlineFormatAction) => {
        const applyActionToRange = (text: string, start: number, end: number) => {
          if (action.kind === 'wrap') {
            return wrapSelection(text, start, end, action.prefix, action.suffix);
          }
          if (action.kind === 'textColor') {
            return wrapWithTag(
              text,
              start,
              end,
              action.color ? `{cor:${action.color}}` : '',
              action.color ? '{/cor}' : '',
              'cor',
            );
          }
          if (action.kind === 'highlight') {
            return wrapBracketedStyle(text, start, end, '==', action.color, 'amarelo');
          }
          if (action.kind === 'underline') {
            return wrapBracketedStyle(text, start, end, '++', action.style, 'solido');
          }
          if (action.kind === 'decoration') {
            return wrapWithTag(
              text,
              start,
              end,
              `{${action.decoration}}`,
              `{/${action.decoration}}`,
            );
          }
          if (action.kind === 'size') {
            return wrapWithTag(text, start, end, `{size:${action.size}}`, '{/size}', 'size');
          }
          if (action.kind === 'font') {
            return wrapWithTag(text, start, end, `{font:${action.font}}`, '{/font}', 'font');
          }
          return clearInlineFormatting(text, start, end);
        };

        const targetId = focusedBlockId ?? lastActiveBlockIdRef.current;

        // If group selection is active and no line is focused, format group
        if (!targetId && selectedBlockIds.length > 0) {
          const selectedSet = new Set(selectedBlockIds);
          const next = blocks.map((b) => {
            if (b.type !== 'line' || !selectedSet.has(b.id)) return b;
            if (action.kind === 'clear') {
              return { ...b, text: clearInlineFormatting(b.text, 0, b.text.length).value };
            }
            if (action.kind === 'textColor' && action.color === null) {
              return { ...b, text: wrapWithTag(b.text, 0, b.text.length, '', '', 'cor').value };
            }
            if (action.kind === 'highlight' && action.color === null) {
              return {
                ...b,
                text: wrapBracketedStyle(b.text, 0, b.text.length, '==', null, 'amarelo').value,
              };
            }
            if (action.kind === 'underline' && action.style === null) {
              return {
                ...b,
                text: wrapBracketedStyle(b.text, 0, b.text.length, '++', null, 'solido').value,
              };
            }
            let prefix = '==';
            let suffix = '==';
            if (action.kind === 'wrap') {
              prefix = action.prefix;
              suffix = action.suffix ?? action.prefix;
            } else if (action.kind === 'textColor' && action.color) {
              prefix = `{cor:${action.color}}`;
              suffix = '{/cor}';
            } else if (action.kind === 'highlight' && action.color) {
              prefix = action.color === 'amarelo' ? '==' : `==[${action.color}]`;
              suffix = '==';
            } else if (action.kind === 'underline' && action.style) {
              prefix = action.style === 'solido' ? '++' : `++[${action.style}]`;
              suffix = '++';
            } else if (action.kind === 'decoration') {
              prefix = `{${action.decoration}}`;
              suffix = `{/${action.decoration}}`;
            } else if (action.kind === 'size') {
              prefix = `{size:${action.size}}`;
              suffix = '{/size}';
            } else if (action.kind === 'font') {
              prefix = `{font:${action.font}}`;
              suffix = '{/font}';
            }
            return { ...b, text: applyFormatToLineContent(b.text, prefix, suffix) };
          });
          commitBlocks(next);
          return;
        }

        const block = blocks.find((b) => b.id === targetId && b.type === 'line');
        if (!block || block.type !== 'line') return;

        const el = lineRefs.current[block.id];
        // The same shortcut that opened the mark, at its end, closes it.
        const close =
          action.kind === 'wrap'
            ? (action.suffix ?? action.prefix)
            : action.kind === 'highlight'
              ? '=='
              : action.kind === 'underline'
                ? '++'
                : null;
        if (close && isLineEditorElement(el) && document.activeElement === el && el.leaveMark(close)) return;

        const start = el ? el.selectionStart : 0;
        const end = el ? el.selectionEnd : block.text.length;
        const res = applyActionToRange(block.text, start, end);

        const nextBlocks = blocks.map((b) =>
          b.id === block.id ? { ...b, text: res.value } : b,
        );
        commitBlocks(nextBlocks);
        setSelectionMenu(null);
        focusBlockAt(block.id, res.selectionStart, res.selectionEnd);
      },
      [blocks, commitBlocks, focusBlockAt, focusedBlockId, selectedBlockIds],
    );

    const insertTextIntoFocused = useCallback(
      (text: string) => {
        const targetId = focusedBlockId ?? lastActiveBlockIdRef.current;
        const block = blocks.find((b) => b.id === targetId && b.type === 'line');
        if (block && block.type === 'line') {
          const el = lineRefs.current[block.id];
          const start = el ? el.selectionStart : block.text.length;
          const end = el ? el.selectionEnd : block.text.length;
          const baseText = slashState?.blockId === block.id ? '' : block.text;
          const safeStart = slashState?.blockId === block.id ? 0 : start;
          const safeEnd = slashState?.blockId === block.id ? 0 : end;
          const nextText = `${baseText.slice(0, safeStart)}${text}${baseText.slice(safeEnd)}`;
          const cursor = safeStart + text.length;
          commitBlocks(
            blocks.map((b) => (b.id === block.id ? { ...b, text: nextText } : b)),
          );
          setSlashState(null);
          focusBlockAt(block.id, cursor, cursor);
          return;
        }

        const newLine = createEmptyLineBlock(text);
        insertBlockAtTarget(newLine);
      },
      [blocks, commitBlocks, focusBlockAt, focusedBlockId, insertBlockAtTarget, slashState],
    );

    useImperativeHandle(
      ref,
      () => ({
        applyInlineFormat: applyInlineActionToFocused,
        insertBlockKind: (kind) => {
          if (kind === 'table') insertBlockAtTarget(createDefaultTableBlock());
          else if (kind === 'code') insertBlockAtTarget(createDefaultCodeBlock());
          else if (kind === 'diagram') {
            insertBlockAtTarget(
              createDefaultCodeBlock(
                'mermaid',
                'flowchart LR\n  A[Ideia] --> B{Pronto?}\n  B -->|Sim| C([Lançar])\n  B -->|Ajustar| A',
              ),
            );
          } else if (kind === 'math') {
            insertBlockAtTarget(
              createDefaultCodeBlock(
                'math',
                'f(x) = \\frac{1}{\\sigma\\sqrt{2\\pi}} e^{-\\frac{(x - \\mu)^2}{2\\sigma^2}}',
              ),
            );
          } else if (kind === 'postit') insertBlockAtTarget(createDefaultPostitBlock());
          else if (kind === 'prompt') {
            const p = createDefaultPromptBlock('', '', false);
            setAutoFocusPromptId(p.id);
            insertBlockAtTarget(p);
          } else if (kind === 'callout') insertBlockAtTarget(createDefaultCalloutBlock());
          else if (kind === 'toggle') insertBlockAtTarget(createDefaultToggleBlock());
          else if (kind === 'columns') insertBlockAtTarget(createDefaultColumnsBlock(2));
        },
        insertBlock: (block) => {
          insertBlockAtTarget(block);
        },
        insertText: insertTextIntoFocused,
        insertInlineLink: (label, url) => {
          const targetId = focusedBlockId ?? lastActiveBlockIdRef.current;
          const block = blocks.find((b) => b.id === targetId && b.type === 'line');
          if (block && block.type === 'line') {
            const el = lineRefs.current[block.id];
            const start = el ? el.selectionStart : block.text.length;
            const end = el ? el.selectionEnd : block.text.length;
            const selected = block.text.slice(start, end);
            const finalLabel = selected.trim() || label || url;
            const markdown = `[${finalLabel}](${url})`;
            const nextText = `${block.text.slice(0, start)}${markdown}${block.text.slice(end)}`;
            const cursor = start + markdown.length;
            commitBlocks(blocks.map((b) => (b.id === block.id ? { ...b, text: nextText } : b)));
            focusBlockAt(block.id, cursor, cursor);
            return;
          }
          insertTextIntoFocused(`[${label || url}](${url})`);
        },
        insertGif: (url, alt) => {
          insertBlockAtTarget(createGifBlock(url, alt, 'md'));
        },
        insertSubpageCard: (noteId) => {
          insertBlockAtTarget(createSubpageBlock(noteId));
        },
        undo: () => handleUndo(),
        redo: () => handleRedo(),
        scrollToLine: (lineIndex) => {
          let lineCursor = 0;
          let targetBlock = blocks[0];
          for (const blk of blocks) {
            const blkLines = serializeBlocksToContent([blk]).split('\n').length;
            if (lineIndex < lineCursor + blkLines) {
              targetBlock = blk;
              break;
            }
            lineCursor += blkLines;
          }
          if (!targetBlock) return;
          const rowEl = blockRowRefs.current[targetBlock.id];
          if (rowEl) {
            rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            rowEl.classList.remove('pore-outline-flash');
            void rowEl.offsetWidth;
            rowEl.classList.add('pore-outline-flash');
            window.setTimeout(() => rowEl.classList.remove('pore-outline-flash'), 1100);
          }
        },
        revealMatch: (start, end, opts) => {
          const located = locateContentOffset(blocks, start);
          if (!located) return;
          const matchedBlock = located.block;
          const blockStart = located.blockStart;
          if (matchedBlock.type === 'prompt' && matchedBlock.collapsed) {
            commitBlocks(
              blocks.map((b) =>
                b.id === matchedBlock!.id ? { ...b, collapsed: false } : b,
              ),
            );
          }
          const rowEl = blockRowRefs.current[matchedBlock.id];
          if (rowEl) {
            rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
            rowEl.classList.remove('pore-outline-flash');
            void rowEl.offsetWidth;
            rowEl.classList.add('pore-outline-flash');
            window.setTimeout(() => rowEl.classList.remove('pore-outline-flash'), 1100);
          }
          if (opts?.select && matchedBlock.type === 'line') {
            const localStart = Math.max(0, start - blockStart);
            const localEnd = Math.max(localStart, Math.min(matchedBlock.text.length, end - blockStart));
            focusBlockAt(matchedBlock.id, localStart, localEnd);
          }
        },
        paintFind: (query, current) => {
          const highlights = getHighlightRegistry();
          if (!highlights) return;
          highlights.delete('pore-find');
          highlights.delete('pore-find-current');
          const list = containerRef.current?.querySelector('.block-list');
          if (!list || !query.trim()) return;

          const rangesIn = (root: Element) => {
            const out: Range[] = [];
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
              for (const span of findAllFoldedMatches(node.data, query)) {
                const range = document.createRange();
                range.setStart(node, span.start);
                range.setEnd(node, span.end);
                out.push(range);
              }
            }
            return out;
          };
          const all = rangesIn(list);
          if (all.length === 0) return;
          highlights.set('pore-find', makeHighlight(all));

          if (!current) return;
          const located = locateContentOffset(blocks, current.start);
          const rowEl = located ? blockRowRefs.current[located.block.id] : null;
          if (!located || !rowEl) return;
          // The rendered line hides its markdown, so count which hit of this line it is
          // rather than mapping offsets.
          const raw = serializeBlocksToContent([located.block]);
          const nth = findAllFoldedMatches(raw, query).filter(
            (span) => span.start < current.start - located.blockStart,
          ).length;
          const inRow = rangesIn(rowEl);
          const pick = inRow[nth] ?? inRow[0];
          if (pick) highlights.set('pore-find-current', makeHighlight([pick]));
        },
      }),
      [
        applyInlineActionToFocused,
        blocks,
        commitBlocks,
        focusBlockAt,
        focusedBlockId,
        handleRedo,
        handleUndo,
        insertBlockAtTarget,
        insertTextIntoFocused,
      ],
    );

    const slashCommands = useMemo<SlashCommandItem[]>(
      () => [
        {
          id: 'slash-table',
          label: 'Tabela',
          hint: 'Linhas e colunas editáveis',
          keywords: 'tabela grade dados colunas',
          run: (blockId) => insertBlockAtTarget(createDefaultTableBlock(), blockId),
        },
        {
          id: 'slash-code',
          label: 'Bloco de código',
          hint: 'Realce de sintaxe + copiar',
          keywords: 'codigo snippet typescript python',
          run: (blockId) => insertBlockAtTarget(createDefaultCodeBlock('typescript', ''), blockId),
        },
        {
          id: 'slash-postit',
          label: 'Post-it',
          hint: 'Nota adesiva colorida',
          keywords: 'postit post-it lembrete adesivo',
          run: (blockId) => insertBlockAtTarget(createDefaultPostitBlock('amarelo', 'Nota', ''), blockId),
        },
        {
          id: 'slash-ai',
          label: 'Escrever com IA (inline)',
          hint: 'Continuar, resumir, criar tabela ou checklist aqui (Ctrl+J)',
          keywords: 'ia ai assistente escrever continuar resumir tabela checklist gemini openai ollama webgpu',
          run: (blockId) => {
            // Clear the typed `/ia` trigger cleanly and summon inline AI right at this block
            commitBlocks(
              blocks.map((b) => (b.id === blockId && b.type === 'line' ? { ...b, text: '' } : b)),
            );
            setSlashState(null);
            openInlineAi({ mode: 'block', blockId });
          },
        },
        {
          id: 'slash-prompt',
          label: 'Prompt de IA',
          hint: 'Nome + prompt para colar, editar, expandir ou minimizar',
          keywords: 'ia ai prompt chatgpt claude gemini texto copiar bloco',
          run: (blockId) => {
            const p = createDefaultPromptBlock('', '', false);
            setAutoFocusPromptId(p.id);
            insertBlockAtTarget(p, blockId);
          },
        },
        {
          id: 'slash-diagram',
          label: 'Diagrama (Mermaid)',
          hint: 'Fluxograma ou diagrama de sequência interativo',
          keywords: 'diagrama mermaid fluxograma grafo arquitetura sequencia',
          run: (blockId) =>
            insertBlockAtTarget(
              createDefaultCodeBlock(
                'mermaid',
                'flowchart LR\n  A[Ideia] --> B{Pronto?}\n  B -->|Sim| C([Lançar])\n  B -->|Ajustar| A',
              ),
              blockId,
            ),
        },
        {
          id: 'slash-math',
          label: 'Fórmula Matemática',
          hint: 'Equação tipográfica LaTeX (ou $inline$)',
          keywords: 'formula matematica latex equacao soma integral fracao',
          run: (blockId) =>
            insertBlockAtTarget(
              createDefaultCodeBlock(
                'math',
                '\\sum_{k=1}^{n} k = \\frac{n(n + 1)}{2}',
              ),
              blockId,
            ),
        },
        {
          id: 'slash-callout',
          label: 'Bloco de destaque',
          hint: 'Caixa tipada (Destaque, Info, Dica, Aviso)',
          keywords: 'destaque callout caixa aviso info dica importante',
          run: (blockId) => insertBlockAtTarget(createDefaultCalloutBlock(''), blockId),
        },
        {
          id: 'slash-toggle',
          label: 'Bloco recolhível',
          hint: 'Seção expansível com título e detalhes',
          keywords: 'toggle recolhivel expandir ocultar accordion topico',
          run: (blockId) => insertBlockAtTarget(createDefaultToggleBlock(), blockId),
        },
        {
          id: 'slash-columns2',
          label: '2 Colunas lado a lado',
          hint: 'Dividir conteúdo em 2 colunas',
          keywords: 'colunas lado a lado grid layout pros contras',
          run: (blockId) => insertBlockAtTarget(createDefaultColumnsBlock(2), blockId),
        },
        {
          id: 'slash-columns3',
          label: '3 Colunas lado a lado',
          hint: 'Dividir conteúdo em 3 colunas',
          keywords: 'colunas tres 3 grid layout',
          run: (blockId) => insertBlockAtTarget(createDefaultColumnsBlock(3), blockId),
        },
        {
          id: 'slash-gif',
          label: 'GIF animado',
          hint: 'Galeria, link ou envio local',
          keywords: 'gif animacao',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenGifPicker();
          },
        },
        {
          id: 'slash-image',
          label: 'Imagem',
          hint: 'Arraste ou envie foto/imagem',
          keywords: 'imagem foto figura png jpg webp',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('image');
          },
        },
        {
          id: 'slash-voice',
          label: 'Nota de voz',
          hint: 'Gravar microfone com onda sonora ao vivo',
          keywords: 'voz gravar microfone audio nota ditado',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('voice');
          },
        },
        {
          id: 'slash-audio',
          label: 'Áudio',
          hint: 'Arquivo ou gravação de voz',
          keywords: 'audio som mp3 wav gravar voz',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('audio');
          },
        },
        {
          id: 'slash-video',
          label: 'Vídeo',
          hint: 'Arquivo, YouTube ou Vimeo',
          keywords: 'video mp4 youtube vimeo',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('video');
          },
        },
        {
          id: 'slash-link',
          label: 'Link / Cartão',
          hint: 'Link clicável ou marcador visual',
          keywords: 'link url site bookmark cartao',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('link');
          },
        },
        {
          id: 'slash-pdf',
          label: 'PDF',
          hint: 'Anexar e visualizar PDF',
          keywords: 'pdf documento arquivo',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('pdf');
          },
        },
        {
          id: 'slash-docx',
          label: 'Word (.docx)',
          hint: 'Ler e importar texto de DOCX',
          keywords: 'docx word documento texto',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('docx');
          },
        },
        {
          id: 'slash-excel',
          label: 'Excel (.xlsx / .csv)',
          hint: 'Visualizar abas ou converter em tabela',
          keywords: 'excel xlsx csv planilha tabela',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('excel');
          },
        },
        {
          id: 'slash-md',
          label: 'Markdown (.md)',
          hint: 'Anexar e pré-visualizar arquivo .md',
          keywords: 'md markdown arquivo texto',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenMediaModal('md');
          },
        },
        {
          id: 'slash-pore-icon',
          label: 'Ícone pore.',
          hint: 'Ícone minimalista com destaque do tema',
          keywords: 'icone icon simbolo pore destaque',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenEmojiPicker('icons');
          },
        },
        {
          id: 'slash-anim-emoji',
          label: 'Emoji animado',
          hint: 'Ícones animados em movimento',
          keywords: 'emoji animado reacao',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenEmojiPicker('animated');
          },
        },
        {
          id: 'slash-emoji',
          label: 'Emoji',
          hint: 'Seletor completo de emojis',
          keywords: 'emoji icone simbolo',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '' } : b)));
            setSlashState(null);
            onOpenEmojiPicker('static');
          },
        },
        {
          id: 'slash-subpage',
          label: 'Subpágina',
          hint: 'Criar página aninhada',
          keywords: 'subpagina pagina filha aninhada',
          run: (blockId) => {
            commitBlocks(blocks.filter((b) => b.id !== blockId));
            setSlashState(null);
            onCreateSubpage();
          },
        },
        {
          id: 'slash-task',
          label: 'Lista de tarefas',
          hint: 'Checkbox interativo',
          keywords: 'tarefa todo checklist lista',
          run: (blockId) => {
            const updated = blocks.map((b) =>
              b.id === blockId ? { ...b, text: '- [ ] ' } : b,
            );
            commitBlocks(updated);
            setSlashState(null);
            focusBlockAt(blockId, 6, 6);
          },
        },
        {
          id: 'slash-h1',
          label: 'Título 1',
          hint: 'Seção principal',
          keywords: 'titulo h1 cabecalho',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '# ' } : b)));
            setSlashState(null);
            focusBlockAt(blockId, 2, 2);
          },
        },
        {
          id: 'slash-h2',
          label: 'Título 2',
          hint: 'Subtítulo de seção',
          keywords: 'titulo h2 subtitulo',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '## ' } : b)));
            setSlashState(null);
            focusBlockAt(blockId, 3, 3);
          },
        },
        {
          id: 'slash-quote',
          label: 'Citação',
          hint: 'Bloco com borda lateral',
          keywords: 'citacao quote bloco',
          run: (blockId) => {
            commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: '> ' } : b)));
            setSlashState(null);
            focusBlockAt(blockId, 2, 2);
          },
        },
        {
          id: 'slash-hr',
          label: 'Divisor',
          hint: 'Linha separadora ultrafina',
          keywords: 'divisor linha hr separador',
          run: (blockId) => {
            const idx = blocks.findIndex((b) => b.id === blockId);
            const nextEmpty = createEmptyLineBlock('');
            const updated = [
              ...blocks.slice(0, idx),
              { id: blockId, type: 'line' as const, text: '---' },
              nextEmpty,
              ...blocks.slice(idx + 1),
            ];
            commitBlocks(updated);
            setSlashState(null);
            focusBlockAt(nextEmpty.id, 0, 0);
          },
        },
        ...NOTE_TEMPLATES.map((tpl) => ({
          id: `slash-tpl-${tpl.id}`,
          label: `Template: ${tpl.label}`,
          hint: tpl.description,
          keywords: `template modelo ${tpl.label} ${tpl.description}`,
          run: (blockId: string) => {
            const parsed = parseContentToBlocks(tpl.content);
            const idx = blocks.findIndex((b) => b.id === blockId);
            const safeIdx = idx === -1 ? blocks.length : idx;
            const updated = [
              ...blocks.slice(0, safeIdx),
              ...parsed,
              ...blocks.slice(safeIdx + 1),
            ];
            commitBlocks(updated);
            setSlashState(null);
            onNotify(`Template "${tpl.label}" inserido`);
          },
        })),
      ],
      [
        blocks,
        commitBlocks,
        focusBlockAt,
        insertBlockAtTarget,
        onCreateSubpage,
        onNotify,
        onOpenEmojiPicker,
        onOpenGifPicker,
        onOpenMediaModal,
      ],
    );

    const filteredSlashCommands = useMemo(() => {
      if (!slashState) return [];
      const q = slashState.query.trim().toLowerCase();
      if (!q) return slashCommands;
      // Best match first, so Enter picks it: "/ia" → Prompt de IA, not "Bloco de código"
      // (which only contains "ia" inside a word).
      const score = (cmd: (typeof slashCommands)[number]) => {
        const label = cmd.label.toLowerCase();
        const words = cmd.keywords.toLowerCase().split(/\s+/);
        if (words[0] === q || label === q) return 0;
        if (words.includes(q)) return 1;
        if (label.startsWith(q) || label.split(/\s+/).some((w) => w.startsWith(q))) return 2;
        if (words.some((w) => w.startsWith(q))) return 3;
        return 4;
      };
      return slashCommands
        .filter(
          (cmd) =>
            cmd.label.toLowerCase().includes(q) ||
            cmd.keywords.toLowerCase().includes(q) ||
            cmd.hint.toLowerCase().includes(q),
        )
        .map((cmd, order) => ({ cmd, order, rank: score(cmd) }))
        .sort((a, b) => a.rank - b.rank || a.order - b.order)
        .map((entry) => entry.cmd);
    }, [slashCommands, slashState]);

    useEffect(() => {
      setSlashIndex(0);
    }, [slashState?.query, slashState?.blockId]);

    useEffect(() => {
      setWikiIndex(0);
    }, [wikiState?.query, wikiState?.blockId]);

    const applyWikiSuggestion = (blockId: string, chosenTitle: string) => {
      if (!wikiState || wikiState.blockId !== blockId) return;
      const targetBlock = blocks.find((b) => b.id === blockId);
      if (!targetBlock || targetBlock.type !== 'line') return;
      const text = targetBlock.text;
      const hasClosing = text.slice(wikiState.endIndex, wikiState.endIndex + 2) === ']]';
      const afterSlice = text.slice(wikiState.endIndex + (hasClosing ? 2 : 0));
      const inserted = `[[${chosenTitle}]]${afterSlice.startsWith(' ') ? '' : ' '}`;
      const nextText = `${text.slice(0, wikiState.startIndex)}${inserted}${afterSlice}`;
      const caretPos = wikiState.startIndex + inserted.length;
      commitBlocks(
        blocks.map((b) => (b.id === blockId ? { ...b, text: nextText } : b)),
      );
      setWikiState(null);
      focusBlockAt(blockId, caretPos, caretPos);
    };

    const handleLineChange = (blockId: string, value: string) => {
      if (value.includes('\n') || value.includes('\r')) {
        const parts = value.replace(/\r\n?/g, '\n').split('\n');
        const currentBlocks = blocksRef.current;
        const idx = currentBlocks.findIndex((b) => b.id === blockId);
        if (idx !== -1) {
          const replacement: EditorBlock[] = parts.map((part, pIdx) =>
            pIdx === 0 ? { id: blockId, type: 'line', text: part } : createEmptyLineBlock(part),
          );
          replacement.slice(1).forEach((b) => markFreshBlock(b.id));
          const next = [
            ...currentBlocks.slice(0, idx),
            ...replacement,
            ...currentBlocks.slice(idx + 1),
          ];
          commitBlocks(next);
          if (parts.length === 2 && replacement[1].type === 'line') {
            focusBlockAt(replacement[1].id, 0, 0);
          } else {
            const lastAdded = replacement[replacement.length - 1];
            if (lastAdded.type === 'line') {
              focusBlockAt(lastAdded.id, lastAdded.text.length);
            }
          }
          setSlashState(null);
          setWikiState(null);
          return;
        }
      }

      // "[] " / "[x] " at the start of a line becomes a task ("- [ ] ").
      const taskShortcut = value.match(/^(\s*)(?:[-*]\s+)?\[([ xX]?)\]\s/);
      if (taskShortcut && !/^\s*[-*]\s+\[[ xX]\]\s/.test(value)) {
        // Lines already in "- [ ] " form are left alone (this runs on every keystroke).
        const converted = `${taskShortcut[1]}- [${taskShortcut[2].trim() ? 'x' : ' '}] ${value.slice(taskShortcut[0].length)}`;
        commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: converted } : b)));
        const caretAfter = converted.length - (value.length - (lineRefs.current[blockId]?.selectionStart ?? value.length));
        focusBlockAt(blockId, caretAfter, caretAfter);
        return;
      }

      const next = blocks.map((b) => (b.id === blockId ? { ...b, text: value } : b));
      commitBlocks(next, `line:${blockId}`);

      const caret = lineRefs.current[blockId]?.selectionStart ?? value.length;
      const beforeCaret = value.slice(0, caret);
      const wikiMatch = beforeCaret.match(/\[\[([^\]\n]{0,40})$/);
      if (wikiMatch && !/^subpage:/i.test(wikiMatch[1])) {
        setWikiState({
          blockId,
          startIndex: caret - wikiMatch[0].length,
          endIndex: caret,
          query: wikiMatch[1],
        });
        setSlashState(null);
        return;
      }

      if (wikiState?.blockId === blockId) {
        setWikiState(null);
      }

      if (value.startsWith('/') && !value.includes(' ') && value.length <= 24) {
        setSlashState({ blockId, query: value.slice(1) });
      } else if (slashState?.blockId === blockId) {
        setSlashState(null);
      }
    };
    handleLineChangeRef.current = handleLineChange;

    const handleLineKeyDown = (
      e: KeyboardEvent<LineEditorElement>,
      block: Extract<EditorBlock, { type: 'line' }>,
      index: number,
    ) => {
      // Wiki-link [[...]] autocomplete takes precedence
      if (wikiState?.blockId === block.id && filteredWikiOptions.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setWikiIndex((prev) => (prev + 1) % filteredWikiOptions.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setWikiIndex(
            (prev) => (prev - 1 + filteredWikiOptions.length) % filteredWikiOptions.length,
          );
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          e.preventDefault();
          const chosen = filteredWikiOptions[wikiIndex] ?? filteredWikiOptions[0];
          if (chosen) {
            applyWikiSuggestion(block.id, chosen.title.trim() || 'Sem título');
          }
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setWikiState(null);
          return;
        }
      }

      // Slash menu navigation takes precedence
      if (slashState?.blockId === block.id && filteredSlashCommands.length > 0) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSlashIndex((prev) => (prev + 1) % filteredSlashCommands.length);
          return;
        }
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSlashIndex((prev) => (prev - 1 + filteredSlashCommands.length) % filteredSlashCommands.length);
          return;
        }
        if (e.key === 'Enter') {
          e.preventDefault();
          filteredSlashCommands[slashIndex]?.run(block.id);
          return;
        }
        if (e.key === 'Escape') {
          e.preventDefault();
          setSlashState(null);
          return;
        }
      }

      const el = e.currentTarget;
      const { selectionStart, selectionEnd, value } = el;
      const mod = e.ctrlKey || e.metaKey;

      // Move block up/down with Alt+ArrowUp / Alt+ArrowDown
      if (e.altKey && !mod && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        const moving = selectedBlockIds.includes(block.id) ? selectedBlockIds : [block.id];
        const targetIndex = e.key === 'ArrowUp' ? Math.max(0, index - 1) : Math.min(blocks.length, index + 2);
        commitBlocks(reorderBlocks(blocks, moving, targetIndex));
        focusBlockAt(block.id, selectionStart, selectionEnd);
        return;
      }

      // Inline formatting shortcuts
      if (mod && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'b') {
          e.preventDefault();
          applyInlineActionToFocused({ kind: 'wrap', prefix: '**' });
          return;
        }
        if (key === 'i') {
          e.preventDefault();
          applyInlineActionToFocused({ kind: 'wrap', prefix: '*' });
          return;
        }
        if (key === 'u') {
          e.preventDefault();
          applyInlineActionToFocused({ kind: 'wrap', prefix: '++' });
          return;
        }
        if (key === 'x' && e.shiftKey) {
          e.preventDefault();
          applyInlineActionToFocused({ kind: 'wrap', prefix: '~~' });
          return;
        }
        if (key === 'm' && e.shiftKey) {
          e.preventDefault();
          applyInlineActionToFocused({ kind: 'highlight', color: 'amarelo' });
          return;
        }
        if (e.key === '`') {
          e.preventDefault();
          applyInlineActionToFocused({ kind: 'wrap', prefix: '`' });
          return;
        }
        if (key === 'j' && !e.shiftKey) {
          e.preventDefault();
          setSelectionMenu(null);
          const selStart = e.currentTarget.selectionStart ?? 0;
          const selEnd = e.currentTarget.selectionEnd ?? selStart;
          if (selEnd > selStart && block.text.slice(selStart, selEnd).trim()) {
            openInlineAi({
              mode: 'selection',
              blockId: block.id,
              start: selStart,
              end: selEnd,
              line: block.text,
            });
          } else {
            openInlineAi({ mode: 'block', blockId: block.id });
          }
          return;
        }
      }

      // Shift+Enter splits into a plain new line below without continuing list/quote markers
      if (e.key === 'Enter' && e.shiftKey && !mod && !e.altKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        const { before, after } =
          typeof el.splitAt === 'function'
            ? el.splitAt(selectionStart, selectionEnd)
            : { before: value.slice(0, selectionStart), after: value.slice(selectionEnd) };
        const newBlock = createEmptyLineBlock(after);
        markFreshBlock(newBlock.id);
        const nextBlocks = [
          ...blocks.slice(0, index),
          { ...block, text: before },
          newBlock,
          ...blocks.slice(index + 1),
        ];
        commitBlocks(nextBlocks);
        focusBlockAt(newBlock.id, 0, 0);
        return;
      }

      // Enter splits line into next block (continuing lists)
      if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey && !e.nativeEvent.isComposing) {
        e.preventDefault();
        // ``` (optionally with a language, e.g. ```python) + Enter turns the line into a code block.
        const fence = value.match(/^\s*```([\w+#.-]*)\s*$/);
        if (fence) {
          insertBlockAtTarget(createDefaultCodeBlock(fence[1].toLowerCase(), ''), block.id);
          return;
        }
        const listInfo = getNextListPrefix(value);
        // Enter on a line that is only a marker ("- ", "# ", "> "…) ends the list /
        // heading: the line becomes plain text, whatever the caret offset.
        const markerOnly = LINE_PREFIX_RE.exec(value)?.[0] === value && value !== '';
        if (markerOnly || (listInfo && listInfo.isEmptyItem && selectionStart === value.length)) {
          const cleared = blocks.map((b) => (b.id === block.id ? { ...b, text: '' } : b));
          commitBlocks(cleared);
          focusBlockAt(block.id, 0, 0);
          return;
        }

        // Caret before/inside the list marker ("|- item"): open a blank line above
        // instead of producing "- - item".
        const currentPrefix =
          value.match(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s*)?|\d+\.\s+)/)?.[0] ?? '';
        const insideMarker = currentPrefix.length > 0 && selectionStart < currentPrefix.length;
        // Keep inline markup balanced on both halves ({cor:…}, **, ==…).
        const { before, after } = insideMarker
          ? { before: '', after: value }
          : typeof el.splitAt === 'function'
            ? el.splitAt(selectionStart, selectionEnd)
            : { before: value.slice(0, selectionStart), after: value.slice(selectionEnd) };
        const nextPrefix = listInfo && !insideMarker ? listInfo.prefix : '';
        const newBlock = createEmptyLineBlock(`${nextPrefix}${after}`);
        markFreshBlock(newBlock.id);

        const nextBlocks = [
          ...blocks.slice(0, index),
          { ...block, text: before },
          newBlock,
          ...blocks.slice(index + 1),
        ];
        commitBlocks(nextBlocks);
        focusBlockAt(newBlock.id, nextPrefix.length, nextPrefix.length);
        return;
      }

      // Backspace at the start of a heading/list/task/quote turns it back into plain text
      if (e.key === 'Backspace' && !mod && selectionStart === 0 && selectionEnd === 0) {
        const marker = value.match(LINE_PREFIX_RE)?.[0];
        if (marker) {
          e.preventDefault();
          commitBlocks(
            blocks.map((b) => (b.id === block.id ? { ...b, text: value.slice(marker.length) } : b)),
          );
          focusBlockAt(block.id, 0, 0);
          return;
        }
      }

      // Backspace at start merges with previous line block or deletes empty block
      if (e.key === 'Backspace' && selectionStart === 0 && selectionEnd === 0 && index > 0) {
        const prev = blocks[index - 1];
        if (prev.type === 'line') {
          e.preventDefault();
          const mergedText = `${prev.text}${value}`;
          const cursor = prev.text.length;
          const nextBlocks = [
            ...blocks.slice(0, index - 1),
            { ...prev, text: mergedText },
            ...blocks.slice(index + 1),
          ];
          commitBlocks(nextBlocks);
          focusBlockAt(prev.id, cursor, cursor);
          return;
        }
        if (value === '') {
          e.preventDefault();
          commitBlocks(blocks.filter((b) => b.id !== block.id));
          return;
        }
      }

      // Delete at the end pulls the next line up (mirror of Backspace at the start)
      if (
        e.key === 'Delete' &&
        !mod &&
        selectionStart === value.length &&
        selectionEnd === value.length &&
        index < blocks.length - 1
      ) {
        const next = blocks[index + 1];
        if (next.type === 'line') {
          e.preventDefault();
          const cursor = value.length;
          commitBlocks([
            ...blocks.slice(0, index),
            { ...block, text: `${value}${next.text}` },
            ...blocks.slice(index + 2),
          ]);
          focusBlockAt(block.id, cursor, cursor);
          return;
        }
      }

      // Navigate between blocks with ArrowUp / ArrowDown
      if (e.key === 'ArrowUp' && selectionStart === 0 && selectionEnd === 0 && index > 0) {
        for (let prevIdx = index - 1; prevIdx >= 0; prevIdx -= 1) {
          const prev = blocks[prevIdx];
          if (prev.type === 'line') {
            e.preventDefault();
            focusBlockAt(prev.id, prev.text.length);
            return;
          }
        }
        e.preventDefault();
        titleRef.current?.focus();
      }

      if (
        e.key === 'ArrowDown' &&
        selectionStart === value.length &&
        selectionEnd === value.length
      ) {
        for (let nextIdx = index + 1; nextIdx < blocks.length; nextIdx += 1) {
          const next = blocks[nextIdx];
          if (next.type === 'line') {
            e.preventDefault();
            focusBlockAt(next.id, 0);
            return;
          }
        }
      }
    };

    const handleGutterToggle = (e: ReactMouseEvent, blockId: string) => {
      e.stopPropagation();
      if (e.shiftKey && lastGutterAnchorRef.current) {
        const aIdx = blocks.findIndex((b) => b.id === lastGutterAnchorRef.current);
        const bIdx = blocks.findIndex((b) => b.id === blockId);
        if (aIdx !== -1 && bIdx !== -1) {
          const [start, end] = aIdx <= bIdx ? [aIdx, bIdx] : [bIdx, aIdx];
          const rangeIds = blocks.slice(start, end + 1).map((b) => b.id);
          setSelectedBlockIds((prev) => Array.from(new Set([...prev, ...rangeIds])));
          return;
        }
      }

      lastGutterAnchorRef.current = blockId;
      setSelectedBlockIds((prev) =>
        prev.includes(blockId) ? prev.filter((id) => id !== blockId) : [...prev, blockId],
      );
      containerRef.current?.focus({ preventScroll: true });
    };

    // Group actions
    const moveSelectedGroup = (direction: -1 | 1) => {
      if (selectedBlockIds.length === 0) return;
      const selectedSet = new Set(selectedBlockIds);
      const indices = blocks
        .map((b, i) => (selectedSet.has(b.id) ? i : -1))
        .filter((i) => i !== -1);
      if (indices.length === 0) return;

      const minIdx = indices[0];
      const maxIdx = indices[indices.length - 1];
      const targetIndex =
        direction === -1 ? Math.max(0, minIdx - 1) : Math.min(blocks.length, maxIdx + 2);
      commitBlocks(reorderBlocks(blocks, selectedBlockIds, targetIndex));
    };

    const formatSelectedGroup = (prefix: string, suffix = prefix) => {
      if (selectedBlockIds.length === 0) return;
      const selectedSet = new Set(selectedBlockIds);
      const next = blocks.map((b) =>
        b.type === 'line' && selectedSet.has(b.id)
          ? { ...b, text: applyFormatToLineContent(b.text, prefix, suffix) }
          : b,
      );
      commitBlocks(next);
    };

    const duplicateSelectedGroup = () => {
      if (selectedBlockIds.length === 0) return;
      const selectedSet = new Set(selectedBlockIds);
      const copies = blocks
        .filter((b) => selectedSet.has(b.id))
        .map((b) => ({ ...b, id: createBlockId() }));
      copies.forEach((c) => markFreshBlock(c.id));
      const lastIdx = blocks.reduce((acc, b, idx) => (selectedSet.has(b.id) ? idx : acc), -1);
      const next = [
        ...blocks.slice(0, lastIdx + 1),
        ...copies,
        ...blocks.slice(lastIdx + 1),
      ];
      commitBlocks(next);
      setSelectedBlockIds(copies.map((c) => c.id));
    };

    const deleteSelectedGroup = () => {
      if (selectedBlockIds.length === 0) return;
      const selectedSet = new Set(selectedBlockIds);
      commitBlocks(blocks.filter((b) => !selectedSet.has(b.id)));
      setSelectedBlockIds([]);
    };

    /* ───────────── Right-click menus inside the editor ───────────── */

    const insertAfterBlock = (blockId: string, newBlock: EditorBlock) => {
      const idx = blocks.findIndex((b) => b.id === blockId);
      const at = idx === -1 ? blocks.length : idx + 1;
      markFreshBlock(newBlock.id);
      commitBlocks([...blocks.slice(0, at), newBlock, ...blocks.slice(at)]);
      if (newBlock.type === 'line') focusBlockAt(newBlock.id, newBlock.text.length);
    };

    const moveBlock = (blockId: string, direction: -1 | 1) => {
      const idx = blocks.findIndex((b) => b.id === blockId);
      if (idx === -1) return;
      const target = direction === -1 ? Math.max(0, idx - 1) : Math.min(blocks.length, idx + 2);
      commitBlocks(reorderBlocks(blocks, [blockId], target));
    };

    const duplicateBlock = (blockId: string) => {
      const original = blocks.find((b) => b.id === blockId);
      if (!original) return;
      insertAfterBlock(blockId, { ...original, id: createBlockId() });
    };

    const deleteBlock = (blockId: string) => {
      commitBlocks(blocks.filter((b) => b.id !== blockId));
      setSelectedBlockIds((prev) => prev.filter((id) => id !== blockId));
    };

    const LINE_PREFIX_REGEX = /^(\s*)(#{1,4}\s+|[-*]\s+\[[ xX]\]\s+|[-*+]\s+|\d+[.)]\s+|>\s+)?/;
    const setLineKind = (blockId: string, prefix: string) => {
      const blk = blocks.find((b) => b.id === blockId);
      if (!blk || blk.type !== 'line') return;
      const body = blk.text.replace(LINE_PREFIX_REGEX, '$1');
      const indent = body.match(/^\s*/)?.[0] ?? '';
      const nextText = `${indent}${prefix}${body.slice(indent.length)}`;
      commitBlocks(blocks.map((b) => (b.id === blockId ? { ...b, text: nextText } : b)));
    };

    const copyBlocksMarkdown = (ids: string[]) => {
      const set = new Set(ids);
      const md = serializeBlocksToContent(blocks.filter((b) => set.has(b.id)));
      void copyText(md).then((ok) => onNotify(ok ? 'Copiado como Markdown' : 'Não foi possível copiar'));
    };

    const insertBelowSubmenu = (blockId: string): MenuEntry[] => [
      { label: 'Texto', onSelect: () => insertAfterBlock(blockId, createEmptyLineBlock('')) },
      { label: 'Tarefa', onSelect: () => insertAfterBlock(blockId, createEmptyLineBlock('- [ ] ')) },
      { label: 'Título', onSelect: () => insertAfterBlock(blockId, createEmptyLineBlock('## ')) },
      { kind: 'separator' },
      { label: 'Tabela', onSelect: () => insertAfterBlock(blockId, createDefaultTableBlock()) },
      { label: 'Bloco de código', onSelect: () => insertAfterBlock(blockId, createDefaultCodeBlock('typescript', '')) },
      { label: 'Caixa de destaque', onSelect: () => insertAfterBlock(blockId, createDefaultCalloutBlock('')) },
      { label: 'Post-it', onSelect: () => insertAfterBlock(blockId, createDefaultPostitBlock('amarelo', 'Nota', '')) },
      { label: 'Divisor', onSelect: () => insertAfterBlock(blockId, createEmptyLineBlock('---')) },
      { kind: 'separator' },
      {
        label: 'Imagem…',
        onSelect: () => {
          lastActiveBlockIdRef.current = blockId;
          setFocusedBlockId(null);
          onOpenMediaModal('image');
        },
      },
      {
        label: 'Link…',
        onSelect: () => {
          lastActiveBlockIdRef.current = blockId;
          setFocusedBlockId(null);
          onOpenMediaModal('link');
        },
      },
    ];

    const blockCommonItems = (block: EditorBlock, index: number, noun: string): MenuEntry[] => [
      { label: 'Inserir abaixo', icon: <PlusIcon size={14} />, submenu: insertBelowSubmenu(block.id) },
      { label: `Duplicar ${noun}`, icon: <CopyIcon size={14} />, onSelect: () => duplicateBlock(block.id) },
      { label: 'Mover para cima', disabled: index === 0, onSelect: () => moveBlock(block.id, -1) },
      {
        label: 'Mover para baixo',
        disabled: index >= blocks.length - 1,
        onSelect: () => moveBlock(block.id, 1),
      },
      { label: 'Copiar como Markdown', onSelect: () => copyBlocksMarkdown([block.id]) },
      // On phones the selection boxes are hidden until a block is selected from here.
      {
        label: 'Selecionar',
        icon: <CheckIcon size={14} />,
        onSelect: () => {
          lastGutterAnchorRef.current = block.id;
          setSelectedBlockIds((prev) => (prev.includes(block.id) ? prev : [...prev, block.id]));
        },
      },
      { kind: 'separator' },
      {
        label: `Excluir ${noun}`,
        icon: <TrashIcon size={14} />,
        danger: true,
        onSelect: () => deleteBlock(block.id),
      },
    ];

    const BLOCK_NOUNS: Partial<Record<EditorBlock['type'], string>> = {
      table: 'tabela',
      code: 'código',
      linkCard: 'cartão',
      gif: 'GIF',
      audio: 'áudio',
      video: 'vídeo',
      attachment: 'anexo',
      postit: 'post-it',
      callout: 'caixa',
      prompt: 'prompt',
      subpage: 'atalho',
    };

    const buildBlockMenu = (
      e: ReactMouseEvent,
      block: EditorBlock,
      index: number,
    ): (MenuEntry | false | null)[] => {
      const target = e.target as HTMLElement;

      // Several blocks selected: act on the whole group.
      if (selectedBlockIds.length > 1 && selectedBlockIds.includes(block.id)) {
        const launchGroupAi = (autoRun?: InlineAiAutoRun) => {
          const idSet = new Set(selectedBlockIds);
          const selectedList = blocks.filter((b) => idSet.has(b.id));
          if (selectedList.length === 0) return;
          openInlineAi({
            mode: 'group',
            anchorBlockId: selectedList[selectedList.length - 1].id,
            blockIds: selectedList.map((b) => b.id),
            text: serializeBlocksToContent(selectedList),
            autoRun,
          });
        };
        return [
          { kind: 'label', label: `${selectedBlockIds.length} blocos selecionados` },
          {
            label: 'IA',
            icon: <SparklesIcon size={14} />,
            submenu: [
              ...BLOCK_AI_ITEMS.map((item) => ({
                label: item.label,
                onSelect: () => launchGroupAi(item),
              })),
              { kind: 'separator' as const },
              { label: 'Instrução livre…', onSelect: () => launchGroupAi(undefined) },
            ],
          },
          { kind: 'separator' },
          { label: 'Copiar como Markdown', onSelect: () => copyBlocksMarkdown(selectedBlockIds) },
          { label: 'Duplicar', icon: <CopyIcon size={14} />, onSelect: duplicateSelectedGroup },
          { label: 'Mover para cima', onSelect: () => moveSelectedGroup(-1) },
          { label: 'Mover para baixo', onSelect: () => moveSelectedGroup(1) },
          { label: 'Negrito em todas', onSelect: () => formatSelectedGroup('**') },
          { kind: 'separator' },
          { label: 'Excluir blocos', icon: <TrashIcon size={14} />, danger: true, onSelect: deleteSelectedGroup },
        ];
      }

      // Text fields inside rich blocks (table cells, code, post-it…) keep text editing first.
      const field = target.closest('input, textarea') as HTMLInputElement | HTMLTextAreaElement | null;
      const anchor = target.closest('a[href]') as HTMLAnchorElement | null;

      if (block.type === 'line') {
        const ta = lineRefs.current[block.id];
        const isEditing = Boolean(ta && document.activeElement === ta);
        const hasSelection = Boolean(ta && isEditing && ta.selectionEnd > ta.selectionStart);
        const fmt = (action: InlineFormatAction) => () => applyInlineActionToFocused(action);
        const launchLineAi = (autoRun?: InlineAiAutoRun) => {
          if (hasSelection && ta) {
            const selected = block.text.slice(ta.selectionStart, ta.selectionEnd);
            if (selected.trim()) {
              openInlineAi({
                mode: 'selection',
                blockId: block.id,
                start: ta.selectionStart,
                end: ta.selectionEnd,
                line: block.text,
                autoRun,
              });
              return;
            }
          }
          if (block.text.trim()) {
            openInlineAi({
              mode: 'selection',
              blockId: block.id,
              start: 0,
              end: block.text.length,
              line: block.text,
              autoRun,
            });
          } else {
            openInlineAi({ mode: 'block', blockId: block.id, autoRun });
          }
        };
        return [
          anchor && !isEditing && { kind: 'label', label: 'Link' },
          ...(anchor && !isEditing ? buildLinkMenu(anchor.href) : []),
          anchor && !isEditing && { kind: 'separator' },
          ...(isEditing && ta ? buildTextFieldMenu(ta) : []),
          isEditing && { kind: 'separator' },
          hasSelection && {
            label: 'Formatar seleção',
            submenu: [
              { label: 'Negrito', shortcut: 'Ctrl+B', onSelect: fmt({ kind: 'wrap', prefix: '**' }) },
              { label: 'Itálico', shortcut: 'Ctrl+I', onSelect: fmt({ kind: 'wrap', prefix: '*' }) },
              { label: 'Sublinhado', onSelect: fmt({ kind: 'underline', style: 'solido' }) },
              { label: 'Riscado', onSelect: fmt({ kind: 'wrap', prefix: '~~' }) },
              { label: 'Código', onSelect: fmt({ kind: 'wrap', prefix: '`' }) },
              { label: 'Grifar', onSelect: fmt({ kind: 'highlight', color: 'amarelo' }) },
              { kind: 'separator' },
              { label: 'Limpar formatação', onSelect: fmt({ kind: 'clear' }) },
            ],
          },
          hasSelection && { label: 'Criar link…', onSelect: () => onOpenMediaModal('link') },
          (hasSelection || block.text.trim().length > 0) && {
            label: 'IA',
            icon: <SparklesIcon size={14} />,
            submenu: [
              ...SELECTION_AI_ITEMS.map((item) => ({
                label: item.label,
                onSelect: () => launchLineAi(item),
              })),
              { kind: 'separator' as const },
              { label: 'Instrução livre…', shortcut: 'Ctrl+J', onSelect: () => launchLineAi(undefined) },
            ],
          },
          hasSelection && { kind: 'separator' },
          {
            label: 'Transformar em',
            submenu: [
              { label: 'Texto', onSelect: () => setLineKind(block.id, '') },
              { label: 'Título 1', onSelect: () => setLineKind(block.id, '# ') },
              { label: 'Título 2', onSelect: () => setLineKind(block.id, '## ') },
              { label: 'Título 3', onSelect: () => setLineKind(block.id, '### ') },
              { kind: 'separator' },
              { label: 'Lista', onSelect: () => setLineKind(block.id, '- ') },
              { label: 'Lista numerada', onSelect: () => setLineKind(block.id, '1. ') },
              { label: 'Tarefa', onSelect: () => setLineKind(block.id, '- [ ] ') },
              { label: 'Citação', onSelect: () => setLineKind(block.id, '> ') },
            ],
          },
          ...blockCommonItems(block, index, 'linha'),
        ];
      }

      const noun = BLOCK_NOUNS[block.type] ?? 'bloco';
      const typeItems: MenuEntry[] = [];
      if (block.type === 'linkCard') {
        typeItems.push(
          ...buildLinkMenu(block.url),
          {
            label: 'Converter em link no texto',
            onSelect: () =>
              commitBlocks(
                blocks.map((b) =>
                  b.id === block.id
                    ? createEmptyLineBlock(
                        block.title && block.title !== block.url
                          ? `[${block.title.replace(/[[\]]/g, '')}](${block.url})`
                          : block.url,
                      )
                    : b,
                ),
              ),
          },
          { kind: 'separator' },
        );
      } else if (anchor) {
        typeItems.push(...buildLinkMenu(anchor.href), { kind: 'separator' });
      } else if (field && !field.readOnly) {
        typeItems.push(...buildTextFieldMenu(field), { kind: 'separator' });
      }
      const img = target.closest('img') as HTMLImageElement | null;
      if (img && /^https?:\/\//i.test(img.src) && block.type !== 'linkCard') {
        typeItems.push(
          { label: 'Abrir imagem', onSelect: () => window.open(img.src, '_blank', 'noopener,noreferrer') },
          { kind: 'separator' },
        );
      }
      return [...typeItems, ...blockCommonItems(block, index, noun)];
    };

    // Drag and Drop handlers (internal block reorder + OS file drop)
    const handleDragStart = (e: DragEvent<HTMLElement>, blockId: string) => {
      const group = selectedBlockIds.includes(blockId) ? selectedBlockIds : [blockId];
      draggingIdsRef.current = group;
      setDraggingIds(group);
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', blockId);
    };

    const handleDragOverRow = (e: DragEvent<HTMLDivElement>, index: number) => {
      if (draggingIdsRef.current.length === 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const rect = e.currentTarget.getBoundingClientRect();
      const position: 'before' | 'after' =
        e.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      setDropTarget({ index, position });
    };

    const handleDropRow = (e: DragEvent<HTMLDivElement>, index: number) => {
      const activeDragging = draggingIdsRef.current;
      if (activeDragging.length === 0) return;
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      const isAfter = e.clientY >= rect.top + rect.height / 2;
      const targetIndex = isAfter ? index + 1 : index;
      commitBlocks(reorderBlocks(blocks, activeDragging, targetIndex));
      draggingIdsRef.current = [];
      setDraggingIds([]);
      setDropTarget(null);
    };

    const handleDragEnd = () => {
      draggingIdsRef.current = [];
      setDraggingIds([]);
      setDropTarget(null);
    };

    const isExternalFileDrag = (e: DragEvent<HTMLElement>): boolean =>
      draggingIdsRef.current.length === 0 &&
      Array.from(e.dataTransfer?.types ?? []).includes('Files');

    const handleContainerDragEnter = (e: DragEvent<HTMLDivElement>) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      fileDragDepthRef.current += 1;
      setFileDropActive(true);
    };

    const handleContainerDragOver = (e: DragEvent<HTMLDivElement>) => {
      if (!isExternalFileDrag(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    };

    const handleContainerDragLeave = (e: DragEvent<HTMLDivElement>) => {
      if (!isExternalFileDrag(e)) return;
      fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
      if (fileDragDepthRef.current === 0) {
        setFileDropActive(false);
      }
    };

    const handleFilesDroppedOrPasted = async (files: FileList | File[]) => {
      const list = Array.from(files);
      if (list.length === 0) return;

      const created: EditorBlock[] = [];
      let unsupportedCount = 0;

      for (const file of list) {
        const blk = await fileToEditorBlock(file, note.id);
        if (blk) created.push(blk);
        else unsupportedCount += 1;
      }

      if (created.length > 0) {
        const insertAt = getInsertionIndex();
        const nextBlocks = [
          ...blocks.slice(0, insertAt),
          ...created,
          ...blocks.slice(insertAt),
        ];
        commitBlocks(nextBlocks);
        onNotify(
          created.length === 1
            ? 'Arquivo inserido na nota'
            : `${created.length} arquivos inseridos na nota`,
        );
      }

      if (unsupportedCount > 0) {
        onNotify('Formato de arquivo não suportado.');
      }
    };

    const handleContainerDrop = (e: DragEvent<HTMLDivElement>) => {
      fileDragDepthRef.current = 0;
      setFileDropActive(false);
      if (draggingIdsRef.current.length > 0) return;
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      e.preventDefault();
      void handleFilesDroppedOrPasted(files);
    };

    const handleContainerPaste = (e: ClipboardEvent<HTMLDivElement>) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const pastedFiles = items
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter((f): f is File => f !== null);

      if (pastedFiles.length > 0) {
        e.preventDefault();
        void handleFilesDroppedOrPasted(pastedFiles);
        recordActivity({
          category: 'media',
          action: `${pastedFiles.length} arquivo(s) colado(s) (Ctrl+V)`,
          noteId: note.id,
          noteTitle: getSafeActivityNoteLabel(note),
        });
        return;
      }

      const active = document.activeElement;
      const isEditingField =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        isLineEditorElement(active);

      const rawClip = (e.clipboardData?.getData('text/plain') ?? '').replace(/\r\n?/g, '\n');

      if (!isEditingField && selectedBlockIds.length > 0) {
        const clipText = rawClip || lastCopiedBlocksMarkdown.replace(/\r\n?/g, '\n');
        if (clipText.trim()) {
          e.preventDefault();
          const parsed = parsePasted(clipText);
          if (parsed.length > 0) {
            const currentBlocks = blocksRef.current;
            const selectedSet = new Set(selectedBlockIds);
            const firstIdx = currentBlocks.findIndex((b) => selectedSet.has(b.id));
            if (firstIdx !== -1) {
              const before = currentBlocks.slice(0, firstIdx).filter((b) => !selectedSet.has(b.id));
              const after = currentBlocks.slice(firstIdx).filter((b) => !selectedSet.has(b.id));
              const fresh = parsed.map((b) => ({ ...b, id: createBlockId() }));
              fresh.forEach((b) => markFreshBlock(b.id));
              commitBlocks([...before, ...fresh, ...after]);
              setSelectedBlockIds(fresh.map((b) => b.id));
              onNotify(`${fresh.length} bloco(s) colado(s) (Ctrl+V)`);
              return;
            }
          }
        }
      }

      if (
        !isEditingField &&
        selectedBlockIds.length === 0 &&
        containerRef.current?.contains(active) &&
        rawClip.trim()
      ) {
        e.preventDefault();
        const parsed = parsePasted(rawClip);
        if (parsed.length > 0) {
          const currentBlocks = blocksRef.current;
          const insertAt = getInsertionIndex();
          const fresh = parsed.map((b) => ({ ...b, id: createBlockId() }));
          fresh.forEach((b) => markFreshBlock(b.id));
          commitBlocks([...currentBlocks.slice(0, insertAt), ...fresh, ...currentBlocks.slice(insertAt)]);
          const lastLine = [...fresh].reverse().find((b) => b.type === 'line');
          if (lastLine && lastLine.type === 'line') {
            focusBlockAt(lastLine.id, lastLine.text.length, lastLine.text.length);
          }
          onNotify(`${fresh.length} bloco(s) colado(s) (Ctrl+V)`);
          return;
        }
      }

      // Auto-link when pasting a URL over selected text in a focused line
      if (isLineEditorElement(active) && active.selectionEnd > active.selectionStart) {
        const pasted = rawClip.trim();
        if (isSafeLinkUrl(pasted) && focusedBlockId) {
          const blk = blocks.find((b) => b.id === focusedBlockId && b.type === 'line');
          if (blk && blk.type === 'line') {
            e.preventDefault();
            const start = active.selectionStart;
            const end = active.selectionEnd;
            const selected = blk.text.slice(start, end);
            const md = `[${selected}](${pasted})`;
            const nextText = `${blk.text.slice(0, start)}${md}${blk.text.slice(end)}`;
            commitBlocks(blocks.map((b) => (b.id === blk.id ? { ...b, text: nextText } : b)));
            focusBlockAt(blk.id, start + md.length, start + md.length);
            return;
          }
        }
      }

      // A lone URL pasted into an empty line becomes a link card with a preview
      if (isLineEditorElement(active) && focusedBlockId) {
        const pastedUrl = rawClip.trim();
        if (isPreviewableUrl(pastedUrl) && !/\s/.test(pastedUrl)) {
          const blkIdx = blocks.findIndex((b) => b.id === focusedBlockId);
          const blk = blkIdx >= 0 ? blocks[blkIdx] : null;
          if (blk && blk.type === 'line' && blk.text.trim() === '') {
            e.preventDefault();
            const card = createLinkCardBlock(pastedUrl, pastedUrl, '');
            const after = createEmptyLineBlock('');
            markFreshBlock(card.id);
            commitBlocks([...blocks.slice(0, blkIdx), card, after, ...blocks.slice(blkIdx + 1)]);
            focusBlockAt(after.id, 0, 0);
            onNotify('Link virou cartão · Ctrl+Z desfaz');
            return;
          }
        }
      }

      // Multi-line or structured block paste inside a focused line block
      if (isLineEditorElement(active) && focusedBlockId) {
        const isMultiLineOrBlock =
          rawClip.includes('\n') ||
          /^\s*(```|:::|!\[|\[\[subpage:|\|.+\|)/m.test(rawClip);
        if (isMultiLineOrBlock) {
          const blkIdx = blocks.findIndex((b) => b.id === focusedBlockId && b.type === 'line');
          const blk = blkIdx >= 0 ? blocks[blkIdx] : null;
          if (blk && blk.type === 'line') {
            const start = active.selectionStart;
            const end = active.selectionEnd;
            const suffix = blk.text.slice(end);
            const merged = `${blk.text.slice(0, start)}${rawClip}${suffix}`;
            const parsed = parsePasted(merged);
            if (parsed.length > 0) {
              e.preventDefault();
              parsed.forEach((b) => markFreshBlock(b.id));
              commitBlocks([
                ...blocks.slice(0, blkIdx),
                ...parsed,
                ...blocks.slice(blkIdx + 1),
              ]);
              const lastLine = [...parsed].reverse().find((b) => b.type === 'line');
              if (lastLine && lastLine.type === 'line') {
                const caretPos =
                  lastLine === parsed[parsed.length - 1] &&
                  suffix.length > 0 &&
                  lastLine.text.endsWith(suffix)
                    ? Math.max(0, lastLine.text.length - suffix.length)
                    : lastLine.text.length;
                focusBlockAt(lastLine.id, caretPos, caretPos);
              }
              return;
            }
          }
        }

        // Single-line plain text paste inside a focused RichLineEditor (atomic undo, exact caret)
        if (rawClip.length > 0) {
          const blk = blocks.find((b) => b.id === focusedBlockId && b.type === 'line');
          if (blk && blk.type === 'line') {
            e.preventDefault();
            const start = Math.min(active.selectionStart, blk.text.length);
            const end = Math.min(active.selectionEnd, blk.text.length);
            const nextText = `${blk.text.slice(0, start)}${rawClip}${blk.text.slice(end)}`;
            const caretPos = start + rawClip.length;
            commitBlocks(blocks.map((b) => (b.id === blk.id ? { ...b, text: nextText } : b)));
            focusBlockAt(blk.id, caretPos, caretPos);
            return;
          }
        }
      }
    };

    const handleContainerCopy = (e: ClipboardEvent<HTMLDivElement>, cut = false) => {
      const active = document.activeElement;
      const isEditingField =
        active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        isLineEditorElement(active);
      if (isEditingField || selectedBlockIds.length === 0) return;
      const currentBlocks = blocksRef.current;
      const selectedSet = new Set(selectedBlockIds);
      const targetBlocks = currentBlocks.filter((b) => selectedSet.has(b.id));
      if (targetBlocks.length === 0) return;
      const markdown = serializeBlocksToContent(targetBlocks);
      lastCopiedBlocksMarkdown = markdown;
      e.preventDefault();
      e.clipboardData?.setData('text/plain', markdown);
      if (cut) {
        commitBlocks(currentBlocks.filter((b) => !selectedSet.has(b.id)));
        setSelectedBlockIds([]);
        onNotify(
          targetBlocks.length === 1
            ? 'Bloco recortado (Ctrl+X)'
            : `${targetBlocks.length} blocos recortados (Ctrl+X)`,
        );
      } else {
        onNotify(
          targetBlocks.length === 1
            ? 'Bloco copiado (Ctrl+C)'
            : `${targetBlocks.length} blocos copiados (Ctrl+C)`,
        );
      }
    };

    // Marquee selection in empty editor margins
    /** Is this spot under the last line, with nothing there? */
    const isBlankBelow = (e: ReactMouseEvent<HTMLDivElement>) => {
      const target = e.target as HTMLElement;
      if (target !== e.currentTarget && !target.classList.contains('writing-tail')) return false;
      const last = blockRowRefs.current[blocks[blocks.length - 1].id];
      return Boolean(last) && e.clientY > last!.getBoundingClientRect().bottom;
    };

    /** Opens lines down to this height, as on paper, with the caret in the one that is there. */
    const openLinesTo = (clientY: number) => {
      const lastRow = blockRowRefs.current[blocks[blocks.length - 1].id];
      if (!lastRow) return;
      const from = lastRow.getBoundingClientRect().bottom;
      const open = () => {
        const line = createEmptyLineBlock('');
        openedLinesRef.current.add(line.id);
        return line;
      };
      const lines = [open()];
      // The first one tells how tall a line is, in this font and at this size.
      flushSync(() => setBlocks([...blocks, ...lines]));
      const row = blockRowRefs.current[lines[0].id];
      const step = row ? row.getBoundingClientRect().bottom - from : 0;
      // What stands under the text goes down with each line, so there the height says nothing.
      if (step > 0 && childSubpages.length + backlinks.length === 0) {
        while (from + step * lines.length < clientY) lines.push(open());
      }
      if (lines.length > 1) setBlocks([...blocks, ...lines]);
      focusBlockAt(lines[lines.length - 1].id, 0);
    };

    const handleContainerClick = (e: ReactMouseEvent<HTMLDivElement>) => {
      const pressed = blankPressRef.current;
      blankPressRef.current = false;
      if (pressed && isBlankBelow(e)) openLinesTo(e.clientY);
    };

    const handleContainerMouseDown = (e: ReactMouseEvent<HTMLDivElement>) => {
      blankPressRef.current = false;
      if (e.button !== 0) return;
      const target = e.target as HTMLElement;
      blankPressRef.current =
        !e.shiftKey && !selectionAtPressRef.current && !slashState && !wikiState && isBlankBelow(e);
      // Only start marquee when clicking outside interactive inputs/blocks
      if (
        target.closest(
          'input, textarea, button, select, a, .pore-table-editor, .pore-codeblock, .pore-postit, .pore-callout, .pore-gif-card, .subpage-card, .block-gutter, .slash-menu, .selection-toolbar, .group-action-bar, .ai-inline-bar',
        )
      ) {
        return;
      }

      const startX = e.clientX;
      const startY = e.clientY;
      let started = false;

      const handleMove = (moveEvt: MouseEvent) => {
        const dx = Math.abs(moveEvt.clientX - startX);
        const dy = Math.abs(moveEvt.clientY - startY);
        if (!started && dx < 6 && dy < 6) return;
        if (!started) {
          // This drag selects blocks, not text: without this the browser also selects
          // every word it crosses, the title and the toolbar included.
          document.documentElement.classList.add('pore-marquee-dragging');
        }
        started = true;
        blankPressRef.current = false;
        window.getSelection()?.removeAllRanges();

        const rect: MarqueeRect = {
          left: Math.min(startX, moveEvt.clientX),
          top: Math.min(startY, moveEvt.clientY),
          width: Math.abs(moveEvt.clientX - startX),
          height: Math.abs(moveEvt.clientY - startY),
        };
        setMarqueeRect(rect);

        const hits: string[] = [];
        for (const block of blocks) {
          const rowEl = blockRowRefs.current[block.id];
          if (!rowEl) continue;
          const bRect = rowEl.getBoundingClientRect();
          const intersects = !(
            bRect.right < rect.left ||
            bRect.left > rect.left + rect.width ||
            bRect.bottom < rect.top ||
            bRect.top > rect.top + rect.height
          );
          if (intersects) hits.push(block.id);
        }
        setSelectedBlockIds(hits);
      };

      const handleUp = () => {
        window.removeEventListener('mousemove', handleMove);
        window.removeEventListener('mouseup', handleUp);
        setMarqueeRect(null);
        document.documentElement.classList.remove('pore-marquee-dragging');
        if (started) {
          window.getSelection()?.removeAllRanges();
          containerRef.current?.focus({ preventScroll: true });
        }
      };

      window.addEventListener('mousemove', handleMove);
      window.addEventListener('mouseup', handleUp);
    };

    const renderRenderedLine = (text: string, blockId: string) => {
      if (text.trim() === '') {
        return <div className="block-line-empty">Clique para escrever ou digite / para comandos…</div>;
      }

      if (/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/.test(text)) {
        return <hr className="block-inline-hr" />;
      }

      const headingMatch = text.match(/^(#{1,4})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        return (
          <div className={`block-rendered-heading block-rendered-h${level}`}>
            <MarkdownInline
              nodes={parseInline(headingMatch[2])}
              allNotes={allNotes}
              onSelectTag={onSelectTag}
              onSelectNote={onSelectNote}
              onCreateLinkedNote={onCreateLinkedNote}
            />
          </div>
        );
      }

      const taskMatch = text.match(/^(\s*[-*]\s+\[)([ xX])(\]\s*)(.*)$/);
      if (taskMatch) {
        const checked = taskMatch[2].toLowerCase() === 'x';
        return (
          <div className="block-rendered-task">
            <input
              type="checkbox"
              className="task-checkbox"
              checked={checked}
              onClick={(e) => e.stopPropagation()}
              onChange={() => {
                const toggled = `${taskMatch[1]}${checked ? ' ' : 'x'}${taskMatch[3]}${taskMatch[4]}`;
                commitBlocks(
                  blocks.map((b) => (b.id === blockId ? { ...b, text: toggled } : b)),
                );
              }}
              aria-label="Alternar tarefa"
            />
            <span className={checked ? 'task-label--checked' : undefined}>
              <MarkdownInline
                nodes={parseInline(taskMatch[4])}
                allNotes={allNotes}
                onSelectTag={onSelectTag}
                onSelectNote={onSelectNote}
                onCreateLinkedNote={onCreateLinkedNote}
              />
            </span>
          </div>
        );
      }

      const ulMatch = text.match(/^\s*[-*+]\s+(.*)$/);
      if (ulMatch) {
        return (
          <div className="block-rendered-list">
            <span className="block-bullet" aria-hidden="true">•</span>
            <span>
              <MarkdownInline
                nodes={parseInline(ulMatch[1])}
                allNotes={allNotes}
                onSelectTag={onSelectTag}
                onSelectNote={onSelectNote}
                onCreateLinkedNote={onCreateLinkedNote}
              />
            </span>
          </div>
        );
      }

      const olMatch = text.match(/^\s*(\d+)\.\s+(.*)$/);
      if (olMatch) {
        return (
          <div className="block-rendered-list">
            <span className="block-ol-num">{olMatch[1]}.</span>
            <span>
              <MarkdownInline
                nodes={parseInline(olMatch[2])}
                allNotes={allNotes}
                onSelectTag={onSelectTag}
                onSelectNote={onSelectNote}
                onCreateLinkedNote={onCreateLinkedNote}
              />
            </span>
          </div>
        );
      }

      const quoteMatch = text.match(/^\s*>\s?(.*)$/);
      if (quoteMatch) {
        return (
          <div className="block-rendered-quote">
            <MarkdownInline
              nodes={parseInline(quoteMatch[1])}
              allNotes={allNotes}
              onSelectTag={onSelectTag}
              onSelectNote={onSelectNote}
              onCreateLinkedNote={onCreateLinkedNote}
            />
          </div>
        );
      }

      return (
        <div className="block-rendered-p">
          <MarkdownInline
            nodes={parseInline(text)}
            allNotes={allNotes}
            onSelectTag={onSelectTag}
            onSelectNote={onSelectNote}
            onCreateLinkedNote={onCreateLinkedNote}
          />
        </div>
      );
    };

    return (
      <div
        ref={containerRef}
        tabIndex={-1}
        className={`writing-column writing-column--blocks${
          fileDropActive ? ' writing-column--file-drop' : ''
        }`}
        data-font={font}
        style={{ ['--editor-font-size' as string]: `${fontSize}px` }}
        onMouseDown={handleContainerMouseDown}
        onClick={handleContainerClick}
        onKeyDownCapture={handleContainerKeyDownCapture}
        onDragEnter={handleContainerDragEnter}
        onDragOver={handleContainerDragOver}
        onDragLeave={handleContainerDragLeave}
        onDrop={handleContainerDrop}
        onCopy={(e) => handleContainerCopy(e, false)}
        onCut={(e) => handleContainerCopy(e, true)}
        onPaste={handleContainerPaste}
      >
        {fileDropActive && (
          <div className="file-drop-overlay" aria-hidden="true">
            <UploadIcon size={20} />
            <span>Solte para inserir imagem, áudio, vídeo, PDF, DOCX, Excel ou MD</span>
          </div>
        )}
        <PageCoverBanner
          coverId={note.pageCover}
          pickerOpenSignal={coverPickerSignal}
          onChangeCover={onUpdatePageCover}
        />
        <div className="note-head-controls">
          <button
            type="button"
            className={`note-icon-btn${note.icon ? ' note-icon-btn--has-icon' : ''}`}
            onClick={onOpenIconPicker}
            title="Definir ícone da nota"
          >
            {note.icon ? (
              <span className="note-icon-char">
                <NoteIcon value={note.icon} size={36} />
              </span>
            ) : (
              <>
                <SparklesIcon size={14} />
                <span>Ícone</span>
              </>
            )}
          </button>

          {onUpdatePageCover && (
            <button
              type="button"
              className="note-subpage-add-btn"
              onClick={() => {
                if (!note.pageCover) {
                  onUpdatePageCover(PAGE_COVER_OPTIONS[0].id);
                }
                setCoverPickerSignal((n) => n + 1);
              }}
              title={note.pageCover ? 'Abrir galeria de capas' : 'Adicionar capa à página'}
            >
              <CoverBannerIcon size={14} />
              <span>{note.pageCover ? 'Galeria de capas' : 'Capa'}</span>
            </button>
          )}

          <button
            type="button"
            className="note-subpage-add-btn"
            onClick={onCreateSubpage}
            title="Criar subpágina dentro desta nota"
          >
            <FilePlusIcon size={14} />
            <span>Subpágina</span>
          </button>
        </div>

        <input
          ref={titleRef}
          type="text"
          className="title-input"
          placeholder="Sem título"
          value={note.title}
          spellCheck={spellCheck}
          lang={spellLang}
          {...extAttrs}
          onChange={(e) => {
            onUpdateTitle(e.target.value);
            onTypingActivity();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'ArrowDown') {
              const firstLine = blocks.find((b) => b.type === 'line');
              if (firstLine) {
                e.preventDefault();
                focusBlockAt(firstLine.id, 0);
              }
            }
          }}
          aria-label="Título da nota"
        />

        <div className={`block-list${selectedBlockIds.length > 0 ? ' block-list--selecting' : ''}`}>
          {blocks.map((block, index) => {
            const isSelected = selectedBlockIds.includes(block.id);
            // Neighbouring selected lines join into one highlight instead of separate stripes.
            const joinsAbove = isSelected && index > 0 && selectedBlockIds.includes(blocks[index - 1].id);
            const joinsBelow =
              isSelected && index < blocks.length - 1 && selectedBlockIds.includes(blocks[index + 1].id);
            const isDragging = draggingIds.includes(block.id);
            const isDropBefore = dropTarget?.index === index && dropTarget.position === 'before';
            const isDropAfter = dropTarget?.index === index && dropTarget.position === 'after';

            const rowClasses = [
              'block-row',
              freshBlockIdsRef.current.has(block.id) ? 'block-row--fresh' : '',
              isSelected ? 'block-row--selected' : '',
              joinsAbove ? 'block-row--joins-above' : '',
              joinsBelow ? 'block-row--joins-below' : '',
              isDragging ? 'block-row--dragging' : '',
              isDropBefore ? 'block-drop-before' : '',
              isDropAfter ? 'block-drop-after' : '',
            ]
              .filter(Boolean)
              .join(' ');

            return (
              <div
                key={block.id}
                ref={(el) => {
                  blockRowRefs.current[block.id] = el;
                }}
                className={rowClasses}
                onContextMenu={ctx((e) => buildBlockMenu(e, block, index))}
                onDragOver={(e) => handleDragOverRow(e, index)}
                onDrop={(e) => handleDropRow(e, index)}
              >
                <div className="block-gutter">
                  <button
                    type="button"
                    className={`block-select-dot${isSelected ? ' block-select-dot--active' : ''}`}
                    onClick={(e) => handleGutterToggle(e, block.id)}
                    title="Selecionar linha / Shift+Click para grupo"
                    aria-label="Selecionar bloco"
                    aria-pressed={isSelected}
                  >
                    {isSelected && <CheckIcon size={12} />}
                  </button>
                  <button
                    type="button"
                    className="block-drag-handle"
                    draggable
                    onDragStart={(e) => handleDragStart(e, block.id)}
                    onDragEnd={handleDragEnd}
                    title="Arrastar para reordenar"
                    aria-label="Arrastar linha"
                  >
                    <GripIcon size={14} />
                  </button>
                </div>

                <div className="block-content">
                  {block.type === 'line' && (
                    <>
                      {focusedBlockId === block.id ? (
                        <div className="block-line-edit-wrap">
                          {selectionOverlay?.blockId === block.id &&
                            selectionOverlay.end > selectionOverlay.start && (
                              <div
                                ref={selectionToolbarRef}
                                className="selection-toolbar"
                                onMouseDown={(e) => e.preventDefault()}
                              >
                                {/* Android's back closes an open submenu, as it does the slash and [[link]] menus. */}
                                {selectionMenu && <BackLayer onBack={() => setSelectionMenu(null)} />}
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyInlineActionToFocused({ kind: 'wrap', prefix: '**' })
                                  }
                                  title="Negrito (Ctrl+B)"
                                >
                                  <BoldIcon size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyInlineActionToFocused({ kind: 'wrap', prefix: '*' })
                                  }
                                  title="Itálico (Ctrl+I)"
                                >
                                  <ItalicIcon size={12} />
                                </button>
                                <div className="selection-toolbar-wrap">
                                  <button
                                    type="button"
                                    className={selectionMenu === 'underline' ? 'is-open' : undefined}
                                    onClick={() =>
                                      setSelectionMenu((m) =>
                                        m === 'underline' ? null : 'underline',
                                      )
                                    }
                                    title="Estilos de sublinhado"
                                  >
                                    <UnderlineIcon size={12} />
                                  </button>
                                  {selectionMenu === 'underline' && (
                                    <div className="selection-popover">
                                      <div className="selection-menu-list">
                                        {UNDERLINE_STYLES.map((u) => (
                                          <button
                                            key={u.id}
                                            type="button"
                                            className="selection-menu-item"
                                            onClick={() =>
                                              applyInlineActionToFocused({
                                                kind: 'underline',
                                                style: u.id,
                                              })
                                            }
                                          >
                                            <u className={`md-underline md-underline--${u.id}`}>
                                              Aa
                                            </u>
                                            <span>{u.label}</span>
                                          </button>
                                        ))}
                                        <button
                                          type="button"
                                          className="selection-menu-item selection-menu-item--clear"
                                          onClick={() =>
                                            applyInlineActionToFocused({
                                              kind: 'underline',
                                              style: null,
                                            })
                                          }
                                        >
                                          Remover sublinhado
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    applyInlineActionToFocused({ kind: 'wrap', prefix: '~~' })
                                  }
                                  title="Tachado"
                                >
                                  <StrikethroughIcon size={12} />
                                </button>

                                <div className="selection-toolbar-wrap">
                                  <button
                                    type="button"
                                    className={selectionMenu === 'color' ? 'is-open' : undefined}
                                    onClick={() =>
                                      setSelectionMenu((m) => (m === 'color' ? null : 'color'))
                                    }
                                    title="Cor do texto"
                                  >
                                    <TextColorIcon size={12} />
                                  </button>
                                  {selectionMenu === 'color' && (
                                    <div className="selection-popover">
                                      <div className="selection-dot-grid">
                                        {TEXT_COLORS.map((c) => (
                                          <button
                                            key={c.id}
                                            type="button"
                                            className="selection-dot-btn"
                                            title={c.label}
                                            aria-label={c.label}
                                            onClick={() =>
                                              applyInlineActionToFocused({
                                                kind: 'textColor',
                                                color: c.id,
                                              })
                                            }
                                          >
                                            <span className={`fmt-color-aa md-color--${c.id}`}>
                                              A
                                            </span>
                                          </button>
                                        ))}
                                      </div>
                                      <button
                                        type="button"
                                        className="selection-menu-item selection-menu-item--clear"
                                        onClick={() =>
                                          applyInlineActionToFocused({
                                            kind: 'textColor',
                                            color: null,
                                          })
                                        }
                                      >
                                        Cor padrão
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <div className="selection-toolbar-wrap">
                                  <button
                                    type="button"
                                    className={selectionMenu === 'highlight' ? 'is-open' : undefined}
                                    onClick={() =>
                                      setSelectionMenu((m) =>
                                        m === 'highlight' ? null : 'highlight',
                                      )
                                    }
                                    title="Cor do grifado"
                                  >
                                    <HighlightIcon size={12} />
                                  </button>
                                  {selectionMenu === 'highlight' && (
                                    <div className="selection-popover">
                                      <div className="selection-dot-grid">
                                        {HIGHLIGHT_COLORS.map((h) => (
                                          <button
                                            key={h.id}
                                            type="button"
                                            className="selection-dot-btn"
                                            title={h.label}
                                            aria-label={`Grifar ${h.label}`}
                                            onClick={() =>
                                              applyInlineActionToFocused({
                                                kind: 'highlight',
                                                color: h.id,
                                              })
                                            }
                                          >
                                            <span
                                              className="fmt-swatch-dot"
                                              style={{ backgroundColor: h.swatch }}
                                            />
                                          </button>
                                        ))}
                                      </div>
                                      <button
                                        type="button"
                                        className="selection-menu-item selection-menu-item--clear"
                                        onClick={() =>
                                          applyInlineActionToFocused({
                                            kind: 'highlight',
                                            color: null,
                                          })
                                        }
                                      >
                                        Sem grifado
                                      </button>
                                    </div>
                                  )}
                                </div>

                                <div className="selection-toolbar-wrap">
                                  <button
                                    type="button"
                                    className={`selection-toolbar-text${
                                      selectionMenu === 'more' ? ' is-open' : ''
                                    }`}
                                    onClick={() =>
                                      setSelectionMenu((m) => (m === 'more' ? null : 'more'))
                                    }
                                    title="Mais estilos (Pílula, Destaque, Spoiler, x², x₂, Tecla, CAPS)"
                                  >
                                    +
                                  </button>
                                  {selectionMenu === 'more' && (
                                    <div className="selection-popover">
                                      <div className="selection-menu-list">
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({ kind: 'wrap', prefix: '::' })
                                          }
                                        >
                                          <TagMarkIcon size={14} />
                                          <span>Pílula</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({ kind: 'wrap', prefix: '!!' })
                                          }
                                        >
                                          <ZapIcon size={14} />
                                          <span>Destaque sólido</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({ kind: 'wrap', prefix: '||' })
                                          }
                                        >
                                          <span className="fmt-style-badge">||</span>
                                          <span>Spoiler / Oculto</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({
                                              kind: 'decoration',
                                              decoration: 'sup',
                                            })
                                          }
                                        >
                                          <span className="fmt-style-badge">x²</span>
                                          <span>Sobrescrito</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({
                                              kind: 'decoration',
                                              decoration: 'sub',
                                            })
                                          }
                                        >
                                          <span className="fmt-style-badge">x₂</span>
                                          <span>Subscrito</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({
                                              kind: 'decoration',
                                              decoration: 'kbd',
                                            })
                                          }
                                        >
                                          <kbd className="md-kbd">Kbd</kbd>
                                          <span>Tecla</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({
                                              kind: 'decoration',
                                              decoration: 'caps',
                                            })
                                          }
                                        >
                                          <span className="md-caps">Aa</span>
                                          <span>Versalete</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({ kind: 'wrap', prefix: '`' })
                                          }
                                        >
                                          <CodeIcon size={14} />
                                          <span>Código</span>
                                        </button>
                                        <button
                                          type="button"
                                          className="selection-menu-item"
                                          onClick={() =>
                                            applyInlineActionToFocused({ kind: 'size', size: 'lg' })
                                          }
                                        >
                                          <span className="fmt-style-badge">A+</span>
                                          <span>Aumentar texto</span>
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>

                                <button
                                  type="button"
                                  onClick={() => applyInlineActionToFocused({ kind: 'clear' })}
                                  title="Limpar formatação"
                                >
                                  <EraserIcon size={12} />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onOpenMediaModal('link')}
                                  title="Inserir link"
                                >
                                  <LinkIcon size={12} />
                                </button>
                                <span className="selection-toolbar-sep" aria-hidden="true" />
                                <div className="selection-toolbar-wrap">
                                  <button
                                    type="button"
                                    className={`selection-toolbar-ai${
                                      selectionMenu === 'ai' ? ' is-open' : ''
                                    }`}
                                    title="Ações de IA no trecho selecionado (Ctrl+J)"
                                    aria-label="Editar trecho com IA"
                                    aria-expanded={selectionMenu === 'ai'}
                                    onClick={() =>
                                      setSelectionMenu((m) => (m === 'ai' ? null : 'ai'))
                                    }
                                  >
                                    <SparklesIcon size={12} />
                                    <span>IA</span>
                                  </button>
                                  {selectionMenu === 'ai' && (
                                    <div
                                      className="selection-popover selection-popover--ai"
                                      role="menu"
                                      aria-label="Ações de IA"
                                    >
                                      <div className="selection-menu-list">
                                        {SELECTION_AI_ITEMS.map((item) => (
                                          <button
                                            key={item.label}
                                            type="button"
                                            role="menuitem"
                                            className="selection-menu-item"
                                            onClick={() => {
                                              const selected = block.text.slice(
                                                selectionOverlay.start,
                                                selectionOverlay.end,
                                              );
                                              if (!selected.trim()) return;
                                              setSelectionMenu(null);
                                              openInlineAi({
                                                mode: 'selection',
                                                blockId: block.id,
                                                start: selectionOverlay.start,
                                                end: selectionOverlay.end,
                                                line: block.text,
                                                autoRun: item,
                                              });
                                            }}
                                          >
                                            <span>{item.label}</span>
                                          </button>
                                        ))}
                                        <button
                                          type="button"
                                          role="menuitem"
                                          className="selection-menu-item selection-menu-item--clear"
                                          onClick={() => {
                                            const selected = block.text.slice(
                                              selectionOverlay.start,
                                              selectionOverlay.end,
                                            );
                                            if (!selected.trim()) return;
                                            setSelectionMenu(null);
                                            openInlineAi({
                                              mode: 'selection',
                                              blockId: block.id,
                                              start: selectionOverlay.start,
                                              end: selectionOverlay.end,
                                              line: block.text,
                                            });
                                          }}
                                        >
                                          <span>Instrução livre…</span>
                                        </button>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}

                          <RichLineEditor
                            ref={(el) => {
                              lineRefs.current[block.id] = el;
                            }}
                            value={block.text}
                            placeholder="Escreva ou digite / para inserir…"
                            onChangeValue={(next) => handleLineChange(block.id, next)}
                            onKeyDown={(e) => handleLineKeyDown(e, block, index)}
                            onSelect={(e) => {
                              const target = e.currentTarget;
                              if (target.selectionEnd <= target.selectionStart) {
                                setSelectionMenu(null);
                              }
                              setSelectionOverlay({
                                blockId: block.id,
                                start: target.selectionStart,
                                end: target.selectionEnd,
                              });
                            }}
                            // A click can land after onBlur below closed the line, and before the screen shows it.
                            onFocus={() => {
                              const prevTimer = blurTimersRef.current[block.id];
                              if (prevTimer !== undefined) {
                                window.clearTimeout(prevTimer);
                                delete blurTimersRef.current[block.id];
                              }
                              setFocusedBlockId(block.id);
                            }}
                            onBlur={() => {
                              const prevTimer = blurTimersRef.current[block.id];
                              if (prevTimer !== undefined) {
                                window.clearTimeout(prevTimer);
                              }
                              // Keep focusedBlockId short-lived only when clicking outside
                              blurTimersRef.current[block.id] = window.setTimeout(() => {
                                delete blurTimersRef.current[block.id];
                                const el = lineRefs.current[block.id];
                                const liveBlock = blocksRef.current.find((b) => b.id === block.id);
                                if (el && liveBlock && liveBlock.type === 'line' && el.value !== liveBlock.text) {
                                  handleLineChangeRef.current(block.id, el.value);
                                }
                                // Keep textarea mounted when user clicks floating extension widget outside #root (e.g. QuillBot)
                                if (!lastPointerInsideRootRef.current) {
                                  return;
                                }
                                const activeEl = document.activeElement;
                                if (activeEl !== el) {
                                  setFocusedBlockId((cur) => (cur === block.id ? null : cur));
                                  setSelectionMenu(null);
                                  setSelectionOverlay((cur) =>
                                    cur?.blockId === block.id ? null : cur,
                                  );
                                  setWikiState((cur) =>
                                    cur?.blockId === block.id ? null : cur,
                                  );
                                }
                              }, 120);
                            }}
                            spellCheck={spellCheck}
                            lang={spellLang}
                            extraAttrs={extAttrs}
                            ariaLabel={`Bloco de texto ${index + 1}`}
                          />

                          {slashState?.blockId === block.id &&
                            filteredSlashCommands.length > 0 && (
                              <div
                                className="slash-menu"
                                role="listbox"
                                onMouseDown={(e) => e.preventDefault()}
                              >
                                <BackLayer onBack={() => setSlashState(null)} />
                                {filteredSlashCommands.map((cmd, cmdIdx) => (
                                  <button
                                    key={cmd.id}
                                    type="button"
                                    className={`slash-item${
                                      cmdIdx === slashIndex ? ' slash-item--active' : ''
                                    }`}
                                    onMouseEnter={() => setSlashIndex(cmdIdx)}
                                    onClick={() => cmd.run(block.id)}
                                  >
                                    <span className="slash-item-icon">
                                      {cmd.id === 'slash-table' && <TableIcon size={14} />}
                                      {cmd.id === 'slash-code' && <CodeIcon size={14} />}
                                      {cmd.id === 'slash-diagram' && <ColumnsLayoutIcon size={14} />}
                                      {cmd.id === 'slash-math' && <SparklesIcon size={14} />}
                                      {cmd.id === 'slash-postit' && <StickyNoteIcon size={14} />}
                                      {cmd.id === 'slash-prompt' && <PromptIcon size={14} />}
                                      {cmd.id === 'slash-ai' && <SparklesIcon size={14} />}
                                      {cmd.id === 'slash-callout' && <ZapIcon size={14} />}
                                      {cmd.id === 'slash-toggle' && <ChevronRightIcon size={14} />}
                                      {cmd.id === 'slash-gif' && <GifIcon size={14} />}
                                      {cmd.id === 'slash-image' && <ImageIcon size={14} />}
                                      {cmd.id === 'slash-voice' && <MicIcon size={14} />}
                                      {cmd.id === 'slash-audio' && <AudioIcon size={14} />}
                                      {cmd.id === 'slash-video' && <VideoIcon size={14} />}
                                      {cmd.id === 'slash-link' && <LinkIcon size={14} />}
                                      {cmd.id === 'slash-pdf' && <PdfIcon size={14} />}
                                      {cmd.id === 'slash-docx' && <FileDocIcon size={14} />}
                                      {cmd.id === 'slash-excel' && <SheetIcon size={14} />}
                                      {cmd.id === 'slash-md' && <FilePlusIcon size={14} />}
                                      {cmd.id === 'slash-pore-icon' && <SparklesIcon size={14} />}
                                      {cmd.id === 'slash-anim-emoji' && <SparklesIcon size={14} />}
                                      {cmd.id === 'slash-emoji' && <SmileIcon size={14} />}
                                      {cmd.id === 'slash-subpage' && <FilePlusIcon size={14} />}
                                      {cmd.id === 'slash-task' && <CheckSquareIcon size={14} />}
                                      {![
                                        'slash-table',
                                        'slash-code',
                                        'slash-diagram',
                                        'slash-math',
                                        'slash-postit',
                                        'slash-prompt',
                                        'slash-ai',
                                        'slash-callout',
                                        'slash-toggle',
                                        'slash-gif',
                                        'slash-image',
                                        'slash-voice',
                                        'slash-audio',
                                        'slash-video',
                                        'slash-link',
                                        'slash-pdf',
                                        'slash-docx',
                                        'slash-excel',
                                        'slash-md',
                                        'slash-pore-icon',
                                        'slash-anim-emoji',
                                        'slash-emoji',
                                        'slash-subpage',
                                        'slash-task',
                                      ].includes(cmd.id) && <span>¶</span>}
                                    </span>
                                    <span className="slash-item-body">
                                      <span className="slash-item-label">{cmd.label}</span>
                                      <span className="slash-item-hint">{cmd.hint}</span>
                                    </span>
                                  </button>
                                ))}
                              </div>
                            )}

                          {wikiState?.blockId === block.id &&
                            (filteredWikiOptions.length > 0 || wikiState.query.trim().length > 0) && (
                              <div
                                className="wiki-ac-menu"
                                role="listbox"
                                aria-label="Vincular página"
                                onMouseDown={(e) => e.preventDefault()}
                              >
                                <BackLayer onBack={() => setWikiState(null)} />
                                <div className="wiki-ac-head">Vincular página [[…]]</div>
                                {filteredWikiOptions.map((candidate, idx) => {
                                  const label = candidate.title.trim() || 'Sem título';
                                  return (
                                    <button
                                      key={candidate.id}
                                      type="button"
                                      role="option"
                                      aria-selected={idx === wikiIndex}
                                      className={`wiki-ac-item${
                                        idx === wikiIndex ? ' wiki-ac-item--active' : ''
                                      }`}
                                      onMouseEnter={() => setWikiIndex(idx)}
                                      onClick={() => applyWikiSuggestion(block.id, label)}
                                    >
                                      {candidate.icon ? (
                                        <NoteIcon value={candidate.icon} size={14} />
                                      ) : (
                                        <PageTypeIcon type={getNotePageType(candidate)} size={14} />
                                      )}
                                      <span className="wiki-ac-title">{label}</span>
                                    </button>
                                  );
                                })}
                                {wikiState.query.trim().length > 0 &&
                                  !filteredWikiOptions.some(
                                    (c) =>
                                      c.title.trim().toLowerCase() ===
                                      wikiState.query.trim().toLowerCase(),
                                  ) && (
                                    <button
                                      type="button"
                                      className="wiki-ac-item wiki-ac-item--create"
                                      onClick={() =>
                                        applyWikiSuggestion(block.id, wikiState.query.trim())
                                      }
                                    >
                                      <PlusIcon size={12} />
                                      <span>Inserir link [[{wikiState.query.trim()}]]</span>
                                    </button>
                                  )}
                              </div>
                            )}
                        </div>
                      ) : (
                        <div
                          className="block-line-preview"
                          onClick={(e) => {
                            pendingClickPointRef.current = {
                              blockId: block.id,
                              x: e.clientX,
                              y: e.clientY,
                            };
                            focusBlockAt(block.id, block.text.length);
                          }}
                        >
                          {renderRenderedLine(block.text, block.id)}
                        </div>
                      )}
                    </>
                  )}

                  {block.type === 'table' && (
                    <div className="block-rich-wrap">
                      <TableBlockEditor
                        headers={block.headers}
                        alignments={block.alignments}
                        rows={block.rows}
                        spellCheck={spellCheck}
                        onChange={(nextTable) =>
                          commitBlocks(
                            blocks.map((b) =>
                              b.id === block.id ? { ...b, ...nextTable } : b,
                            ),
                          )
                        }
                      />
                    </div>
                  )}

                  {block.type === 'code' && (
                    <CodeBlockView
                      code={block.code}
                      language={block.language}
                      editable
                      onChangeCode={(code) =>
                        commitBlocks(
                          blocks.map((b) => (b.id === block.id ? { ...b, code } : b)),
                          `code:${block.id}`,
                        )
                      }
                      onChangeLanguage={(language) =>
                        commitBlocks(
                          blocks.map((b) => (b.id === block.id ? { ...b, language } : b)),
                        )
                      }
                    />
                  )}

                  {block.type === 'postit' && (
                    <div className={`pore-postit pore-postit--${block.color}`}>
                      <div className="pore-postit-top">
                        <input
                          type="text"
                          className="pore-postit-title"
                          value={block.title}
                          placeholder="Título do post-it"
                          onChange={(e) =>
                            commitBlocks(
                              blocks.map((b) =>
                                b.id === block.id ? { ...b, title: e.target.value } : b,
                              ),
                              `postit-title:${block.id}`,
                            )
                          }
                        />
                        <div className="pore-postit-colors">
                          {POSTIT_COLORS.map((c) => (
                            <button
                              key={c.id}
                              type="button"
                              className={`pore-postit-dot${
                                block.color === c.id ? ' pore-postit-dot--active' : ''
                              }`}
                              style={{ backgroundColor: c.swatch }}
                              title={c.label}
                              aria-label={`Cor ${c.label}`}
                              onClick={() =>
                                commitBlocks(
                                  blocks.map((b) =>
                                    b.id === block.id
                                      ? { ...b, color: c.id as PostitColor }
                                      : b,
                                  ),
                                )
                              }
                            />
                          ))}
                          <button
                            type="button"
                            className="pore-block-remove"
                            onClick={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                            title="Remover post-it"
                            aria-label="Remover post-it"
                          >
                            <CloseIcon size={12} />
                          </button>
                        </div>
                      </div>
                      {focusedRichBoxId === `postit:${block.id}` || block.body.trim() === '' ? (
                        <textarea
                          className="pore-postit-body"
                          rows={3}
                          value={block.body}
                          autoFocus={focusedRichBoxId === `postit:${block.id}`}
                          placeholder="Escreva uma nota adesiva…"
                          spellCheck={spellCheck}
                          lang={spellLang}
                          {...extAttrs}
                          onFocus={() => setFocusedRichBoxId(`postit:${block.id}`)}
                          onBlur={(e) => {
                            if (e.currentTarget.value !== block.body) {
                              commitBlocks(
                                blocks.map((b) =>
                                  b.id === block.id ? { ...b, body: e.currentTarget.value } : b,
                                ),
                                `postit-body:${block.id}`,
                              );
                            }
                            if (!lastPointerInsideRootRef.current) return;
                            setFocusedRichBoxId((cur) =>
                              cur === `postit:${block.id}` ? null : cur,
                            );
                          }}
                          onChange={(e) =>
                            commitBlocks(
                              blocks.map((b) =>
                                b.id === block.id ? { ...b, body: e.target.value } : b,
                              ),
                              `postit-body:${block.id}`,
                            )
                          }
                        />
                      ) : (
                        <div
                          role="textbox"
                          tabIndex={0}
                          aria-label="Editar texto do post-it"
                          className="pore-callout-rendered"
                          onClick={() => setFocusedRichBoxId(`postit:${block.id}`)}
                          onFocus={() => setFocusedRichBoxId(`postit:${block.id}`)}
                        >
                          {block.body.split('\n').map((line, lIdx) => (
                            <div key={`${block.id}-pr-${lIdx}`}>
                              {line.trim() === ''
                                ? '\u00A0'
                                : renderRenderedLine(line, `${block.id}-pr-${lIdx}`)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {block.type === 'prompt' && (
                    <PromptBlockView
                      title={block.title}
                      body={block.body}
                      collapsed={block.collapsed}
                      model={block.model}
                      tags={block.tags}
                      editable
                      spellCheck={spellCheck}
                      autoFocusTitle={autoFocusPromptId === block.id}
                      isNoteProtected={Boolean(note.lock)}
                      onInsertResponse={(markdown) => {
                        const inserted = parseContentToBlocks(markdown);
                        if (inserted.length === 0) return;
                        const idx = blocks.findIndex((b) => b.id === block.id);
                        if (idx === -1) {
                          commitBlocks([...blocks, ...inserted]);
                        } else {
                          commitBlocks([
                            ...blocks.slice(0, idx + 1),
                            ...inserted,
                            ...blocks.slice(idx + 1),
                          ]);
                        }
                        onNotify('Resposta da IA inserida abaixo do prompt');
                      }}
                      onChange={(patch) => {
                        if (autoFocusPromptId === block.id) {
                          setAutoFocusPromptId(null);
                        }
                        const coalesce =
                          patch.body !== undefined || patch.title !== undefined
                            ? `prompt:${block.id}`
                            : undefined;
                        commitBlocks(
                          blocks.map((b) =>
                            b.id === block.id ? { ...b, ...patch } : b,
                          ),
                          coalesce,
                        );
                      }}
                      onRemove={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                    />
                  )}

                  {block.type === 'callout' && (
                    <div className={`pore-callout pore-callout--${block.kind} pore-callout--editable`}>
                      <span className="pore-callout-mark" aria-hidden="true">
                        <NoteIcon
                          value={(CALLOUT_KIND_OPTIONS.find((k) => k.id === block.kind) ?? CALLOUT_KIND_OPTIONS[0]).icon}
                          size={14}
                        />
                      </span>
                      <div className="pore-callout-head">
                        <div className="pore-callout-kinds" role="group" aria-label="Tipo de caixa">
                          {CALLOUT_KIND_OPTIONS.map((k) => (
                            <button
                              key={k.id}
                              type="button"
                              className={`pore-callout-kind-btn${
                                block.kind === k.id ? ' is-active' : ''
                              }`}
                              onClick={() =>
                                commitBlocks(
                                  blocks.map((b) =>
                                    b.id === block.id && b.type === 'callout'
                                      ? { ...b, kind: k.id as CalloutKind }
                                      : b,
                                  ),
                                )
                              }
                            >
                              <NoteIcon value={k.icon} size={14} />
                              <span>{k.label}</span>
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          className="pore-block-remove"
                          onClick={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                          title="Remover caixa"
                          aria-label="Remover caixa"
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                      <input
                        type="text"
                        className="pore-callout-title-input"
                        value={block.title}
                        placeholder="Título (opcional)"
                        onChange={(e) =>
                          commitBlocks(
                            blocks.map((b) =>
                              b.id === block.id ? { ...b, title: e.target.value } : b,
                            ),
                            `callout-title:${block.id}`,
                          )
                        }
                      />
                      {focusedRichBoxId === `callout:${block.id}` || block.text.trim() === '' ? (
                        <textarea
                          className="pore-callout-textarea"
                          rows={2}
                          value={block.text}
                          autoFocus={focusedRichBoxId === `callout:${block.id}`}
                          placeholder="Escreva o conteúdo em destaque…"
                          spellCheck={spellCheck}
                          lang={spellLang}
                          {...extAttrs}
                          onFocus={() => setFocusedRichBoxId(`callout:${block.id}`)}
                          onBlur={(e) => {
                            if (e.currentTarget.value !== block.text) {
                              commitBlocks(
                                blocks.map((b) =>
                                  b.id === block.id ? { ...b, text: e.currentTarget.value } : b,
                                ),
                                `callout:${block.id}`,
                              );
                            }
                            if (!lastPointerInsideRootRef.current) return;
                            setFocusedRichBoxId((cur) =>
                              cur === `callout:${block.id}` ? null : cur,
                            );
                          }}
                          onChange={(e) =>
                            commitBlocks(
                              blocks.map((b) =>
                                b.id === block.id ? { ...b, text: e.target.value } : b,
                              ),
                              `callout:${block.id}`,
                            )
                          }
                        />
                      ) : (
                        <div
                          role="textbox"
                          tabIndex={0}
                          aria-label="Editar conteúdo em destaque"
                          className="pore-callout-rendered"
                          onClick={() => setFocusedRichBoxId(`callout:${block.id}`)}
                          onFocus={() => setFocusedRichBoxId(`callout:${block.id}`)}
                        >
                          {block.text.split('\n').map((line, lIdx) => (
                            <div key={`${block.id}-cr-${lIdx}`}>
                              {line.trim() === ''
                                ? '\u00A0'
                                : renderRenderedLine(line, `${block.id}-cr-${lIdx}`)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {block.type === 'toggle' && (
                    <div className="pore-toggle-block pore-toggle-block--editable">
                      <div className="pore-toggle-head">
                        <button
                          type="button"
                          className="pore-toggle-btn"
                          aria-expanded={block.open}
                          onClick={() =>
                            commitBlocks(
                              blocks.map((b) =>
                                b.id === block.id && b.type === 'toggle'
                                  ? { ...b, open: !b.open }
                                  : b,
                              ),
                            )
                          }
                          title={block.open ? 'Recolher seção' : 'Expandir seção'}
                        >
                          <ChevronRightIcon
                            size={14}
                            className={`pore-toggle-chevron${block.open ? ' is-open' : ''}`}
                          />
                        </button>
                        <input
                          type="text"
                          className="pore-toggle-title-input"
                          value={block.title}
                          placeholder="Título do bloco recolhível…"
                          onChange={(e) =>
                            commitBlocks(
                              blocks.map((b) =>
                                b.id === block.id ? { ...b, title: e.target.value } : b,
                              ),
                              `toggle-title:${block.id}`,
                            )
                          }
                        />
                        <button
                          type="button"
                          className="pore-block-remove"
                          onClick={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                          title="Remover bloco recolhível"
                          aria-label="Remover bloco recolhível"
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                      {block.open && (
                        <textarea
                          className="pore-toggle-body-input"
                          rows={3}
                          value={block.body}
                          spellCheck={spellCheck}
                          lang={spellLang}
                          {...extAttrs}
                          placeholder="Conteúdo visível ao expandir… (suporta Markdown inline)"
                          onChange={(e) =>
                            commitBlocks(
                              blocks.map((b) =>
                                b.id === block.id ? { ...b, body: e.target.value } : b,
                              ),
                              `toggle-body:${block.id}`,
                            )
                          }
                        />
                      )}
                    </div>
                  )}

                  {block.type === 'columns' && (
                    <div className="pore-columns-editor">
                      <div className="pore-columns-head">
                        <span className="pore-columns-badge">
                          <ColumnsLayoutIcon size={12} />
                          <span>{block.columns.length} colunas</span>
                        </span>
                        <div className="pore-columns-tools">
                          {([2, 3] as const).map((n) => (
                            <button
                              key={n}
                              type="button"
                              className={`spec-chip${block.columns.length === n ? ' is-active' : ''}`}
                              onClick={() =>
                                commitBlocks(
                                  blocks.map((b) => {
                                    if (b.id !== block.id || b.type !== 'columns') return b;
                                    const nextCols = b.columns.slice(0, n);
                                    while (nextCols.length < n) nextCols.push('');
                                    return { ...b, columns: nextCols };
                                  }),
                                )
                              }
                            >
                              {n} col
                            </button>
                          ))}
                          <button
                            type="button"
                            className="pore-block-remove"
                            onClick={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                            title="Remover bloco de colunas"
                            aria-label="Remover bloco de colunas"
                          >
                            <CloseIcon size={12} />
                          </button>
                        </div>
                      </div>
                      <div className={`pore-columns-grid pore-columns-grid--${block.columns.length === 3 ? 3 : 2}`}>
                        {block.columns.map((colVal, colIdx) => (
                          <textarea
                            key={colIdx}
                            className="pore-column-textarea"
                            rows={4}
                            value={colVal}
                            spellCheck={spellCheck}
                            lang={spellLang}
                            {...extAttrs}
                            placeholder={`Coluna ${colIdx + 1} (Markdown, links, tarefas…)…`}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              commitBlocks(
                                blocks.map((b) => {
                                  if (b.id !== block.id || b.type !== 'columns') return b;
                                  const nextCols = b.columns.map((c, idx) =>
                                    idx === colIdx ? nextVal : c,
                                  );
                                  return { ...b, columns: nextCols };
                                }),
                                `col:${block.id}:${colIdx}`,
                              );
                            }}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {block.type === 'gif' && (
                    <ImageBlockView
                      url={block.url}
                      alt={block.alt}
                      size={block.size}
                      align={block.align}
                      width={block.width}
                      editable
                      onChange={(patch) =>
                        commitBlocks(
                          blocks.map((b) =>
                            b.id === block.id ? { ...b, ...patch } : b,
                          ),
                        )
                      }
                      onEditImage={
                        onOpenImageStudio
                          ? () => {
                              const gifIndex = blocks
                                .slice(0, index)
                                .filter((x) => x.type === 'gif').length;
                              onOpenImageStudio(gifIndex, block.url, block.alt);
                            }
                          : undefined
                      }
                      onCopyImage={() => void handleCopyBlocks([block.id], false)}
                      onRemove={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                      onBlockDragStart={(e) => handleDragStart(e, block.id)}
                      onBlockDragEnd={handleDragEnd}
                    />
                  )}

                  {block.type === 'audio' && (
                    <AudioBlockView
                      src={block.src}
                      title={block.title}
                      sizeLabel={block.sizeLabel}
                      editable
                      onChangeTitle={(title) =>
                        commitBlocks(
                          blocks.map((b) => (b.id === block.id ? { ...b, title } : b)),
                        )
                      }
                      onRemove={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                    />
                  )}

                  {block.type === 'video' && (
                    <VideoBlockView
                      src={block.src}
                      title={block.title}
                      size={block.size}
                      editable
                      onChange={(patch) =>
                        commitBlocks(
                          blocks.map((b) => (b.id === block.id ? { ...b, ...patch } : b)),
                        )
                      }
                      onRemove={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                    />
                  )}

                  {block.type === 'attachment' && (
                    <FileBlockView
                      kind={block.kind}
                      src={block.src}
                      name={block.name}
                      sizeLabel={block.sizeLabel}
                      editable
                      onRemove={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                      onInsertMarkdown={(md) => {
                        const parsed = parseContentToBlocks(md);
                        const idx = blocks.findIndex((b) => b.id === block.id);
                        const at = idx === -1 ? blocks.length : idx + 1;
                        commitBlocks([
                          ...blocks.slice(0, at),
                          ...parsed,
                          ...blocks.slice(at),
                        ]);
                        onNotify('Conteúdo inserido na nota');
                      }}
                      onConvertExcelToTable={(tbl) => {
                        const idx = blocks.findIndex((b) => b.id === block.id);
                        const at = idx === -1 ? blocks.length : idx + 1;
                        const tableBlk: EditorBlock = {
                          id: createBlockId(),
                          type: 'table',
                          ...tbl,
                        };
                        commitBlocks([
                          ...blocks.slice(0, at),
                          tableBlk,
                          ...blocks.slice(at),
                        ]);
                        onNotify('Planilha convertida em tabela editável');
                      }}
                      onOpenAsNewNote={(newTitle, content) => onOpenNewNote(newTitle, content)}
                    />
                  )}

                  {block.type === 'linkCard' && (
                    <LinkBookmarkView
                      url={block.url}
                      title={block.title}
                      description={block.description}
                      editable
                      disablePreview={Boolean(note.lock)}
                      onChange={(patch) =>
                        commitBlocks(
                          blocks.map((b) => (b.id === block.id ? { ...b, ...patch } : b)),
                        )
                      }
                      onRemove={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                    />
                  )}

                  {block.type === 'subpage' && !notesById.get(block.noteId)?.trashedAt && (() => {
                    const targetSub = notesById.get(block.noteId);
                    const isSubLocked = Boolean(targetSub?.lock) && !unlockedIds?.has(block.noteId);
                    const hideSubTitle = isSubLocked && Boolean(targetSub?.lock?.hideTitle);
                    const subLabel = hideSubTitle
                      ? 'Página privada'
                      : targetSub?.title.trim() || 'Subpágina sem título';
                    return (
                      <div className="subpage-card-row">
                        <button
                          type="button"
                          className="subpage-card"
                          data-opens={`note:${block.noteId}`}
                          onClick={() => {
                            if (targetSub) {
                              onSelectNote(block.noteId);
                            }
                          }}
                        >
                          <span className="subpage-card-icon">
                            {isSubLocked ? (
                              <LockIcon size={14} />
                            ) : (
                              <NoteIcon value={targetSub?.icon} size={16} fallbackDoc />
                            )}
                          </span>
                          <span className="subpage-card-title">{subLabel}</span>
                          <ChevronRightIcon size={14} />
                        </button>
                        <button
                          type="button"
                          className="pore-block-remove"
                          onClick={() => commitBlocks(blocks.filter((b) => b.id !== block.id))}
                          title="Remover link da subpágina"
                          aria-label="Remover cartão de subpágina"
                        >
                          <CloseIcon size={12} />
                        </button>
                      </div>
                    );
                  })()}

                  {inlineAi &&
                    ((inlineAi.mode === 'group' && inlineAi.anchorBlockId === block.id) ||
                      (inlineAi.mode !== 'group' && inlineAi.blockId === block.id)) && (
                      <Suspense fallback={null}>
                        <InlineAiBar
                          key={inlineAi.key}
                          mode={inlineAi.mode}
                          noteTitle={note.title}
                          selectedText={
                            inlineAi.mode === 'group'
                              ? inlineAi.text
                              : inlineAi.mode === 'selection'
                                ? inlineAi.line.slice(inlineAi.start, inlineAi.end)
                                : undefined
                          }
                          changed={
                            inlineAi.mode === 'group'
                              ? serializeBlocksToContent(blocks.filter((b) => inlineAi.blockIds.includes(b.id))) !== inlineAi.text
                              : inlineAi.mode === 'selection' &&
                                (block.type !== 'line' ||
                                  passageStart(inlineAi.line, block.text, inlineAi.start, inlineAi.end) === null)
                          }
                          blockCount={
                            inlineAi.mode === 'group' ? inlineAi.blockIds.length : 1
                          }
                          surroundingBefore={serializeBlocksToContent(
                            blocks.slice(Math.max(0, index - 8), index),
                          )}
                          surroundingAfter={serializeBlocksToContent(
                            blocks.slice(index + 1, index + 6),
                          )}
                          isNoteProtected={Boolean(note.lock)}
                          autoRun={inlineAi.autoRun}
                          onReplace={(markdown) => {
                            const clean = markdown.trim();
                            if (!clean) return;
                            if (inlineAi.mode === 'selection') {
                              if (block.type !== 'line') return;
                              const start = passageStart(inlineAi.line, block.text, inlineAi.start, inlineAi.end);
                              if (start === null) return;
                              const before = block.text.slice(0, start);
                              const after = block.text.slice(start + inlineAi.end - inlineAi.start);
                              if (!clean.includes('\n')) {
                                commitBlocks(
                                  blocks.map((b) =>
                                    b.id === block.id && b.type === 'line'
                                      ? { ...b, text: `${before}${clean}${after}` }
                                      : b,
                                  ),
                                );
                              } else {
                                const parsed = parseContentToBlocks(clean);
                                const replacement: EditorBlock[] = [
                                  ...(before.trim() ? [createEmptyLineBlock(before.trimEnd())] : []),
                                  ...parsed,
                                  ...(after.trim() ? [createEmptyLineBlock(after.trimStart())] : []),
                                ];
                                commitBlocks([
                                  ...blocks.slice(0, index),
                                  ...replacement,
                                  ...blocks.slice(index + 1),
                                ]);
                              }
                              onNotify('Trecho atualizado com IA');
                              return;
                            }
                            if (inlineAi.mode === 'group') {
                              const idSet = new Set(inlineAi.blockIds);
                              const firstIdx = blocks.findIndex((b) => idSet.has(b.id));
                              if (firstIdx === -1) return;
                              const parsed = parseContentToBlocks(clean);
                              const remaining = blocks.filter((b) => !idSet.has(b.id));
                              commitBlocks([
                                ...remaining.slice(0, firstIdx),
                                ...parsed,
                                ...remaining.slice(firstIdx),
                              ]);
                              setSelectedBlockIds([]);
                              onNotify('Blocos atualizados com IA');
                              return;
                            }
                            // mode === 'block'
                            const parsed = parseContentToBlocks(clean);
                            if (parsed.length === 0) return;
                            if (block.type === 'line' && !block.text.trim()) {
                              commitBlocks([
                                ...blocks.slice(0, index),
                                ...parsed,
                                ...blocks.slice(index + 1),
                              ]);
                            } else {
                              commitBlocks([
                                ...blocks.slice(0, index + 1),
                                ...parsed,
                                ...blocks.slice(index + 1),
                              ]);
                            }
                            onNotify('Texto inserido com IA');
                          }}
                          onInsertBelow={(markdown) => {
                            const parsed = parseContentToBlocks(markdown.trim());
                            if (parsed.length === 0) return;
                            commitBlocks([
                              ...blocks.slice(0, index + 1),
                              ...parsed,
                              ...blocks.slice(index + 1),
                            ]);
                            setSelectedBlockIds([]);
                            onNotify('Texto da IA inserido abaixo');
                          }}
                          onOpenAiSettings={() =>
                            window.dispatchEvent(new CustomEvent('pore:open-ai-settings'))
                          }
                          onNotify={onNotify}
                          onClose={() => setInlineAi(null)}
                        />
                      </Suspense>
                    )}
                </div>
              </div>
            );
          })}
        </div>

        <button
          type="button"
          className="block-append-area"
          onClick={() => {
            const last = blocks[blocks.length - 1];
            if (last?.type === 'line' && last.text.trim() === '') {
              focusBlockAt(last.id, 0);
            } else {
              const newLine = createEmptyLineBlock('');
              markFreshBlock(newLine.id);
              commitBlocks([...blocks, newLine]);
              focusBlockAt(newLine.id, 0);
            }
          }}
        >
          <PlusIcon size={14} />
          <span>Adicionar linha ou digite /</span>
        </button>

        {childSubpages.length > 0 && (
          <section className="subpages-section" aria-label="Subpáginas desta nota">
            <div className="subpages-section-header">
              <span>Subpáginas ({childSubpages.length})</span>
              <button type="button" className="subpages-new-link" onClick={onCreateSubpage}>
                + Nova
              </button>
            </div>
            <div className="subpages-grid">
              {childSubpages.map((child) => {
                const isChildLocked = Boolean(child.lock) && !unlockedIds?.has(child.id);
                const hideChildTitle = isChildLocked && Boolean(child.lock?.hideTitle);
                const childTitle = hideChildTitle
                  ? 'Página privada'
                  : child.title.trim() || 'Sem título';
                return (
                  <button
                    key={child.id}
                    type="button"
                    className="subpage-card"
                    data-opens={`note:${child.id}`}
                    onClick={() => onSelectNote(child.id)}
                  >
                    <span className="subpage-card-icon">
                      {isChildLocked ? (
                        <LockIcon size={14} />
                      ) : (
                        <NoteIcon value={child.icon} size={16} fallbackDoc />
                      )}
                    </span>
                    <span className="subpage-card-title">{childTitle}</span>
                    <ChevronRightIcon size={14} />
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {backlinks.length > 0 && (
          <section className="backlinks-section" aria-label="Páginas que mencionam esta nota">
            <div className="subpages-section-header">
              <span>Mencionada em ({backlinks.length})</span>
            </div>
            <div className="backlinks-list">
              {backlinks.map((refNote) => (
                <button
                  key={refNote.id}
                  type="button"
                  className="backlink-chip"
                  data-opens={`note:${refNote.id}`}
                  onClick={() => onSelectNote(refNote.id)}
                >
                  {refNote.icon ? (
                    <NoteIcon value={refNote.icon} size={14} />
                  ) : (
                    <PageTypeIcon type={getNotePageType(refNote)} size={12} />
                  )}
                  <span>{refNote.title.trim() || 'Sem título'}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {selectedBlockIds.length > 0 && (
          <div className="group-action-bar" role="toolbar" aria-label="Ações em grupo">
            <span className="group-action-count">
              {/* Keyed on the count so it bumps each time the selection grows or shrinks. */}
              <span key={selectedBlockIds.length} className="group-action-count-num">
                {selectedBlockIds.length}
              </span>{' '}
              {selectedBlockIds.length === 1 ? 'selecionado' : 'selecionados'}
            </span>
            <div className="group-ai-wrap">
              <button
                type="button"
                className={`group-action-ai${groupAiMenuOpen ? ' is-open' : ''}`}
                onClick={() => setGroupAiMenuOpen((v) => !v)}
                title="Ações de IA nos blocos selecionados"
                aria-label="Editar blocos selecionados com IA"
                aria-expanded={groupAiMenuOpen}
              >
                <SparklesIcon size={14} />
                <span>IA</span>
              </button>
              {groupAiMenuOpen && (
                <div className="group-ai-popover" role="menu" aria-label="Ações de IA nos blocos">
                  {BLOCK_AI_ITEMS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        const idSet = new Set(selectedBlockIds);
                        const selectedList = blocks.filter((b) => idSet.has(b.id));
                        setGroupAiMenuOpen(false);
                        if (selectedList.length === 0) return;
                        openInlineAi({
                          mode: 'group',
                          anchorBlockId: selectedList[selectedList.length - 1].id,
                          blockIds: selectedList.map((b) => b.id),
                          text: serializeBlocksToContent(selectedList),
                          autoRun: item,
                        });
                      }}
                    >
                      {item.label}
                    </button>
                  ))}
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      const idSet = new Set(selectedBlockIds);
                      const selectedList = blocks.filter((b) => idSet.has(b.id));
                      setGroupAiMenuOpen(false);
                      if (selectedList.length === 0) return;
                      openInlineAi({
                        mode: 'group',
                        anchorBlockId: selectedList[selectedList.length - 1].id,
                        blockIds: selectedList.map((b) => b.id),
                        text: serializeBlocksToContent(selectedList),
                      });
                    }}
                  >
                    Instrução livre…
                  </button>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => moveSelectedGroup(-1)}
              title="Mover grupo para cima"
              aria-label="Mover para cima"
            >
              <ArrowUpIcon size={14} />
            </button>
            <button
              type="button"
              onClick={() => moveSelectedGroup(1)}
              title="Mover grupo para baixo"
              aria-label="Mover para baixo"
            >
              <ArrowDownIcon size={14} />
            </button>
            <button
              type="button"
              onClick={() => formatSelectedGroup('==')}
              title="Grifar grupo"
            >
              <HighlightIcon size={14} />
              <span>Grifar</span>
            </button>
            <button
              type="button"
              onClick={() => formatSelectedGroup('::')}
              title="Marcar grupo"
            >
              <TagMarkIcon size={14} />
              <span>Marcar</span>
            </button>
            <button
              type="button"
              onClick={() => formatSelectedGroup('++')}
              title="Sublinhar grupo"
            >
              <UnderlineIcon size={14} />
            </button>
            <button
              type="button"
              onClick={() => formatSelectedGroup('!!')}
              title="Destacar grupo"
            >
              <ZapIcon size={14} />
            </button>
            <button
              type="button"
              onClick={() => void handleCopyBlocks(selectedBlockIds, false)}
              title="Copiar grupo (Ctrl+C)"
              aria-label="Copiar selecionados"
            >
              <CopyIcon size={14} />
              <span>Copiar</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyBlocks(selectedBlockIds, true)}
              title="Recortar grupo (Ctrl+X)"
              aria-label="Recortar selecionados"
            >
              <ScissorsCutIcon size={14} />
              <span>Recortar</span>
            </button>
            <button
              type="button"
              onClick={duplicateSelectedGroup}
              title="Duplicar grupo"
              aria-label="Duplicar selecionados"
            >
              <CopyIcon size={14} />
            </button>
            <button
              type="button"
              onClick={deleteSelectedGroup}
              title="Excluir selecionados"
              aria-label="Excluir selecionados"
            >
              <TrashIcon size={14} />
            </button>
            <button
              type="button"
              onClick={() => setSelectedBlockIds([])}
              title="Limpar seleção"
              aria-label="Limpar seleção"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        )}

        {marqueeRect && (
          <div
            className="marquee-box"
            style={{
              left: marqueeRect.left,
              top: marqueeRect.top,
              width: marqueeRect.width,
              height: marqueeRect.height,
            }}
          />
        )}

        <div className="writing-tail" aria-hidden="true" />
      </div>
    );
  },
);
