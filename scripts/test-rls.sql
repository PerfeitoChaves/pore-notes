-- Real PostgreSQL integration test for supabase/schema.sql & RLS policies.
-- Executed in CI against a clean ephemeral PostgreSQL 16 database (never production).

\set ON_ERROR_STOP on

-- 1. Create minimal Supabase auth/role scaffolding matching hosted Supabase.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    CREATE PUBLICATION supabase_realtime;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY,
  email text
);

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

GRANT USAGE ON SCHEMA public TO anon, authenticated;
GRANT USAGE ON SCHEMA auth TO anon, authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO anon, authenticated;

INSERT INTO auth.users (id, email) VALUES
  ('11111111-1111-1111-1111-111111111111', 'alice@example.test'),
  ('22222222-2222-2222-2222-222222222222', 'bob@example.test')
ON CONFLICT (id) DO NOTHING;

-- 2. Apply production schema TWICE to prove idempotency.
\i supabase/schema.sql
\i supabase/schema.sql

-- 3. Verify anon role is completely blocked from pore_notes & pore_state.
BEGIN;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM public.pore_notes;
    RAISE EXCEPTION 'FAIL: anon should NOT be able to SELECT pore_notes';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
  BEGIN
    PERFORM * FROM public.pore_state;
    RAISE EXCEPTION 'FAIL: anon should NOT be able to SELECT pore_state';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
COMMIT;

-- 4. Verify User A (Alice) can CRUD her own rows & constraints enforce 2MB/1MB limits.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

INSERT INTO public.pore_notes (user_id, id, title, content, page_type, content_hash, created_at, updated_at)
VALUES ('11111111-1111-1111-1111-111111111111', 'note-1', 'Alice Secret', 'private text', 'note', 'hash1', 1000, 1000);

INSERT INTO public.pore_notes (user_id, id, title, content, page_type, content_hash, created_at, updated_at)
VALUES ('11111111-1111-1111-1111-111111111111', 'event-wedding-1', 'Nosso Casamento', '{"version":1,"preset":"wedding","eventDate":"2027-06-12","vendors":[],"milestones":[],"dates":[],"schedule":[],"guests":[]}', 'events', 'hashev1', 1000, 1000);

INSERT INTO public.pore_state (user_id, key, payload, content_hash, updated_at)
VALUES ('11111111-1111-1111-1111-111111111111', 'workspace', '{"ok":true}'::jsonb, 'hstate', 1000);

-- Reject > 2 MB content
DO $$
BEGIN
  BEGIN
    INSERT INTO public.pore_notes (user_id, id, title, content, page_type, content_hash, created_at, updated_at)
    VALUES ('11111111-1111-1111-1111-111111111111', 'note-big', 'Too Big', repeat('x', 2097153), 'note', 'hbig', 1000, 1000);
    RAISE EXCEPTION 'FAIL: 2 MB constraint did not reject oversized content';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END $$;

-- Reject invalid pore_state.key
DO $$
BEGIN
  BEGIN
    INSERT INTO public.pore_state (user_id, key, payload, content_hash, updated_at)
    VALUES ('11111111-1111-1111-1111-111111111111', 'invalid_key', '{}'::jsonb, 'hbad', 1000);
    RAISE EXCEPTION 'FAIL: pore_state key CHECK did not reject invalid key';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END $$;

-- Reject > 1 MB pore_state payload
DO $$
BEGIN
  BEGIN
    INSERT INTO public.pore_state (user_id, key, payload, content_hash, updated_at)
    VALUES ('11111111-1111-1111-1111-111111111111', 'prefs', jsonb_build_object('blob', repeat('a', 1048577)), 'hbigs', 1000);
    RAISE EXCEPTION 'FAIL: 1 MB state constraint did not reject oversized payload';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;
END $$;
COMMIT;

-- 5. Verify User B (Bob) sees ZERO rows from Alice and cannot hijack or mutate them.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);

DO $$
DECLARE
  notes_cnt int;
  state_cnt int;
  upd_cnt int;
  del_cnt int;
BEGIN
  SELECT count(*) INTO notes_cnt FROM public.pore_notes;
  SELECT count(*) INTO state_cnt FROM public.pore_state;
  IF notes_cnt <> 0 OR state_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: Bob saw Alice rows (notes=%, state=%)', notes_cnt, state_cnt;
  END IF;

  UPDATE public.pore_notes SET title = 'Hacked' WHERE id = 'note-1';
  GET DIAGNOSTICS upd_cnt = ROW_COUNT;
  IF upd_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: Bob updated Alice note';
  END IF;

  DELETE FROM public.pore_notes WHERE id = 'note-1';
  GET DIAGNOSTICS del_cnt = ROW_COUNT;
  IF del_cnt <> 0 THEN
    RAISE EXCEPTION 'FAIL: Bob deleted Alice note';
  END IF;

  BEGIN
    INSERT INTO public.pore_notes (user_id, id, title, content, page_type, content_hash, created_at, updated_at)
    VALUES ('11111111-1111-1111-1111-111111111111', 'spoof', 'Spoofed', 'bad', 'note', 'hspoof', 1000, 1000);
    RAISE EXCEPTION 'FAIL: Bob spoofed Alice user_id on INSERT';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
COMMIT;

-- 6. One person cannot fill the database, and who is over the limit can still shrink.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
DO $$
DECLARE
  bob uuid := '22222222-2222-2222-2222-222222222222';
BEGIN
  INSERT INTO public.pore_notes (user_id, id, content, content_hash, created_at, updated_at)
  SELECT bob, 'big-' || i, repeat('x', 2000000), 'h', 1, 1 FROM generate_series(1, 10) i;
  BEGIN
    INSERT INTO public.pore_notes (user_id, id, content, content_hash, created_at, updated_at)
    VALUES (bob, 'one-too-many', repeat('x', 2000000), 'h', 1, 1);
    RAISE EXCEPTION 'FAIL: the quota let 22 MB in';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'pore_quota_exceeded' THEN RAISE; END IF;
  END;
  -- As the app writes: insert, or update what is there.
  BEGIN
    INSERT INTO public.pore_notes (user_id, id, content, content_hash, created_at, updated_at)
    SELECT bob, 'small-' || i, repeat('x', 100), 'h', 1, 1 FROM generate_series(1, 20000) i
    ON CONFLICT (user_id, id) DO UPDATE SET content = excluded.content;
    RAISE EXCEPTION 'FAIL: the quota let 20 thousand pages in';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'pore_quota_exceeded' THEN RAISE; END IF;
  END;
END $$;
COMMIT;
-- Over the limit without going through the check, as if the limit had been lowered.
INSERT INTO public.pore_notes (user_id, id, content, content_hash, created_at, updated_at)
VALUES ('22222222-2222-2222-2222-222222222222', 'over', repeat('x', 2000000), 'h', 1, 1);
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
UPDATE public.pore_notes SET content = '', deleted_at = 2 WHERE id = 'big-1';
COMMIT;

-- 7. Deleting the account takes all of it, and nothing of anyone else.
BEGIN;
SET LOCAL ROLE anon;
DO $$
BEGIN
  BEGIN
    PERFORM public.pore_delete_account();
    RAISE EXCEPTION 'FAIL: anon could call pore_delete_account';
  EXCEPTION WHEN insufficient_privilege THEN
    NULL;
  END;
END $$;
COMMIT;
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
SELECT public.pore_delete_account();
COMMIT;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth.users WHERE email = 'bob@example.test')
    OR EXISTS (SELECT 1 FROM public.pore_notes WHERE user_id = '22222222-2222-2222-2222-222222222222') THEN
    RAISE EXCEPTION 'FAIL: something of Bob was left behind';
  END IF;
  IF (SELECT count(*) FROM public.pore_notes WHERE user_id = '11111111-1111-1111-1111-111111111111') <> 2 THEN
    RAISE EXCEPTION 'FAIL: deleting Bob touched Alice';
  END IF;
END $$;

SELECT 'RLS & schema constraints verified successfully.' AS result;
