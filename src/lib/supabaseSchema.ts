/**
 * SQL idempotente para criar as tabelas de sincronização de textos do pore. no Supabase,
 * com Row Level Security (RLS) estrito por usuário, trava de tamanho (apenas textos) e Realtime.
 * Mantido em sincronia com `supabase/schema.sql`.
 */
export const SUPABASE_SCHEMA_SQL = `-- pore. — Sincronização de textos via Supabase
-- Imagens, PDFs, EPUBs e áudios continuam sincronizados pelo Google Drive.
-- Execute este script no SQL Editor do seu projeto Supabase (pode reexecutar com segurança).

create table if not exists public.pore_notes (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  title text not null default '',
  content text not null default '',
  page_type text not null default 'note',
  meta jsonb not null default '{}'::jsonb,
  content_hash text not null,
  created_at bigint not null,
  updated_at bigint not null,
  deleted_at bigint,
  synced_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists pore_notes_user_synced_idx
  on public.pore_notes (user_id, synced_at desc);

create table if not exists public.pore_state (
  user_id uuid not null references auth.users (id) on delete cascade,
  key text not null check (key in ('workspace', 'study', 'prefs')),
  payload jsonb not null default '{}'::jsonb,
  content_hash text not null,
  updated_at bigint not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, key)
);

-- Trava defensiva: garante que apenas textos e metadados JSON entrem no banco (nunca binários).
alter table public.pore_notes
  drop constraint if exists pore_notes_text_size_cap;
alter table public.pore_notes
  add constraint pore_notes_text_size_cap
  check (octet_length(content) <= 2097152); -- 2 MB por página

alter table public.pore_state
  drop constraint if exists pore_state_size_cap;
alter table public.pore_state
  add constraint pore_state_size_cap
  check (octet_length(payload::text) <= 1048576); -- 1 MB por estado

-- Permissões mínimas da Data API: somente usuários autenticados acessam as tabelas.
revoke all on public.pore_notes from anon;
revoke all on public.pore_state from anon;
grant select, insert, update, delete on public.pore_notes to authenticated;
grant select, insert, update, delete on public.pore_state to authenticated;

-- Row Level Security (RLS): cada usuário autenticado lê e altera somente os próprios registros.
alter table public.pore_notes enable row level security;
alter table public.pore_state enable row level security;

drop policy if exists "pore_notes_owner_all" on public.pore_notes;
create policy "pore_notes_owner_all"
  on public.pore_notes
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "pore_state_owner_all" on public.pore_state;
create policy "pore_state_owner_all"
  on public.pore_state
  for all
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Habilita Realtime nas tabelas de texto para sincronização instantânea entre PC e celular.
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin
      alter publication supabase_realtime add table public.pore_notes;
    exception when duplicate_object then null;
    end;
    begin
      alter publication supabase_realtime add table public.pore_state;
    exception when duplicate_object then null;
    end;
  end if;
end $$;
`;
