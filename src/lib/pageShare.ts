import { resolveIconAccentColors, resolveShareAppearance } from '../data/appearanceCatalog';
import { TEXT_COLORS } from '../data/mediaCatalog';
import { parsePoreIconToken, renderPoreIconSvgMarkup } from '../data/poreIconCatalog';
import { downloadBlob } from './mediaStore';
import { exportPageToMarkdown, getNotePageType } from './pageTypes';
import type { IconAccent, Note, PageWidth, SheetStyle, SurfaceTone, ThemeMode } from '../types/note';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function slugifyFilename(title: string): string {
  const normalized = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized || 'pagina';
}

/**
 * Returns clean Markdown with page title and exported body.
 */
export function getNoteShareMarkdown(note: Note): string {
  const titleLine = note.title.trim() ? `# ${note.title.trim()}\n\n` : '';
  const body =
    getNotePageType(note) !== 'note' ? exportPageToMarkdown(note) : note.content;
  return `${titleLine}${body}`.trimEnd();
}

/**
 * Converts a note into clean plain text suitable for pasting into messages or docs.
 */
export function getNoteSharePlainText(note: Note): string {
  const md = getNoteShareMarkdown(note);
  return md
    .replace(/```[\w-]*\n([\s\S]*?)```/g, (_m, code: string) => code.trimEnd())
    .replace(/:::prompt(?:\[[^\]]*\])?\n([\s\S]*?):::/g, (_m, body: string) => body.trim())
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*]\s+\[[xX]\]\s+/gm, '✓ ')
    .replace(/^\s*[-*]\s+\[\s\]\s+/gm, '☐ ')
    .replace(/^\s*>\s?/gm, '')
    .replace(/\[\[subpage:[^\]]+\]\]/g, '')
    .replace(/\[\[([^\]\n]+)\]\]/g, '$1')
    .replace(/:anim:[0-9a-f_]+:([^:\n]+):/gi, '$1')
    .replace(/:icon:[a-z0-9-]+(?::[a-z]+)?:/gi, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/\{(?:cor|color|size|font):[^}]+\}|\{\/(?:cor|color|size|font)\}/gi, '')
    .replace(/\{\/?(?:sup|sub|kbd|caps)\}/gi, '')
    .replace(/==\[[a-z]+\]|\+\+\[[a-z]+\]|==|\+\+|\*\*|~~|::|!!|\|\||`/gi, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const SHARE_HIGHLIGHT_COLORS: Record<string, { light: string; dark: string }> = {
  amarelo: { light: 'rgba(245, 224, 110, 0.52)', dark: 'rgba(214, 186, 62, 0.32)' },
  laranja: { light: 'rgba(251, 196, 138, 0.56)', dark: 'rgba(217, 132, 62, 0.34)' },
  vermelho: { light: 'rgba(252, 165, 165, 0.52)', dark: 'rgba(220, 82, 82, 0.34)' },
  rosa: { light: 'rgba(242, 188, 204, 0.56)', dark: 'rgba(196, 108, 136, 0.32)' },
  roxo: { light: 'rgba(216, 196, 250, 0.58)', dark: 'rgba(154, 108, 220, 0.34)' },
  azul: { light: 'rgba(176, 212, 244, 0.56)', dark: 'rgba(96, 152, 208, 0.32)' },
  verde: { light: 'rgba(168, 224, 187, 0.56)', dark: 'rgba(88, 172, 120, 0.32)' },
  marrom: { light: 'rgba(224, 198, 170, 0.58)', dark: 'rgba(168, 126, 88, 0.34)' },
  cinza: { light: 'rgba(208, 208, 208, 0.65)', dark: 'rgba(130, 130, 130, 0.34)' },
};

function renderShareIconHtml(
  rawIcon: string | undefined,
  surface: SurfaceTone,
  theme: ThemeMode,
  size: number,
  fallbackAccent?: IconAccent,
  customAccent?: string,
): string {
  if (!rawIcon) return '';
  const parsed = parsePoreIconToken(rawIcon);
  if (parsed) {
    const colors = resolveIconAccentColors(parsed.tint ?? fallbackAccent, surface, theme, customAccent);
    return renderPoreIconSvgMarkup(parsed.id, colors.accent, size);
  }
  const animMatch = /^:anim:[0-9a-f_]+:([^:\n]+):$/i.exec(rawIcon.trim());
  if (animMatch) {
    return escapeHtml(animMatch[1]);
  }
  return escapeHtml(rawIcon);
}

function renderInlineHtml(
  raw: string,
  surface: SurfaceTone,
  theme: ThemeMode,
  fallbackAccent?: IconAccent,
  customAccent?: string,
): string {
  const codePlaceholders: string[] = [];
  let out = escapeHtml(raw);
  out = out.replace(/`([^`\n]+)`/g, (_m, code: string) => {
    const token = `\u0000CODE${codePlaceholders.length}\u0000`;
    codePlaceholders.push(`<code>${code}</code>`);
    return token;
  });
  out = out.replace(/:icon:([a-z0-9-]+)(?::([a-z]+))?:/gi, (full) => {
    const parsed = parsePoreIconToken(full.toLowerCase());
    if (!parsed) return full;
    const colors = resolveIconAccentColors(parsed.tint ?? fallbackAccent, surface, theme, customAccent);
    return renderPoreIconSvgMarkup(parsed.id, colors.accent, 20);
  });
  out = out.replace(/:anim:[0-9a-f_]+:([^:\n]+):/gi, '$1');
  out = out.replace(
    /\{(?:cor|color):([a-z]+)\}([\s\S]*?)\{\/(?:cor|color)\}/gi,
    (_m, color: string, inner: string) =>
      `<span class="tc-${color.toLowerCase()}">${inner}</span>`,
  );
  out = out.replace(/\{sup\}([\s\S]*?)\{\/sup\}/gi, '<sup>$1</sup>');
  out = out.replace(/\{sub\}([\s\S]*?)\{\/sub\}/gi, '<sub>$1</sub>');
  out = out.replace(/\{kbd\}([\s\S]*?)\{\/kbd\}/gi, '<kbd>$1</kbd>');
  out = out.replace(/\{caps\}([\s\S]*?)\{\/caps\}/gi, '<span class="caps">$1</span>');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  out = out.replace(
    /\+\+(?:\[([a-z]+)\])?([^+\n]+)\+\+/gi,
    (_m, style: string | undefined, inner: string) =>
      `<u class="u-${(style || 'solido').toLowerCase()}">${inner}</u>`,
  );
  out = out.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  out = out.replace(
    /==(?:\[([a-z]+)\])?([^=\n]+)==/gi,
    (_m, color: string | undefined, inner: string) =>
      `<mark class="hl-${(color || 'amarelo').toLowerCase()}">${inner}</mark>`,
  );
  out = out.replace(/::([^:\n]+)::/g, '<span class="mark">$1</span>');
  out = out.replace(/!!([^!\n]+)!!/g, '<span class="emph">$1</span>');
  out = out.replace(/\|\|([^|\n]+)\|\|/g, '<span class="spoiler">$1</span>');
  out = out.replace(/\[\[([^\]\n]+)\]\]/g, '<span class="wiki">[[$1]]</span>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)<>"]+)\)/g, (_m, label: string, href: string) => {
    return `<a href="${href}" rel="noopener noreferrer" target="_blank">${label}</a>`;
  });
  out = out.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx: string) => codePlaceholders[Number(idx)] ?? '');
  return out;
}

function markdownBodyToHtml(
  md: string,
  surface: SurfaceTone,
  theme: ThemeMode,
  fallbackAccent?: IconAccent,
  customAccent?: string,
): string {
  const inline = (s: string) => renderInlineHtml(s, surface, theme, fallbackAccent, customAccent);
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const html: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let inList = false;

  const closeList = () => {
    if (inList) {
      html.push('</ul>');
      inList = false;
    }
  };

  for (const line of lines) {
    if (line.trimStart().startsWith('```')) {
      closeList();
      if (!inCode) {
        inCode = true;
        codeLines = [];
      } else {
        html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCode = false;
        codeLines = [];
      }
      continue;
    }
    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      closeList();
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      closeList();
      html.push('<hr />');
      continue;
    }

    const heading = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (heading) {
      closeList();
      const lvl = heading[1].length;
      html.push(`<h${lvl}>${inline(heading[2])}</h${lvl}>`);
      continue;
    }

    const task = trimmed.match(/^[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (task) {
      if (!inList) {
        html.push('<ul class="list">');
        inList = true;
      }
      const checked = task[1].toLowerCase() === 'x';
      html.push(
        `<li class="task">${checked ? '&#9745;' : '&#9744;'} ${inline(task[2])}</li>`,
      );
      continue;
    }

    const bullet = trimmed.match(/^[-*+]\s+(.*)$/);
    if (bullet) {
      if (!inList) {
        html.push('<ul class="list">');
        inList = true;
      }
      html.push(`<li>${inline(bullet[1])}</li>`);
      continue;
    }

    closeList();
    if (trimmed.startsWith('>')) {
      html.push(`<blockquote>${inline(trimmed.replace(/^>\s?/, ''))}</blockquote>`);
      continue;
    }

    if (trimmed.startsWith(':::prompt')) {
      const attrTitle = trimmed.match(/title="([^"]*)"/)?.[1];
      const bracketHeader = trimmed.match(/^:::prompt(?:\[[^\]]*\])?(?:\s+(.*))?$/i)?.[1]?.trim();
      const label =
        attrTitle || (bracketHeader && !bracketHeader.startsWith('title=') ? bracketHeader : '');
      html.push(
        `<div class="prompt-tag">Prompt${label ? `: ${escapeHtml(label)}` : ''}</div>`,
      );
      continue;
    }
    const calloutHdr = trimmed.match(/^:::(?:destaque|callout(?:\[([a-z]+)\])?)(?:\s+(.*))?$/i);
    if (calloutHdr) {
      closeList();
      const label = calloutHdr[2]?.trim() || calloutHdr[1] || 'Destaque';
      html.push(`<div class="prompt-tag">${escapeHtml(label)}</div>`);
      continue;
    }
    const toggleHdr = trimmed.match(/^:::toggle(?:\[open=(true|false)\])?(?:\s+(.*))?$/i);
    if (toggleHdr) {
      closeList();
      const label = toggleHdr[2]?.trim() || 'Tópico recolhível';
      html.push(`<div class="prompt-tag">▸ ${escapeHtml(label)}</div>`);
      continue;
    }
    if (/^:::colunas(?:\[(?:2|3)\])?\s*$/i.test(trimmed) || /^---col---$/i.test(trimmed)) {
      closeList();
      continue;
    }
    if (trimmed === ':::') continue;

    html.push(`<p>${inline(line)}</p>`);
  }

  closeList();
  if (inCode) {
    html.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  return html.join('\n');
}

function getWidthCssValue(width?: PageWidth): string {
  if (width === 'wide') return '1040px';
  if (width === 'full') return '100%';
  return '740px';
}

function getSheetCss(
  sheet: SheetStyle,
  appearance: ReturnType<typeof resolveShareAppearance>,
): string {
  const { bg, deskBg, border, ruleColor, marginColor } = appearance;
  switch (sheet) {
    case 'lined':
      return `
  main { background-image: repeating-linear-gradient(to bottom, transparent 0, transparent 27px, ${ruleColor} 27px, ${ruleColor} 28px); background-position: 0 76px; padding: 28px 34px 56px; border-radius: 10px; }`;
    case 'dotted':
      return `
  main { background-image: radial-gradient(circle, ${ruleColor} 1.3px, transparent 1.3px); background-size: 20px 20px; padding: 28px 34px 56px; border-radius: 10px; }`;
    case 'grid':
      return `
  main { background-image: linear-gradient(to right, ${ruleColor} 1px, transparent 1px), linear-gradient(to bottom, ${ruleColor} 1px, transparent 1px); background-size: 20px 20px; padding: 28px 34px 56px; border-radius: 10px; }`;
    case 'legal':
      return `
  main { background-image: linear-gradient(to right, transparent 0, transparent 34px, ${marginColor} 34px, ${marginColor} 36px, transparent 36px), repeating-linear-gradient(to bottom, transparent 0, transparent 27px, ${ruleColor} 27px, ${ruleColor} 28px); padding: 28px 34px 56px 54px; border-radius: 10px; }`;
    case 'cornell':
      return `
  main { background-image: linear-gradient(to right, transparent 0, transparent 58px, ${border} 58px, ${border} 59px, transparent 59px), repeating-linear-gradient(to bottom, transparent 0, transparent 27px, ${ruleColor} 27px, ${ruleColor} 28px); padding: 28px 34px 56px 76px; border-radius: 10px; }`;
    case 'elevated':
      return `
  body { background: ${deskBg}; }
  main { background: ${bg}; border: 1px solid ${border}; border-radius: 12px; padding: 38px 44px 64px; box-shadow: 0 12px 32px rgba(0, 0, 0, 0.10); }`;
    case 'bordered':
      return `
  main { border: 1px solid ${border}; box-shadow: inset 0 0 0 5px ${bg}, inset 0 0 0 6px ${border}; border-radius: 4px; padding: 36px 42px 60px; }`;
    default:
      return '';
  }
}

/**
 * Builds a standalone monochrome HTML snapshot for external sharing.
 */
export function renderNoteAsShareableHtml(
  note: Note,
  fallbackTheme: ThemeMode,
  fallbackSurface: SurfaceTone = 'pure',
  fallbackSheet: SheetStyle = 'plain',
  fallbackWidth: PageWidth = 'normal',
  fallbackIconAccent?: IconAccent,
  customAccent?: string,
): string {
  const title = note.title.trim() || 'Sem título';
  const appearance = resolveShareAppearance(note, fallbackTheme, fallbackSurface, fallbackSheet);
  const { colorScheme: theme, bg, ink: fg, muted, codeBg: surface, border, sheet } = appearance;
  const effectiveSurface: SurfaceTone =
    note.pageTheme === 'light' || note.pageTheme === 'dark'
      ? 'pure'
      : note.pageTheme ?? fallbackSurface;
  const maxWidth = getWidthCssValue(note.pageWidth ?? fallbackWidth);
  const bodyMd =
    getNotePageType(note) !== 'note' ? exportPageToMarkdown(note) : note.content;
  const renderedBody = markdownBodyToHtml(bodyMd, effectiveSurface, theme, fallbackIconAccent, customAccent);
  const titleIconHtml = renderShareIconHtml(note.icon, effectiveSurface, theme, 44, fallbackIconAccent, customAccent);
  const sheetCss = getSheetCss(sheet, appearance);
  const tcRules = TEXT_COLORS
    .map(({ id, swatch, darkSwatch }) => `.tc-${id} { color: ${theme === 'dark' ? darkSwatch : swatch}; }`)
    .join(' ');
  const hlRules = Object.entries(SHARE_HIGHLIGHT_COLORS)
    .map(([name, val]) => `mark.hl-${name} { background: ${theme === 'dark' ? val.dark : val.light}; }`)
    .join(' ');
  const updatedStr = new Date(note.updatedAt).toLocaleString('pt-BR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https:;" />
<title>${escapeHtml(title)} — pore.</title>
<style>
  :root { color-scheme: ${theme}; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 40px 24px 72px; background: ${bg}; color: ${fg}; font-family: Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; line-height: 1.65; }
  main { width: 100%; max-width: ${maxWidth}; margin: 0 auto; }
  header { padding-bottom: 18px; margin-bottom: 24px; border-bottom: 1px solid ${border}; }
  .meta { font-size: 12px; color: ${muted}; margin-top: 6px; }
  h1 { font-size: 2rem; line-height: 1.2; letter-spacing: -0.025em; margin: 0; }
  h2, h3, h4 { margin: 1.5em 0 0.5em; letter-spacing: -0.015em; }
  p { margin: 0.65em 0; }
  pre { background: ${surface}; border: 1px solid ${border}; border-radius: 8px; padding: 12px 14px; overflow-x: auto; font-size: 13px; }
  code { background: ${surface}; padding: 1px 5px; border-radius: 4px; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.9em; }
  pre code { background: none; padding: 0; }
  blockquote { margin: 1em 0; padding: 4px 14px; border-left: 2px solid ${fg}; color: ${muted}; }
  mark { background: ${theme === 'dark' ? 'rgba(250,250,250,0.16)' : 'rgba(10,10,10,0.09)'}; color: inherit; padding: 0 3px; border-radius: 3px; }
  u.u-solido { text-decoration: underline; text-underline-offset: 3px; }
  u.u-ondulado { text-decoration: underline wavy; text-underline-offset: 3px; }
  u.u-duplo { text-decoration: underline double; text-underline-offset: 3px; }
  u.u-tracejado { text-decoration: underline dashed; text-underline-offset: 3px; }
  u.u-grifo { text-decoration: none; box-shadow: inset 0 -0.35em 0 ${theme === 'dark' ? 'rgba(250,250,250,0.22)' : 'rgba(10,10,10,0.16)'}; padding: 0 2px; border-radius: 2px; }
  kbd { padding: 1px 5px; border: 1px solid ${border}; border-bottom-width: 2px; border-radius: 4px; background: ${surface}; font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 0.85em; }
  .caps { font-variant: small-caps; letter-spacing: 0.04em; }
  .mark { padding: 1px 7px; border: 1px solid ${border}; border-radius: 999px; background: ${surface}; font-size: 0.92em; }
  .emph { padding: 1px 6px; border-radius: 4px; background: ${fg}; color: ${bg}; font-weight: 500; }
  .spoiler { padding: 0 4px; border-radius: 4px; background: ${surface}; color: ${muted}; }
  ${tcRules}
  ${hlRules}
  hr { border: 0; border-top: 1px solid ${border}; margin: 24px 0; }
  .list { padding-left: 22px; }
  .task { list-style: none; margin-left: -18px; }
  .wiki { padding: 1px 6px; border: 1px solid ${border}; border-radius: 4px; font-size: 0.92em; }
  .prompt-tag { margin-top: 14px; font-size: 12px; font-weight: 600; color: ${muted}; text-transform: uppercase; letter-spacing: 0.04em; }
  a { color: inherit; text-underline-offset: 3px; }
  footer { margin-top: 48px; padding-top: 14px; border-top: 1px solid ${border}; font-size: 12px; color: ${muted}; }${sheetCss}
</style>
</head>
<body>
<main>
  <header>
    <h1>${titleIconHtml ? `${titleIconHtml} ` : ''}${escapeHtml(title)}</h1>
    <div class="meta">Atualizada em ${escapeHtml(updatedStr)} · Exportado via pore.</div>
  </header>
  ${renderedBody || '<p><em>Página vazia.</em></p>'}
  <footer>pore. — nota monocromática compartilhada</footer>
</main>
</body>
</html>`;
}

/**
 * Generates and downloads a standalone monochrome HTML snapshot for external sharing.
 */
export function exportNoteAsShareableHtml(
  note: Note,
  fallbackTheme: ThemeMode,
  fallbackSurface: SurfaceTone = 'pure',
  fallbackSheet: SheetStyle = 'plain',
  fallbackWidth: PageWidth = 'normal',
  fallbackIconAccent?: IconAccent,
  customAccent?: string,
): void {
  const title = note.title.trim() || 'Sem título';
  const doc = renderNoteAsShareableHtml(
    note,
    fallbackTheme,
    fallbackSurface,
    fallbackSheet,
    fallbackWidth,
    fallbackIconAccent,
    customAccent,
  );
  const blob = new Blob([doc], { type: 'text/html;charset=utf-8' });
  void downloadBlob(blob, `${slugifyFilename(title)}.html`);
}

export function canUseNativeShare(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function shareNoteViaSystem(
  note: Note,
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canUseNativeShare()) return 'unsupported';
  try {
    await navigator.share({
      title: note.title.trim() || 'Nota — pore.',
      text: getNoteSharePlainText(note),
    });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}
