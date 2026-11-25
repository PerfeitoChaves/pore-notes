import { useEffect, useRef, useState } from 'react';
import {
  FONT_OPTIONS,
  HIGHLIGHT_COLORS,
  INLINE_FONT_OPTIONS,
  INLINE_SIZE_OPTIONS,
} from '../data/mediaCatalog';
import type { EditorFont, HighlightColor, InlineFont, InlineSize } from '../types/note';
import {
  AudioIcon,
  BoldIcon,
  ChevronDownIcon,
  CodeIcon,
  FileDocIcon,
  FilePlusIcon,
  GifIcon,
  HighlightIcon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  PaperclipIcon,
  PdfIcon,
  PromptIcon,
  SheetIcon,
  SmileIcon,
  SparklesIcon,
  StickyNoteIcon,
  StrikethroughIcon,
  TableIcon,
  TagMarkIcon,
  TypeIcon,
  UnderlineIcon,
  VideoIcon,
  ZapIcon,
} from './Icons';

export type InlineFormatAction =
  | { kind: 'wrap'; prefix: string; suffix?: string }
  | { kind: 'highlight'; color: HighlightColor }
  | { kind: 'size'; size: InlineSize }
  | { kind: 'font'; font: InlineFont };

export type InsertBlockAction =
  | 'table'
  | 'code'
  | 'postit'
  | 'prompt'
  | 'callout'
  | 'emoji'
  | 'animatedEmoji'
  | 'gif'
  | 'image'
  | 'audio'
  | 'video'
  | 'pdf'
  | 'docx'
  | 'excel'
  | 'md'
  | 'link'
  | 'subpage';

interface FormatToolbarProps {
  font: EditorFont;
  fontSize: number;
  disabled?: boolean;
  onChangeFont: (font: EditorFont) => void;
  onStepFontSize: (delta: number) => void;
  onFormatInline: (action: InlineFormatAction) => void;
  onInsertBlock: (action: InsertBlockAction) => void;
}

export function FormatToolbar({
  font,
  fontSize,
  disabled = false,
  onChangeFont,
  onStepFontSize,
  onFormatInline,
  onInsertBlock,
}: FormatToolbarProps) {
  const [openMenu, setOpenMenu] = useState<'highlight' | 'font' | 'size' | 'attach' | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [openMenu]);

  const currentFontLabel = FONT_OPTIONS.find((f) => f.id === font)?.label ?? 'Inter';

  return (
    <div
      ref={barRef}
      className={`format-toolbar chrome-fade${disabled ? ' format-toolbar--disabled' : ''}`}
      role="toolbar"
      aria-label="Formatação e inserção"
    >
      <div className="format-group">
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '**' })}
          title="Negrito (Ctrl+B)"
          aria-label="Negrito"
        >
          <BoldIcon size={13} />
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '*' })}
          title="Itálico (Ctrl+I)"
          aria-label="Itálico"
        >
          <ItalicIcon size={13} />
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '++' })}
          title="Sublinhar (Ctrl+U)"
          aria-label="Sublinhar"
        >
          <UnderlineIcon size={13} />
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '~~' })}
          title="Tachado (Ctrl+Shift+X)"
          aria-label="Tachado"
        >
          <StrikethroughIcon size={13} />
        </button>

        <div className="fmt-dropdown-wrap">
          <button
            type="button"
            className="fmt-btn fmt-btn--label"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'highlight' ? null : 'highlight'))}
            title="Grifar texto"
            aria-label="Grifar texto"
          >
            <HighlightIcon size={13} />
            <span>Grifar</span>
            <ChevronDownIcon size={11} />
          </button>

          {openMenu === 'highlight' && (
            <div className="fmt-popover" onMouseDown={(e) => e.preventDefault()}>
              <div className="fmt-popover-title">Cor do grifado</div>
              <div className="fmt-swatches">
                {HIGHLIGHT_COLORS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="fmt-swatch-btn"
                    title={item.label}
                    onClick={() => {
                      onFormatInline({ kind: 'highlight', color: item.id });
                      setOpenMenu(null);
                    }}
                  >
                    <span className="fmt-swatch-dot" style={{ backgroundColor: item.swatch }} />
                    <span>{item.label.split(' ')[0]}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '::' })}
          title="Marcar em pílula (::texto::)"
          aria-label="Marcar texto"
        >
          <TagMarkIcon size={13} />
          <span>Marcar</span>
        </button>

        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '!!' })}
          title="Destacar texto (!!texto!!)"
          aria-label="Destacar texto"
        >
          <ZapIcon size={13} />
          <span>Destacar</span>
        </button>

        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '`' })}
          title="Código inline"
          aria-label="Código inline"
        >
          <CodeIcon size={13} />
        </button>
      </div>

      <span className="fmt-sep" aria-hidden="true" />

      <div className="format-group">
        <div className="fmt-dropdown-wrap">
          <button
            type="button"
            className="fmt-btn fmt-btn--label"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'font' ? null : 'font'))}
            title="Trocar fonte do editor ou da seleção"
            aria-label="Fonte"
          >
            <TypeIcon size={13} />
            <span>{currentFontLabel}</span>
            <ChevronDownIcon size={11} />
          </button>

          {openMenu === 'font' && (
            <div className="fmt-popover fmt-popover--fonts" onMouseDown={(e) => e.preventDefault()}>
              <div className="fmt-popover-title">Fonte da nota</div>
              <div className="fmt-font-list">
                {FONT_OPTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`fmt-font-item${font === item.id ? ' fmt-font-item--active' : ''}`}
                    style={{ fontFamily: item.cssVar }}
                    onClick={() => {
                      onChangeFont(item.id);
                      setOpenMenu(null);
                    }}
                  >
                    <span>{item.label}</span>
                    <small>{item.category}</small>
                  </button>
                ))}
              </div>
              <div className="fmt-popover-divider" />
              <div className="fmt-popover-title">Na seleção</div>
              <div className="fmt-inline-chips">
                {INLINE_FONT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="fmt-chip"
                    onClick={() => {
                      onFormatInline({ kind: 'font', font: opt.id });
                      setOpenMenu(null);
                    }}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="fmt-size-stepper" aria-label="Tamanho da fonte">
          <button
            type="button"
            className="fmt-step-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onStepFontSize(-1)}
            title="Diminuir fonte"
            aria-label="Diminuir tamanho da fonte"
          >
            −
          </button>
          <button
            type="button"
            className="fmt-size-readout"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'size' ? null : 'size'))}
            title="Tamanho da fonte e seleção"
          >
            {fontSize}px
          </button>
          <button
            type="button"
            className="fmt-step-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onStepFontSize(1)}
            title="Aumentar fonte"
            aria-label="Aumentar tamanho da fonte"
          >
            +
          </button>

          {openMenu === 'size' && (
            <div className="fmt-popover" onMouseDown={(e) => e.preventDefault()}>
              <div className="fmt-popover-title">Tamanho na seleção</div>
              <div className="fmt-inline-chips">
                {INLINE_SIZE_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="fmt-chip"
                    onClick={() => {
                      onFormatInline({ kind: 'size', size: opt.id });
                      setOpenMenu(null);
                    }}
                  >
                    {opt.short} · {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      <span className="fmt-sep" aria-hidden="true" />

      <div className="format-group">
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('table')}
          title="Inserir tabela"
          aria-label="Inserir tabela"
        >
          <TableIcon size={13} />
          <span>Tabela</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('code')}
          title="Inserir bloco de código"
          aria-label="Inserir bloco de código"
        >
          <CodeIcon size={13} />
          <span>Código</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('postit')}
          title="Inserir post-it"
          aria-label="Inserir post-it"
        >
          <StickyNoteIcon size={13} />
          <span>Post-it</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('prompt')}
          title="Inserir bloco de prompt expansível"
          aria-label="Inserir prompt"
        >
          <PromptIcon size={13} />
          <span>Prompt</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('callout')}
          title="Inserir bloco de destaque"
          aria-label="Inserir bloco de destaque"
        >
          <ZapIcon size={13} />
          <span>Caixa</span>
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('emoji')}
          title="Inserir emoji"
          aria-label="Inserir emoji"
        >
          <SmileIcon size={13} />
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('animatedEmoji')}
          title="Inserir emoji animado"
          aria-label="Inserir emoji animado"
        >
          <SparklesIcon size={13} />
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('gif')}
          title="Inserir GIF"
          aria-label="Inserir GIF"
        >
          <GifIcon size={13} />
          <span>GIF</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('link')}
          title="Inserir link (Ctrl+Shift+K)"
          aria-label="Inserir link"
        >
          <LinkIcon size={13} />
          <span>Link</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('image')}
          title="Inserir imagem"
          aria-label="Inserir imagem"
        >
          <ImageIcon size={13} />
          <span>Imagem</span>
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('audio')}
          title="Inserir áudio"
          aria-label="Inserir áudio"
        >
          <AudioIcon size={13} />
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('video')}
          title="Inserir vídeo"
          aria-label="Inserir vídeo"
        >
          <VideoIcon size={13} />
        </button>

        <div className="fmt-dropdown-wrap">
          <button
            type="button"
            className="fmt-btn fmt-btn--label"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'attach' ? null : 'attach'))}
            title="Anexar PDF, DOCX, Excel ou MD"
            aria-label="Anexar arquivo"
          >
            <PaperclipIcon size={13} />
            <span>Anexar</span>
            <ChevronDownIcon size={11} />
          </button>

          {openMenu === 'attach' && (
            <div className="fmt-popover" onMouseDown={(e) => e.preventDefault()}>
              <div className="fmt-popover-title">Documentos</div>
              <div className="fmt-swatches">
                <button
                  type="button"
                  className="fmt-swatch-btn"
                  onClick={() => {
                    onInsertBlock('pdf');
                    setOpenMenu(null);
                  }}
                >
                  <PdfIcon size={13} />
                  <span>PDF (.pdf)</span>
                </button>
                <button
                  type="button"
                  className="fmt-swatch-btn"
                  onClick={() => {
                    onInsertBlock('docx');
                    setOpenMenu(null);
                  }}
                >
                  <FileDocIcon size={13} />
                  <span>Word (.docx)</span>
                </button>
                <button
                  type="button"
                  className="fmt-swatch-btn"
                  onClick={() => {
                    onInsertBlock('excel');
                    setOpenMenu(null);
                  }}
                >
                  <SheetIcon size={13} />
                  <span>Excel (.xlsx / .csv)</span>
                </button>
                <button
                  type="button"
                  className="fmt-swatch-btn"
                  onClick={() => {
                    onInsertBlock('md');
                    setOpenMenu(null);
                  }}
                >
                  <FilePlusIcon size={13} />
                  <span>Markdown (.md)</span>
                </button>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('subpage')}
          title="Criar subpágina"
          aria-label="Criar subpágina"
        >
          <FilePlusIcon size={13} />
          <span>Subpágina</span>
        </button>
      </div>
    </div>
  );
}
