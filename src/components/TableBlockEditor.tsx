import { useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent } from 'react';
import { parseInline } from '../lib/markdown';
import type { TableAlignment } from '../types/note';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CopyIcon,
  PlusIcon,
  TrashIcon,
} from './Icons';
import { MarkdownInline } from './MarkdownInline';

interface TableBlockEditorProps {
  headers: string[];
  alignments: TableAlignment[];
  rows: string[][];
  spellCheck?: boolean;
  onChange: (next: {
    headers: string[];
    alignments: TableAlignment[];
    rows: string[][];
  }) => void;
}

type SummaryMode = 'none' | 'sum' | 'avg' | 'count';

const ALIGN_CYCLE: Record<TableAlignment, TableAlignment> = {
  left: 'center',
  center: 'right',
  right: 'left',
};

const ALIGN_LABELS: Record<TableAlignment, string> = {
  left: 'Esq',
  center: 'Centro',
  right: 'Dir',
};

function parseNumericCell(raw: string): number | null {
  const cleaned = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (!cleaned) return null;
  // Support both 12.34 and 12,34 (or 1.234,56)
  let normalized = cleaned;
  if (/^-?\d{1,3}(\.\d{3})*(,\d+)?$/.test(cleaned)) {
    normalized = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^-?\d+,\d+$/.test(cleaned)) {
    normalized = cleaned.replace(',', '.');
  }
  const n = Number(normalized);
  return Number.isFinite(n) && /^[-+\d.,]+$/.test(normalized) ? n : null;
}

/** What a cell with formatting shows while it is not being written. Nothing for plain text: its field shows that. */
function CellShown({ text, align }: { text: string; align: TableAlignment }) {
  const nodes = useMemo(() => parseInline(text), [text]);
  if (nodes.every((node) => node.type === 'text')) return null;
  return (
    <span className="pore-table-shown" style={{ textAlign: align }} inert>
      <MarkdownInline nodes={nodes} />
    </span>
  );
}

export function TableBlockEditor({
  headers,
  alignments,
  rows,
  spellCheck = true,
  onChange,
}: TableBlockEditorProps) {
  const [sortState, setSortState] = useState<{ col: number; dir: 'asc' | 'desc' } | null>(null);
  const [summaryMode, setSummaryMode] = useState<SummaryMode>('none');
  const [copiedTsv, setCopiedTsv] = useState(false);

  const headRefs = useRef<Record<number, HTMLInputElement | null>>({});
  const cellRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const focusCell = (rIdx: number, cIdx: number) => {
    if (rIdx < 0) {
      headRefs.current[cIdx]?.focus();
      return;
    }
    const el = cellRefs.current[`${rIdx}:${cIdx}`];
    el?.focus();
  };

  const updateHeader = (colIdx: number, value: string) => {
    const nextHeaders = headers.map((h, i) => (i === colIdx ? value : h));
    onChange({ headers: nextHeaders, alignments, rows });
  };

  const updateCell = (rowIdx: number, colIdx: number, value: string) => {
    const nextRows = rows.map((r, rI) =>
      rI === rowIdx ? r.map((c, cI) => (cI === colIdx ? value : c)) : r,
    );
    onChange({ headers, alignments, rows: nextRows });
  };

  const cycleAlignment = (colIdx: number) => {
    const nextAlignments = alignments.map((a, i) => (i === colIdx ? ALIGN_CYCLE[a] : a));
    onChange({ headers, alignments: nextAlignments, rows });
  };

  const sortColumn = (colIdx: number) => {
    const nextDir: 'asc' | 'desc' =
      sortState?.col === colIdx && sortState.dir === 'asc' ? 'desc' : 'asc';
    setSortState({ col: colIdx, dir: nextDir });
    const sorted = [...rows].sort((a, b) => {
      const av = (a[colIdx] ?? '').trim();
      const bv = (b[colIdx] ?? '').trim();
      if (!av && !bv) return 0;
      if (!av) return 1;
      if (!bv) return -1;
      const an = parseNumericCell(av);
      const bn = parseNumericCell(bv);
      let cmp = 0;
      if (an !== null && bn !== null) {
        cmp = an - bn;
      } else {
        cmp = av.localeCompare(bv, 'pt-BR', { numeric: true, sensitivity: 'base' });
      }
      return nextDir === 'asc' ? cmp : -cmp;
    });
    onChange({ headers, alignments, rows: sorted });
  };

  const addRowAt = (insertIdx = rows.length) => {
    const emptyRow = headers.map(() => '');
    const nextRows = [...rows.slice(0, insertIdx), emptyRow, ...rows.slice(insertIdx)];
    onChange({ headers, alignments, rows: nextRows });
    window.requestAnimationFrame(() => focusCell(insertIdx, 0));
  };

  const moveRow = (rowIdx: number, delta: -1 | 1) => {
    const target = rowIdx + delta;
    if (target < 0 || target >= rows.length) return;
    const copy = [...rows];
    const [moved] = copy.splice(rowIdx, 1);
    copy.splice(target, 0, moved);
    onChange({ headers, alignments, rows: copy });
  };

  const removeRow = (rowIdx: number) => {
    if (rows.length <= 1) return;
    onChange({ headers, alignments, rows: rows.filter((_, i) => i !== rowIdx) });
  };

  const addColumn = () => {
    const nextHeaders = [...headers, `Coluna ${headers.length + 1}`];
    const nextAlignments: TableAlignment[] = [...alignments, 'left'];
    const nextRows = rows.map((r) => [...r, '']);
    onChange({ headers: nextHeaders, alignments: nextAlignments, rows: nextRows });
  };

  const removeColumn = (colIdx: number) => {
    if (headers.length <= 1) return;
    onChange({
      headers: headers.filter((_, i) => i !== colIdx),
      alignments: alignments.filter((_, i) => i !== colIdx),
      rows: rows.map((r) => r.filter((_, i) => i !== colIdx)),
    });
  };

  const handleCellKeyDown = (
    e: KeyboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number,
  ) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      if (!e.shiftKey) {
        if (colIdx + 1 < headers.length) {
          focusCell(rowIdx, colIdx + 1);
        } else if (rowIdx + 1 < rows.length) {
          focusCell(rowIdx + 1, 0);
        } else if (rowIdx >= 0) {
          addRowAt(rows.length);
        } else if (rows.length > 0) {
          focusCell(0, 0);
        }
      } else if (colIdx - 1 >= 0) {
        focusCell(rowIdx, colIdx - 1);
      } else if (rowIdx > 0) {
        focusCell(rowIdx - 1, headers.length - 1);
      } else if (rowIdx === 0) {
        focusCell(-1, headers.length - 1);
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (rowIdx + 1 < rows.length) {
        focusCell(rowIdx + 1, colIdx);
      } else {
        addRowAt(rows.length);
        window.requestAnimationFrame(() => focusCell(rows.length, colIdx));
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      if (rowIdx + 1 < rows.length) {
        e.preventDefault();
        focusCell(rowIdx + 1, colIdx);
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      if (rowIdx >= 0) {
        e.preventDefault();
        focusCell(rowIdx - 1, colIdx);
      }
    }
  };

  const handleCellPaste = (
    e: ClipboardEvent<HTMLInputElement>,
    rowIdx: number,
    colIdx: number,
  ) => {
    const raw = e.clipboardData?.getData('text/plain') ?? '';
    if (!raw.includes('\t') && !raw.includes('\n')) return;
    const matrix = raw
      .replace(/\r\n/g, '\n')
      .replace(/\n$/, '')
      .split('\n')
      .map((line) => (line.includes('\t') ? line.split('\t') : line.split(';')));
    if (matrix.length <= 1 && (matrix[0]?.length ?? 0) <= 1) return;

    e.preventDefault();
    const maxCols = Math.max(
      headers.length,
      colIdx + Math.max(...matrix.map((r) => r.length)),
    );
    const nextHeaders = [...headers];
    const nextAlignments = [...alignments];
    while (nextHeaders.length < maxCols) {
      nextHeaders.push(`Coluna ${nextHeaders.length + 1}`);
      nextAlignments.push('left');
    }

    const startRow = Math.max(0, rowIdx);
    const neededRows = startRow + matrix.length;
    const nextRows = rows.map((r) => {
      const padded = [...r];
      while (padded.length < maxCols) padded.push('');
      return padded;
    });
    while (nextRows.length < neededRows) {
      nextRows.push(new Array(maxCols).fill(''));
    }

    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix[r].length; c += 1) {
        nextRows[startRow + r][colIdx + c] = matrix[r][c].trim();
      }
    }
    onChange({ headers: nextHeaders, alignments: nextAlignments, rows: nextRows });
  };

  const handleCopyTsv = async () => {
    const tsv = [
      headers.join('\t'),
      ...rows.map((r) => headers.map((_, ci) => r[ci] ?? '').join('\t')),
    ].join('\n');
    try {
      await navigator.clipboard?.writeText(tsv);
      setCopiedTsv(true);
      window.setTimeout(() => setCopiedTsv(false), 1600);
    } catch {
      // Ignore clipboard failures
    }
  };

  const summaryCells = useMemo(() => {
    if (summaryMode === 'none') return [];
    return headers.map((_, colIdx) => {
      const values = rows.map((r) => (r[colIdx] ?? '').trim());
      if (summaryMode === 'count') {
        const nonEmpty = values.filter(Boolean).length;
        return `${nonEmpty} preench.`;
      }
      const nums = values
        .map(parseNumericCell)
        .filter((n): n is number => n !== null);
      if (nums.length === 0) return '—';
      const total = nums.reduce((acc, n) => acc + n, 0);
      const val = summaryMode === 'avg' ? total / nums.length : total;
      return val.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
    });
  }, [headers, rows, summaryMode]);

  return (
    <div className="pore-table-editor">
      <div className="pore-table-scroll">
        <table className="pore-table">
          <thead>
            <tr>
              {headers.map((header, colIdx) => {
                const align = alignments[colIdx] ?? 'left';
                const sortedThis = sortState?.col === colIdx ? sortState.dir : null;
                return (
                  <th key={colIdx} style={{ textAlign: align }}>
                    <div className="pore-table-th-inner">
                      <input
                        ref={(el) => {
                          headRefs.current[colIdx] = el;
                        }}
                        type="text"
                        className="pore-table-input pore-table-input--head"
                        style={{ textAlign: align }}
                        value={header}
                        placeholder="Cabeçalho"
                        spellCheck={spellCheck}
                        onChange={(e) => updateHeader(colIdx, e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(e, -1, colIdx)}
                        aria-label={`Cabeçalho coluna ${colIdx + 1}`}
                      />
                      <div className="pore-table-col-tools">
                        <button
                          type="button"
                          className={`pore-table-mini-btn pore-table-sort-btn${
                            sortedThis ? ' is-active' : ''
                          }`}
                          onClick={() => sortColumn(colIdx)}
                          title="Ordenar coluna"
                          aria-label={`Ordenar coluna ${colIdx + 1}`}
                        >
                          {sortedThis === 'asc' ? '↑' : sortedThis === 'desc' ? '↓' : '↕'}
                        </button>
                        <button
                          type="button"
                          className="pore-table-mini-btn"
                          onClick={() => cycleAlignment(colIdx)}
                          title="Alternar alinhamento"
                        >
                          {ALIGN_LABELS[align]}
                        </button>
                        {headers.length > 1 && (
                          <button
                            type="button"
                            className="pore-table-mini-btn"
                            onClick={() => removeColumn(colIdx)}
                            title="Remover coluna"
                            aria-label="Remover coluna"
                          >
                            ×
                          </button>
                        )}
                      </div>
                    </div>
                  </th>
                );
              })}
              <th className="pore-table-action-col" aria-label="Ações de linha" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIdx) => (
              <tr key={rowIdx}>
                {headers.map((_, colIdx) => {
                  const align = alignments[colIdx] ?? 'left';
                  return (
                    <td key={colIdx} style={{ textAlign: align }}>
                      <div className="pore-table-cell">
                        <input
                          ref={(el) => {
                            cellRefs.current[`${rowIdx}:${colIdx}`] = el;
                          }}
                          type="text"
                          className="pore-table-input"
                          style={{ textAlign: align }}
                          value={row[colIdx] ?? ''}
                          placeholder="…"
                          spellCheck={spellCheck}
                          onChange={(e) => updateCell(rowIdx, colIdx, e.target.value)}
                          onKeyDown={(e) => handleCellKeyDown(e, rowIdx, colIdx)}
                          onPaste={(e) => handleCellPaste(e, rowIdx, colIdx)}
                          aria-label={`Linha ${rowIdx + 1}, coluna ${colIdx + 1}`}
                        />
                        <CellShown text={row[colIdx] ?? ''} align={align} />
                      </div>
                    </td>
                  );
                })}
                <td className="pore-table-action-col">
                  <div className="pore-table-row-actions">
                    <button
                      type="button"
                      className="pore-table-mini-btn"
                      onClick={() => moveRow(rowIdx, -1)}
                      disabled={rowIdx === 0}
                      title="Mover linha para cima"
                      aria-label="Mover linha para cima"
                    >
                      <ArrowUpIcon size={12} />
                    </button>
                    <button
                      type="button"
                      className="pore-table-mini-btn"
                      onClick={() => moveRow(rowIdx, 1)}
                      disabled={rowIdx === rows.length - 1}
                      title="Mover linha para baixo"
                      aria-label="Mover linha para baixo"
                    >
                      <ArrowDownIcon size={12} />
                    </button>
                    <button
                      type="button"
                      className="pore-table-mini-btn"
                      onClick={() => addRowAt(rowIdx + 1)}
                      title="Inserir linha abaixo"
                      aria-label="Inserir linha abaixo"
                    >
                      <PlusIcon size={12} />
                    </button>
                    {rows.length > 1 && (
                      <button
                        type="button"
                        className="pore-table-del-row"
                        onClick={() => removeRow(rowIdx)}
                        title="Remover linha"
                        aria-label="Remover linha"
                      >
                        <TrashIcon size={12} />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
          {summaryMode !== 'none' && (
            <tfoot>
              <tr className="pore-table-summary-row">
                {summaryCells.map((val, colIdx) => (
                  <td key={colIdx} style={{ textAlign: alignments[colIdx] ?? 'left' }}>
                    {val}
                  </td>
                ))}
                <td className="pore-table-action-col">
                  <span className="pore-table-summary-tag">
                    {summaryMode === 'sum' ? 'Σ' : summaryMode === 'avg' ? 'x̄' : '#'}
                  </span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <div className="pore-table-footer">
        <div className="pore-table-footer-left">
          <button type="button" className="pore-table-add-btn" onClick={() => addRowAt(rows.length)}>
            <PlusIcon size={12} />
            Linha
          </button>
          <button type="button" className="pore-table-add-btn" onClick={addColumn}>
            <PlusIcon size={12} />
            Coluna
          </button>
          <button
            type="button"
            className="pore-table-add-btn"
            onClick={() => void handleCopyTsv()}
            title="Copiar tabela para colar no Excel/Planilhas"
          >
            <CopyIcon size={12} />
            <span>{copiedTsv ? 'Copiada!' : 'Copiar TSV'}</span>
          </button>
        </div>

        <label className="pore-table-summary-picker">
          <span>Resumo:</span>
          <select
            value={summaryMode}
            onChange={(e) => setSummaryMode(e.target.value as SummaryMode)}
            aria-label="Resumo automático da tabela"
          >
            <option value="none">Desligado</option>
            <option value="sum">Soma (Σ)</option>
            <option value="avg">Média (x̄)</option>
            <option value="count">Contagem (#)</option>
          </select>
        </label>
      </div>
    </div>
  );
}
