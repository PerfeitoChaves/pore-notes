import type { TableAlignment } from '../types/note';
import { TrashIcon } from './Icons';

interface TableBlockEditorProps {
  headers: string[];
  alignments: TableAlignment[];
  rows: string[][];
  onChange: (next: {
    headers: string[];
    alignments: TableAlignment[];
    rows: string[][];
  }) => void;
}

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

export function TableBlockEditor({
  headers,
  alignments,
  rows,
  onChange,
}: TableBlockEditorProps) {
  const updateHeader = (colIdx: number, value: string) => {
    const nextHeaders = headers.map((h, i) => (i === colIdx ? value : h));
    onChange({ headers: nextHeaders, alignments, rows });
  };

  const updateCell = (rowIdx: number, colIdx: number, value: string) => {
    const nextRows = rows.map((r, rIdx) =>
      rIdx === rowIdx ? r.map((c, cIdx) => (cIdx === colIdx ? value : c)) : r,
    );
    onChange({ headers, alignments, rows: nextRows });
  };

  const cycleAlignment = (colIdx: number) => {
    const nextAlignments = alignments.map((a, i) =>
      i === colIdx ? ALIGN_CYCLE[a] : a,
    );
    onChange({ headers, alignments: nextAlignments, rows });
  };

  const addRow = () => {
    const emptyRow = headers.map(() => '');
    onChange({ headers, alignments, rows: [...rows, emptyRow] });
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

  return (
    <div className="pore-table-editor">
      <div className="pore-table-scroll">
        <table className="pore-table">
          <thead>
            <tr>
              {headers.map((header, colIdx) => {
                const align = alignments[colIdx] ?? 'left';
                return (
                  <th key={colIdx} style={{ textAlign: align }}>
                    <div className="pore-table-th-inner">
                      <input
                        type="text"
                        className="pore-table-input pore-table-input--head"
                        style={{ textAlign: align }}
                        value={header}
                        placeholder="Cabeçalho"
                        onChange={(e) => updateHeader(colIdx, e.target.value)}
                        aria-label={`Cabeçalho coluna ${colIdx + 1}`}
                      />
                      <div className="pore-table-col-tools">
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
                      <input
                        type="text"
                        className="pore-table-input"
                        style={{ textAlign: align }}
                        value={row[colIdx] ?? ''}
                        placeholder="…"
                        onChange={(e) => updateCell(rowIdx, colIdx, e.target.value)}
                        aria-label={`Linha ${rowIdx + 1}, coluna ${colIdx + 1}`}
                      />
                    </td>
                  );
                })}
                <td className="pore-table-action-col">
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pore-table-footer">
        <button type="button" className="pore-table-add-btn" onClick={addRow}>
          + Linha
        </button>
        <button type="button" className="pore-table-add-btn" onClick={addColumn}>
          + Coluna
        </button>
      </div>
    </div>
  );
}
