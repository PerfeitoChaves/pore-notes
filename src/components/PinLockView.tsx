import {
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from 'react';
import { LockIcon } from './Icons';

interface PinDigitsInputProps {
  value: string;
  onChange: (value: string) => void;
  onComplete?: (pin: string) => void;
  autoFocus?: boolean;
  shake?: boolean;
  disabled?: boolean;
  ariaLabelPrefix?: string;
}

export function PinDigitsInput({
  value,
  onChange,
  onComplete,
  autoFocus = false,
  shake = false,
  disabled = false,
  ariaLabelPrefix = 'Dígito',
}: PinDigitsInputProps) {
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);
  const digits = [0, 1, 2, 3].map((idx) => value[idx] ?? '');

  useEffect(() => {
    if (autoFocus) {
      window.requestAnimationFrame(() => inputRefs.current[0]?.focus());
    }
  }, [autoFocus]);

  const setDigitAt = (index: number, digit: string) => {
    const clean = digit.replace(/\D/g, '').slice(-1);
    const chars = [0, 1, 2, 3].map((idx) => value[idx] ?? '');
    chars[index] = clean;
    const next = chars.join('').slice(0, 4);
    onChange(next);

    if (clean && index < 3) {
      inputRefs.current[index + 1]?.focus();
    }
    if (next.length === 4 && /^\d{4}$/.test(next)) {
      onComplete?.(next);
    }
  };

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault();
      const chars = [0, 1, 2, 3].map((idx) => value[idx] ?? '');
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
    } else if (e.key === 'ArrowRight' && index < 3) {
      e.preventDefault();
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData?.getData('text/plain')?.replace(/\D/g, '').slice(0, 4) ?? '';
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    const focusIdx = Math.min(pasted.length, 3);
    inputRefs.current[focusIdx]?.focus();
    if (pasted.length === 4) {
      onComplete?.(pasted);
    }
  };

  return (
    <div className={`pin-boxes${shake ? ' pin-shake' : ''}`}>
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
          aria-label={`${ariaLabelPrefix} ${idx + 1} de 4`}
        />
      ))}
    </div>
  );
}

interface PinLockViewProps {
  noteId: string;
  noteTitle: string;
  noteIcon?: string;
  onUnlock: (pin: string) => Promise<boolean>;
}

export function PinLockView({
  noteId,
  noteTitle,
  noteIcon,
  onUnlock,
}: PinLockViewProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(false);
  const [checking, setChecking] = useState(false);
  const [focusSeed, setFocusSeed] = useState(0);

  useEffect(() => {
    setPin('');
    setError(null);
    setShake(false);
    setChecking(false);
    setFocusSeed((s) => s + 1);
  }, [noteId]);

  const submitPin = async (candidate: string) => {
    if (checking || candidate.length !== 4) return;
    setChecking(true);
    setError(null);
    const ok = await onUnlock(candidate);
    setChecking(false);
    if (!ok) {
      setError('PIN incorreto. Tente novamente.');
      setPin('');
      setShake(true);
      setFocusSeed((s) => s + 1);
      window.setTimeout(() => setShake(false), 380);
    }
  };

  return (
    <section className="pin-lock-screen" aria-label="Página protegida por PIN">
      <div className="pin-lock-card">
        <div className="pin-lock-icon">
          <LockIcon size={26} />
        </div>
        <h1 className="pin-lock-title">
          {noteIcon && <span className="pin-lock-emoji">{noteIcon}</span>}
          <span>{noteTitle.trim() || 'Sem título'}</span>
        </h1>
        <p className="pin-lock-subtitle">
          Esta página está protegida por PIN de 4 dígitos.
        </p>

        <PinDigitsInput
          key={focusSeed}
          value={pin}
          onChange={(val) => {
            setPin(val);
            if (error) setError(null);
          }}
          onComplete={(completed) => void submitPin(completed)}
          autoFocus
          shake={shake}
          disabled={checking}
          ariaLabelPrefix="PIN dígito"
        />

        {error && (
          <p className="pin-error-msg" role="alert">
            {error}
          </p>
        )}

        <button
          type="button"
          className="primary-mono-btn"
          disabled={pin.length !== 4 || checking}
          onClick={() => void submitPin(pin)}
        >
          {checking ? 'Verificando…' : 'Desbloquear'}
        </button>
      </div>
    </section>
  );
}
