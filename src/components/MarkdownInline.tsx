import { useState, type ReactNode } from 'react';
import { formatPoreIconToken } from '../data/poreIconCatalog';
import type { InlineNode } from '../lib/markdown';
import { resolveWikiLinkNote } from '../lib/storage';
import type { Note } from '../types/note';
import { AnimatedEmoji } from './AnimatedEmoji';
import { PreviewableLink } from './LinkPreviewHover';
import { NoteIcon } from './NoteIcon';
import { MathFormulaRenderer } from './RichCodeRenderers';

function InlineSpoiler({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState(false);
  return (
    <span
      role="button"
      tabIndex={0}
      className={`md-spoiler${revealed ? ' is-revealed' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        setRevealed((prev) => !prev);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          setRevealed((prev) => !prev);
        }
      }}
      title={revealed ? 'Ocultar texto' : 'Clique para revelar'}
    >
      {children}
    </span>
  );
}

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
          <u key={key} className={`md-underline md-underline--${node.style}`}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </u>
        );
      case 'highlight':
        return (
          <mark key={key} className={`md-highlight md-highlight--${node.color}`}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </mark>
        );
      case 'textColor':
        return (
          <span key={key} className={`md-color md-color--${node.color}`}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </span>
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
      case 'spoiler':
        return (
          <InlineSpoiler key={key}>
            {renderInlineList(node.children, allNotes, onSelectTag, onSelectNote, onCreateLinkedNote, key)}
          </InlineSpoiler>
        );
      case 'decoration': {
        const inner = renderInlineList(
          node.children,
          allNotes,
          onSelectTag,
          onSelectNote,
          onCreateLinkedNote,
          key,
        );
        if (node.kind === 'sup') return <sup key={key} className="md-sup">{inner}</sup>;
        if (node.kind === 'sub') return <sub key={key} className="md-sub">{inner}</sub>;
        if (node.kind === 'kbd') return <kbd key={key} className="md-kbd">{inner}</kbd>;
        return <span key={key} className="md-caps">{inner}</span>;
      }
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
            size={18}
          />
        );
      case 'poreIcon':
        return (
          <NoteIcon
            key={key}
            value={formatPoreIconToken(node.iconId, node.tint)}
            size={22}
            className="md-inline-pore-icon"
          />
        );
      case 'math':
        return <MathFormulaRenderer key={key} tex={node.tex} />;
      case 'code':
        return <code key={key}>{node.code}</code>;
      case 'wikiLink': {
        const resolved = allNotes ? resolveWikiLinkNote(node.target, allNotes) : null;
        return (
          <button
            key={key}
            type="button"
            data-opens={resolved ? `note:${resolved.id}` : undefined}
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
            {resolved?.icon && !resolved.lock?.hideTitle && (
              <NoteIcon value={resolved.icon} size={18} className="md-wikilink-icon" />
            )}
            {resolved ? resolved.title.trim() || node.target : node.target}
          </button>
        );
      }
      case 'link':
        return (
          <PreviewableLink key={key} url={node.url}>
            {node.label}
          </PreviewableLink>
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
