import { useLatestValue, usePresence } from '../hooks/usePresence';
import { CloseIcon } from './Icons';

interface UndoToastProps {
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
}

export function UndoToast({ message, actionLabel, onAction, onDismiss }: UndoToastProps) {
  const { mounted, stage } = usePresence(Boolean(message), 190);
  const displayMessage = useLatestValue(message);
  const displayAction = useLatestValue(actionLabel ?? null);

  if (!mounted || !displayMessage) return null;

  return (
    <div className="toast" data-motion={stage} role="status" aria-live="polite">
      <span>{displayMessage}</span>
      {displayAction && onAction && (
        <button type="button" className="toast-action" onClick={onAction}>
          {displayAction}
        </button>
      )}
      <button
        type="button"
        className="toast-close"
        onClick={onDismiss}
        aria-label="Fechar aviso"
      >
        <CloseIcon size={14} />
      </button>
    </div>
  );
}
