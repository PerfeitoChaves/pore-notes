import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { getPinLockoutRemainingMs, isValidSecret } from '../lib/noteLock';
import {
  clearBiometricNoteSecret,
  getBiometricNoteStatus,
  saveBiometricNoteSecret,
  unlockNoteWithBiometric,
} from '../lib/poreNative';
import type { LockSecretMode } from '../types/note';
import { EyeIcon, EyeOffIcon, FingerprintIcon, LockIcon } from './Icons';
import { NoteIcon } from './NoteIcon';

interface PinDigitsInputProps {
  value: string;
  length?: 4 | 6;
  onChange: (value: string) => void;
  onComplete?: (pin: string) => void;
  autoFocus?: boolean;
  shake?: boolean;
  disabled?: boolean;
  ariaLabelPrefix?: string;
}

export function PinDigitsInput({
  value,
  length = 4,
  onChange,
  onComplete,
  autoFocus = false,
  shake = false,
  disabled = false,
  ariaLabelPrefix = 'Dígito',
}: PinDigitsInputProps) {
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const indices = Array.from({ length }, (_, idx) => idx);
  const digits = indices.map((idx) => value[idx] ?? '');

  useEffect(() => {
    if (autoFocus) {
      window.requestAnimationFrame(() => {
        // Whoever was faster, and is in a box already, is not taken back to one that is filled.
        if (!document.activeElement?.matches('.pin-digit-box')) inputRefs.current[0]?.focus();
      });
    }
  }, [autoFocus, length]);

  const setDigitAt = (index: number, digit: string) => {
    const clean = digit.replace(/\D/g, '').slice(-1);
    const chars = indices.map((idx) => value[idx] ?? '');
    chars[index] = clean;
    const next = chars.join('').slice(0, length);
    onChange(next);

    if (clean && index < length - 1) {
      inputRefs.current[index + 1]?.focus();
    }
    if (next.length === length && new RegExp(`^\\d{${length}}$`).test(next)) {
      onComplete?.(next);
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const chars = indices.map((idx) => value[idx] ?? '');
      if (chars[index]) {
        chars[index] = '';
        onChange(chars.join(''));
      } else if (index > 0) {
        chars[index - 1] = '';
        onChange(chars.join(''));
        inputRefs.current[index - 1]?.focus();
      }
      return;
    }

    if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs.current[index - 1]?.focus();
    } else if (e.key === 'ArrowRight' && index < length - 1) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text/plain')?.replace(/\D/g, '').slice(0, length) ?? '';
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    const focusIdx = Math.min(pasted.length, length - 1);
    inputRefs.current[focusIdx]?.focus();
    if (pasted.length === length) {
      onComplete?.(pasted);
    }
  };

  return (
    <div className={`pin-boxes${length === 6 ? ' pin-boxes--6' : ''}${shake ? ' pin-shake' : ''}`}>
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="password"
          inputMode="numeric"
          pattern="[0-9]*"
          maxLength={1}
          autoComplete="off"
          disabled={disabled}
          className="pin-digit-box"
          value={digit}
          onChange={(e) => setDigitAt(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          aria-label={`${ariaLabelPrefix} ${idx + 1} de ${length}`}
        />
      ))}
    </div>
  );
}

interface PassphraseInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
}

export function PassphraseInput({
  value,
  onChange,
  placeholder = 'Digite a senha…',
  autoFocus = false,
  disabled = false,
  ariaLabel = 'Senha',
}: PassphraseInputProps) {
  const [visible, setVisible] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (autoFocus) {
      window.requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [autoFocus]);

  return (
    <div className="pin-passphrase-wrap">
      <input
        ref={inputRef}
        type={visible ? 'text' : 'password'}
        data-secret
        className="picker-text-input pin-passphrase-input"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        autoComplete="off"
        aria-label={ariaLabel}
      />
      <button
        type="button"
        className="icon-btn pin-passphrase-eye"
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'}
        tabIndex={-1}
      >
        {visible ? <EyeOffIcon size={14} /> : <EyeIcon size={14} />}
      </button>
    </div>
  );
}

interface PinLockViewProps {
  noteId: string;
  noteTitle: string;
  noteIcon?: string;
  lockMode?: LockSecretMode;
  hideTitle?: boolean;
  onUnlock: (secret: string) => Promise<boolean>;
}

export function PinLockView({
  noteId,
  noteTitle,
  noteIcon,
  lockMode = 'pin4',
  hideTitle = false,
  onUnlock,
}: PinLockViewProps) {
  const [secret, setSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [checking, setChecking] = useState(false);
  const [focusSeed, setFocusSeed] = useState(0);
  const [lockoutMs, setLockoutMs] = useState(() => getPinLockoutRemainingMs(noteId));
  const [bioStatus, setBioStatus] = useState<{ available: boolean; hasSecret: boolean }>({
    available: false,
    hasSecret: false,
  });
  const [enrollBioOnUnlock, setEnrollBioOnUnlock] = useState(true);
  const autoPromptedNoteRef = useRef<string | null>(null);

  const displayTitle = hideTitle ? 'Página privada' : noteTitle.trim() || 'Sem título';

  useEffect(() => {
    setSecret('');
    setError(null);
    setShake(false);
    setChecking(false);
    setFocusSeed((s) => s + 1);
    setLockoutMs(getPinLockoutRemainingMs(noteId));

    let cancelled = false;
    void getBiometricNoteStatus(noteId).then((st) => {
      if (cancelled) return;
      setBioStatus(st);
      if (
        st.available &&
        st.hasSecret &&
        getPinLockoutRemainingMs(noteId) <= 0 &&
        autoPromptedNoteRef.current !== noteId
      ) {
        autoPromptedNoteRef.current = noteId;
        void triggerBiometricUnlock(noteId, displayTitle);
      }
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteId]);

  useEffect(() => {
    if (lockoutMs <= 0) return;
    const timer = window.setInterval(() => {
      const rem = getPinLockoutRemainingMs(noteId);
      setLockoutMs(rem);
      if (rem <= 0) {
        setError(null);
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [lockoutMs, noteId]);

  const isLockedOut = lockoutMs > 0;
  const lockoutSec = Math.max(1, Math.ceil(lockoutMs / 1000));
  const pinLen = lockMode === 'pin6' ? 6 : 4;
  const canSubmit = !isLockedOut && !checking && isValidSecret(secret, lockMode, true);

  const triggerBiometricUnlock = async (targetNoteId = noteId, titleForPrompt = displayTitle) => {
    if (checking || getPinLockoutRemainingMs(targetNoteId) > 0) return;
    setChecking(true);
    setError(null);
    const res = await unlockNoteWithBiometric(targetNoteId, titleForPrompt);
    if (!res.ok || !res.secret) {
      setChecking(false);
      if (!res.cancelled && res.error) {
        setError(res.error);
      }
      return;
    }
    const ok = await onUnlock(res.secret);
    setChecking(false);
    if (!ok) {
      await clearBiometricNoteSecret(targetNoteId);
      setBioStatus((prev) => ({ ...prev, hasSecret: false }));
      setError('O PIN desta página mudou. Digite o novo PIN para atualizar a biometria.');
    }
  };

  const submitSecret = async (candidate: string) => {
    if (checking || isLockedOut || !isValidSecret(candidate, lockMode, true)) return;
    setChecking(true);
    setError(null);
    const ok = await onUnlock(candidate);
    setChecking(false);
    if (ok && bioStatus.available && !bioStatus.hasSecret && enrollBioOnUnlock) {
      void saveBiometricNoteSecret(noteId, candidate, displayTitle);
    }
    if (!ok) {
      const rem = getPinLockoutRemainingMs(noteId);
      setLockoutMs(rem);
      setError(
        rem > 0
          ? `Muitas tentativas. Aguarde ${Math.ceil(rem / 1000)}s.`
          : lockMode === 'passphrase'
            ? 'Senha incorreta. Tente novamente.'
            : 'PIN incorreto. Tente novamente.',
      );
      setSecret('');
      setShake(true);
      setFocusSeed((s) => s + 1);
      window.setTimeout(() => setShake(false), 380);
    }
  };

  const handlePassphraseSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitSecret(secret);
  };

  return (
    <section className="pin-lock-screen" aria-label="Página protegida">
      <div className="pin-lock-card">
        <div className="pin-lock-icon">
          <LockIcon size={28} />
        </div>
        <h1 className="pin-lock-title">
          {!hideTitle && noteIcon && (
            <span aria-hidden="true">
              <NoteIcon value={noteIcon} size={28} />
            </span>
          )}
          <span>{displayTitle}</span>
        </h1>
        <p className="pin-lock-subtitle">
          {lockMode === 'passphrase'
            ? 'Esta página está protegida por senha.'
            : `Esta página está protegida por PIN de ${pinLen} dígitos.`}
        </p>

        {lockMode === 'passphrase' ? (
          <form className="pin-passphrase-form" onSubmit={handlePassphraseSubmit}>
            <PassphraseInput
              key={focusSeed}
              value={secret}
              onChange={(val) => {
                setSecret(val);
                if (error && !isLockedOut) setError(null);
              }}
              autoFocus
              disabled={checking || isLockedOut}
              ariaLabel="Senha da página"
            />
            {isLockedOut ? (
              <p className="pin-lockout-msg" role="alert">
                Muitas tentativas. Aguarde {lockoutSec}s…
              </p>
            ) : (
              error && (
                <p className="pin-error-msg" role="alert">
                  {error}
                </p>
              )
            )}
            <button
              type="submit"
              className="primary-mono-btn"
              disabled={!canSubmit}
            >
              {checking ? 'Verificando…' : 'Desbloquear'}
            </button>
          </form>
        ) : (
          <>
            <PinDigitsInput
              key={focusSeed}
              value={secret}
              length={pinLen}
              onChange={(val) => {
                setSecret(val);
                if (error && !isLockedOut) setError(null);
              }}
              onComplete={(completed) => void submitSecret(completed)}
              autoFocus
              shake={shake}
              disabled={checking || isLockedOut}
              ariaLabelPrefix="PIN dígito"
            />

            {isLockedOut ? (
              <p className="pin-lockout-msg" role="alert">
                Muitas tentativas. Aguarde {lockoutSec}s…
              </p>
            ) : (
              error && (
                <p className="pin-error-msg" role="alert">
                  {error}
                </p>
              )
            )}

            <button
              type="button"
              className="primary-mono-btn"
              disabled={!canSubmit}
              onClick={() => void submitSecret(secret)}
            >
              {checking ? 'Verificando…' : 'Desbloquear'}
            </button>
          </>
        )}

        {bioStatus.available && bioStatus.hasSecret && !isLockedOut && (
          <button
            type="button"
            className="pin-biometric-btn"
            disabled={checking}
            onClick={() => void triggerBiometricUnlock()}
          >
            <FingerprintIcon size={16} />
            <span>Desbloquear com biometria</span>
          </button>
        )}

        {bioStatus.available && !bioStatus.hasSecret && (
          <label className="pin-bio-enroll-row">
            <input
              type="checkbox"
              className="task-checkbox"
              checked={enrollBioOnUnlock}
              onChange={(e) => setEnrollBioOnUnlock(e.target.checked)}
            />
            <span>Ativar biometria neste aparelho ao desbloquear</span>
          </label>
        )}
      </div>
    </section>
  );
}
