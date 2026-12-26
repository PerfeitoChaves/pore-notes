import '../styles/cofre.css';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { usePresence } from '../hooks/usePresence';
import {
  changeCofrePassword,
  makeCofre,
  openCofre,
  showCofreFolder,
  startCofreOver,
  useCofre,
  whyOf,
  type CofreState,
} from '../lib/cofre';
import { CloseIcon } from './Icons';
import { PassphraseInput } from './PinLockView';

/** The server refuses anything shorter. */
const SHORTEST = 8;
/** How far the dial goes for each letter: five of its hundred marks. */
const NOTCH = 18;

const MARKS = Array.from({ length: 100 }, (_, n) => n);

/** The dial of a safe. It turns with what is typed, and swings back when the password is wrong. */
function Dial({ letters, trying }: { letters: number; trying: boolean }) {
  return (
    <svg className="cofre-dial" viewBox="0 0 200 200" aria-hidden="true">
      <circle className="cofre-dial-plate" cx="100" cy="100" r="98" />
      <g className="cofre-dial-turn" style={{ '--turn': `${letters * NOTCH + (trying ? 360 : 0)}deg` } as CSSProperties}>
        {MARKS.map((n) => (
          <line
            key={n}
            className={n % 10 === 0 ? 'is-ten' : undefined}
            x1="100"
            x2="100"
            y1="13"
            y2={n % 10 === 0 ? 25 : n % 5 === 0 ? 22 : 18}
            transform={`rotate(${n * 3.6} 100 100)`}
          />
        ))}
        {MARKS.filter((n) => n % 10 === 0).map((n) => (
          <text key={n} x="100" y="39" transform={`rotate(${n * 3.6} 100 100)`}>
            {n}
          </text>
        ))}
        <circle className="cofre-dial-knob" cx="100" cy="100" r="46" />
        {MARKS.filter((n) => n % 5 === 0).map((n) => (
          <line key={n} className="cofre-dial-grip" x1="100" x2="100" y1="55" y2="62" transform={`rotate(${n * 3.6} 100 100)`} />
        ))}
        <line className="cofre-dial-hand" x1="100" x2="100" y1="69" y2="90" />
      </g>
      <path className="cofre-dial-index" d="M93.5 1.5h13L100 12z" />
    </svg>
  );
}

function reasonOf({ why, cut, idleMs }: Pick<CofreState, 'why' | 'cut' | 'idleMs'>): string {
  if (cut) return cut;
  switch (why) {
    case 'idle':
      return `Trancou sozinho depois de ${Math.max(1, Math.round(idleMs / 60_000))} min parado.`;
    case 'elsewhere':
      return 'Foi aberto em outra janela. Ele abre em uma por vez.';
    case 'closed':
      return 'O pore. do PC parou de responder, e o Cofre trancou.';
    default:
      return 'Os arquivos estão embaralhados no disco até você digitar a senha.';
  }
}

/** A password field with its name on it. */
function Field({ label, name = label, ...input }: { label: string; name?: string } & Omit<Parameters<typeof PassphraseInput>[0], 'ariaLabel'>) {
  return (
    <div className="cofre-field">
      <span aria-hidden="true">{label}</span>
      <PassphraseInput {...input} ariaLabel={name} />
    </div>
  );
}

const Trouble = ({ children }: { children: ReactNode }) =>
  children ? (
    <p className="cofre-trouble" role="alert">
      {children}
    </p>
  ) : null;

/** Why a new password will not do, or null when it will. */
function wrongWith(password: string, again: string): string | null {
  if (password.length < SHORTEST) return `A senha precisa de pelo menos ${SHORTEST} caracteres.`;
  if (password !== again) return 'As duas senhas não são iguais.';
  return null;
}

const onlyDigits = (password: string) => password.length > 0 && /^\d+$/.test(password);
const EASY = 'Só números é fácil de adivinhar. Três ou quatro palavras soltas valem mais.';

/** What is in front of the Cofre while it is closed: the password, or making it. */
export function CofreDoor({ making }: { making: boolean }) {
  const why = useCofre((c) => c.why);
  const cut = useCofre((c) => c.cut);
  const idleMs = useCofre((c) => c.idleMs);
  const aside = useCofre((c) => c.aside);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  /** Counts the wrong ones: each gives a new field, empty and with the focus. */
  const [misses, setMisses] = useState(0);
  const agreeId = useId();

  const type = (into: (value: string) => void) => (value: string) => {
    into(value);
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (trying || (!making && !password)) return;
    const wrong = making && (wrongWith(password, again) ?? (agreed ? null : 'Marque que entendeu o que acontece se esquecer a senha.'));
    if (wrong) return setError(wrong);
    setError(null);
    setTrying(true);
    try {
      await (making ? makeCofre(password) : openCofre(password));
    } catch (failure) {
      setTrying(false);
      setError(whyOf(failure));
      if (making) return;
      setPassword('');
      setMisses((n) => n + 1);
    }
  };

  const startOver = async () => {
    if (!window.confirm('Começar um Cofre novo e vazio?\n\nO atual não é apagado: a pasta dele muda de nome e fica guardada no disco, para o caso de você lembrar a senha.')) return;
    try {
      await startCofreOver();
    } catch (failure) {
      setError(whyOf(failure));
    }
  };
  const openFolder = () => showCofreFolder().catch((failure) => setError(whyOf(failure)));

  if (forgot && !making) {
    return (
      <section className="cofre-door" aria-label="Cofre">
        <div className="cofre-door-card">
          <Dial letters={0} trying={false} />
          <h1>Sem a senha não há como abrir</h1>
          <p>
            Ela não fica guardada em lugar nenhum, nem no pore. Os arquivos continuam no disco, embaralhados. Se um dia
            você lembrar, eles abrem.
          </p>
          <Trouble>{error}</Trouble>
          <button type="button" className="primary-mono-btn" onClick={() => void startOver()}>
            Começar um Cofre novo
          </button>
          <div className="cofre-door-links">
            <button type="button" onClick={() => setForgot(false)}>
              Voltar
            </button>
            <button type="button" onClick={() => void openFolder()}>
              Abrir a pasta no Windows
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="cofre-door" aria-label="Cofre">
      <form key={misses} className={`cofre-door-card${misses > 0 ? ' pin-shake' : ''}`} onSubmit={(e) => void submit(e)}>
        <Dial letters={(making && again ? again : password).length} trying={trying} />
        <h1>{making ? 'Criar o Cofre' : 'Cofre trancado'}</h1>
        <p role={making ? undefined : 'status'}>
          {making
            ? 'O que entra aqui fica embaralhado no disco e só abre no pore., com esta senha. Fica só neste PC: não vai para o Drive nem para os backups.'
            : reasonOf({ why, cut, idleMs })}
        </p>
        {making && aside && (
          <p className="cofre-door-aside">
            O Cofre antigo está na pasta “{aside}”.{' '}
            <button type="button" onClick={() => void openFolder()}>
              Abrir a pasta
            </button>
          </p>
        )}
        <Field
          label="Senha"
          name="Senha do Cofre"
          value={password}
          onChange={type(setPassword)}
          placeholder={making ? `Pelo menos ${SHORTEST} caracteres` : ''}
          autoFocus
          disabled={trying}
        />
        {making && (
          <>
            {onlyDigits(password) && <p className="cofre-hint">{EASY}</p>}
            <Field label="Repita a senha" value={again} onChange={type(setAgain)} placeholder="" disabled={trying} />
            <label className="cofre-agree" htmlFor={agreeId}>
              <input
                id={agreeId}
                type="checkbox"
                className="task-checkbox"
                checked={agreed}
                disabled={trying}
                onChange={(e) => {
                  setAgreed(e.target.checked);
                  setError(null);
                }}
              />
              <span>Entendi: se eu esquecer a senha, perco os arquivos. Ninguém consegue recuperar.</span>
            </label>
          </>
        )}
        <Trouble>{error}</Trouble>
        <button type="submit" className="primary-mono-btn" disabled={trying}>
          {trying ? (making ? 'Criando…' : 'Abrindo…') : making ? 'Criar Cofre' : 'Abrir'}
        </button>
        {!making && (
          <div className="cofre-door-links">
            <button type="button" onClick={() => setForgot(true)}>
              Esqueci a senha
            </button>
          </div>
        )}
      </form>
    </section>
  );
}

/** Another password for the same Cofre. The files stay as they are: what it closes is the key to them. */
export function CofrePasswordDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { mounted, stage } = usePresence(open);
  const boxRef = useRef<HTMLDivElement>(null);
  useFocusTrap(boxRef, open);
  const [now, setNow] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNow('');
    setNext('');
    setAgain('');
    setError(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const type = (into: (value: string) => void) => (value: string) => {
    into(value);
    setError(null);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const wrong = now ? wrongWith(next, again) : 'Digite a senha atual.';
    if (busy || wrong) return setError(wrong);
    setBusy(true);
    try {
      await changeCofrePassword(now, next);
      onDone();
    } catch (failure) {
      setError(whyOf(failure));
    } finally {
      setBusy(false);
    }
  };

  if (!mounted) return null;
  return (
    <div className="picker-backdrop" data-motion={stage} role="presentation" onClick={onClose}>
      <div
        ref={boxRef}
        className="picker-popover"
        data-motion={stage}
        role="dialog"
        aria-modal="true"
        aria-label="Trocar a senha"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="picker-header">
          <span className="modal-title-text">Trocar a senha do Cofre</span>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Fechar">
            <CloseIcon size={14} />
          </button>
        </div>
        <form className="picker-form cofre-password" onSubmit={(e) => void submit(e)}>
          <Field label="Senha atual" value={now} onChange={type(setNow)} placeholder="" autoFocus disabled={busy} />
          <Field label="Senha nova" value={next} onChange={type(setNext)} placeholder={`Pelo menos ${SHORTEST} caracteres`} disabled={busy} />
          {onlyDigits(next) && <p className="cofre-hint">{EASY}</p>}
          <Field label="Repita a senha nova" value={again} onChange={type(setAgain)} placeholder="" disabled={busy} />
          <Trouble>{error}</Trouble>
          <div className="picker-form-actions">
            <button type="submit" className="primary-mono-btn" disabled={busy}>
              {busy ? 'Trocando…' : 'Trocar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
