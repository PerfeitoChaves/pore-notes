import { useId, useState } from 'react';
import type { AutoCopies } from '../hooks/useAutoCopies';
import { readCopyName, type CopyFile } from '../lib/autoCopies';
import type { RestorableBackup } from '../lib/backupArchive';
import { formatFileSize } from '../lib/mediaStore';
import { openNativeVaultFolder } from '../lib/persistence';
import { ChevronRightIcon } from './Icons';

const TIME = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' });
const DAY = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long' });

function whenOf(at: Date): string {
  const days = (date: Date) => Math.round(new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() / 86_400_000);
  const ago = days(new Date()) - days(at);
  return `${ago === 0 ? 'Hoje' : ago === 1 ? 'Ontem' : DAY.format(at)}, ${TIME.format(at)}`;
}

/** Settings card: the copies this device makes by itself, and the way back to one of them. */
export function CopiesCard({ copies, readOnly, onRestore, onNotify }: {
  copies: AutoCopies;
  readOnly?: boolean;
  onRestore: (backup: RestorableBackup) => void;
  onNotify: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [opening, setOpening] = useState<string | null>(null);
  const listId = useId();
  const { shelf, on, busy } = copies;

  // An older program on the PC, or an older Android: there is no such place.
  if (!shelf) return null;

  const kept = shelf.copies
    .flatMap((file) => {
      const read = readCopyName(file.name);
      return read ? [{ file, ...read }] : [];
    })
    .sort((a, b) => b.at.getTime() - a.at.getTime());
  const last = kept.find(({ kind }) => kind === 'copia');
  const size = formatFileSize(kept.reduce((sum, { file }) => sum + file.size, 0));
  const where = copies.device === 'pc' ? 'neste PC' : `em ${shelf.folder}, e fica lá se você desinstalar o app`;

  const copyNow = () =>
    copies.copyNow().then(
      () => onNotify('Cópia guardada'),
      (error: unknown) => onNotify(error instanceof Error ? error.message : 'Não foi possível fazer a cópia'),
    );

  const restore = (file: CopyFile) => {
    setOpening(file.name);
    copies.open(file).then(
      (backup) => {
        setOpening(null);
        onRestore(backup);
      },
      (error: unknown) => {
        setOpening(null);
        onNotify(error instanceof Error ? error.message : 'Não foi possível abrir a cópia');
      },
    );
  };

  return (
    <div className="page-settings-card copies-card">
      <div className="page-settings-row">
        <div className="page-settings-row-info">
          <span className="page-settings-row-title">Cópia automática</span>
          <span className="page-settings-row-sub">
            Uma por dia, com todas as páginas e arquivos, {where}. O arquivo abre sem senha; só as páginas com PIN
            continuam trancadas.
          </span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Alternar cópia automática"
          className={`pore-switch${on ? ' is-on' : ''}`}
          onClick={() => copies.setOn(!on)}
        >
          <span className="pore-switch-thumb" />
        </button>
      </div>

      <div className="page-settings-row">
        <div className="page-settings-row-info">
          <span className="page-settings-row-title">
            {last ? `Última: ${whenOf(last.at).replace(/^(Hoje|Ontem)/, (day) => day.toLowerCase())}` : 'Nenhuma cópia ainda'}
          </span>
          <span className="page-settings-row-sub">
            {copies.error
              ? `A última tentativa falhou: ${copies.error}`
              : last
                ? `${kept.length} ${kept.length === 1 ? 'guardada, ocupa' : 'guardadas, ocupam'} ${size}`
                : 'A primeira é feita logo depois de abrir o app'}
            {copies.leftOut > 0 &&
              ` · ${copies.leftOut} ${copies.leftOut === 1 ? 'arquivo não coube' : 'arquivos não couberam'} no limite de 250 MB`}
          </span>
        </div>
        <button type="button" className="spec-ghost-btn" disabled={busy || readOnly} onClick={() => void copyNow()}>
          <span>{busy ? 'Copiando…' : 'Copiar agora'}</span>
        </button>
      </div>

      {kept.length > 0 && (
        <>
          <button
            type="button"
            className="cascade-item copies-toggle"
            aria-expanded={open}
            aria-controls={listId}
            onClick={() => setOpen((was) => !was)}
          >
            <ChevronRightIcon size={14} />
            <span>Voltar para uma cópia</span>
          </button>
          {open && (
            <ul className="copies-list" id={listId}>
              {kept.map(({ file, kind, at }) => (
                <li key={file.name}>
                  <span className="copies-when">{whenOf(at)}</span>
                  <span className="copies-what">
                    {formatFileSize(file.size)}
                    {kind === 'antes' && ' · antes de restaurar'}
                  </span>
                  <button
                    type="button"
                    className="spec-ghost-btn"
                    aria-label={`Restaurar a cópia de ${whenOf(at).toLowerCase()}`}
                    disabled={readOnly || opening !== null}
                    onClick={() => restore(file)}
                  >
                    <span>{opening === file.name ? 'Abrindo…' : 'Restaurar'}</span>
                  </button>
                </li>
              ))}
              {copies.device === 'pc' && (
                <li>
                  <span className="copies-what copies-folder">{shelf.folder}</span>
                  <button type="button" className="spec-ghost-btn" onClick={() => void openNativeVaultFolder()}>
                    <span>Abrir pasta</span>
                  </button>
                </li>
              )}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
