import { CloseIcon } from './Icons';

interface UndoToastProps {
  message: string | null;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss: () => void;
}

export function UndoToast({ message, actionLabel, onAction, onDismiss }: UndoToastProps) {
  if (!message) return null;

  return (
    <div className="toast" role="status" aria-live="polite">
      <span>{message}</span>
      {actionLabel && onAction && (
        <button type="button" className="toast-action" onClick={onAction}>
          {actionLabel}
        </button>
      )}
      <button
        type="button"
        className="toast-close"
        onClick={onDismiss}
        aria-label="Fechar aviso"
      >
        <CloseIcon size={13} />
      </button>
    </div>
  );
}
