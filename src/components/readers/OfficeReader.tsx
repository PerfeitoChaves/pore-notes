import { Fragment, useMemo, useState } from 'react';
import { decodeText, extensionOf, type ReadableFile } from '../../lib/fileKinds';
import type { DocxBlock, DocxParsed, ExcelParsed } from '../../lib/officeParsers';
import type { TableAlignment } from '../../types/note';
import { SegmentedControl } from '../SegmentedControl';
import { MAX_BYTES, SourceLines, restOf } from './TextReader';
import { useBlobUrls, useFile } from './useFile';

/** What a page can do with a file it holds; absent where there is no page to write on. */
export interface NoteActions {
  onInsertMarkdown?: (markdown: string) => void;
  onConvertExcelToTable?: (table: { headers: string[]; alignments: TableAlignment[]; rows: string[][] }) => void;
  onOpenAsNewNote?: (title: string, content: string) => void;
}

const NO_BLOCKS: DocxBlock[] = [];

function Message({ why }: { why: string | null }) {
  return (
    <div className="reader reader--message" role="status">
      {why ? <p>Não foi possível abrir. {why}</p> : 'Abrindo…'}
    </div>
  );
}

export function DocxReader({ file, onInsertMarkdown }: { file: ReadableFile } & NoteActions) {
  const read = useFile<DocxParsed>(file, async (blob) => (await import('../../lib/officeParsers')).parseDocxBlob(blob));
  const blocks = read.status === 'ready' ? read.value.blocks : NO_BLOCKS;
  const urls = useBlobUrls(useMemo(() => blocks.flatMap((block) => (block.type === 'image' ? [block.image] : [])), [blocks]));
  if (read.status !== 'ready') return <Message why={read.status === 'broken' ? read.why : null} />;
  if (blocks.length === 0) return <div className="reader reader--message">Este documento está vazio.</div>;
  return (
    <div className="reader">
      {onInsertMarkdown && read.value.markdown && (
        <div className="reader-bar">
          <button type="button" className="pore-file-btn pore-file-btn--primary" onClick={() => onInsertMarkdown(read.value.markdown)}>
            Inserir texto na nota
          </button>
        </div>
      )}
      <div className="reader-body reader-prose docx" tabIndex={0}>
        {blocks.map((block, i) => {
          if (block.type === 'image') return urls.get(block.image) && <img key={i} src={urls.get(block.image)} alt="" />;
          if (block.type === 'table') {
            return (
              <div key={i} className="pore-table-scroll">
                <table className="pore-table">
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, c) => (
                          <td key={c}>{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          const { style, runs } = block.paragraph;
          const Tag = style === 'h1' ? 'h2' : style === 'h2' ? 'h3' : style === 'h3' ? 'h4' : 'p';
          return (
            <Tag key={i} className={style === 'list' ? 'pore-doc-list-p' : undefined}>
              {style === 'list' && '• '}
              {runs.map((run, r) => {
                let el = <Fragment key={r}>{run.text}</Fragment>;
                if (run.underline) el = <u key={r}>{el}</u>;
                if (run.italic) el = <em key={r}>{el}</em>;
                if (run.bold) el = <strong key={r}>{el}</strong>;
                return el;
              })}
            </Tag>
          );
        })}
      </div>
    </div>
  );
}

const ROWS = 200;
const isNumber = (cell: string) => /^-?[\d.,]+%?$/.test(cell) && /\d/.test(cell);

/** A–Z, AA… as spreadsheets name their columns. */
const columnName = (i: number): string => (i >= 26 ? columnName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));

export function SheetReader({ file, onConvertExcelToTable }: { file: ReadableFile } & NoteActions) {
  const plain = /^(csv|tsv)$/.test(extensionOf(file.name)) || file.mime === 'text/csv';
  const read = useFile<ExcelParsed & { text: string }>(file, async (blob) => {
    const { parseExcelBlob } = await import('../../lib/officeParsers');
    const name = plain && !/^(csv|tsv)$/.test(extensionOf(file.name)) ? `${file.name}.csv` : file.name;
    return {
      ...(await parseExcelBlob(blob, name)),
      text: plain ? decodeText(new Uint8Array(await blob.slice(0, MAX_BYTES).arrayBuffer())) : '',
    };
  });
  const [at, setAt] = useState(0);
  const [mode, setMode] = useState<'table' | 'text'>('table');
  const [shown, setShown] = useState(ROWS);
  const sheets = read.status === 'ready' ? read.value.sheets : [];
  const rows = useMemo(
    () => (read.status === 'ready' ? read.value.sheets[at]?.rows ?? [] : []),
    [at, read],
  );
  const width = rows.reduce((most, row) => Math.max(most, row.length), 0);
  /** Columns of numbers line up on the right, as in the program they came from. */
  const numeric = useMemo(
    () => Array.from({ length: width }, (_, c) => {
      const filled = rows.slice(1, 60).map((row) => row[c] ?? '').filter(Boolean);
      return filled.length > 0 && filled.every(isNumber);
    }),
    [rows, width],
  );

  if (read.status !== 'ready') return <Message why={read.status === 'broken' ? read.why : null} />;
  if (read.value.legacyUnsupported) {
    return (
      <div className="reader reader--message">
        <p>Este é o formato antigo do Excel (.xls). Salve como .xlsx para ver aqui, ou baixe para abrir no Excel.</p>
      </div>
    );
  }

  const convert = () => {
    if (!onConvertExcelToTable) return;
    const headers = rows[0].map((cell, c) => cell || `Coluna ${c + 1}`);
    const body = rows.slice(1, 51);
    onConvertExcelToTable({
      headers,
      alignments: headers.map(() => 'left'),
      rows: body.length > 0 ? body : [headers.map(() => '')],
    });
  };

  return (
    <div className="reader">
      <div className="reader-bar">
        {sheets.length > 1 ? (
          <div className="reader-tabs" role="tablist" aria-label="Abas da planilha">
            {sheets.map((sheet, i) => (
              <button
                key={`${sheet.name}-${i}`}
                type="button"
                role="tab"
                aria-selected={i === at}
                className={`pore-sheet-tab${i === at ? ' pore-sheet-tab--active' : ''}`}
                onClick={() => {
                  setAt(i);
                  setShown(ROWS);
                }}
              >
                {sheet.name}
              </button>
            ))}
          </div>
        ) : plain ? (
          <SegmentedControl
            role="group"
            ariaLabel="Forma de ver"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'table', label: 'Tabela' },
              { value: 'text', label: 'Texto' },
            ]}
          />
        ) : null}
        <span className="reader-count">
          {rows.length === 1 ? '1 linha' : `${rows.length.toLocaleString('pt-BR')} linhas`} × {width}{' '}
          {width === 1 ? 'coluna' : 'colunas'}
        </span>
        {onConvertExcelToTable && rows.length > 0 && (
          <div className="reader-actions">
            <button type="button" className="pore-file-btn pore-file-btn--primary" onClick={convert}>
              Converter em tabela
            </button>
          </div>
        )}
      </div>
      {mode === 'text' ? (
        <SourceLines text={read.value.text} language="texto" rest={file.size > MAX_BYTES && restOf(file)} />
      ) : rows.length === 0 ? (
        <div className="reader-body reader--message">Esta planilha está vazia.</div>
      ) : (
        <div className="reader-body sheet" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th aria-hidden="true" />
                {numeric.map((_, c) => (
                  <th key={c} scope="col">
                    {columnName(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((row, r) => (
                <tr key={r}>
                  <th scope="row">{r + 1}</th>
                  {numeric.map((right, c) => (
                    <td key={c} className={right && r > 0 ? 'is-number' : undefined}>
                      {row[c]}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > shown && (
            <button type="button" className="library-ghost-btn source-more" onClick={() => setShown((n) => n + ROWS * 5)}>
              Mostrar mais {Math.min(ROWS * 5, rows.length - shown).toLocaleString('pt-BR')} linhas
            </button>
          )}
        </div>
      )}
    </div>
  );
}
