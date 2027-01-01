import type { AppUpdate } from '../hooks/useAppUpdate';
import { formatRelativeTime } from '../lib/storage';

const SAID = {
  newer: null,
  same: 'Você já está na versão mais nova',
  soon: 'A versão nova ainda está subindo. Tente daqui a uns minutos',
  failed: 'O GitHub não respondeu. Confira a internet e tente de novo',
} as const;

/** Settings card: the version here, and the newer one when there is one. */
export function UpdateCard({ update, onNotify }: { update: AppUpdate; onNotify: (msg: string) => void }) {
  const { newer, checkedAt } = update;
  const ago = checkedAt === undefined ? null : formatRelativeTime(checkedAt);
  const check = () =>
    update.check().then((found) => {
      const said = SAID[found];
      if (said) onNotify(said);
    });

  return (
    <div className="page-settings-card">
      <div className="page-settings-row">
        <div className="page-settings-row-info">
          <span className="page-settings-row-title">
            {newer ? `Saiu a versão ${newer.version}` : `Versão ${update.version}`}
          </span>
          <span className="page-settings-row-sub">
            {newer
              ? `Você está na ${update.version}. ${update.place === 'android'
                ? 'Baixe, abra o arquivo e toque em Atualizar: as notas continuam aqui.'
                : 'Baixe e abra o instalador: as notas continuam aqui.'}`
              : ago === null
                ? 'Ainda não conferi se há outra mais nova'
                : ago === 'agora' ? 'É a mais nova, conferido agora' : `É a mais nova, conferido ${/^\d+ (min|h)$/.test(ago) ? `há ${ago}` : ago === 'ontem' ? ago : `em ${ago}`}`}
          </span>
        </div>
        {newer ? (
          <a className="spec-ghost-btn" href={newer.url} target="_blank" rel="noopener noreferrer">
            <span>Baixar</span>
          </a>
        ) : (
          <button type="button" className="spec-ghost-btn" disabled={update.checking} onClick={() => void check()}>
            <span>{update.checking ? 'Conferindo…' : 'Conferir agora'}</span>
          </button>
        )}
      </div>
      <div className="page-settings-row">
        <div className="page-settings-row-info">
          <span className="page-settings-row-title">Avisar quando sair versão nova</span>
          <span className="page-settings-row-sub">Pergunta ao GitHub uma vez por dia, sem enviar nada seu</span>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={update.on}
          aria-label="Alternar aviso de versão nova"
          className={`pore-switch${update.on ? ' is-on' : ''}`}
          onClick={() => update.setOn(!update.on)}
        >
          <span className="pore-switch-thumb" />
        </button>
      </div>
    </div>
  );
}
