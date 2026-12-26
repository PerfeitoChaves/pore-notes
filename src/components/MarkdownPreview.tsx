import { memo, useMemo, useState, type ReactNode } from 'react';
import { CALLOUT_KIND_OPTIONS } from '../data/appearanceCatalog';
import { parseMarkdown, type InlineNode, type MarkdownBlock } from '../lib/markdown';
import { getNotePageType } from '../lib/pageTypes';
import { getNoteBacklinks } from '../lib/storage';
import type { EditorFont, Note } from '../types/note';
import { CodeBlockView } from './CodeBlockView';
import { ChevronRightIcon, LockIcon } from './Icons';
import { MarkdownInline } from './MarkdownInline';
import { NoteIcon } from './NoteIcon';
import {
  AudioBlockView,
  FileBlockView,
  ImageBlockView,
  LinkBookmarkView,
  VideoBlockView,
} from './MediaBlockViews';
import { PageCoverBanner } from './PageCoverBanner';
import { PageTypeIcon } from './PageTypeIcon';
import { PromptBlockView } from './PromptBlockView';

function ToggleBlockPreview({
  initialOpen,
  titleNodes,
  lines,
  allNotes,
  onSelectTag,
  onSelectNote,
  onCreateLinkedNote,
  keyPrefix,
}: {
  initialOpen: boolean;
  titleNodes: InlineNode[];
  lines: InlineNode[][];
  allNotes: Note[];
  onSelectTag: (tag: string) => void;
  onSelectNote: (id: string) => void;
  onCreateLinkedNote?: (title: string) => void;
  keyPrefix: string;
}) {
  const [open, setOpen] = useState(initialOpen);
  return (
    <div className="pore-toggle-block pore-toggle-block--preview preview-block-gap">
      <button
        type="button"
        className="pore-toggle-trigger"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <ChevronRightIcon
          size={14}
          className={`pore-toggle-chevron${open ? ' is-open' : ''}`}
        />
        <span className="pore-toggle-summary">
          <MarkdownInline
            nodes={titleNodes}
            allNotes={allNotes}
            onSelectTag={onSelectTag}
            onSelectNote={onSelectNote}
            onCreateLinkedNote={onCreateLinkedNote}
            keyPrefix={`${keyPrefix}-t`}
          />
        </span>
      </button>
      {open && (
        <div className="pore-toggle-body">
          {lines.length === 0 ? (
            <p className="markdown-preview--empty">Bloco vazio.</p>
          ) : (
            lines.map((line, lIdx) => (
              <p key={`${keyPrefix}-tb-${lIdx}`}>
                <MarkdownInline
                  nodes={line}
                  allNotes={allNotes}
                  onSelectTag={onSelectTag}
                  onSelectNote={onSelectNote}
                  onCreateLinkedNote={onCreateLinkedNote}
                  keyPrefix={`${keyPrefix}-tb-${lIdx}`}
                />
              </p>
            ))
          )}
        </div>
      )}
    </div>
  );
}

interface MarkdownPreviewProps {
  note: Note;
  allNotes: Note[];
  unlockedIds?: Set<string>;
  font: EditorFont;
  fontSize: number;
  onToggleTask: (lineIndex: number) => void;
  onSelectTag: (tag: string) => void;
  onSelectNote: (id: string) => void;
  onCreateLinkedNote?: (title: string) => void;
  onOpenNewNote?: (title: string, content: string) => void;
}

function renderBlock(
  block: MarkdownBlock,
  index: number,
  outlineOrd: number | null,
  allNotes: Note[],
  notesById: Map<string, Note>,
  unlockedIds: Set<string> | undefined,
  onToggleTask: (lineIndex: number) => void,
  onSelectTag: (tag: string) => void,
  onSelectNote: (id: string) => void,
  onCreateLinkedNote?: (title: string) => void,
  onOpenNewNote?: (title: string, content: string) => void,
  isNoteProtected = false,
  offline = false,
): ReactNode {
  const key = `block-${index}`;
  const ordAttr = outlineOrd !== null ? { 'data-outline-ord': outlineOrd } : {};
  switch (block.type) {
    case 'heading': {
      const content = (
        <MarkdownInline
          nodes={block.inlines}
          allNotes={allNotes}
          onSelectTag={onSelectTag}
          onSelectNote={onSelectNote}
          onCreateLinkedNote={onCreateLinkedNote}
          keyPrefix={key}
        />
      );
      if (block.level === 1) return <h1 key={key} {...ordAttr}>{content}</h1>;
      if (block.level === 2) return <h2 key={key} {...ordAttr}>{content}</h2>;
      if (block.level === 3) return <h3 key={key} {...ordAttr}>{content}</h3>;
      return <h4 key={key} {...ordAttr}>{content}</h4>;
    }
    case 'paragraph':
      return (
        <p key={key}>
          <MarkdownInline
            nodes={block.inlines}
            allNotes={allNotes}
            onSelectTag={onSelectTag}
            onSelectNote={onSelectNote}
            onCreateLinkedNote={onCreateLinkedNote}
            keyPrefix={key}
          />
        </p>
      );
    case 'codeBlock':
      return (
        <div key={key} className="preview-block-gap">
          <CodeBlockView code={block.code} language={block.language} />
        </div>
      );
    case 'blockquote':
      return (
        <blockquote key={key}>
          {block.lines.map((line, lineIdx) => (
            <p key={`${key}-q-${lineIdx}`}>
              <MarkdownInline
                nodes={line}
                allNotes={allNotes}
                onSelectTag={onSelectTag}
                onSelectNote={onSelectNote}
                onCreateLinkedNote={onCreateLinkedNote}
                keyPrefix={`${key}-q-${lineIdx}`}
              />
            </p>
          ))}
        </blockquote>
      );
    case 'hr':
      return <hr key={key} />;
    case 'ul':
      return (
        <ul key={key}>
          {block.items.map((item, itemIdx) => (
            <li key={`${key}-ul-${itemIdx}`}>
              <MarkdownInline
                nodes={item}
                allNotes={allNotes}
                onSelectTag={onSelectTag}
                onSelectNote={onSelectNote}
                onCreateLinkedNote={onCreateLinkedNote}
                keyPrefix={`${key}-ul-${itemIdx}`}
              />
            </li>
          ))}
        </ul>
      );
    case 'ol':
      return (
        <ol key={key} start={block.start}>
          {block.items.map((item, itemIdx) => (
            <li key={`${key}-ol-${itemIdx}`}>
              <MarkdownInline
                nodes={item}
                allNotes={allNotes}
                onSelectTag={onSelectTag}
                onSelectNote={onSelectNote}
                onCreateLinkedNote={onCreateLinkedNote}
                keyPrefix={`${key}-ol-${itemIdx}`}
              />
            </li>
          ))}
        </ol>
      );
    case 'taskList':
      return (
        <ul key={key} className="task-list">
          {block.items.map((item) => (
            <li key={`${key}-task-${item.lineIndex}`} className="task-list-item">
              <input
                type="checkbox"
                className="task-checkbox"
                checked={item.checked}
                onChange={() => onToggleTask(item.lineIndex)}
                aria-label="Alternar tarefa"
              />
              <span className={item.checked ? 'task-label--checked' : undefined}>
                <MarkdownInline
                  nodes={item.inlines}
                  allNotes={allNotes}
                  onSelectTag={onSelectTag}
                  onSelectNote={onSelectNote}
                  onCreateLinkedNote={onCreateLinkedNote}
                  keyPrefix={`${key}-task-${item.lineIndex}`}
                />
              </span>
            </li>
          ))}
        </ul>
      );
    case 'table':
      return (
        <div key={key} className="pore-table-scroll preview-block-gap">
          <table className="pore-table">
            <thead>
              <tr>
                {block.headers.map((head, colIdx) => (
                  <th key={colIdx} style={{ textAlign: block.alignments[colIdx] ?? 'left' }}>
                    <MarkdownInline
                      nodes={head}
                      allNotes={allNotes}
                      onSelectTag={onSelectTag}
                      onSelectNote={onSelectNote}
                      onCreateLinkedNote={onCreateLinkedNote}
                      keyPrefix={`${key}-th-${colIdx}`}
                    />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rowIdx) => (
                <tr key={rowIdx}>
                  {row.map((cell, colIdx) => (
                    <td key={colIdx} style={{ textAlign: block.alignments[colIdx] ?? 'left' }}>
                      <MarkdownInline
                        nodes={cell}
                        allNotes={allNotes}
                        onSelectTag={onSelectTag}
                        onSelectNote={onSelectNote}
                        onCreateLinkedNote={onCreateLinkedNote}
                        keyPrefix={`${key}-td-${rowIdx}-${colIdx}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'postit':
      return (
        <aside key={key} className={`pore-postit pore-postit--${block.color} preview-block-gap`}>
          {block.title && <div className="pore-postit-title-readonly">{block.title}</div>}
          {block.body && <div className="pore-postit-body-readonly">{block.body}</div>}
        </aside>
      );
    case 'prompt':
      return (
        <div key={key} className="preview-block-gap" {...ordAttr}>
          <PromptBlockView
            title={block.title}
            body={block.body}
            collapsed={block.collapsed}
            model={block.model}
            tags={block.tags}
            isNoteProtected={isNoteProtected}
          />
        </div>
      );
    case 'callout': {
      const meta =
        CALLOUT_KIND_OPTIONS.find((k) => k.id === block.kind) ?? CALLOUT_KIND_OPTIONS[0];
      return (
        <aside
          key={key}
          className={`pore-callout pore-callout--${block.kind} preview-block-gap`}
        >
          <div className="pore-callout-badge">
            <NoteIcon value={meta.icon} size={14} />
            <span>{block.title || meta.label}</span>
          </div>
          <div className="pore-callout-content">
            {block.lines.map((line, lIdx) => (
              <p key={`${key}-c-${lIdx}`}>
                <MarkdownInline
                  nodes={line}
                  allNotes={allNotes}
                  onSelectTag={onSelectTag}
                  onSelectNote={onSelectNote}
                  onCreateLinkedNote={onCreateLinkedNote}
                  keyPrefix={`${key}-c-${lIdx}`}
                />
              </p>
            ))}
          </div>
        </aside>
      );
    }
    case 'toggle':
      return (
        <ToggleBlockPreview
          key={key}
          initialOpen={block.open}
          titleNodes={block.title}
          lines={block.lines}
          allNotes={allNotes}
          onSelectTag={onSelectTag}
          onSelectNote={onSelectNote}
          onCreateLinkedNote={onCreateLinkedNote}
          keyPrefix={key}
        />
      );
    case 'columns': {
      const colCount = Math.max(2, Math.min(3, block.columns.length));
      return (
        <div
          key={key}
          className={`pore-columns-preview pore-columns-preview--${colCount} preview-block-gap`}
        >
          {block.columns.map((colMd, colIdx) => {
            const subBlocks = parseMarkdown(colMd).filter((sb) => sb.type !== 'columns');
            return (
              <div key={`${key}-col-${colIdx}`} className="pore-column-pane">
                {subBlocks.length === 0 ? (
                  <p className="markdown-preview--empty">Coluna vazia.</p>
                ) : (
                  subBlocks.map((sb, sbIdx) =>
                    renderBlock(
                      sb,
                      index * 100 + colIdx * 20 + sbIdx,
                      null,
                      allNotes,
                      notesById,
                      unlockedIds,
                      onToggleTask,
                      onSelectTag,
                      onSelectNote,
                      onCreateLinkedNote,
                      onOpenNewNote,
                      isNoteProtected,
                      offline,
                    ),
                  )
                )}
              </div>
            );
          })}
        </div>
      );
    }
    case 'gif':
      if (offline && /^https?:\/\//i.test(block.url.trim())) {
        return (
          <p key={key} className="markdown-preview--empty">
            Imagem externa bloqueada no modo privado ({block.alt || block.url})
          </p>
        );
      }
      return (
        <div key={key} className="preview-block-gap">
          <ImageBlockView
            url={block.url}
            alt={block.alt}
            size={block.size}
            align={block.align}
            width={block.width}
          />
        </div>
      );
    case 'audio':
      if (offline && /^https?:\/\//i.test(block.src.trim())) {
        return (
          <p key={key} className="markdown-preview--empty">
            Áudio externo bloqueado no modo privado ({block.title || block.src})
          </p>
        );
      }
      return (
        <div key={key} className="preview-block-gap">
          <AudioBlockView src={block.src} title={block.title} sizeLabel={block.sizeLabel} />
        </div>
      );
    case 'video':
      if (offline && /^https?:\/\//i.test(block.src.trim())) {
        return (
          <p key={key} className="markdown-preview--empty">
            Vídeo externo bloqueado no modo privado ({block.title || block.src})
          </p>
        );
      }
      return (
        <div key={key} className="preview-block-gap">
          <VideoBlockView src={block.src} title={block.title} size={block.size} />
        </div>
      );
    case 'attachment':
      return (
        <div key={key} className="preview-block-gap">
          <FileBlockView
            kind={block.kind}
            src={block.src}
            name={block.name}
            sizeLabel={block.sizeLabel}
            onOpenAsNewNote={onOpenNewNote}
          />
        </div>
      );
    case 'linkCard':
      return (
        <div key={key} className="preview-block-gap">
          <LinkBookmarkView
            url={block.url}
            title={block.title}
            description={block.description}
            disablePreview={isNoteProtected || offline}
          />
        </div>
      );
    case 'subpage': {
      const target = notesById.get(block.noteId);
      if (target?.trashedAt) return null;
      const isSubLocked = Boolean(target?.lock) && !unlockedIds?.has(block.noteId);
      const hideSubTitle = isSubLocked && Boolean(target?.lock?.hideTitle);
      const subLabel = hideSubTitle
        ? 'Página privada'
        : target?.title.trim() || 'Subpágina sem título';
      return (
        <div key={key} className="preview-block-gap">
          <button
            type="button"
            className="subpage-card"
            data-opens={`note:${target?.id}`}
            onClick={() => target && onSelectNote(target.id)}
          >
            <span className="subpage-card-icon">
              {isSubLocked ? (
                <LockIcon size={14} />
              ) : (
                <NoteIcon value={target?.icon} size={16} fallbackDoc />
              )}
            </span>
            <span className="subpage-card-title">{subLabel}</span>
            <ChevronRightIcon size={14} />
          </button>
        </div>
      );
    }
  }
}

const nothing = () => {};

/** The formatted text on its own, without a page around it: a file being looked at. */
export const MarkdownBody = memo(function MarkdownBody({
  content,
  offline = false,
}: {
  content: string;
  offline?: boolean;
}) {
  const blocks = useMemo(() => parseMarkdown(content), [content]);
  return (
    <div className="markdown-preview">
      {blocks.map((block, index) =>
        renderBlock(
          block,
          index,
          null,
          [],
          new Map(),
          undefined,
          nothing,
          nothing,
          nothing,
          undefined,
          undefined,
          offline,
          offline,
        ),
      )}
    </div>
  );
});

export const MarkdownPreview = memo(function MarkdownPreview({
  note,
  allNotes,
  unlockedIds,
  font,
  fontSize,
  onToggleTask,
  onSelectTag,
  onSelectNote,
  onCreateLinkedNote,
  onOpenNewNote,
}: MarkdownPreviewProps) {
  const blocks = useMemo(() => parseMarkdown(note.content), [note.content]);
  const notesById = useMemo(() => new Map(allNotes.map((n) => [n.id, n])), [allNotes]);
  const childSubpages = useMemo(
    () => allNotes.filter((n) => n.parentId === note.id && !n.trashedAt),
    [allNotes, note.id],
  );
  const backlinks = useMemo(() => getNoteBacklinks(note, allNotes), [note, allNotes]);
  const hasTitle = note.title.trim().length > 0;

  return (
    <article
      className="writing-column"
      data-font={font}
      style={{ ['--editor-font-size' as string]: `${fontSize}px` }}
    >
      <PageCoverBanner coverId={note.pageCover} compact />
      <h1 className={`preview-title${hasTitle ? '' : ' preview-title--untitled'}`}>
        {note.icon && (
          <span className="preview-title-icon">
            <NoteIcon value={note.icon} size={28} />
          </span>
        )}
        {hasTitle ? note.title : 'Sem título'}
      </h1>

      <div className="markdown-preview">
        {blocks.length === 0 ? (
          <p className="markdown-preview--empty">Nada escrito ainda.</p>
        ) : (
          (() => {
            let nextOrd = 0;
            return blocks.map((block, index) => {
              const ord =
                block.type === 'heading' || block.type === 'prompt' ? nextOrd++ : null;
              return renderBlock(
                block,
                index,
                ord,
                allNotes,
                notesById,
                unlockedIds,
                onToggleTask,
                onSelectTag,
                onSelectNote,
                onCreateLinkedNote,
                onOpenNewNote,
                Boolean(note.lock),
              );
            });
          })()
        )}
      </div>

      {childSubpages.length > 0 && (
        <section className="subpages-section" aria-label="Subpáginas desta nota">
          <div className="subpages-section-header">
            <span>Subpáginas ({childSubpages.length})</span>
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
    </article>
  );
});
