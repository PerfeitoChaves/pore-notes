import { forgetDriveBaseline } from '../lib/driveSync';
import { forgetSupabaseBaseline } from '../lib/supabaseSync';
import { forgetUnreachableWorkspace, getStartupProblem } from '../lib/persistence';

/**
 * Shown instead of the app when saved notes exist in IndexedDB but it cannot be opened.
 * Rendering the app here would seed and save sample notes that could later replace the
 * real workspace, so nothing is loaded or written until the user decides.
 */
export function StorageUnavailable() {
  const problem = getStartupProblem();
  const startFresh = () => {
    const ok = window.confirm(
      'Começar um espaço novo? Se o armazenamento voltar a funcionar depois, as notas novas podem substituir as antigas.',
    );
    if (!ok) return;
    // First, so that a failure here leaves everything as it was: a new workspace that still
    // remembers the old one's sync would delete all of its pages from Drive.
    forgetDriveBaseline();
    forgetSupabaseBaseline();
    forgetUnreachableWorkspace();
    window.location.reload();
  };

  return (
    <main className="notice-screen" role="alert">
      <h1>Não foi possível abrir suas notas</h1>
      <p>{problem ?? 'O armazenamento de notas deste navegador não respondeu.'}</p>
      <p>
        O editor está pausado para evitar que suas notas sejam substituídas. Feche outras
        abas ou janelas do app e tente novamente. Se o erro continuar, preserve os dados
        do aplicativo e os backups existentes.
      </p>
      <div className="notice-screen-actions">
        <button type="button" className="notice-screen-primary" onClick={() => window.location.reload()}>
          Tentar de novo
        </button>
        {!problem && (
          <button type="button" className="notice-screen-secondary" onClick={startFresh}>
            Começar um espaço novo
          </button>
        )}
      </div>
    </main>
  );
}
