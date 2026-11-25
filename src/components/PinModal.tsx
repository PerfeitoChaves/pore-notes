import { useEffect, useState, type FormEvent } from 'react';
import { isValidPin } from '../lib/noteLock';
import { CloseIcon } from './Icons';
import { PinDigitsInput } from './PinLockView';

export type PinModalMode = 'set' | 'change' | 'remove';

interface PinModalProps {
  mode: PinModalMode | null;
  noteTitle: string;
  subpageCount: number;
  onSetPin: (pin: string, includeSubpages: boolean) => Promise<void>;
  onChangePin: (currentPin: string, newPin: string) => Promise<boolean>;
  onRemovePin: (currentPin: string) => Promise<boolean>;
  onClose: () => void;
}

const TITLES: Record<PinModalMode, string> = {
  set: 'Proteger página com PIN',
  change: 'Alterar PIN de 4 dígitos',
  remove: 'Remover PIN da página',
};

export function PinModal({
  mode,
  noteTitle,
  subpageCount,
  onSetPin,
  onChangePin,
  onRemovePin,
  onClose,
}: PinModalProps) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [includeSubpages, setIncludeSubpages] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (mode) {
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      setIncludeSubpages(subpageCount > 0);
      setError(null);
      setSubmitting(false);
    }
  }, [mode, subpageCount]);

  useEffect(() => {
    if (!mode) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [mode, onClose]);

  if (!mode) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'set') {
      if (!isValidPin(newPin)) {
        setError('Informe um PIN numérico de 4 dígitos.');
        return;
      }
      if (newPin !== confirmPin) {
        setError('Os dois PINs não conferem.');
        return;
      }
      setSubmitting(true);
      try {
        await onSetPin(newPin, includeSubpages);
        onClose();
      } catch {
        setError('Não foi possível definir o PIN.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'change') {
      if (!isValidPin(currentPin) || !isValidPin(newPin)) {
        setError('Preencha o PIN atual e o novo PIN com 4 dígitos.');
        return;
      }
      if (newPin !== confirmPin) {
        setError('A confirmação do novo PIN não confere.');
        return;
      }
      setSubmitting(true);
      const ok = await onChangePin(currentPin, newPin);
      setSubmitting(false);
      if (!ok) {
        setError('PIN atual incorreto.');
        return;
      }
      onClose();
      return;
    }

    if (mode === 'remove') {
      if (!isValidPin(currentPin)) {
        setError('Informe o PIN atual de 4 dígitos.');
        return;
      }
      setSubmitting(true);
      const ok = await onRemovePin(currentPin);
      setSubmitting(false);
      if (!ok) {
        setError('PIN incorreto.');
        return;
      }
      onClose();
    }
  };

  return (
    <div className="picker-backdrop" onClick={onClose} role="presentation">
      <div
        className="picker-popover"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[mode]}
      >
        <div className="picker-header">
          <span className="modal-title-text">{TITLES[mode]}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form className="picker-form pin-modal-fields" onSubmit={handleSubmit}>
          <p className="pin-modal-note-name">
            Página: <strong>{noteTitle.trim() || 'Sem título'}</strong>
          </p>

          {(mode === 'change' || mode === 'remove') && (
            <div className="pin-field-group">
              <label className="pin-field-label">PIN atual (4 dígitos)</label>
              <PinDigitsInput
                value={currentPin}
                onChange={(val) => {
                  setCurrentPin(val);
                  setError(null);
                }}
                autoFocus
                ariaLabelPrefix="PIN atual dígito"
              />
            </div>
          )}

          {(mode === 'set' || mode === 'change') && (
            <>
              <div className="pin-field-group">
                <label className="pin-field-label">
                  {mode === 'set' ? 'Novo PIN (4 dígitos)' : 'Novo PIN'}
                </label>
                <PinDigitsInput
                  value={newPin}
                  onChange={(val) => {
                    setNewPin(val);
                    setError(null);
                  }}
                  autoFocus={mode === 'set'}
                  ariaLabelPrefix="Novo PIN dígito"
                />
              </div>

              <div className="pin-field-group">
                <label className="pin-field-label">Confirmar PIN</label>
                <PinDigitsInput
                  value={confirmPin}
                  onChange={(val) => {
                    setConfirmPin(val);
                    setError(null);
                  }}
                  ariaLabelPrefix="Confirmar PIN dígito"
                />
              </div>
            </>
          )}

          {mode === 'set' && subpageCount > 0 && (
            <label className="pin-checkbox-row">
              <input
                type="checkbox"
                className="task-checkbox"
                checked={includeSubpages}
                onChange={(e) => setIncludeSubpages(e.target.checked)}
              />
              <span>
                Aplicar PIN também {subpageCount === 1 ? 'à 1 subpágina' : `às ${subpageCount} subpáginas`}
              </span>
            </label>
          )}

          {error && (
            <p className="pin-error-msg" role="alert">
              {error}
            </p>
          )}

          <div className="picker-form-actions">
            <button
              type="submit"
              className="primary-mono-btn"
              disabled={submitting}
            >
              {submitting
                ? 'Processando…'
                : mode === 'set'
                  ? 'Salvar PIN'
                  : mode === 'change'
                    ? 'Alterar PIN'
                    : 'Remover PIN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
