import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SUPABASE_SCHEMA_SQL } from '../src/lib/supabaseSchema.ts';
import {
  MAX_TEXT_CONTENT_BYTES,
  computeNoteSyncHash,
  disableSupabaseSync,
  isValidSupabaseUrl,
  loadSupabaseSession,
  loadSupabaseState,
  noteToSupabaseRow,
  signInWithSupabase,
  supabaseRowToNote,
  syncWithSupabase,
  validateSupabaseAnonKey,
  type SupabaseNoteRow,
  type SupabaseStateRow,
} from '../src/lib/supabaseSync.ts';
import type { SyncAdapter } from '../src/lib/driveSync.ts';
import { createDefaultEventsData, serializeEventsData } from '../src/lib/events.ts';
import type { Note, WorkspaceStructure } from '../src/types/note.ts';

function installMemoryStorage() {
  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.signature_placeholder`;
}

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: 'n1',
    title: 'Nota de teste',
    content: 'Texto simples com ![img](pore-media://img_1)',
    pageType: 'note',
    folderId: null,
    parentId: null,
    pinned: false,
    archived: false,
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
    ...overrides,
  };
}

const normalizeNoteStub: SyncAdapter['normalize'] = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || !r.id) return null;
  return {
    ...(r as unknown as Note),
    id: r.id,
    title: typeof r.title === 'string' ? r.title : '',
    content: typeof r.content === 'string' ? r.content : '',
    createdAt: Number(r.createdAt) || 0,
    updatedAt: Number(r.updatedAt) || 0,
  };
};

const normalizeStructureStub: SyncAdapter['normalizeStructure'] = (raw) => {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<WorkspaceStructure>;
  return {
    folders: Array.isArray(r.folders) ? r.folders : [],
    categories: Array.isArray(r.categories) ? r.categories : [],
  };
};

describe('Supabase schema and config guardrails', () => {
  it('keeps supabase/schema.sql and SUPABASE_SCHEMA_SQL in exact sync with RLS enabled', () => {
    const diskSql = readFileSync(
      fileURLToPath(new URL('../supabase/schema.sql', import.meta.url)),
      'utf8',
    );
    assert.equal(
      SUPABASE_SCHEMA_SQL.replace(/\r\n/g, '\n').trim(),
      diskSql.replace(/\r\n/g, '\n').trim(),
    );
    assert.match(diskSql, /enable row level security/i);
    assert.match(diskSql, /to authenticated/i);
    assert.match(diskSql, /\(select auth\.uid\(\)\)\s*=\s*user_id/i);
    assert.match(diskSql, /revoke all on public\.pore_notes from anon, authenticated, public/i);
    assert.match(diskSql, /revoke all on public\.pore_state from anon, authenticated, public/i);
    assert.match(diskSql, /grant select, insert, update, delete on public\.pore_notes to authenticated/i);
    assert.match(diskSql, /pore_notes_text_size_cap/i);
  });

  it('validates Supabase URLs and refuses service_role or sb_secret keys', () => {
    assert.equal(isValidSupabaseUrl('https://abcdef.supabase.co'), true);
    assert.equal(isValidSupabaseUrl('https://abcdef.supabase.co/'), true);
    assert.equal(isValidSupabaseUrl('http://localhost:54321'), true);
    assert.equal(isValidSupabaseUrl('http://evil.example.com'), false);
    assert.equal(isValidSupabaseUrl('javascript:alert(1)'), false);

    const anonJwt = makeFakeJwt({ role: 'anon', iss: 'supabase' });
    const serviceJwt = makeFakeJwt({ role: 'service_role', iss: 'supabase' });
    assert.equal(validateSupabaseAnonKey(anonJwt).ok, true);
    assert.equal(validateSupabaseAnonKey('sb_publishable_1234567890abcdef12345').ok, true);

    const secretCheck = validateSupabaseAnonKey('sb_secret_1234567890abcdef12345');
    assert.equal(secretCheck.ok, false);
    const serviceCheck = validateSupabaseAnonKey(serviceJwt);
    assert.equal(serviceCheck.ok, false);
  });

  it('round-trips text, structured pages, and PIN-locked notes while enforcing the 2 MB text cap', () => {
    const lockedNote = makeNote({
      id: 'locked_1',
      title: 'Privada',
      content: '',
      lock: { v: 'aes-gcm', salt: 'abc', iv: 'def', ciphertext: 'cipher_payload' },
    });
    const hash = computeNoteSyncHash(lockedNote, normalizeNoteStub);
    const row = noteToSupabaseRow(lockedNote, 'user-1', hash);
    const back = supabaseRowToNote(row, normalizeNoteStub);
    assert.ok(back);
    assert.equal(back.id, 'locked_1');
    assert.deepEqual(back.lock, lockedNote.lock);

    const weddingContent = serializeEventsData(createDefaultEventsData('wedding', '2027-06-12', '2026-12-28'));
    const weddingNote = makeNote({
      id: 'event_wedding_1',
      title: 'Nosso Casamento',
      pageType: 'events',
      content: weddingContent,
    });
    const weddingHash = computeNoteSyncHash(weddingNote, normalizeNoteStub);
    const weddingRow = noteToSupabaseRow(weddingNote, 'user-1', weddingHash);
    assert.equal(weddingRow.page_type, 'events');
    assert.ok(Buffer.byteLength(weddingRow.content, 'utf8') < MAX_TEXT_CONTENT_BYTES);
    const weddingBack = supabaseRowToNote(weddingRow, normalizeNoteStub);
    assert.ok(weddingBack);
    assert.equal(weddingBack.pageType, 'events');
    assert.equal(weddingBack.content, weddingContent);

    const huge = makeNote({ content: 'a'.repeat(MAX_TEXT_CONTENT_BYTES + 10) });
    assert.throws(
      () => noteToSupabaseRow(huge, 'user-1', 'h'),
      /excede 2 MB/,
    );
  });
});

describe('Supabase two-way text sync engine (mocked GoTrue + PostgREST)', () => {
  const SUPABASE_URL = 'https://demo.supabase.co';
  const ANON_KEY = makeFakeJwt({ role: 'anon', iss: 'supabase' });
  const USER_ID = '11111111-2222-3333-4444-555555555555';

  let remoteNotes: Map<string, SupabaseNoteRow>;
  let remoteStates: Map<string, SupabaseStateRow>;

  beforeEach(() => {
    installMemoryStorage();
    remoteNotes = new Map();
    remoteStates = new Map();
  });

  function createMockFetch(): typeof fetch {
    return (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(typeof input === 'string' ? input : input.toString());
      const method = (init?.method ?? 'GET').toUpperCase();
      const bodyStr = typeof init?.body === 'string' ? init.body : '';

      if (url.pathname === '/auth/v1/token' && method === 'POST') {
        return new Response(
          JSON.stringify({
            access_token: 'access-tok-1',
            refresh_token: 'refresh-tok-1',
            expires_in: 3600,
            user: { id: USER_ID, email: 'user@example.com' },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (url.pathname === '/auth/v1/logout' && method === 'POST') {
        return new Response(null, { status: 204 });
      }

      if (url.pathname === '/rest/v1/pore_notes') {
        if (method === 'GET') {
          return new Response(JSON.stringify(Array.from(remoteNotes.values())), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (method === 'POST') {
          const rows = JSON.parse(bodyStr) as SupabaseNoteRow[];
          for (const r of rows) remoteNotes.set(r.id, r);
          return new Response('', { status: 201 });
        }
        if (method === 'PATCH') {
          const idParam = url.searchParams.get('id')?.replace(/^eq\./, '') ?? '';
          const patch = JSON.parse(bodyStr) as Partial<SupabaseNoteRow>;
          const existing = remoteNotes.get(idParam);
          if (existing) remoteNotes.set(idParam, { ...existing, ...patch });
          return new Response(null, { status: 204 });
        }
      }

      if (url.pathname === '/rest/v1/pore_state') {
        if (method === 'GET') {
          return new Response(JSON.stringify(Array.from(remoteStates.values())), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (method === 'POST') {
          const row = JSON.parse(bodyStr) as SupabaseStateRow;
          remoteStates.set(row.key, row);
          return new Response('', { status: 201 });
        }
      }

      return new Response(JSON.stringify({ message: `Unhandled ${method} ${url.pathname}` }), {
        status: 404,
      });
    }) as typeof fetch;
  }

  it('signs in, uploads text notes, pulls remote updates, resolves conflicts, and syncs tombstones', async () => {
    const mockFetch = createMockFetch();
    const session = await signInWithSupabase(
      { url: SUPABASE_URL, anonKey: ANON_KEY },
      'user@example.com',
      'senha123',
      mockFetch,
    );
    assert.equal(session.userId, USER_ID);
    assert.equal(loadSupabaseSession()?.email, 'user@example.com');

    let localNotes: Note[] = [
      makeNote({ id: 'n_local', title: 'Local', content: 'Escrito no PC', updatedAt: 1000 }),
    ];
    let localStructure: WorkspaceStructure = { folders: [], categories: [] };
    const conflictCopies: Array<{ note: Note; side?: string }> = [];

    const adapter: SyncAdapter = {
      getSnapshot: async () => ({ notes: [...localNotes], structure: localStructure }),
      apply: async ({ upserts, deletes, structure }) => {
        const map = new Map(localNotes.map((n) => [n.id, n]));
        for (const id of deletes) map.delete(id);
        for (const n of upserts) map.set(n.id, n);
        localNotes = Array.from(map.values());
        if (structure) localStructure = structure;
      },
      keepConflictCopy: async (note, meta) => {
        conflictCopies.push({ note, side: meta?.side });
      },
      normalize: normalizeNoteStub,
      normalizeStructure: normalizeStructureStub,
    };

    // Pass 1: upload local note + receive remote-only note
    const remoteOnly = makeNote({
      id: 'n_phone',
      title: 'Celular',
      content: 'Anotado no celular',
      updatedAt: 2000,
    });
    const remoteOnlyHash = computeNoteSyncHash(remoteOnly, normalizeNoteStub);
    remoteNotes.set(remoteOnly.id, noteToSupabaseRow(remoteOnly, USER_ID, remoteOnlyHash));

    const r1 = await syncWithSupabase(adapter, { fetchImpl: mockFetch });
    assert.equal(r1.uploaded, 1);
    assert.equal(r1.downloaded, 1);
    assert.equal(remoteNotes.has('n_local'), true);
    assert.equal(localNotes.some((n) => n.id === 'n_phone'), true);

    // Pass 2: simultaneous conflict on n_local (remote newer -> remote wins, local saved to conflict history)
    localNotes = localNotes.map((n) =>
      n.id === 'n_local' ? { ...n, content: 'Edição PC', updatedAt: 3000 } : n,
    );
    const remoteNewer = makeNote({
      id: 'n_local',
      title: 'Local',
      content: 'Edição Celular mais recente',
      updatedAt: 4000,
    });
    const remoteNewerHash = computeNoteSyncHash(remoteNewer, normalizeNoteStub);
    remoteNotes.set('n_local', noteToSupabaseRow(remoteNewer, USER_ID, remoteNewerHash));

    const r2 = await syncWithSupabase(adapter, { fetchImpl: mockFetch });
    assert.equal(r2.conflicts, 1);
    assert.equal(r2.downloaded, 1);
    assert.equal(conflictCopies.length, 1);
    assert.equal(conflictCopies[0].note.content, 'Edição PC');
    assert.equal(localNotes.find((n) => n.id === 'n_local')?.content, 'Edição Celular mais recente');

    // Pass 3: delete n_phone locally -> writes remote tombstone
    localNotes = localNotes.filter((n) => n.id !== 'n_phone');
    const r3 = await syncWithSupabase(adapter, { fetchImpl: mockFetch });
    assert.equal(r3.deletedRemote, 1);
    assert.ok(remoteNotes.get('n_phone')?.deleted_at);

    // Pass 4: remote tombstone on n_local -> removes local copy
    const existingLocalRow = remoteNotes.get('n_local')!;
    remoteNotes.set('n_local', { ...existingLocalRow, deleted_at: 5000, content_hash: '' });
    const r4 = await syncWithSupabase(adapter, { fetchImpl: mockFetch });
    assert.equal(r4.deletedLocal, 1);
    assert.equal(localNotes.some((n) => n.id === 'n_local'), false);

    // Disconnect clears session & disables sync
    await disableSupabaseSync(mockFetch);
    assert.equal(loadSupabaseSession(), null);
    assert.equal(loadSupabaseState().enabled, false);
  });
});
