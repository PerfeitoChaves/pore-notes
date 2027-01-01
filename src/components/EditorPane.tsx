import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { serializeBlocksToContent, type EditorBlock } from '../lib/blocks';
import { getCaretViewportMetrics } from '../lib/caretCoords';
import {
  clearInlineFormatting,
  handleListContinuation,
  handleTabIndent,
  wrapBracketedStyle,
  wrapSelection,
  wrapWithTag,
  type EditResult,
} from '../lib/editorShortcuts';
import { fileToEditorBlock } from '../lib/fileBlocks';
import { isSafeLinkUrl } from '../lib/markdown';
import { settleOpenedLines } from '../lib/openedLines';
import type { EditorFont, Note } from '../types/note';
import type { EditorCommandHandle } from './BlockEditor';
import type { InlineFormatAction } from './FormatToolbar';
import { PageCoverBanner } from './PageCoverBanner';

interface EditorPaneProps {
  note: Note;
  font: EditorFont;
  fontSize: number;
  spellCheck?: boolean;
  spellLang?: string;
  disableExtensions?: boolean;
  focusTitleToken: number;
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onTypingActivity: () => void;
  onNotify?: (msg: string) => void;
}

export const EditorPane = forwardRef<EditorCommandHandle, EditorPaneProps>(
  function EditorPane(
    {
      note,
      font,
      fontSize,
      spellCheck = true,
      spellLang,
      disableExtensions = false,
      focusTitleToken,
      onUpdateTitle,
      onUpdateContent,
      onTypingActivity,
      onNotify,
    },
    ref,
  ) {
    const titleRef = useRef<HTMLInputElement>(null);
    const bodyRef = useRef<HTMLTextAreaElement>(null);
    const mdHistoryRef = useRef<{
      noteId: string;
      past: { value: string; start: number; end: number }[];
      future: { value: string; start: number; end: number }[];
      lastSnapAt: number;
    }>({
      noteId: note.id,
      past: [],
      future: [],
      lastSnapAt: 0,
    });

    if (mdHistoryRef.current.noteId !== note.id) {
      mdHistoryRef.current = {
        noteId: note.id,
        past: [],
        future: [],
        lastSnapAt: 0,
      };
    }

    /** Lines that a click under the text opened, still empty: on the screen, and not yet in the note. */
    const [openedLines, setOpenedLines] = useState({ noteId: note.id, lines: '' });
    const opened = openedLines.noteId === note.id ? openedLines.lines : '';
    /** What the field shows, and where a selection in it counts. */
    const text = note.content + opened;
    const pendingCaretRef = useRef<number | null>(null);

    const storeText = (value: string, caret: number) => {
      const next = settleOpenedLines(value, caret, note.content, opened);
      if (next.opened !== opened) setOpenedLines({ noteId: note.id, lines: next.opened });
      if (next.kept !== note.content || !opened) onUpdateContent(next.kept);
    };

    /** A click under the last line opens lines down to there, as on paper, with the caret in that one. */
    const openLinesTo = (clientY: number) => {
      const el = bodyRef.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(text.length, text.length);
      const caret = getCaretViewportMetrics(el);
      const step = parseFloat(getComputedStyle(el).lineHeight);
      if (!caret || !(step > 0)) return;
      const bottom = caret.y + caret.height / 2 + step / 2;
      const count = Math.ceil((clientY - bottom) / step);
      if (count <= 0) return;
      const lines = opened + '\n'.repeat(count);
      pendingCaretRef.current = note.content.length + lines.length;
      setOpenedLines({ noteId: note.id, lines });
    };

    useLayoutEffect(() => {
      const caret = pendingCaretRef.current;
      if (caret === null) return;
      pendingCaretRef.current = null;
      bodyRef.current?.setSelectionRange(caret, caret);
    }, [text]);

    /** A click in the field under its last line leaves the caret at the end, with nothing selected. */
    const handleBodyClick = (e: MouseEvent<HTMLTextAreaElement>) => {
      const { selectionStart, selectionEnd } = e.currentTarget;
      if (!e.shiftKey && selectionStart === text.length && selectionEnd === text.length) openLinesTo(e.clientY);
    };

    const pushMarkdownSnap = (coalesce = false) => {
      const now = Date.now();
      const hist = mdHistoryRef.current;
      if (coalesce && now - hist.lastSnapAt < 650 && hist.past.length > 0) {
        hist.lastSnapAt = now;
        hist.future = [];
        return;
      }
      const el = bodyRef.current;
      hist.past.push({
        value: note.content,
        start: el ? el.selectionStart : note.content.length,
        end: el ? el.selectionEnd : note.content.length,
      });
      if (hist.past.length > 80) hist.past.shift();
      hist.future = [];
      hist.lastSnapAt = now;
    };

    const runMarkdownUndo = (): boolean => {
      const hist = mdHistoryRef.current;
      const prev = hist.past.pop();
      if (!prev) return false;
      const el = bodyRef.current;
      hist.future.push({
        value: note.content,
        start: el ? el.selectionStart : note.content.length,
        end: el ? el.selectionEnd : note.content.length,
      });
      hist.lastSnapAt = 0;
      onUpdateContent(prev.value);
      onTypingActivity();
      window.requestAnimationFrame(() => {
        const b = bodyRef.current;
        if (!b) return;
        b.focus();
        b.setSelectionRange(prev.start, prev.end);
      });
      return true;
    };

    const runMarkdownRedo = (): boolean => {
      const hist = mdHistoryRef.current;
      const next = hist.future.pop();
      if (!next) return false;
      const el = bodyRef.current;
      hist.past.push({
        value: note.content,
        start: el ? el.selectionStart : note.content.length,
        end: el ? el.selectionEnd : note.content.length,
      });
      hist.lastSnapAt = 0;
      onUpdateContent(next.value);
      onTypingActivity();
      window.requestAnimationFrame(() => {
        const b = bodyRef.current;
        if (!b) return;
        b.focus();
        b.setSelectionRange(next.start, next.end);
      });
      return true;
    };

    const resizeTextarea = () => {
      const el = bodyRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.max(360, el.scrollHeight)}px`;
    };

    useLayoutEffect(() => {
      resizeTextarea();
    }, [note.id, text, font, fontSize]);

    useEffect(() => {
      const el = bodyRef.current;
      if (!el || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => resizeTextarea());
      observer.observe(el);
      return () => observer.disconnect();
    }, []);

    useEffect(() => {
      if (focusTitleToken > 0) {
        titleRef.current?.focus();
      }
    }, [focusTitleToken]);

    const applyEditResult = (result: EditResult) => {
      pushMarkdownSnap(false);
      storeText(result.value, result.selectionStart);
      onTypingActivity();
      window.requestAnimationFrame(() => {
        const el = bodyRef.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(result.selectionStart, result.selectionEnd);
      });
    };

    const insertAtSelection = (snippet: string) => {
      const el = bodyRef.current;
      const start = el ? el.selectionStart : text.length;
      const end = el ? el.selectionEnd : text.length;
      const next = `${text.slice(0, start)}${snippet}${text.slice(end)}`;
      const cursor = start + snippet.length;
      applyEditResult({ value: next, selectionStart: cursor, selectionEnd: cursor });
    };

    const handleFiles = async (files: FileList | File[]) => {
      const snippets: string[] = [];
      for (const file of Array.from(files)) {
        const blk = await fileToEditorBlock(file, note.id);
        if (blk) snippets.push(serializeBlocksToContent([blk]));
      }
      if (snippets.length > 0) {
        insertAtSelection(`\n\n${snippets.join('\n\n')}\n`);
        onNotify?.('Arquivo inserido na nota');
      }
    };

    useImperativeHandle(
      ref,
      () => ({
        applyInlineFormat: (action: InlineFormatAction) => {
          const el = bodyRef.current;
          const start = el ? el.selectionStart : text.length;
          const end = el ? el.selectionEnd : text.length;
          if (action.kind === 'wrap') {
            applyEditResult(
              wrapSelection(text, start, end, action.prefix, action.suffix),
            );
          } else if (action.kind === 'textColor') {
            applyEditResult(
              wrapWithTag(
                text,
                start,
                end,
                action.color ? `{cor:${action.color}}` : '',
                action.color ? '{/cor}' : '',
                'cor',
              ),
            );
          } else if (action.kind === 'highlight') {
            applyEditResult(
              wrapBracketedStyle(text, start, end, '==', action.color, 'amarelo'),
            );
          } else if (action.kind === 'underline') {
            applyEditResult(
              wrapBracketedStyle(text, start, end, '++', action.style, 'solido'),
            );
          } else if (action.kind === 'decoration') {
            applyEditResult(
              wrapWithTag(
                text,
                start,
                end,
                `{${action.decoration}}`,
                `{/${action.decoration}}`,
              ),
            );
          } else if (action.kind === 'size') {
            applyEditResult(
              wrapWithTag(text, start, end, `{size:${action.size}}`, '{/size}', 'size'),
            );
          } else if (action.kind === 'font') {
            applyEditResult(
              wrapWithTag(text, start, end, `{font:${action.font}}`, '{/font}', 'font'),
            );
          } else {
            applyEditResult(clearInlineFormatting(text, start, end));
          }
        },
        insertBlockKind: (kind) => {
          if (kind === 'table') {
            insertAtSelection(
              '\n\n| Coluna 1 | Coluna 2 | Coluna 3 |\n| :--- | :--- | :--- |\n| Item A | Detalhe | Status |\n',
            );
          } else if (kind === 'code') {
            insertAtSelection('\n\n```typescript\n// código\n```\n');
          } else if (kind === 'postit') {
            insertAtSelection('\n\n:::postit[amarelo] Lembrete\nEscreva aqui...\n:::\n');
          } else if (kind === 'prompt') {
            insertAtSelection('\n\n:::prompt[collapsed=false] Título do prompt\nCole seu prompt aqui...\n:::\n');
          } else if (kind === 'callout') {
            insertAtSelection('\n\n:::callout[destaque] Nota\nInformação importante\n:::\n');
          } else if (kind === 'toggle') {
            insertAtSelection('\n\n:::toggle[open=true] Seção recolhível\nEscreva os detalhes aqui...\n:::\n');
          } else if (kind === 'columns') {
            insertAtSelection('\n\n:::colunas[2]\nColuna 1\n---col---\nColuna 2\n:::\n');
          }
        },
        insertBlock: (block: EditorBlock) => {
          insertAtSelection(`\n\n${serializeBlocksToContent([block])}\n`);
        },
        insertText: (text: string) => insertAtSelection(text),
        insertInlineLink: (label: string, url: string) => {
          const el = bodyRef.current;
          const start = el ? el.selectionStart : text.length;
          const end = el ? el.selectionEnd : text.length;
          const selected = text.slice(start, end);
          const finalLabel = selected.trim() || label || url;
          const md = `[${finalLabel}](${url})`;
          const next = `${text.slice(0, start)}${md}${text.slice(end)}`;
          applyEditResult({
            value: next,
            selectionStart: start + md.length,
            selectionEnd: start + md.length,
          });
        },
        insertGif: (url: string, alt: string) => {
          const safeAlt = alt.replace(/[|\]]/g, '').trim();
          insertAtSelection(`\n\n![gif:${safeAlt}|size=md](${url})\n`);
        },
        insertSubpageCard: (noteId: string) => {
          insertAtSelection(`\n\n[[subpage:${noteId}]]\n`);
        },
        undo: () => runMarkdownUndo(),
        redo: () => runMarkdownRedo(),
        scrollToLine: (lineIndex: number) => {
          const el = bodyRef.current;
          if (!el) return;
          const lines = note.content.split('\n');
          let charOffset = 0;
          for (let i = 0; i < Math.min(lineIndex, lines.length); i += 1) {
            charOffset += lines[i].length + 1;
          }
          el.focus();
          el.setSelectionRange(charOffset, charOffset);
          const ratio = lines.length > 1 ? lineIndex / lines.length : 0;
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          const scroller = el.closest('.editor-stage, .split-pane');
          if (scroller) {
            scroller.scrollTo({
              top: Math.max(0, ratio * scroller.scrollHeight - 120),
              behavior: 'smooth',
            });
          }
        },
        revealMatch: (start: number, end: number, opts?: { select?: boolean }) => {
          const el = bodyRef.current;
          if (!el) return;
          // Only take the focus when asked: while the find field is being typed in, the
          // next keys would otherwise land in the note, over the selected match.
          if (opts?.select) el.focus();
          el.setSelectionRange(start, end);
          const linesBefore = note.content.slice(0, start).split('\n').length;
          const totalLines = Math.max(1, note.content.split('\n').length);
          const scroller = el.closest('.editor-stage, .split-pane');
          if (scroller) {
            scroller.scrollTo({
              top: Math.max(0, (linesBefore / totalLines) * scroller.scrollHeight - 140),
              behavior: 'smooth',
            });
          }
        },
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [note.content, opened],
    );

    const handleTitleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        bodyRef.current?.focus();
        return;
      }

      if (e.key === 'ArrowDown') {
        const el = titleRef.current;
        if (el && el.selectionStart === el.value.length && el.selectionEnd === el.value.length) {
          e.preventDefault();
          const body = bodyRef.current;
          if (body) {
            body.focus();
            body.setSelectionRange(0, 0);
          }
        }
      }
    };

    const handleBodyKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
      const el = bodyRef.current;
      if (!el) return;
      const { selectionStart, selectionEnd, value } = el;
      const mod = e.ctrlKey || e.metaKey;

      if (mod && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === 'z' && !e.shiftKey) {
          if (runMarkdownUndo()) {
            e.preventDefault();
            e.stopPropagation();
            onNotify?.('Desfeito');
          }
          return;
        }
        if ((key === 'c' && e.shiftKey) || (key === 'z' && e.shiftKey) || key === 'y') {
          if (runMarkdownRedo()) {
            e.preventDefault();
            e.stopPropagation();
            onNotify?.('Refeito');
          }
          return;
        }
        if (key === 'b') {
          e.preventDefault();
          applyEditResult(wrapSelection(value, selectionStart, selectionEnd, '**'));
          return;
        }
        if (key === 'i') {
          e.preventDefault();
          applyEditResult(wrapSelection(value, selectionStart, selectionEnd, '*'));
          return;
        }
        if (key === 'u') {
          e.preventDefault();
          applyEditResult(wrapSelection(value, selectionStart, selectionEnd, '++'));
          return;
        }
        if (key === 'x' && e.shiftKey) {
          e.preventDefault();
          applyEditResult(wrapSelection(value, selectionStart, selectionEnd, '~~'));
          return;
        }
        if (key === 'm' && e.shiftKey) {
          e.preventDefault();
          applyEditResult(
            wrapBracketedStyle(value, selectionStart, selectionEnd, '==', 'amarelo', 'amarelo'),
          );
          return;
        }
        if (e.key === '`') {
          e.preventDefault();
          applyEditResult(wrapSelection(value, selectionStart, selectionEnd, '`'));
          return;
        }
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        applyEditResult(handleTabIndent(value, selectionStart, selectionEnd, e.shiftKey));
        return;
      }

      if (e.key === 'Enter' && !e.shiftKey && !mod && !e.altKey) {
        const next = handleListContinuation(value, selectionStart, selectionEnd);
        if (next) {
          e.preventDefault();
          applyEditResult(next);
        }
      }
    };

    const handleDrop = (e: DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer?.files?.length) return;
      e.preventDefault();
      void handleFiles(e.dataTransfer.files);
    };

    const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
      const items = Array.from(e.clipboardData?.items ?? []);
      const files = items
        .filter((it) => it.kind === 'file')
        .map((it) => it.getAsFile())
        .filter((f): f is File => f !== null);
      if (files.length > 0) {
        e.preventDefault();
        void handleFiles(files);
        return;
      }

      const el = bodyRef.current;
      if (el && el.selectionEnd > el.selectionStart) {
        const pasted = e.clipboardData?.getData('text/plain')?.trim() ?? '';
        if (isSafeLinkUrl(pasted)) {
          e.preventDefault();
          const start = el.selectionStart;
          const end = el.selectionEnd;
          const selected = text.slice(start, end);
          const md = `[${selected}](${pasted})`;
          applyEditResult({
            value: `${text.slice(0, start)}${md}${text.slice(end)}`,
            selectionStart: start + md.length,
            selectionEnd: start + md.length,
          });
        }
      }
    };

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

    return (
      <div
        className="writing-column"
        data-font={font}
        style={{ ['--editor-font-size' as string]: `${fontSize}px` }}
        onDragOver={(e) => {
          if (Array.from(e.dataTransfer?.types ?? []).includes('Files')) {
            e.preventDefault();
          }
        }}
        onDrop={handleDrop}
      >
        <PageCoverBanner coverId={note.pageCover} compact />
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
          onKeyDown={handleTitleKeyDown}
          aria-label="Título da nota"
        />
        <textarea
          ref={bodyRef}
          className="body-textarea"
          placeholder="Comece a escrever em Markdown ou arraste arquivos aqui…"
          value={text}
          onChange={(e) => {
            pushMarkdownSnap(true);
            storeText(e.target.value, e.target.selectionStart);
            onTypingActivity();
          }}
          onClick={handleBodyClick}
          onKeyDown={handleBodyKeyDown}
          onPaste={handlePaste}
          spellCheck={spellCheck}
          lang={spellLang}
          {...extAttrs}
          aria-label="Conteúdo da nota em Markdown"
        />
        <div className="writing-tail" aria-hidden="true" onClick={(e) => openLinesTo(e.clientY)} />
      </div>
    );
  },
);
