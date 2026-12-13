import { Component, type ReactNode } from 'react';

export class PageBoundary extends Component<{ children: ReactNode; onExport: () => void }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    // Never send exception details or the note body to an external service.
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <section role="alert" style={{ maxWidth: 460, margin: '8vh auto', padding: 20 }}>
        <h2>Não foi possível exibir a página</h2>
        <p>Você pode abrir outra página na barra lateral ou exportar uma cópia do espaço.</p>
        <div className="backup-confirm-actions">
          <button type="button" className="spec-chip" onClick={this.props.onExport}>Exportar backup</button>
          <button type="button" className="primary-mono-btn" onClick={() => this.setState({ failed: false })}>
            Tentar novamente
          </button>
        </div>
      </section>
    );
  }
}
