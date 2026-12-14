import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useLatestValue, usePresence } from '../hooks/usePresence';
import { getPinLockoutRemainingMs, isValidSecret } from '../lib/noteLock';
import {
  clearBiometricNoteSecret,
  getBiometricNoteStatus,
  saveBiometricNoteSecret,
} from '../lib/poreNative';
import type { LockSecretMode } from '../types/note';
import { CloseIcon } from './Icons';
import { PassphraseInput, PinDigitsInput } from './PinLockView';
import { SegmentedControl } from './SegmentedControl';

export type PinModalMode = 'set' | 'change' | 'remove';

interface PinModalProps {
  mode: PinModalMode | null;
  noteId: string;
  noteTitle: string;
  existingLockMode?: LockSecretMode;
  existingHideTitle?: boolean;
  subpageCount: number;
  onSetPin: (
    secret: string,
    options: { mode: LockSecretMode; includeSubpages: boolean; hideTitle: boolean },
  ) => Promise<void>;
  onChangePin: (
    currentSecret: string,
    newSecret: string,
    options: { mode: LockSecretMode; hideTitle: boolean },
  ) => Promise<boolean>;
  onRemovePin: (currentSecret: string) => Promise<boolean>;
  onClose: () => void;
}

const TITLES: Record<PinModalMode, string> = {
  set: 'Proteger página com bloqueio',
  change: 'Alterar PIN ou senha',
  remove: 'Remover proteção da página',
};

const MODE_LABELS: { value: LockSecretMode; label: string }[] = [
  { value: 'pin6', label: '6 dígitos' },
  { value: 'pin4', label: '4 dígitos' },
  { value: 'passphrase', label: 'Senha' },
];

export function PinModal({
  mode,
  noteId,
  noteTitle,
  existingLockMode = 'pin4',
  existingHideTitle = false,
  subpageCount,
  onSetPin,
  onChangePin,
  onRemovePin,
  onClose,
}: PinModalProps) {
  const { mounted, stage } = usePresence(Boolean(mode), 210);
  const activeMode = useLatestValue(mode);
  const [secretMode, setSecretMode] = useState<LockSecretMode>('pin6');
  const [currentSecret, setCurrentSecret] = useState('');
  const [newSecret, setNewSecret] = useState('');
  const [confirmSecret, setConfirmSecret] = useState('');
  const [includeSubpages, setIncludeSubpages] = useState(true);
  const [hideTitle, setHideTitle] = useState(false);
  const [bioAvailable, setBioAvailable] = useState(false);
  const [enableBiometric, setEnableBiometric] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [lockoutMs, setLockoutMs] = useState(0);

  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(dialogRef, Boolean(mode));

  useEffect(() => {
    if (mode) {
      setSecretMode(mode === 'change' ? existingLockMode : 'pin6');
      setCurrentSecret('');
      setNewSecret('');
      setConfirmSecret('');
      setIncludeSubpages(subpageCount > 0);
      setHideTitle(mode === 'change' ? existingHideTitle : false);
      setError(null);
      setSubmitting(false);
      setLockoutMs(noteId ? getPinLockoutRemainingMs(noteId) : 0);
      void getBiometricNoteStatus(noteId).then((st) => {
        setBioAvailable(st.available);
        // Changing a PIN keeps the note's current biometric choice instead of forcing it on.
        setEnableBiometric(mode === 'change' ? st.hasSecret : true);
      });
    }
  }, [mode, noteId, existingLockMode, existingHideTitle, subpageCount]);

  useEffect(() => {
    if (!mode || lockoutMs <= 0) return;
    const timer = window.setInterval(() => {
      const rem = getPinLockoutRemainingMs(noteId);
      setLockoutMs(rem);
      if (rem <= 0) setError(null);
    }, 500);
    return () => window.clearInterval(timer);
  }, [lockoutMs, mode, noteId]);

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

  if (!mounted || !activeMode) return null;

  const isLockedOut = lockoutMs > 0;
  const currentIsPassphrase = existingLockMode === 'passphrase';
  const currentPinLength = existingLockMode === 'pin6' ? 6 : 4;
  const newIsPassphrase = secretMode === 'passphrase';
  const newPinLength = secretMode === 'pin6' ? 6 : 4;

  const invalidNewMessage =
    secretMode === 'passphrase'
      ? 'Informe uma senha com pelo menos 6 caracteres.'
      : `Informe um PIN numérico de ${newPinLength} dígitos.`;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if ((activeMode === 'change' || activeMode === 'remove') && isLockedOut) {
      setError(`Muitas tentativas. Aguarde ${Math.ceil(lockoutMs / 1000)}s.`);
      return;
    }

    if (activeMode === 'set') {
      if (!isValidSecret(newSecret, secretMode)) {
        setError(invalidNewMessage);
        return;
      }
      if (newSecret !== confirmSecret) {
        setError('Os dois valores não conferem.');
        return;
      }
      setSubmitting(true);
      try {
        await onSetPin(newSecret, { mode: secretMode, includeSubpages, hideTitle });
        if (bioAvailable && enableBiometric && noteId) {
          await saveBiometricNoteSecret(noteId, newSecret, noteTitle);
        }
        onClose();
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Não foi possível definir a proteção.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (activeMode === 'change') {
      if (!isValidSecret(currentSecret, existingLockMode, true)) {
        setError('Informe o PIN ou senha atual corretamente.');
        return;
      }
      if (!isValidSecret(newSecret, secretMode)) {
        setError(invalidNewMessage);
        return;
      }
      if (newSecret !== confirmSecret) {
        setError('A confirmação do novo segredo não confere.');
        return;
      }
      setSubmitting(true);
      let ok: boolean;
      try {
        ok = await onChangePin(currentSecret, newSecret, { mode: secretMode, hideTitle });
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Falha ao atualizar a proteção.');
        return;
      } finally {
        setSubmitting(false);
      }
      if (!ok) {
        const rem = getPinLockoutRemainingMs(noteId);
        setLockoutMs(rem);
        setError(
          rem > 0
            ? `Muitas tentativas. Aguarde ${Math.ceil(rem / 1000)}s.`
            : 'PIN ou senha atual incorreto.',
        );
        return;
      }
      if (bioAvailable && noteId) {
        if (enableBiometric) {
          await saveBiometricNoteSecret(noteId, newSecret, noteTitle);
        } else {
          await clearBiometricNoteSecret(noteId);
        }
      }
      onClose();
      return;
    }

    if (activeMode === 'remove') {
      if (!isValidSecret(currentSecret, existingLockMode, true)) {
        setError('Informe o PIN ou senha atual.');
        return;
      }
      setSubmitting(true);
      let ok: boolean;
      try {
        ok = await onRemovePin(currentSecret);
      } catch (error) {
        setError(error instanceof Error ? error.message : 'Falha ao atualizar a proteção.');
        return;
      } finally {
        setSubmitting(false);
      }
      if (!ok) {
        const rem = getPinLockoutRemainingMs(noteId);
        setLockoutMs(rem);
        setError(
          rem > 0
            ? `Muitas tentativas. Aguarde ${Math.ceil(rem / 1000)}s.`
            : 'PIN ou senha incorreto.',
        );
        return;
      }
      if (noteId) {
        await clearBiometricNoteSecret(noteId);
      }
      onClose();
    }
  };

  return (
    <div
      className="picker-backdrop"
      data-motion={stage}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        className="picker-popover"
        data-motion={stage}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={TITLES[activeMode]}
      >
        <div className="picker-header">
          <span className="modal-title-text">{TITLES[activeMode]}</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>

        <form className="picker-form pin-modal-fields" onSubmit={handleSubmit}>
          <p className="pin-modal-note-name">
            Página: <strong>{noteTitle.trim() || 'Sem título'}</strong>
          </p>

          {(activeMode === 'change' || activeMode === 'remove') && (
            <div className="pin-field-group">
              <label className="pin-field-label">
                {currentIsPassphrase
                  ? 'Senha atual'
                  : `PIN atual (${currentPinLength} dígitos)`}
              </label>
              {currentIsPassphrase ? (
                <PassphraseInput
                  value={currentSecret}
                  onChange={(val) => {
                    setCurrentSecret(val);
                    setError(null);
                  }}
                  autoFocus
                  disabled={submitting || isLockedOut}
                  ariaLabel="Senha atual"
                />
              ) : (
                <PinDigitsInput
                  value={currentSecret}
                  length={currentPinLength}
                  onChange={(val) => {
                    setCurrentSecret(val);
                    setError(null);
                  }}
                  autoFocus
                  disabled={submitting || isLockedOut}
                  ariaLabelPrefix="PIN atual dígito"
                />
              )}
            </div>
          )}

          {(activeMode === 'set' || activeMode === 'change') && (
            <>
              <div className="pin-field-group">
                <label className="pin-field-label">Tipo de bloqueio</label>
                <SegmentedControl
                  options={MODE_LABELS}
                  value={secretMode}
                  onChange={(nextMode) => {
                    setSecretMode(nextMode);
                    setNewSecret('');
                    setConfirmSecret('');
                    setError(null);
                  }}
                  className="pin-mode-tabs"
                  ariaLabel="Tipo de bloqueio"
                />
                {secretMode === 'pin4' && (
                  <p className="pin-modal-entropy-hint">
                    PIN de 4 dígitos é prático na sessão; para resistência forte em arquivos de
                    backup/cofre, prefira 6 dígitos ou Senha.
                  </p>
                )}
              </div>

              <div className="pin-field-group">
                <label className="pin-field-label">
                  {newIsPassphrase
                    ? 'Nova senha (mín. 6 caracteres)'
                    : `Novo PIN (${newPinLength} dígitos)`}
                </label>
                {newIsPassphrase ? (
                  <PassphraseInput
                    value={newSecret}
                    onChange={(val) => {
                      setNewSecret(val);
                      setError(null);
                    }}
                    placeholder="Mínimo de 6 caracteres…"
                    autoFocus={activeMode === 'set'}
                    ariaLabel="Nova senha"
                  />
                ) : (
                  <PinDigitsInput
                    value={newSecret}
                    length={newPinLength}
                    onChange={(val) => {
                      setNewSecret(val);
                      setError(null);
                    }}
                    autoFocus={activeMode === 'set'}
                    ariaLabelPrefix="Novo PIN dígito"
                  />
                )}
              </div>

              <div className="pin-field-group">
                <label className="pin-field-label">
                  {newIsPassphrase ? 'Confirmar senha' : 'Confirmar PIN'}
                </label>
                {newIsPassphrase ? (
                  <PassphraseInput
                    value={confirmSecret}
                    onChange={(val) => {
                      setConfirmSecret(val);
                      setError(null);
                    }}
                    placeholder="Repita a senha…"
                    ariaLabel="Confirmar senha"
                  />
                ) : (
                  <PinDigitsInput
                    value={confirmSecret}
                    length={newPinLength}
                    onChange={(val) => {
                      setConfirmSecret(val);
                      setError(null);
                    }}
                    ariaLabelPrefix="Confirmar PIN dígito"
                  />
                )}
              </div>

              <label className="pin-checkbox-row">
                <input
                  type="checkbox"
                  className="task-checkbox"
                  checked={hideTitle}
                  onChange={(e) => setHideTitle(e.target.checked)}
                />
                <span>Ocultar também título e ícone enquanto bloqueada</span>
              </label>

              {bioAvailable && (
                <label className="pin-checkbox-row">
                  <input
                    type="checkbox"
                    className="task-checkbox"
                    checked={enableBiometric}
                    onChange={(e) => setEnableBiometric(e.target.checked)}
                  />
                  <span>Permitir desbloqueio por biometria neste aparelho</span>
                </label>
              )}
            </>
          )}

          {activeMode === 'set' && subpageCount > 0 && (
            <label className="pin-checkbox-row">
              <input
                type="checkbox"
                className="task-checkbox"
                checked={includeSubpages}
                onChange={(e) => setIncludeSubpages(e.target.checked)}
              />
              <span>
                Aplicar proteção também{' '}
                {subpageCount === 1 ? 'à 1 subpágina' : `às ${subpageCount} subpáginas`}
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
              disabled={submitting || ((activeMode === 'change' || activeMode === 'remove') && isLockedOut)}
            >
              {submitting
                ? 'Processando…'
                : activeMode === 'set'
                  ? 'Salvar proteção'
                  : activeMode === 'change'
                    ? 'Atualizar proteção'
                    : 'Remover proteção'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
