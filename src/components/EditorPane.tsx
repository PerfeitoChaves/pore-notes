import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import { serializeBlocksToContent, type EditorBlock } from '../lib/blocks';
import {
  handleListContinuation,
  handleTabIndent,
  wrapSelection,
  wrapWithTag,
  type EditResult,
} from '../lib/editorShortcuts';
import { fileToEditorBlock } from '../lib/fileBlocks';
import { isSafeLinkUrl } from '../lib/markdown';
import type { EditorFont, Note } from '../types/note';
import type { EditorCommandHandle } from './BlockEditor';
import type { InlineFormatAction } from './FormatToolbar';

interface EditorPaneProps {
  note: Note;
  font: EditorFont;
  fontSize: number;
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

    const resizeTextarea = () => {
      const el = bodyRef.current;
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${Math.max(360, el.scrollHeight)}px`;
    };

    useLayoutEffect(() => {
      resizeTextarea();
    }, [note.id, note.content, font, fontSize]);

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
      onUpdateContent(result.value);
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
      const start = el ? el.selectionStart : note.content.length;
      const end = el ? el.selectionEnd : note.content.length;
      const next = `${note.content.slice(0, start)}${snippet}${note.content.slice(end)}`;
      const cursor = start + snippet.length;
      applyEditResult({ value: next, selectionStart: cursor, selectionEnd: cursor });
    };

    const handleFiles = async (files: FileList | File[]) => {
      const snippets: string[] = [];
      for (const file of Array.from(files)) {
        const blk = await fileToEditorBlock(file);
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
          const start = el ? el.selectionStart : note.content.length;
          const end = el ? el.selectionEnd : note.content.length;
          if (action.kind === 'wrap') {
            applyEditResult(
              wrapSelection(note.content, start, end, action.prefix, action.suffix),
            );
          } else if (action.kind === 'highlight') {
            const open = action.color === 'amarelo' ? '==' : `==[${action.color}]`;
            applyEditResult(wrapSelection(note.content, start, end, open, '=='));
          } else if (action.kind === 'size') {
            applyEditResult(
              wrapWithTag(note.content, start, end, `{size:${action.size}}`, '{/size}'),
            );
          } else {
            applyEditResult(
              wrapWithTag(note.content, start, end, `{font:${action.font}}`, '{/font}'),
            );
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
            insertAtSelection('\n\n:::destaque\nInformação importante\n:::\n');
          }
        },
        insertBlock: (block: EditorBlock) => {
          insertAtSelection(`\n\n${serializeBlocksToContent([block])}\n`);
        },
        insertText: (text: string) => insertAtSelection(text),
        insertInlineLink: (label: string, url: string) => {
          const el = bodyRef.current;
          const start = el ? el.selectionStart : note.content.length;
          const end = el ? el.selectionEnd : note.content.length;
          const selected = note.content.slice(start, end);
          const finalLabel = selected.trim() || label || url;
          const md = `[${finalLabel}](${url})`;
          const next = `${note.content.slice(0, start)}${md}${note.content.slice(end)}`;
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
      }),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [note.content],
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
          const selected = note.content.slice(start, end);
          const md = `[${selected}](${pasted})`;
          applyEditResult({
            value: `${note.content.slice(0, start)}${md}${note.content.slice(end)}`,
            selectionStart: start + md.length,
            selectionEnd: start + md.length,
          });
        }
      }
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
        <input
          ref={titleRef}
          type="text"
          className="title-input"
          placeholder="Sem título"
          value={note.title}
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
          value={note.content}
          onChange={(e) => {
            onUpdateContent(e.target.value);
            onTypingActivity();
          }}
          onKeyDown={handleBodyKeyDown}
          onPaste={handlePaste}
          spellCheck
          aria-label="Conteúdo da nota em Markdown"
        />
      </div>
    );
  },
);
