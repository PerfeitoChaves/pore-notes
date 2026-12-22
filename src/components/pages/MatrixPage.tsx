import { useEffect, useState, type DragEvent, type FormEvent } from 'react';
import {
  makePageItemId,
  parseMatrixData,
  type MatrixItem,
  type MatrixQuadrant,
} from '../../lib/pageTypes';
import type { Note } from '../../types/note';
import { CheckIcon, CloseIcon, FilePlusIcon, TimerIcon } from '../Icons';
import { SubpageFooterStrip, useNoteJsonState } from './useNoteJsonState';

interface MatrixPageProps {
  note: Note;
  childSubpages: Note[];
  onUpdateTitle: (title: string) => void;
  onUpdateContent: (content: string) => void;
  onCreateSubpage: () => void;
  onSelectNote: (id: string) => void;
}

const QUADRANTS: { id: MatrixQuadrant; title: string; hint: string }[] = [
  { id: 'do', title: 'Fazer agora', hint: 'Urgente e importante' },
  { id: 'schedule', title: 'Agendar', hint: 'Importante, não urgente' },
  { id: 'delegate', title: 'Delegar', hint: 'Urgente, menor impacto' },
  { id: 'eliminate', title: 'Eliminar / Depois', hint: 'Nem urgente nem prioritário' },
];

type TimerPreset = 'focus' | 'short' | 'long';
const PRESET_SECONDS: Record<TimerPreset, number> = {
  focus: 25 * 60,
  short: 5 * 60,
  long: 15 * 60,
};

function formatSeconds(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function MatrixPage({
  note,
  childSubpages,
  onUpdateTitle,
  onUpdateContent,
  onCreateSubpage,
  onSelectNote,
}: MatrixPageProps) {
  const [data, commit] = useNoteJsonState(
    note.id,
    note.content,
    parseMatrixData,
    onUpdateContent,
  );
  const [drafts, setDrafts] = useState<Record<MatrixQuadrant, string>>({
    do: '',
    schedule: '',
    delegate: '',
    eliminate: '',
  });
  const [dragItemId, setDragItemId] = useState<string | null>(null);
  const [dropQuadrant, setDropQuadrant] = useState<MatrixQuadrant | null>(null);

  // Built-in minimalist Pomodoro timer (UI state)
  const [preset, setPreset] = useState<TimerPreset>('focus');
  const [secondsLeft, setSecondsLeft] = useState<number>(PRESET_SECONDS.focus);
  const [timerRunning, setTimerRunning] = useState(false);

  useEffect(() => {
    if (!timerRunning) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  const selectPreset = (next: TimerPreset) => {
    setTimerRunning(false);
    setPreset(next);
    setSecondsLeft(PRESET_SECONDS[next]);
  };

  const handleAdd = (e: FormEvent, quadrant: MatrixQuadrant) => {
    e.preventDefault();
    const text = drafts[quadrant].trim();
    if (!text) return;
    const item: MatrixItem = {
      id: makePageItemId('mx'),
      quadrant,
      text,
      done: false,
    };
    commit((prev) => ({ items: [...prev.items, item] }));
    setDrafts((prev) => ({ ...prev, [quadrant]: '' }));
  };

  const updateItem = (id: string, patch: Partial<MatrixItem>) => {
    commit((prev) => ({
      items: prev.items.map((it) => (it.id === id ? { ...it, ...patch } : it)),
    }));
  };

  const deleteItem = (id: string) => {
    commit((prev) => ({
      items: prev.items.filter((it) => it.id !== id),
    }));
  };

  const handleDropQuadrant = (e: DragEvent, target: MatrixQuadrant) => {
    e.preventDefault();
    if (dragItemId) {
      updateItem(dragItemId, { quadrant: target });
    }
    setDragItemId(null);
    setDropQuadrant(null);
  };

  const doneCount = data.items.filter((i) => i.done).length;

  return (
    <div className="spec-page-scroll">
      <div className="spec-page-container spec-page-container--wide">
        <header className="spec-page-header">
          <div className="spec-page-title-row">
            <input
              type="text"
              className="spec-title-input"
              value={note.title}
              placeholder="Matriz de Foco sem título"
              onChange={(e) => onUpdateTitle(e.target.value)}
              aria-label="Título da matriz de foco"
            />
            <div className="spec-header-actions">
              <div className="matrix-pomodoro-bar" role="region" aria-label="Temporizador Pomodoro">
                <TimerIcon size={14} />
                <span className="matrix-pomo-clock">{formatSeconds(secondsLeft)}</span>
                <div className="matrix-pomo-presets">
                  <button
                    type="button"
                    className={preset === 'focus' ? 'is-on' : undefined}
                    onClick={() => selectPreset('focus')}
                  >
                    25m
                  </button>
                  <button
                    type="button"
                    className={preset === 'short' ? 'is-on' : undefined}
                    onClick={() => selectPreset('short')}
                  >
                    5m
                  </button>
                  <button
                    type="button"
                    className={preset === 'long' ? 'is-on' : undefined}
                    onClick={() => selectPreset('long')}
                  >
                    15m
                  </button>
                </div>
                <button
                  type="button"
                  className="spec-primary-btn"
                  onClick={() => setTimerRunning((prev) => !prev)}
                >
                  {timerRunning ? 'Pausar' : 'Iniciar'}
                </button>
                <button
                  type="button"
                  className="spec-subtle-btn"
                  onClick={() => {
                    setTimerRunning(false);
                    setSecondsLeft(PRESET_SECONDS[preset]);
                  }}
                >
                  Zerar
                </button>
              </div>

              <button
                type="button"
                className="spec-ghost-btn spec-subpage-btn"
                onClick={onCreateSubpage}
                title="Criar subpágina"
              >
                <FilePlusIcon size={13} />
                <span>Subpágina</span>
              </button>
            </div>
          </div>
          <div className="spec-meta-line">
            {doneCount} de {data.items.length}{' '}
            {data.items.length === 1 ? 'tarefa concluída' : 'tarefas concluídas'}
          </div>
        </header>

        <div className="matrix-grid">
          {QUADRANTS.map((quad) => {
            const list = data.items.filter((i) => i.quadrant === quad.id);
            return (
              <section
                key={quad.id}
                className={`matrix-quadrant${
                  dropQuadrant === quad.id ? ' matrix-quadrant--drop' : ''
                }`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDropQuadrant(quad.id);
                }}
                onDragLeave={() => {
                  if (dropQuadrant === quad.id) setDropQuadrant(null);
                }}
                onDrop={(e) => handleDropQuadrant(e, quad.id)}
              >
                <div className="matrix-quad-head">
                  <div>
                    <h2 className="matrix-quad-title">{quad.title}</h2>
                    <p className="matrix-quad-hint">{quad.hint}</p>
                  </div>
                  <span className="kanban-col-count">{list.length}</span>
                </div>

                <div className="matrix-item-list">
                  {list.map((item) => (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={() => setDragItemId(item.id)}
                      onDragEnd={() => {
                        setDragItemId(null);
                        setDropQuadrant(null);
                      }}
                      data-item={item.id}
                      className={`matrix-item${item.done ? ' matrix-item--done' : ''}`}
                    >
                      <button
                        type="button"
                        className={`spec-check-box${item.done ? ' spec-check-box--on' : ''}`}
                        onClick={() => updateItem(item.id, { done: !item.done })}
                        aria-label={item.done ? 'Desmarcar tarefa' : 'Concluir tarefa'}
                      >
                        {item.done && <CheckIcon size={10} />}
                      </button>
                      <input
                        type="text"
                        className="matrix-item-input"
                        value={item.text}
                        onChange={(e) => updateItem(item.id, { text: e.target.value })}
                        aria-label="Texto da tarefa"
                      />
                      <select
                        className="matrix-move-select"
                        value={item.quadrant}
                        onChange={(e) =>
                          updateItem(item.id, { quadrant: e.target.value as MatrixQuadrant })
                        }
                        aria-label="Mover para quadrante"
                        title="Mover para quadrante"
                      >
                        {QUADRANTS.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.title}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="pore-block-remove"
                        onClick={() => deleteItem(item.id)}
                        aria-label="Remover tarefa"
                      >
                        <CloseIcon size={11} />
                      </button>
                    </div>
                  ))}
                </div>

                <form className="matrix-add-form" onSubmit={(e) => handleAdd(e, quad.id)}>
                  <input
                    type="text"
                    className="matrix-add-input"
                    placeholder={`+ Nova tarefa em ${quad.title}…`}
                    value={drafts[quad.id]}
                    onChange={(e) =>
                      setDrafts((prev) => ({ ...prev, [quad.id]: e.target.value }))
                    }
                    aria-label={`Nova tarefa em ${quad.title}`}
                  />
                </form>
              </section>
            );
          })}
        </div>

        <SubpageFooterStrip
          subpages={childSubpages}
          onSelectNote={onSelectNote}
          onCreateSubpage={onCreateSubpage}
        />
      </div>
    </div>
  );
}
