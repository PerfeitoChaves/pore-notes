import { Suspense, lazy, memo, useMemo, useState, type ReactNode } from 'react';
import { decodeText, extensionOf, textLanguageOf, type ReadableFile } from '../../lib/fileKinds';
import { tokenizeCode } from '../../lib/syntaxHighlight';
import { CheckIcon, CopyIcon } from '../Icons';
import { SegmentedControl } from '../SegmentedControl';
import { useFile } from './useFile';

const MarkdownBody = lazy(() => import('../MarkdownPreview').then((m) => ({ default: m.MarkdownBody })));

/** Text past this is a log or a dump: only its start is read into memory. */
export const MAX_BYTES = 3 * 1024 * 1024;
/** Lines shown at a time. */
const LINES = 2000;

export type TextShape = 'text' | 'markdown' | 'web' | 'json';
type Mode = 'made' | 'source';

const MADE_LABEL: Record<Exclude<TextShape, 'text'>, string> = { markdown: 'Formatado', web: 'Página', json: 'Árvore' };

/** Nothing in the page runs, and nothing is fetched: it is a file, not a site being visited. */
const PAGE_POLICY = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'";

/** The policy goes right after the doctype: anything before that would switch the page to the layout rules of the nineties. */
export function safePage(html: string): string {
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html)?.[0] ?? '';
  return `${doctype}<meta http-equiv="Content-Security-Policy" content="${PAGE_POLICY}">${html.slice(doctype.length)}`;
}

/** Code, configuration, notes and data. What can be drawn has both forms: drawn, and as written. */
export function TextReader({ file, shape, actions }: { file: ReadableFile; shape: TextShape; actions?: (text: string) => ReactNode }) {
  const read = useFile(file, async (blob) => ({
    text: decodeText(new Uint8Array(await blob.slice(0, MAX_BYTES).arrayBuffer())).replace(/^\uFEFF/, ''),
    cut: blob.size > MAX_BYTES,
  }));
  const [mode, setMode] = useState<Mode>('made');
  const [copied, setCopied] = useState(false);
  const text = read.status === 'ready' ? read.value.text : '';
  const data = useMemo(() => {
    if (shape !== 'json' || !text) return undefined;
    try {
      return { value: JSON.parse(text) as unknown };
    } catch {
      return null;
    }
  }, [shape, text]);

  if (read.status !== 'ready') {
    return (
      <div className="reader reader--message" role="status">
        {read.status === 'reading' ? 'Abrindo…' : <p>Não foi possível abrir. {read.why}</p>}
      </div>
    );
  }
  if (!text.trim()) return <div className="reader reader--message">Este arquivo está vazio.</div>;

  // A JSON with a mistake in it still opens as text.
  const drawable = shape !== 'text' && data !== null && !(shape === 'json' && read.value.cut);
  const now: Mode = drawable ? mode : 'source';
  return (
    <div className="reader">
      <div className="reader-bar">
        {drawable ? (
          <SegmentedControl
            role="group"
            ariaLabel="Forma de ver"
            value={now}
            onChange={setMode}
            options={[
              { value: 'made', label: MADE_LABEL[shape as Exclude<TextShape, 'text'>] },
              { value: 'source', label: shape === 'web' ? 'Código' : 'Texto' },
            ]}
          />
        ) : (
          <span className="reader-count">{shape === 'json' && data === null ? 'JSON com erro, aberto como texto' : lineCount(text)}</span>
        )}
        {now === 'made' && shape === 'web' && (
          <span className="reader-hint">Aberta sem scripts e sem internet</span>
        )}
        <div className="reader-actions">
          {actions?.(text)}
          <button
            type="button"
            className="reader-btn"
            title="Copiar tudo"
            aria-label={copied ? 'Copiado' : 'Copiar tudo'}
            onClick={() => {
              navigator.clipboard.writeText(text).then(
                () => {
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                },
                () => {},
              );
            }}
          >
            {copied ? <CheckIcon size={16} /> : <CopyIcon size={16} />}
          </button>
        </div>
      </div>
      {now === 'source' ? (
        <SourceLines text={text} language={languageOf(file.name, shape)} rest={read.value.cut && restOf(file)} />
      ) : shape === 'web' ? (
        <iframe
          className="reader-page-frame"
          sandbox=""
          title={file.name}
          srcDoc={safePage(text)}
        />
      ) : shape === 'json' ? (
        <div className="reader-body json-tree">
          <JsonNode value={data?.value} depth={0} />
        </div>
      ) : (
        <div className="reader-body reader-prose">
          <Suspense fallback={null}>
            <MarkdownBody content={text} offline={file.offline || Boolean(file.saveOutside)} />
          </Suspense>
        </div>
      )}
    </div>
  );
}

function lineCount(text: string): string {
  // The break that ends the last line does not begin another.
  let lines = 1;
  for (let at = text.indexOf('\n'); at >= 0 && at < text.length - 1; at = text.indexOf('\n', at + 1)) lines += 1;
  return lines === 1 ? '1 linha' : `${lines.toLocaleString('pt-BR')} linhas`;
}

function languageOf(name: string, shape: TextShape): string {
  if (shape === 'web') return 'html';
  if (shape === 'json') return 'json';
  if (shape === 'markdown') return 'texto';
  return textLanguageOf(name) ?? (extensionOf(name) || 'texto');
}

/** What to say under a text too long to show whole. */
export const restOf = (file: ReadableFile) =>
  `Só os primeiros 3 MB aparecem aqui. ${file.saveOutside ? 'Salve fora do Cofre' : 'Baixe'} para ver o resto.`;

/** The text as written, one numbered row per line, coloured when it is code. `rest` says what is missing of it. */
export const SourceLines = memo(function SourceLines({ text, language, rest }: { text: string; language: string; rest: string | false }) {
  const [shown, setShown] = useState(LINES);
  const lines = useMemo(() => text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n'), [text]);
  const rows = useMemo(() => {
    const out: { type: string; text: string }[][] = [[]];
    // Coloured as a whole, so a comment over many lines stays one; then cut back into lines.
    for (const token of tokenizeCode(lines.slice(0, shown).join('\n'), language)) {
      token.text.split('\n').forEach((piece, i) => {
        if (i > 0) out.push([]);
        if (piece) out[out.length - 1].push({ type: token.type, text: piece });
      });
    }
    return out;
  }, [language, lines, shown]);

  return (
    <div className="reader-body source-lines" style={{ '--digits': `${String(Math.min(shown, lines.length)).length}ch` } as React.CSSProperties} tabIndex={0}>
      {rows.map((row, i) => (
        <div key={i} className="source-line" data-line={i + 1}>
          <code>
            {row.map((piece, p) => (
              <span key={p} className={piece.type === 'plain' ? undefined : `tok-${piece.type}`}>
                {piece.text}
              </span>
            ))}
          </code>
        </div>
      ))}
      {lines.length > shown ? (
        <button type="button" className="library-ghost-btn source-more" onClick={() => setShown((n) => n + LINES)}>
          Mostrar mais {Math.min(LINES, lines.length - shown).toLocaleString('pt-BR')} linhas
        </button>
      ) : (
        rest && <p className="reader-note">{rest}</p>
      )}
    </div>
  );
});

/** Entries of one level shown before asking for the rest. */
const JSON_STEP = 100;

function JsonNode({ name, value, depth }: { name?: string; value: unknown; depth: number }) {
  const [open, setOpen] = useState(depth < 2);
  const [shown, setShown] = useState(JSON_STEP);
  const label = name !== undefined && <span className="json-key">{name}</span>;
  if (value === null || typeof value !== 'object') {
    const kind = typeof value === 'string' ? 'string' : typeof value === 'number' ? 'number' : 'keyword';
    return (
      <div className="json-leaf">
        {label}
        <span className={`tok-${kind}`}>{typeof value === 'string' ? value || '""' : String(value)}</span>
      </div>
    );
  }
  const entries = Array.isArray(value) ? value.map((item, i) => [String(i), item] as const) : Object.entries(value);
  const size = Array.isArray(value)
    ? `${entries.length} ${entries.length === 1 ? 'item' : 'itens'}`
    : `${entries.length} ${entries.length === 1 ? 'campo' : 'campos'}`;
  return (
    <details className="json-branch" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {label}
        <span className="json-size">{size}</span>
      </summary>
      {open && (
        <div className="json-children">
          {entries.slice(0, shown).map(([key, item]) => (
            <JsonNode key={key} name={key} value={item} depth={depth + 1} />
          ))}
          {entries.length > shown && (
            <button type="button" className="json-more" onClick={() => setShown((n) => n + JSON_STEP)}>
              Mais {Math.min(JSON_STEP, entries.length - shown)} de {entries.length - shown}
            </button>
          )}
        </div>
      )}
    </details>
  );
}
