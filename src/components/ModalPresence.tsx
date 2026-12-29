import { createContext, useContext, type ReactNode } from 'react';
import { useLatestValue, usePresence } from '../hooks/usePresence';

const ModalStageContext = createContext<'enter' | 'exit' | null>(null);

/**
 * Reads the enter/exit animation stage provided by an enclosing `<ModalPresence>`.
 * When rendered standalone without `<ModalPresence>`, falls back to its own local enter transition.
 */
export function useModalStage(): 'enter' | 'exit' {
  const ctx = useContext(ModalStageContext);
  const local = usePresence(ctx === null);
  return ctx ?? local.stage;
}

/**
 * Keeps a conditionally rendered modal/dialog mounted during its spring exit animation
 * and exposes its current stage (`'enter' | 'exit'`) via `useModalStage()` — no prop drilling required.
 */
export function ModalPresence<T>({
  value,
  exitMs = 210,
  children,
}: {
  value: T | null | false | undefined;
  exitMs?: number;
  children: (current: NonNullable<T>) => ReactNode;
}) {
  const open = Boolean(value);
  const { mounted, stage } = usePresence(open, exitMs);
  const latest = useLatestValue<NonNullable<T>>(
    value ? (value as NonNullable<T>) : null,
  );
  if (!mounted || latest === null) return null;
  return (
    <ModalStageContext.Provider value={stage}>
      {children(latest)}
    </ModalStageContext.Provider>
  );
}
