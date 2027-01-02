// Signing in with Google, for the tests: the PC's own server, a pretend Google that answers it,
// and the person who picks the account. Nothing leaves this computer.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.PORE_NO_OPEN_BROWSER = '1';
const { handleGoogleAuthRoute } = await import('../google-auth.mjs');

/** Two registrations of the app at Google: the one it comes with, and the one a person made. */
export const APP = { id: 'do-app.apps.googleusercontent.com', secret: 'segredo-do-app' };
export const MINE = { id: 'da-pessoa.apps.googleusercontent.com', secret: 'segredo-da-pessoa' };

/** The file Google gives to download when the app is registered. */
export const download = ({ id, secret }, kind = 'installed') => JSON.stringify({
  [kind]: { client_id: id, client_secret: secret, redirect_uris: ['http://localhost'] },
});

const outside = globalThis.fetch;

const DRIVE = 'https://www.googleapis.com/auth/drive.appdata';
/** What the keys and the sessions of each permission are called here, besides the Drive's. */
const CALENDAR = 'https://www.googleapis.com/auth/calendar.readonly';
const MAIL = 'https://www.googleapis.com/auth/gmail.metadata';
const NAMES = { [CALENDAR]: 'agenda', [MAIL]: 'correio' };

/** Google's side: what it knows, who is at the browser, and what was asked of it. */
function pretendGoogle() {
  const codes = new Map();
  const google = {
    clients: { [APP.id]: APP.secret, [MINE.id]: MINE.secret },
    email: 'ana@exemplo.com',
    /** Whether the person ticks the box of the Drive, when Google shows one. */
    drive: true,
    /** …and whether the person lets the calendar and the list of e-mails be read. */
    calendar: true,
    mail: true,
    /** Whether the sessions that it gave are over, as they are after a week while the app is being tested. */
    over: false,
    revoked: [],
    renewed: [],
  };
  const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  google.fetch = async (url, init) => {
    const { hostname, pathname } = new URL(url);
    if (hostname === '127.0.0.1') return outside(url, init);
    if (pathname === '/revoke') {
      google.revoked.push(new URLSearchParams(init.body).get('token'));
      return answer(200, {});
    }
    if (pathname === '/drive/v3/about') {
      if (!google.drive) return answer(403, { error: { message: 'Insufficient Permission' } });
      return answer(200, { user: { emailAddress: init.headers.Authorization.replace('Bearer de ', '') } });
    }
    if (pathname === '/calendar/v3/calendars/primary') {
      return answer(200, { id: init.headers.Authorization.replace('Bearer agenda de ', '') });
    }
    if (hostname + pathname === 'gmail.googleapis.com/gmail/v1/users/me/profile') {
      return answer(200, { emailAddress: init.headers.Authorization.replace('Bearer correio de ', '') });
    }
    assert.equal(hostname + pathname, 'oauth2.googleapis.com/token');
    const ask = Object.fromEntries(new URLSearchParams(init.body));
    if (google.clients[ask.client_id] !== ask.client_secret) {
      return answer(401, { error: 'invalid_client', error_description: 'The OAuth client was not found.' });
    }
    if (ask.grant_type === 'refresh_token') {
      google.renewed.push(ask.client_id);
      // A session belongs to the registration that opened it.
      const [, what, whose] = /^(sessao|agenda|correio) de (.*)$/.exec(ask.refresh_token) ?? [];
      if (google.over || whose !== ask.client_id) return answer(400, { error: 'invalid_grant' });
      return answer(200, { access_token: what === 'sessao' ? 'renovado' : `${what} de novo`, expires_in: 3600 });
    }
    const asked = codes.get(ask.code);
    assert.equal(createHash('sha256').update(ask.code_verifier).digest('base64url'), asked.code_challenge);
    assert.equal(ask.redirect_uri, asked.redirect_uri);
    const scopes = asked.scope.split(' ')
      .filter((scope) => (google.drive || scope !== DRIVE) && (google.calendar || scope !== CALENDAR) && (google.mail || scope !== MAIL));
    // Each key opens only what it was asked for.
    const name = NAMES[asked.scope];
    const proof = scopes.includes('openid')
      && { id_token: `x.${Buffer.from(JSON.stringify({ aud: ask.client_id, email: google.email, nonce: asked.nonce })).toString('base64url')}.x` };
    return answer(200, {
      access_token: `${name ? `${name} ` : ''}de ${google.email}`,
      expires_in: 3600,
      refresh_token: `${name ?? 'sessao'} de ${ask.client_id}`,
      scope: scopes.join(' '),
      ...proof,
    });
  };
  /** The person picks the account and says yes: the browser goes back to the PC. Tells what was asked. */
  google.sayYes = async (authUrl) => {
    const asked = Object.fromEntries(new URL(authUrl).searchParams);
    codes.set('codigo', asked);
    await outside(`${asked.redirect_uri}/?code=codigo&state=${asked.state}`);
    return asked;
  };
  return google;
}

/** The PC's server with nothing but the sign-in, a vault of its own, and a Google to talk to. */
export async function startPc() {
  const folder = mkdtempSync(join(tmpdir(), 'pore-google-'));
  const vault = join(folder, 'vault');
  const google = pretendGoogle();
  process.env.PORE_GOOGLE_CLIENT_FILE = join(folder, 'google-client.json');
  globalThis.fetch = google.fetch;

  const read = async (req) => {
    let text = '';
    for await (const chunk of req) text += chunk;
    return JSON.parse(text || '{}');
  };
  const send = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
  const server = createServer((req, res) => handleGoogleAuthRoute(req, res, new URL(req.url, 'http://127.0.0.1'), read, send, vault));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${server.address().port}`;

  /** What the page asks of the server, by the name of the route. */
  const call = async (path, body) => {
    const res = await outside(`${url}/__pore_google/${path}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
    return { status: res.status, ...(await res.json()) };
  };
  return {
    google, folder, vault, url, call,
    /** The registration that comes inside the installed app. */
    ship: (client) => writeFileSync(process.env.PORE_GOOGLE_CLIENT_FILE, download(client)),
    async close() {
      await call('cancel', {});
      globalThis.fetch = outside;
      server.close();
      server.closeAllConnections();
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
