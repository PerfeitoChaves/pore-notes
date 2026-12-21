import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';

// The log lives in localStorage and announces changes on window: give it both.
const store = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
  },
  window: Object.assign(new EventTarget(), { innerWidth: 400, innerHeight: 800, devicePixelRatio: 2 }),
});

const { buildDiagnosticsReport, clearDiagnostics, logDiagnostic, readDiagnostics, redact } = await import(
  '../src/lib/diagnostics.ts'
);

describe('diagnostics', () => {
  beforeEach(() => store.clear());

  it('keeps e-mails and tokens out of the log', () => {
    assert.equal(redact('falhou para ana.silva+x@gmail.com'), 'falhou para [e-mail]');
    assert.equal(redact('Authorization: Bearer abc.def-123'), 'Authorization: [token]');
    assert.equal(redact('token ya29.a0AfB_byC'), 'token [token]');
    assert.equal(redact('id ' + 'a'.repeat(48)), 'id [id]');
    logDiagnostic('error', 'auth', 'conta joao@exemplo.com recusada');
    assert.equal(readDiagnostics()[0].message, 'conta [e-mail] recusada');
  });

  it('counts a repeated failure instead of filling the log with it', () => {
    for (let i = 0; i < 5; i += 1) logDiagnostic('error', 'sync', 'Sem internet');
    logDiagnostic('info', 'sync', 'Sync: 1 enviadas');
    const entries = readDiagnostics();
    assert.equal(entries.length, 2);
    assert.equal(entries[0].message, 'Sem internet (×5)');
  });

  it('keeps only the latest 200 entries', () => {
    for (let i = 0; i < 230; i += 1) logDiagnostic('warn', 'app', `erro ${i}`);
    const entries = readDiagnostics();
    assert.equal(entries.length, 200);
    assert.equal(entries[0].message, 'erro 30');
    assert.equal(entries[199].message, 'erro 229');
  });

  it('survives a corrupt store and can be cleared', () => {
    store.set('pore.diagnostics.v1', '{not json');
    assert.deepEqual(readDiagnostics(), []);
    logDiagnostic('error', 'save', 'Falha ao gravar');
    assert.equal(readDiagnostics().length, 1);
    clearDiagnostics();
    assert.deepEqual(readDiagnostics(), []);
  });

  it('exports the entries with the context passed in', () => {
    logDiagnostic('error', 'sync', 'HTTP 403');
    const report = JSON.parse(buildDiagnosticsReport({ drive: { enabled: true } }));
    assert.equal(report.drive.enabled, true);
    assert.equal(report.entries.length, 1);
    assert.equal(report.entries[0].message, 'HTTP 403');
    assert.ok(report.entries[0].at);
  });
});
