import { memo, useMemo, type ReactNode } from 'react';
import { parseMarkdown, type MarkdownBlock } from '../lib/markdown';
import { getNotePageType } from '../lib/pageTypes';
import { getNoteBacklinks } from '../lib/storage';
import type { EditorFont, Note } from '../types/note';
import { CodeBlockView } from './CodeBlockView';
import { ChevronRightIcon, ZapIcon } from './Icons';
import { MarkdownInline } from './MarkdownInline';
import {
  AudioBlockView,
  ImageBlockView,
  LinkBookmarkView,
  OfficeFileBlockView,
  PdfBlockView,
  VideoBlockView,
} from './MediaBlockViews';
import { PageTypeIcon } from './PageTypeIcon';
import { PromptBlockView } from './PromptBlockView';

interface MarkdownPreviewProps {
  note: Note;
  allNotes: Note[];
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
  allNotes: Note[],
  notesById: Map<string, Note>,
  onToggleTask: (lineIndex: number) => void,
  onSelectTag: (tag: string) => void,
  onSelectNote: (id: string) => void,
  onCreateLinkedNote?: (title: string) => void,
  onOpenNewNote?: (title: string, content: string) => void,
): ReactNode {
  const key = `block-${index}`;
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
      if (block.level === 1) return <h1 key={key}>{content}</h1>;
      if (block.level === 2) return <h2 key={key}>{content}</h2>;
      if (block.level === 3) return <h3 key={key}>{content}</h3>;
      return <h4 key={key}>{content}</h4>;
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
        <div key={key} className="preview-block-gap">
          <PromptBlockView
            title={block.title}
            body={block.body}
            collapsed={block.collapsed}
            model={block.model}
            tags={block.tags}
          />
        </div>
      );
    case 'callout':
      return (
        <aside key={key} className="pore-callout preview-block-gap">
          <div className="pore-callout-badge">
            <ZapIcon size={12} />
            <span>Destaque</span>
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
    case 'gif':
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
      return (
        <div key={key} className="preview-block-gap">
          <AudioBlockView src={block.src} title={block.title} sizeLabel={block.sizeLabel} />
        </div>
      );
    case 'video':
      return (
        <div key={key} className="preview-block-gap">
          <VideoBlockView src={block.src} title={block.title} size={block.size} />
        </div>
      );
    case 'attachment':
      return (
        <div key={key} className="preview-block-gap">
          {block.kind === 'pdf' ? (
            <PdfBlockView src={block.src} name={block.name} sizeLabel={block.sizeLabel} />
          ) : (
            <OfficeFileBlockView
              kind={block.kind}
              src={block.src}
              name={block.name}
              sizeLabel={block.sizeLabel}
              onOpenAsNewNote={onOpenNewNote}
            />
          )}
        </div>
      );
    case 'linkCard':
      return (
        <div key={key} className="preview-block-gap">
          <LinkBookmarkView
            url={block.url}
            title={block.title}
            description={block.description}
          />
        </div>
      );
    case 'subpage': {
      const target = notesById.get(block.noteId);
      return (
        <div key={key} className="preview-block-gap">
          <button
            type="button"
            className="subpage-card"
            onClick={() => target && onSelectNote(target.id)}
          >
            <span className="subpage-card-icon">{target?.icon || '📄'}</span>
            <span className="subpage-card-title">
              {target?.title.trim() || 'Subpágina sem título'}
            </span>
            <ChevronRightIcon size={14} />
          </button>
        </div>
      );
    }
  }
}

export const MarkdownPreview = memo(function MarkdownPreview({
  note,
  allNotes,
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
    () => allNotes.filter((n) => n.parentId === note.id),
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
      <h1 className={`preview-title${hasTitle ? '' : ' preview-title--untitled'}`}>
        {note.icon && <span className="preview-title-icon">{note.icon}</span>}
        {hasTitle ? note.title : 'Sem título'}
      </h1>

      <div className="markdown-preview">
        {blocks.length === 0 ? (
          <p className="markdown-preview--empty">Nada escrito ainda.</p>
        ) : (
          blocks.map((block, index) =>
            renderBlock(
              block,
              index,
              allNotes,
              notesById,
              onToggleTask,
              onSelectTag,
              onSelectNote,
              onCreateLinkedNote,
              onOpenNewNote,
            ),
          )
        )}
      </div>

      {childSubpages.length > 0 && (
        <section className="subpages-section" aria-label="Subpáginas desta nota">
          <div className="subpages-section-header">
            <span>Subpáginas ({childSubpages.length})</span>
          </div>
          <div className="subpages-grid">
            {childSubpages.map((child) => (
              <button
                key={child.id}
                type="button"
                className="subpage-card"
                onClick={() => onSelectNote(child.id)}
              >
                <span className="subpage-card-icon">{child.icon || '📄'}</span>
                <span className="subpage-card-title">{child.title.trim() || 'Sem título'}</span>
                <ChevronRightIcon size={14} />
              </button>
            ))}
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
                onClick={() => onSelectNote(refNote.id)}
              >
                {refNote.icon ? (
                  <span aria-hidden="true">{refNote.icon}</span>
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
