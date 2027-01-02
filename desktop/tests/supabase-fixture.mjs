// A pretend Supabase for the tests. It answers as the real one does: who the token belongs to only
// sees their own rows, a page has at most 1000, and what was not asked for does not come.
// `fetch` is for the tests without a browser; `serve` puts the same thing on a local address.
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

export const KEY = 'sb_publishable_ci_local_mock_value_only';
const PAGE = 1000;

export function pretendSupabase() {
  const db = {
    /** email → id */
    users: new Map(),
    /** `user/id` → row, and `user/key` → row */
    notes: new Map(),
    states: new Map(),
    /** What was asked, as `METHOD /path?query`, and how much text went out. */
    asked: [],
    sent: 0,
    newUsers: true,
    google: true,
    /** Who the person picks at Google when the browser goes there. */
    email: 'ana@exemplo.com',
    codes: new Map(),
    /** What another device does right before the next write gets here. Called once. */
    meanwhile: null,
  };
  const json = (status, body, headers = {}) =>
    new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

  const enter = (email) => {
    if (!db.users.has(email)) {
      if (!db.newUsers) return json(422, { code: 422, error_code: 'signup_disabled', msg: 'Signups not allowed for this instance' });
      db.users.set(email, `00000000-0000-4000-8000-${createHash('sha1').update(email).digest('hex').slice(0, 12)}`);
    }
    return json(200, {
      access_token: `token de ${email}`, refresh_token: `volta de ${email}`, expires_in: 3600, token_type: 'bearer',
      user: { id: db.users.get(email), email },
    });
  };

  /** What `select`, `order`, `limit` and the filters leave of these rows. */
  const query = (rows, params) => {
    let left = rows;
    for (const [column, test] of params) {
      if (['select', 'order', 'limit', 'on_conflict'].includes(column)) continue;
      if (test.startsWith('eq.')) left = left.filter((r) => String(r[column]) === test.slice(3));
      else if (test === 'is.null') left = left.filter((r) => r[column] == null);
      else if (test.startsWith('gt.')) left = left.filter((r) => String(r[column]) > test.slice(3));
      else if (test.startsWith('in.(')) {
        const wanted = new Set(JSON.parse(`[${test.slice(4, -1)}]`));
        left = left.filter((r) => wanted.has(r[column]));
      } else throw new Error(`filter the pretend Supabase does not know: ${column}=${test}`);
    }
    const total = left.length;
    const order = params.get('order')?.split('.')[0];
    if (order) left = [...left].sort((a, b) => (a[order] < b[order] ? -1 : 1));
    left = left.slice(0, Math.min(PAGE, Number(params.get('limit') ?? PAGE)));
    const columns = params.get('select')?.split(',');
    if (columns && columns[0] !== '*') left = left.map((r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? null])));
    return { left, total };
  };

  db.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    const body = init.body ? JSON.parse(init.body) : null;
    db.asked.push(`${method} ${decodeURIComponent(url.pathname + url.search)}`);

    if (url.pathname === '/auth/v1/settings') return json(200, { external: { google: db.google, email: true } });
    if (url.pathname === '/auth/v1/token') {
      const grant = url.searchParams.get('grant_type');
      if (grant === 'refresh_token') return enter(body.refresh_token.replace('volta de ', ''));
      if (grant === 'password') return enter(body.email);
      if (!db.google) return json(400, { error_code: 'provider_disabled', msg: 'Provider (issuer "https://accounts.google.com") is not enabled' });
      if (grant === 'id_token') {
        const { email, nonce } = JSON.parse(Buffer.from(body.id_token.split('.')[1], 'base64url'));
        const hashed = createHash('sha256').update(body.nonce ?? '').digest('hex');
        return nonce === hashed ? enter(email) : json(400, { msg: 'Nonces mismatch' });
      }
      if (grant === 'pkce') {
        const code = db.codes.get(body.auth_code);
        db.codes.delete(body.auth_code);
        const proof = createHash('sha256').update(body.code_verifier ?? '').digest('base64url');
        if (!code || code.challenge !== proof) return json(400, { msg: 'code challenge does not match previously saved code verifier' });
        const entered = enter(code.email);
        if (!entered.ok) return entered;
        const res = await entered.json();
        return json(200, { ...res, provider_token: `de ${code.email}` });
      }
    }
    const email = headers.get('Authorization')?.replace('Bearer token de ', '');
    const me = db.users.get(email);
    if (url.pathname === '/auth/v1/logout') return json(204);
    if (!me) return json(401, { message: 'JWT expired' });
    if (url.pathname === '/rest/v1/rpc/pore_delete_account') {
      db.users.delete(email);
      for (const table of [db.notes, db.states]) for (const [k, r] of table) if (r.user_id === me) table.delete(k);
      return json(204);
    }

    if (method !== 'GET' && db.meanwhile) {
      const other = db.meanwhile;
      db.meanwhile = null;
      await other();
    }
    const [table, key] = { '/rest/v1/pore_notes': [db.notes, 'id'], '/rest/v1/pore_state': [db.states, 'key'] }[url.pathname] ?? [];
    if (!table) return json(404, { message: `no ${url.pathname}` });
    const mine = [...table.values()].filter((r) => r.user_id === me);
    if (method === 'GET') {
      const { left, total } = query(mine, url.searchParams);
      const res = json(200, left, { 'Content-Range': `${left.length ? `0-${left.length - 1}` : '*'}/${/count=exact/.test(headers.get('Prefer') ?? '') ? total : '*'}` });
      db.sent += JSON.stringify(left).length;
      return res;
    }
    const prefer = headers.get('Prefer') ?? '';
    /** The rows that were written, for who asks for them. */
    const wrote = (status, rows) => {
      if (!prefer.includes('return=representation')) return json(status === 201 ? 201 : 204, null);
      return json(status, query(rows, new URLSearchParams({ select: url.searchParams.get('select') ?? '*' })).left);
    };
    /** What Postgres does not take. One bad row and none of the request goes in. */
    const refusal = (rows) => {
      if (/\\u0000/.test(JSON.stringify(rows).replaceAll('\\\\', ''))) {
        return json(400, { code: '22P05', message: 'unsupported Unicode escape sequence' });
      }
      if (rows.some((r) => Buffer.byteLength(r.content ?? '') > 2 * 1024 * 1024)) {
        return json(400, { code: '23514', message: 'new row for relation "pore_notes" violates check constraint "pore_notes_text_size_cap"' });
      }
      return rows.some((r) => db.refuses?.(r)) ? json(400, { code: 'P0001', message: 'pore_quota_exceeded' }) : null;
    };
    if (method === 'POST') {
      const rows = [body].flat();
      if (rows.some((row) => row.user_id !== me)) return json(403, { message: 'new row violates row-level security policy' });
      const refused = refusal(rows);
      if (refused) return refused;
      const taken = rows.filter((row) => table.has(`${me}/${row[key]}`));
      if (taken.length && !/resolution=(merge|ignore)-duplicates/.test(prefer)) return json(409, { code: '23505', message: 'duplicate key value' });
      const fresh = prefer.includes('ignore-duplicates') ? rows.filter((row) => !taken.includes(row)) : rows;
      for (const row of fresh) table.set(`${me}/${row[key]}`, { deleted_at: null, ...row });
      return wrote(201, fresh);
    }
    if (method === 'PATCH') {
      const filters = [...url.searchParams].filter(([name]) => name !== 'select');
      const rows = query(mine, new URLSearchParams(filters)).left.map((row) => ({ ...row, ...body }));
      const refused = refusal(rows);
      if (refused) return refused;
      for (const row of rows) table.set(`${me}/${row[key]}`, row);
      return wrote(200, rows);
    }
    return json(405, { message: method });
  };

  /** The rows of one person that are not deleted. */
  db.of = (email) => [...db.notes.values()].filter((r) => r.user_id === db.users.get(email) && r.deleted_at == null);

  db.serve = async (t) => {
    const server = createServer(async (req, res) => {
      const cors = {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': '*',
        'Access-Control-Allow-Headers': 'authorization, apikey, content-type, prefer', 'Access-Control-Expose-Headers': 'Content-Range',
      };
      if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
      const url = new URL(req.url, db.url);
      // The browser itself comes here, and Google and the person's choice are behind it.
      if (url.pathname === '/auth/v1/authorize') {
        const q = url.searchParams;
        db.asked.push(`GET ${decodeURIComponent(req.url)}`);
        const back = new URL(q.get('redirect_to'));
        if (db.email) {
          const code = `codigo-${db.codes.size + 1}`;
          db.codes.set(code, { email: db.email, challenge: q.get('code_challenge') });
          back.searchParams.set('code', code);
        } else {
          back.searchParams.set('error', 'access_denied');
          back.searchParams.set('error_description', 'The user denied the request');
        }
        return res.writeHead(302, { Location: String(back) }).end();
      }
      let body = '';
      for await (const chunk of req) body += chunk;
      const answer = await db.fetch(url, { method: req.method, headers: req.headers, body: body || undefined });
      res.writeHead(answer.status, { ...Object.fromEntries(answer.headers), ...cors }).end(await answer.text());
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    db.url = `http://127.0.0.1:${server.address().port}`;
    return db.url;
  };
  return db;
}
