import { forgetUnreachableWorkspace } from '../lib/persistence';

/**
 * Shown instead of the app when saved notes exist in IndexedDB but it cannot be opened.
 * Rendering the app here would seed and save sample notes that could later replace the
 * real workspace, so nothing is loaded or written until the user decides.
 */
export function StorageUnavailable() {
  const startFresh = () => {
    const ok = window.confirm(
      'Começar um espaço novo? Se o armazenamento voltar a funcionar depois, as notas novas podem substituir as antigas.',
    );
    if (!ok) return;
    forgetUnreachableWorkspace();
    window.location.reload();
  };

  return (
    <main className="storage-unavailable" role="alert">
      <h1>Não foi possível abrir suas notas</h1>
      <p>
        Suas notas estão salvas neste navegador, mas o armazenamento (IndexedDB) não respondeu
        agora. Nada foi apagado e nada será salvo até ele voltar.
      </p>
      <p>
        Tente recarregar. Se continuar, feche outras abas do pore., saia do modo anônimo e
        confira se o navegador não está bloqueando dados deste site.
      </p>
      <div className="storage-unavailable-actions">
        <button type="button" className="storage-unavailable-primary" onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
        <button type="button" className="storage-unavailable-secondary" onClick={startFresh}>
          Começar um espaço novo
        </button>
      </div>
    </main>
  );
}
