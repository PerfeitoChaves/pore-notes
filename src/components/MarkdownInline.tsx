import type { ReactNode } from 'react';
import type { InlineNode } from '../lib/markdown';
import { resolveWikiLinkNote } from '../lib/storage';
import type { Note } from '../types/note';
import { AnimatedEmoji } from './AnimatedEmoji';

interface MarkdownInlineProps {
  nodes: InlineNode[];
  allNotes?: Note[];
  onSelectTag?: (tag: string) => void;
  onSelectNote?: (id: string) => void;
  onCreateLinkedNote?: (title: string) => void;
  keyPrefix?: string;
}

function renderInlineList(
  nodes: InlineNode[],
  allNotes: Note[] | undefined,
  onSelectTag: ((tag: string) => void) | undefined,
  onSelectNote: ((id: string) => void) | undefined,
  onCreateLinkedNote: ((title: string) => void) | undefined,
  prefix: string,
): ReactNode[] {
  return nodes.map((node, index) => {
    const key = `${prefix}-${index}`;
    switch (node.type) {
      case 'text':
        return <span key={key}>{node.text}</span>;
      case 'bold':
        return (
          <strong key={key}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </strong>
        );
      case 'italic':
        return (
          <em key={key}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </em>
        );
      case 'strike':
        return (
          <del key={key}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </del>
        );
      case 'underline':
        return (
          <u key={key} className="md-underline">
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </u>
        );
      case 'highlight':
        return (
          <mark key={key} className={`md-highlight md-highlight--${node.color}`}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </mark>
        );
      case 'mark':
        return (
          <span key={key} className="md-mark">
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </span>
        );
      case 'emphasize':
        return (
          <span key={key} className="md-emphasize">
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </span>
        );
      case 'fontSize':
        return (
          <span key={key} className={`md-size--${node.size}`}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </span>
        );
      case 'fontFamily':
        return (
          <span key={key} className={`md-font--${node.font}`}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </span>
        );
      case 'animatedEmoji':
        return (
          <AnimatedEmoji
            key={key}
            code={node.code}
            fallback={node.fallback}
            size={22}
          />
        );
      case 'code':
        return <code key={key}>{node.code}</code>;
      case 'wikiLink': {
        const resolved = allNotes ? resolveWikiLinkNote(node.target, allNotes) : null;
        return (
          <button
            key={key}
            type="button"
            className={`md-wikilink${resolved ? '' : ' md-wikilink--missing'}`}
            onClick={(e) => {
              e.stopPropagation();
              if (resolved) {
                onSelectNote?.(resolved.id);
              } else {
                onCreateLinkedNote?.(node.target);
              }
            }}
            title={
              resolved
                ? `Abrir "${resolved.title.trim() || node.target}"`
                : `Criar página "${node.target}"`
            }
          >
            {resolved ? resolved.title.trim() || node.target : node.target}
          </button>
        );
      }
      case 'link':
        return (
          <a key={key} href={node.url} target="_blank" rel="noopener noreferrer">
            {node.label}
          </a>
        );
      case 'tag':
        return (
          <button
            key={key}
            type="button"
            className="md-tag-btn"
            onClick={(e) => {
              e.stopPropagation();
              onSelectTag?.(node.tag);
            }}
            title={`Filtrar por #${node.tag}`}
          >
            #{node.tag}
          </button>
        );
    }
  });
}

export function MarkdownInline({
  nodes,
  allNotes,
  onSelectTag,
  onSelectNote,
  onCreateLinkedNote,
  keyPrefix = 'inl',
}: MarkdownInlineProps) {
  return (
    <>
      {renderInlineList(
        nodes,
        allNotes,
        onSelectTag,
        onSelectNote,
        onCreateLinkedNote,
        keyPrefix,
      )}
    </>
  );
}
