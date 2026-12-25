import { useEffect, useRef, useState } from 'react';
import {
  FONT_OPTIONS,
  HIGHLIGHT_COLORS,
  INLINE_FONT_OPTIONS,
  INLINE_SIZE_OPTIONS,
  TEXT_COLORS,
  UNDERLINE_STYLES,
} from '../data/mediaCatalog';
import { useBackLayer } from '../hooks/useBackLayer';
import type {
  EditorFont,
  HighlightColor,
  InlineDecoration,
  InlineFont,
  InlineSize,
  TextColor,
  UnderlineStyle,
} from '../types/note';
import {
  AudioIcon,
  BoldIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  CodeIcon,
  ColumnsLayoutIcon,
  EraserIcon,
  FileDocIcon,
  FilePlusIcon,
  GifIcon,
  HighlightIcon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  MicIcon,
  PaperclipIcon,
  PdfIcon,
  PromptIcon,
  RedoIcon,
  SheetIcon,
  SmileIcon,
  SparklesIcon,
  SpellCheckIcon,
  StickyNoteIcon,
  StrikethroughIcon,
  TableIcon,
  TagMarkIcon,
  TextColorIcon,
  TypeIcon,
  UnderlineIcon,
  UndoIcon,
  VideoIcon,
  ZapIcon,
} from './Icons';

export type InlineFormatAction =
  | { kind: 'wrap'; prefix: string; suffix?: string }
  | { kind: 'textColor'; color: TextColor | null }
  | { kind: 'highlight'; color: HighlightColor | null }
  | { kind: 'underline'; style: UnderlineStyle | null }
  | { kind: 'decoration'; decoration: InlineDecoration }
  | { kind: 'size'; size: InlineSize }
  | { kind: 'font'; font: InlineFont }
  | { kind: 'clear' };

export type InsertBlockAction =
  | 'table'
  | 'code'
  | 'diagram'
  | 'math'
  | 'postit'
  | 'prompt'
  | 'callout'
  | 'toggle'
  | 'columns'
  | 'emoji'
  | 'animatedEmoji'
  | 'gif'
  | 'image'
  | 'audio'
  | 'voice'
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
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenReviewer?: () => void;
  onOpenAiStudio?: () => void;
}

export function FormatToolbar({
  font,
  fontSize,
  disabled = false,
  onChangeFont,
  onStepFontSize,
  onFormatInline,
  onInsertBlock,
  onUndo,
  onRedo,
  onOpenReviewer,
  onOpenAiStudio,
}: FormatToolbarProps) {
  const [openMenu, setOpenMenu] = useState<
    'underline' | 'textColor' | 'highlight' | 'styles' | 'font' | 'size' | 'attach' | null
  >(null);
  const [moreOpen, setMoreOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pore.fmtMore.v1') === '1';
    } catch {
      return false;
    }
  });
  const barRef = useRef<HTMLDivElement>(null);
  // Android's back closes the open menu before it can leave the page. The style, font
  // and size menus sit in the "more" row, so they are on screen only while it is open.
  const menuOnScreen =
    openMenu !== null &&
    (moreOpen || (openMenu !== 'styles' && openMenu !== 'font' && openMenu !== 'size'));
  useBackLayer(menuOnScreen, () => setOpenMenu(null));

  const toggleMoreOpen = () => {
    setMoreOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pore.fmtMore.v1', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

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
      {(onUndo || onRedo) && (
        <div className="format-group">
          {onUndo && (
            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onUndo}
              title="Desfazer (Ctrl+Z)"
              aria-label="Desfazer"
            >
              <UndoIcon size={14} />
            </button>
          )}
          {onRedo && (
            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={onRedo}
              title="Refazer (Ctrl+Y ou Ctrl+Shift+C)"
              aria-label="Refazer"
            >
              <RedoIcon size={14} />
            </button>
          )}
          <span className="format-sep" aria-hidden="true" />
        </div>
      )}
      <div className="format-group">
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '**' })}
          title="Negrito (Ctrl+B)"
          aria-label="Negrito"
        >
          <BoldIcon size={14} />
        </button>
        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '*' })}
          title="Itálico (Ctrl+I)"
          aria-label="Itálico"
        >
          <ItalicIcon size={14} />
        </button>
        <div className="fmt-dropdown-wrap">
          <button
            type="button"
            className="fmt-btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'underline' ? null : 'underline'))}
            title="Estilos de sublinhado (Ctrl+U)"
            aria-label="Estilos de sublinhado"
          >
            <UnderlineIcon size={14} />
            <ChevronDownIcon size={12} />
          </button>

          {openMenu === 'underline' && (
            <div className="fmt-popover" onMouseDown={(e) => e.preventDefault()}>
              <div className="fmt-popover-title">Sublinhado</div>
              <div className="fmt-underline-list">
                {UNDERLINE_STYLES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="fmt-underline-btn"
                    title={item.desc}
                    onClick={() => {
                      onFormatInline({ kind: 'underline', style: item.id });
                      setOpenMenu(null);
                    }}
                  >
                    <u className={`md-underline md-underline--${item.id}`}>Aa</u>
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
              <div className="fmt-popover-divider" />
              <button
                type="button"
                className="fmt-clear-btn"
                onClick={() => {
                  onFormatInline({ kind: 'underline', style: null });
                  setOpenMenu(null);
                }}
              >
                Remover sublinhado
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          className="fmt-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onFormatInline({ kind: 'wrap', prefix: '~~' })}
          title="Tachado (Ctrl+Shift+X)"
          aria-label="Tachado"
        >
          <StrikethroughIcon size={14} />
        </button>

        <div className="fmt-dropdown-wrap">
          <button
            type="button"
            className="fmt-btn fmt-btn--label"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'textColor' ? null : 'textColor'))}
            title="Cor do texto"
            aria-label="Cor do texto"
          >
            <TextColorIcon size={14} />
            <span>Cor</span>
            <ChevronDownIcon size={12} />
          </button>

          {openMenu === 'textColor' && (
            <div className="fmt-popover" onMouseDown={(e) => e.preventDefault()}>
              <div className="fmt-popover-title">Cor do texto</div>
              <div className="fmt-color-grid">
                {TEXT_COLORS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="fmt-color-chip"
                    title={item.label}
                    aria-label={item.label}
                    onClick={() => {
                      onFormatInline({ kind: 'textColor', color: item.id });
                      setOpenMenu(null);
                    }}
                  >
                    <span className={`fmt-color-aa md-color--${item.id}`}>A</span>
                  </button>
                ))}
              </div>
              <div className="fmt-popover-divider" />
              <button
                type="button"
                className="fmt-clear-btn"
                onClick={() => {
                  onFormatInline({ kind: 'textColor', color: null });
                  setOpenMenu(null);
                }}
              >
                Cor padrão (remover)
              </button>
            </div>
          )}
        </div>

        <div className="fmt-dropdown-wrap">
          <button
            type="button"
            className="fmt-btn fmt-btn--label"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpenMenu((m) => (m === 'highlight' ? null : 'highlight'))}
            title="Grifar texto (Ctrl+Shift+M)"
            aria-label="Grifar texto"
          >
            <HighlightIcon size={14} />
            <span>Grifar</span>
            <ChevronDownIcon size={12} />
          </button>

          {openMenu === 'highlight' && (
            <div className="fmt-popover" onMouseDown={(e) => e.preventDefault()}>
              <div className="fmt-popover-title">Cor do grifado</div>
              <div className="fmt-color-grid">
                {HIGHLIGHT_COLORS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="fmt-color-chip"
                    title={item.label}
                    aria-label={`Grifar ${item.label}`}
                    onClick={() => {
                      onFormatInline({ kind: 'highlight', color: item.id });
                      setOpenMenu(null);
                    }}
                  >
                    <span className="fmt-swatch-dot" style={{ backgroundColor: item.swatch }} />
                  </button>
                ))}
              </div>
              <div className="fmt-popover-divider" />
              <button
                type="button"
                className="fmt-clear-btn"
                onClick={() => {
                  onFormatInline({ kind: 'highlight', color: null });
                  setOpenMenu(null);
                }}
              >
                Sem grifado (remover)
              </button>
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
          onClick={() => onInsertBlock('link')}
          title="Inserir link (Ctrl+Shift+K)"
          aria-label="Inserir link"
        >
          <LinkIcon size={14} />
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
          <ImageIcon size={14} />
          <span>Imagem</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('table')}
          title="Inserir tabela"
          aria-label="Inserir tabela"
        >
          <TableIcon size={14} />
          <span>Tabela</span>
        </button>
        <button
          type="button"
          className="fmt-btn fmt-btn--label"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsertBlock('callout')}
          title="Inserir bloco de destaque"
          aria-label="Inserir bloco de destaque"
        >
          <ZapIcon size={14} />
          <span>Caixa</span>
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
            <PaperclipIcon size={14} />
            <span>Anexar</span>
            <ChevronDownIcon size={12} />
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
                  <PdfIcon size={14} />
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
                  <FileDocIcon size={14} />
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
                  <SheetIcon size={14} />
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
                  <FilePlusIcon size={14} />
                  <span>Markdown (.md)</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {onOpenReviewer && (
          <button
            type="button"
            className="fmt-btn fmt-btn--label"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenReviewer}
            title="Revisor de ortografia e gramática (Ctrl+Shift+L)"
            aria-label="Revisar ortografia e gramática"
          >
            <SpellCheckIcon size={14} />
            <span>Revisar</span>
          </button>
        )}

        {onOpenAiStudio && (
          <button
            type="button"
            className="fmt-btn fmt-btn--label"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onOpenAiStudio}
            title="Estúdio de IA (Ctrl+Shift+A)"
            aria-label="Abrir Estúdio de IA"
          >
            <SparklesIcon size={14} />
            <span>IA</span>
          </button>
        )}

        <button
          type="button"
          className={`fmt-btn fmt-btn--label fmt-more-toggle${moreOpen ? ' is-open' : ''}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={toggleMoreOpen}
          aria-expanded={moreOpen}
          title={moreOpen ? 'Ocultar estilos e blocos extras' : 'Mostrar mais estilos e blocos'}
          aria-label="Mais estilos e blocos"
        >
          <span>Mais</span>
          <ChevronDownIcon size={12} />
        </button>
      </div>

      {moreOpen && (
        <div className="format-toolbar-extra">
          <div className="format-group">
            <div className="fmt-dropdown-wrap">
              <button
                type="button"
                className="fmt-btn fmt-btn--label"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setOpenMenu((m) => (m === 'styles' ? null : 'styles'))}
                title="Pílula, destaque, spoiler, sobrescrito, tecla e versalete"
                aria-label="Mais estilos de texto"
              >
                <TagMarkIcon size={14} />
                <span>Estilos</span>
                <ChevronDownIcon size={12} />
              </button>

              {openMenu === 'styles' && (
                <div className="fmt-popover" onMouseDown={(e) => e.preventDefault()}>
                  <div className="fmt-popover-title">Efeitos e marcações</div>
                  <div className="fmt-swatches">
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        onFormatInline({ kind: 'wrap', prefix: '::' });
                        setOpenMenu(null);
                      }}
                    >
                      <span className="md-mark">Aa</span>
                      <span>Pílula (::texto::)</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        onFormatInline({ kind: 'wrap', prefix: '!!' });
                        setOpenMenu(null);
                      }}
                    >
                      <span className="md-emphasize">Aa</span>
                      <span>Destaque (!!texto!!)</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        onFormatInline({ kind: 'wrap', prefix: '||' });
                        setOpenMenu(null);
                      }}
                    >
                      <span className="fmt-style-badge">||</span>
                      <span>Spoiler / Oculto</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        onFormatInline({ kind: 'decoration', decoration: 'sup' });
                        setOpenMenu(null);
                      }}
                    >
                      <span className="fmt-style-badge">x²</span>
                      <span>Sobrescrito</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        onFormatInline({ kind: 'decoration', decoration: 'sub' });
                        setOpenMenu(null);
                      }}
                    >
                      <span className="fmt-style-badge">x₂</span>
                      <span>Subscrito</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        onFormatInline({ kind: 'decoration', decoration: 'kbd' });
                        setOpenMenu(null);
                      }}
                    >
                      <kbd className="md-kbd">Esc</kbd>
                      <span>Tecla de atalho</span>
                    </button>
                    <button
                      type="button"
                      className="fmt-swatch-btn"
                      onClick={() => {
                        onFormatInline({ kind: 'decoration', decoration: 'caps' });
                        setOpenMenu(null);
                      }}
                    >
                      <span className="md-caps">Abc</span>
                      <span>Versalete</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onFormatInline({ kind: 'wrap', prefix: '`' })}
              title="Código inline"
              aria-label="Código inline"
            >
              <CodeIcon size={14} />
            </button>

            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onFormatInline({ kind: 'clear' })}
              title="Limpar formatação do trecho selecionado"
              aria-label="Limpar formatação"
            >
              <EraserIcon size={14} />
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
                <TypeIcon size={14} />
                <span>{currentFontLabel}</span>
                <ChevronDownIcon size={12} />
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
              onClick={() => onInsertBlock('code')}
              title="Inserir bloco de código"
              aria-label="Inserir bloco de código"
            >
              <CodeIcon size={14} />
              <span>Código</span>
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('diagram')}
              title="Inserir diagrama / fluxograma (Mermaid)"
              aria-label="Inserir diagrama"
            >
              <ColumnsLayoutIcon size={14} />
              <span>Diagrama</span>
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('math')}
              title="Inserir fórmula matemática (LaTeX)"
              aria-label="Inserir fórmula matemática"
            >
              <SparklesIcon size={14} />
              <span>Fórmula</span>
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('postit')}
              title="Inserir post-it"
              aria-label="Inserir post-it"
            >
              <StickyNoteIcon size={14} />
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
              <PromptIcon size={14} />
              <span>Prompt</span>
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('toggle')}
              title="Inserir seção recolhível (toggle)"
              aria-label="Inserir seção recolhível"
            >
              <ChevronRightIcon size={14} />
              <span>Recolhível</span>
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('columns')}
              title="Inserir bloco com colunas lado a lado"
              aria-label="Inserir colunas"
            >
              <ColumnsLayoutIcon size={14} />
              <span>Colunas</span>
            </button>
            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('emoji')}
              title="Inserir emoji"
              aria-label="Inserir emoji"
            >
              <SmileIcon size={14} />
            </button>
            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('animatedEmoji')}
              title="Inserir emoji animado"
              aria-label="Inserir emoji animado"
            >
              <SparklesIcon size={14} />
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('gif')}
              title="Inserir GIF"
              aria-label="Inserir GIF"
            >
              <GifIcon size={14} />
              <span>GIF</span>
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('voice')}
              title="Gravar nota de voz"
              aria-label="Gravar nota de voz"
            >
              <MicIcon size={14} />
              <span>Voz</span>
            </button>
            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('audio')}
              title="Inserir áudio"
              aria-label="Inserir áudio"
            >
              <AudioIcon size={14} />
            </button>
            <button
              type="button"
              className="fmt-btn"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('video')}
              title="Inserir vídeo"
              aria-label="Inserir vídeo"
            >
              <VideoIcon size={14} />
            </button>
            <button
              type="button"
              className="fmt-btn fmt-btn--label"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onInsertBlock('subpage')}
              title="Criar subpágina"
              aria-label="Criar subpágina"
            >
              <FilePlusIcon size={14} />
              <span>Subpágina</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
