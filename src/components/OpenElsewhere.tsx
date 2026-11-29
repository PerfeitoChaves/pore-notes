import { useEffect, useState } from 'react';

/** How long to wait for the other tab to hand over before offering to force it. */
const FORCE_AFTER_MS = 4000;

interface OpenElsewhereProps {
  /** Takes over the workspace; `force` steals it from a tab that is not answering. */
  onUseHere: (force: boolean) => void;
  /** Opens a synchronized read-only view without taking write ownership. */
  onOpenReadOnly?: () => void;
}

/**
 * Shown instead of the app when another tab owns the workspace. Two tabs saving the whole
 * workspace would overwrite each other's edits, so only one runs at a time.
 */
export function OpenElsewhere({ onUseHere, onOpenReadOnly }: OpenElsewhereProps) {
  const [waiting, setWaiting] = useState(false);
  const [canForce, setCanForce] = useState(false);

  useEffect(() => {
    if (!waiting) return;
    const timer = window.setTimeout(() => setCanForce(true), FORCE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [waiting]);

  const useHere = () => {
    setWaiting(true);
    onUseHere(false);
  };

  const forceHere = () => {
    const ok = window.confirm(
      'Forçar abrir aqui? A outra janela não respondeu; o que ela ainda não salvou pode se perder.',
    );
    if (ok) onUseHere(true);
  };

  return (
    <main className="notice-screen" role="alert">
      <h1>O pore. está aberto em outra janela</h1>
      <p>
        Para que uma janela não apague as edições da outra, o pore. funciona em uma janela por vez.
      </p>
      {waiting ? (
        <p>Esperando a outra janela salvar e liberar…</p>
      ) : (
        <p>Você pode continuar por lá, ou trazer o pore. para esta janela. A outra salva tudo antes de liberar.</p>
      )}
      <div className="notice-screen-actions">
        {!waiting && (
          <button type="button" className="notice-screen-primary" onClick={useHere}>
            Usar nesta janela
          </button>
        )}
        {!waiting && onOpenReadOnly && (
          <button type="button" className="notice-screen-secondary" onClick={onOpenReadOnly}>
            Abrir em modo leitura
          </button>
        )}
        {canForce && (
          <button type="button" className="notice-screen-secondary" onClick={forceHere}>
            Forçar abrir aqui
          </button>
        )}
      </div>
    </main>
  );
}
