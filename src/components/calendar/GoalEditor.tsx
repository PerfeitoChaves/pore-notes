import { useModalStage } from '../ModalPresence';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useBackLayer } from '../../hooks/useBackLayer';
import {
  CALENDAR_COLORS,
  GOAL_PERIODS,
  periodLabel,
  periodRange,
  stepPeriod,
  type CalGoal,
  type GoalPeriod,
  type GoalTrack,
} from '../../lib/calendar';
import {
  CalendarGridIcon,
  CheckIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  FlagIcon,
  PaletteIcon,
  RepeatIcon,
  TrashIcon,
} from '../Icons';
import { Prop } from './EventEditor';

export interface GoalTrackOption {
  value: string;
  label: string;
  track: GoalTrack;
}

export function trackKey(track: GoalTrack): string {
  switch (track.kind) {
    case 'manual':
    case 'tasks':
      return track.kind;
    case 'item':
      return `item:${track.itemId}`;
    case 'habit':
      return `habit:${track.noteId}:${track.habitId}`;
  }
}

export function GoalEditor({
  goal,
  isNew,
  weekStartsOn,
  trackOptions,
  onSave,
  onDelete,
  onClose,
}: {
  goal: CalGoal;
  isNew: boolean;
  weekStartsOn: 0 | 1;
  /** Repeating tasks of this calendar and routine habits a goal can count. */
  trackOptions: GoalTrackOption[];
  onSave: (goal: CalGoal) => void;
  onDelete?: () => void;
  onClose: () => void;
}) {
  const stage = useModalStage();

  const [draft, setDraft] = useState<CalGoal>(goal);
  const titleRef = useRef<HTMLInputElement>(null);
  useEffect(() => titleRef.current?.focus(), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  // Android's back closes the sheet, like Escape.
  useBackLayer(true, onClose);

  const set = (patch: Partial<CalGoal>) => setDraft((d) => ({ ...d, ...patch }));
  const setPeriod = (period: GoalPeriod) => set({ period, start: periodRange(period, draft.start, weekStartsOn).from });
  const shift = (dir: number) =>
    set({ start: periodRange(draft.period, stepPeriod(draft.period, draft.start, dir), weekStartsOn).from });

  const options: GoalTrackOption[] = [
    { value: 'manual', label: 'Eu marco o progresso (+1)', track: { kind: 'manual' } },
    { value: 'tasks', label: 'Tarefas concluídas no período', track: { kind: 'tasks' } },
    ...trackOptions,
  ];
  const currentKey = trackKey(draft.track);
  const known = options.some((o) => o.value === currentKey);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const title = draft.title.trim();
    if (!title) {
      titleRef.current?.focus();
      return;
    }
    onSave({
      ...draft,
      title: title.slice(0, 200),
      unit: draft.unit?.trim() ? draft.unit.trim().slice(0, 40) : undefined,
      target: Math.max(1, Math.round(draft.target || 1)),
      updatedAt: Date.now(),
    });
  };

  return createPortal(
    <div data-motion={stage}
      className="cal-editor-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form
        data-motion={stage} className="cal-sheet cal-sheet--small cal-goal-sheet"
        role="dialog"
        aria-label={isNew ? 'Nova meta' : 'Editar meta'}
        style={{ '--cal-color': draft.color } as React.CSSProperties}
        onSubmit={submit}
      >
        <div className="cal-sheet-top">
          <span className="cal-editor-source">
            <FlagIcon size={14} /> {isNew ? 'Nova meta' : 'Meta'}
          </span>
          <span className="cal-editor-spacer" />
          {onDelete && !isNew && (
            <button type="button" className="cal-tool cal-tool--danger" onClick={onDelete} title="Excluir meta" aria-label="Excluir meta">
              <TrashIcon size={14} />
            </button>
          )}
          <button type="button" className="cal-tool" onClick={onClose} aria-label="Fechar" title="Fechar (Esc)">
            <CloseIcon size={14} />
          </button>
        </div>

        <div className="cal-sheet-body">
          <div className="cal-sheet-titlerow">
            <span className="cal-sheet-colorbar" aria-hidden="true" />
            <input
              ref={titleRef}
              className="cal-sheet-title"
              placeholder="Ex.: Ler 12 livros, Treinar 150 vezes"
              value={draft.title}
              onChange={(e) => set({ title: e.target.value })}
              maxLength={200}
              aria-label="Título da meta"
            />
          </div>

          <div className="cal-props">
            <Prop icon={<CalendarGridIcon size={16} />} label="Período">
              <div className="cal-goal-period">
                <div className="cal-seg" role="radiogroup" aria-label="Tipo de período">
                  {GOAL_PERIODS.map((p) => (
                    <button
                      key={p.value}
                      type="button"
                      role="radio"
                      aria-checked={draft.period === p.value}
                      className={`cal-seg-btn${draft.period === p.value ? ' is-active' : ''}`}
                      onClick={() => setPeriod(p.value)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="cal-goal-which">
                  <button type="button" className="icon-btn" onClick={() => shift(-1)} aria-label="Período anterior">
                    <ChevronLeftIcon size={14} />
                  </button>
                  <span>{periodLabel(draft.period, draft.start)}</span>
                  <button type="button" className="icon-btn" onClick={() => shift(1)} aria-label="Próximo período">
                    <ChevronRightIcon size={14} />
                  </button>
                </div>
              </div>
            </Prop>

            <Prop icon={<CheckIcon size={16} />} label="Meta">
              <div className="cal-goal-target">
                <input
                  type="number"
                  className="cal-input cal-goal-number"
                  min={1}
                  max={1000000}
                  value={draft.target}
                  onChange={(e) => set({ target: Number(e.target.value) })}
                  aria-label="Quantidade"
                />
                <input
                  className="cal-input"
                  placeholder="unidade (livros, vezes, km…)"
                  value={draft.unit ?? ''}
                  onChange={(e) => set({ unit: e.target.value })}
                  maxLength={40}
                  aria-label="Unidade"
                />
              </div>
            </Prop>

            <Prop icon={<RepeatIcon size={16} />} label="Contar">
              <select
                className="cal-input"
                value={known ? currentKey : 'manual'}
                onChange={(e) => {
                  const opt = options.find((o) => o.value === e.target.value);
                  if (opt) set({ track: opt.track });
                }}
                aria-label="Como contar o progresso"
              >
                {options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </Prop>
            {draft.track.kind === 'manual' && !isNew && (
              <Prop icon={<span className="cal-goal-dot" />} label="Feito">
                <input
                  type="number"
                  className="cal-input cal-goal-number"
                  min={0}
                  value={draft.progress}
                  onChange={(e) => set({ progress: Math.max(0, Number(e.target.value) || 0) })}
                  aria-label="Progresso atual"
                />
              </Prop>
            )}

            <Prop icon={<PaletteIcon size={16} />} label="Cor">
              <div className="cal-color-pick" role="radiogroup" aria-label="Cor da meta">
                {CALENDAR_COLORS.map((c) => (
                  <button
                    key={c.value}
                    type="button"
                    role="radio"
                    aria-checked={draft.color === c.value}
                    aria-label={c.label}
                    title={c.label}
                    className={`cal-color-dot${draft.color === c.value ? ' is-on' : ''}`}
                    style={{ background: c.value }}
                    onClick={() => set({ color: c.value })}
                  />
                ))}
              </div>
            </Prop>
          </div>
          {draft.track.kind !== 'manual' && (
            <p className="cal-hint">O progresso é contado sozinho a partir do que você marca como feito no período.</p>
          )}
        </div>

        <div className="cal-sheet-foot">
          <span className="cal-editor-spacer" />
          <button type="button" className="cal-btn" onClick={onClose}>
            Cancelar
          </button>
          <button type="submit" className="cal-btn cal-btn--primary">
            {isNew ? 'Criar meta' : 'Salvar'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
