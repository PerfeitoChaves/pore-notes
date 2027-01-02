// Signing in with Google on the PC, against a pretend Google: the app's own routes, a real
// browser return to the PC, and what is left on the disk.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { APP, download, MINE, startPc } from './google-fixture.mjs';

const MAKE_CLIENT = fileURLToPath(new URL('../google-client.mjs', import.meta.url));

let pc;
const signIn = async (body = {}) => {
  const { authUrl, flowId, error } = await pc.call('connect', body);
  assert.ok(authUrl, error);
  const asked = await pc.google.sayYes(authUrl);
  return { asked, end: await pc.call(`wait?flowId=${flowId}`) };
};
const record = () => join(pc.vault, 'google-auth.json');

describe('signing in with Google on the PC', () => {
  beforeEach(async () => {
    pc = await startPc();
  });
  afterEach(() => pc.close());

  it('asks for nothing when the app came registered', async () => {
    pc.ship(APP);
    const before = await pc.call('status');
    assert.deepEqual([before.configured, before.connected, before.ownClient, before.builtIn], [true, false, false, true]);

    const { asked, end } = await signIn({ chooseAccount: true });
    assert.equal(asked.client_id, APP.id);
    assert.deepEqual([end.status, end.connected, end.accountEmail], ['done', true, 'ana@exemplo.com']);
    assert.equal((await pc.call('token', {})).accessToken, 'de ana@exemplo.com');
    const now = await pc.call('status');
    assert.equal(now.clientId, '', 'there is nothing of the person here to show');
    assert.ok(!JSON.stringify(now).includes(APP.secret), 'the page has no use for the secret');
  });

  it('asks Google for the Drive folder alone, in one screen, and for the account', async () => {
    pc.ship(APP);
    const { asked } = await signIn({ chooseAccount: true });
    // With the e-mail among them, Google shows one more screen, with a box to tick for the Drive.
    assert.equal(asked.scope, 'https://www.googleapis.com/auth/drive.appdata');
    assert.deepEqual(asked.prompt.split(' ').sort(), ['consent', 'select_account']);
  });

  it('goes back to the same account when only the session ended', async () => {
    pc.ship(APP);
    await signIn({ chooseAccount: true });
    pc.google.clients[APP.id] = 'outra';
    assert.equal((await pc.call('token', { forceRefresh: true })).needsAuth, true);
    pc.google.clients[APP.id] = APP.secret;
    const { asked } = await signIn();
    assert.equal(asked.login_hint, 'ana@exemplo.com');
    assert.equal(asked.prompt, 'consent');
  });

  it('hands over the other account when one is chosen', async () => {
    pc.ship(APP);
    await signIn({ chooseAccount: true });
    pc.google.email = 'bia@exemplo.com';
    const { asked, end } = await signIn({ chooseAccount: true });
    assert.equal(asked.login_hint, undefined);
    assert.equal(end.accountEmail, 'bia@exemplo.com');
    assert.equal((await pc.call('token', {})).accessToken, 'de bia@exemplo.com');
  });

  it('proves who it is, once, to whoever asks for an account', async () => {
    pc.ship(APP);
    const { authUrl, flowId } = await pc.call('connect', { chooseAccount: true, nonce: 'a1'.repeat(32) });
    const asked = await pc.google.sayYes(authUrl);
    assert.deepEqual(asked.scope.split(' ').sort(), ['email', 'https://www.googleapis.com/auth/drive.appdata', 'openid']);
    const end = await pc.call(`wait?flowId=${flowId}`);
    const { email, nonce } = JSON.parse(Buffer.from(end.idToken.split('.')[1], 'base64url'));
    assert.deepEqual([end.status, end.drive, email, nonce], ['done', true, 'ana@exemplo.com', 'a1'.repeat(32)]);
    assert.equal((await pc.call(`wait?flowId=${flowId}`)).idToken, undefined);
    assert.ok(!readFileSync(record(), 'utf8').includes(end.idToken));
  });

  it('lets in whoever does not tick the Drive, and keeps nothing that opens it', async () => {
    pc.ship(APP);
    await signIn();
    pc.google.drive = false;
    pc.google.email = 'bia@exemplo.com';
    const { authUrl, flowId } = await pc.call('connect', { chooseAccount: true, nonce: 'a1'.repeat(32) });
    await pc.google.sayYes(authUrl);
    const end = await pc.call(`wait?flowId=${flowId}`);
    assert.deepEqual([end.status, end.drive, end.accountEmail], ['done', false, 'bia@exemplo.com']);
    assert.ok(end.idToken);
    assert.deepEqual([(await pc.call('status')).connected, (await pc.call('token', {})).needsAuth], [false, true]);
  });

  it('says that the registration is missing when there is none', async () => {
    assert.equal((await pc.call('status')).configured, false);
    const refused = await pc.call('connect', {});
    assert.deepEqual([refused.status, refused.code], [400, 'unregistered']);
  });

  it('says that the registration is missing when Google no longer knows it', async () => {
    pc.ship(APP);
    const { authUrl, flowId } = await pc.call('connect', {});
    delete pc.google.clients[APP.id];
    await pc.google.sayYes(authUrl);
    const end = await pc.call(`wait?flowId=${flowId}`);
    assert.deepEqual([end.status, end.code], ['error', 'unregistered']);
  });

  it('takes the file that Google gives, and uses it before the one of the app', async () => {
    pc.ship(APP);
    assert.equal((await pc.call('configure', { credentialsJson: download(MINE) })).ownClient, true);
    const { asked } = await signIn();
    assert.equal(asked.client_id, MINE.id);
    assert.equal((await pc.call('status')).clientId, MINE.id);

    // Back to the one of the app. The session was of the other.
    const back = await pc.call('configure', { builtIn: true });
    assert.deepEqual([back.ownClient, back.configured, back.connected], [false, true, false]);
    assert.equal((await signIn()).asked.client_id, APP.id);
  });

  it('refuses the file of a site, which cannot open a session on a PC', async () => {
    const refused = await pc.call('configure', { credentialsJson: download(MINE, 'web') });
    assert.equal(refused.status, 400);
    assert.match(refused.error, /computador/);
    assert.equal((await pc.call('status')).configured, false);
  });

  it('keeps working with what was set up before the app came registered', async () => {
    await pc.call('configure', { credentialsJson: download(MINE) });
    await signIn();
    pc.ship(APP);
    assert.equal((await pc.call('token', { forceRefresh: true })).accessToken, 'renovado');
    assert.deepEqual(pc.google.renewed, [MINE.id]);
    assert.equal((await pc.call('status')).ownClient, true);
  });

  it('renews the session with the registration that opened it, even after the app changes its own', async () => {
    pc.ship(APP);
    await signIn();
    pc.ship(MINE);
    assert.equal((await pc.call('token', { forceRefresh: true })).accessToken, 'renovado');
    assert.deepEqual(pc.google.renewed, [APP.id]);
    // Signing in anew is with the app's new one.
    assert.equal((await signIn()).asked.client_id, MINE.id);
  });

  it('leaves nothing behind when it is turned off', async () => {
    pc.ship(APP);
    await signIn();
    assert.equal(JSON.parse(readFileSync(record(), 'utf8')).refreshToken, `sessao de ${APP.id}`);
    const off = await pc.call('disconnect', {});
    assert.deepEqual([off.connected, off.configured, off.accountEmail], [false, true, null]);
    assert.deepEqual(pc.google.revoked, [`sessao de ${APP.id}`]);
    assert.ok(!existsSync(record()));
  });

  it('keeps the registration a person brought when it is turned off', async () => {
    await pc.call('configure', { credentialsJson: download(MINE) });
    await signIn();
    const off = await pc.call('disconnect', {});
    assert.deepEqual([off.connected, off.configured, off.clientId], [false, true, MINE.id]);
  });

  for (const { service, name, scope, refused } of [
    { service: 'calendar', name: 'agenda', scope: 'https://www.googleapis.com/auth/calendar.readonly', refused: /agenda/ },
    { service: 'mail', name: 'correio', scope: 'https://www.googleapis.com/auth/gmail.metadata', refused: /e-mails/ },
  ]) describe(`for the ${service}`, () => {
    const only = { service };
    const status = () => pc.call(`status?service=${service}`);
    const opens = async (body) => (await pc.call('token', body)).accessToken;

    it('asks only to read it, apart from the Drive, and for the same account', async () => {
      pc.ship(APP);
      await signIn({ chooseAccount: true });
      const before = readFileSync(record(), 'utf8');
      assert.equal((await status()).connected, false);

      const { asked, end } = await signIn(only);
      assert.equal(asked.scope, scope);
      assert.equal(asked.login_hint, 'ana@exemplo.com');
      assert.deepEqual([end.status, end.connected, end.accountEmail], ['done', true, 'ana@exemplo.com']);
      assert.deepEqual([await opens(only), await opens({})], [`${name} de ana@exemplo.com`, 'de ana@exemplo.com']);
      assert.equal(readFileSync(record(), 'utf8'), before, 'what opens the Drive was not touched');
      assert.equal(await opens({ ...only, forceRefresh: true }), `${name} de novo`);
      assert.equal(await opens({ forceRefresh: true }), 'renovado');
    });

    it('can be of another account', async () => {
      pc.ship(APP);
      await signIn({ chooseAccount: true });
      pc.google.email = 'trabalho@exemplo.com';
      const { asked } = await signIn({ ...only, chooseAccount: true });
      assert.equal(asked.login_hint, undefined);
      assert.deepEqual([(await status()).accountEmail, (await pc.call('status')).accountEmail], ['trabalho@exemplo.com', 'ana@exemplo.com']);
      // The next time it is the one chosen for this.
      assert.equal((await signIn(only)).asked.login_hint, 'trabalho@exemplo.com');
    });

    it('works for someone who never used the Drive', async () => {
      pc.ship(APP);
      await signIn(only);
      assert.deepEqual([(await status()).connected, (await pc.call('status')).connected], [true, false]);
    });

    // Taking a permission back at Google takes back every one the app has, on every device.
    it('is forgotten without taking the Drive along', async () => {
      pc.ship(APP);
      await signIn({ chooseAccount: true });
      await signIn(only);
      assert.equal((await pc.call('disconnect', only)).connected, false);
      assert.deepEqual(pc.google.revoked, []);
      assert.equal(await opens({}), 'de ana@exemplo.com');
      assert.equal((await pc.call('token', only)).needsAuth, true);
      assert.ok(!readdirSync(pc.vault).some((name) => readFileSync(join(pc.vault, name), 'utf8').includes(`${name} de`)));
    });

    it('goes too when the person leaves', async () => {
      pc.ship(APP);
      await signIn({ chooseAccount: true });
      await signIn(only);
      await pc.call('disconnect', {});
      assert.deepEqual([(await status()).connected, (await status()).accountEmail], [false, null]);
    });

    it('says so when the person did not let it be read', async () => {
      pc.ship(APP);
      pc.google[service] = false;
      const { end } = await signIn(only);
      assert.equal(end.status, 'error');
      assert.match(end.error, refused);
      assert.equal((await status()).connected, false);
    });

    it('knows who it was when the session ends', async () => {
      pc.ship(APP);
      await signIn(only);
      pc.google.clients[APP.id] = 'outra';
      assert.equal((await pc.call('token', { ...only, forceRefresh: true })).needsAuth, true);
      assert.deepEqual([(await status()).connected, (await status()).accountEmail], [false, 'ana@exemplo.com']);
    });

    it('is opened with the registration a person brought', async () => {
      pc.ship(APP);
      await pc.call('configure', { credentialsJson: download(MINE) });
      assert.equal((await signIn(only)).asked.client_id, MINE.id);
    });
  });

  it('is ready for the installer from the secret that holds the file, which it never shows', () => {
    const file = join(pc.folder, 'feito.json');
    const make = (value) => spawnSync(process.execPath, [MAKE_CLIENT, file], {
      encoding: 'utf8', env: { ...process.env, PORE_GOOGLE_CLIENT: value },
    });

    const none = make('');
    assert.equal(none.status, 0, 'an app that was not registered yet is still built');
    assert.ok(!existsSync(file));

    const wrong = make('{"installed":{"client_secret":"nao-mostrar"}}');
    assert.equal(wrong.status, 1);
    assert.ok(!`${wrong.stdout}${wrong.stderr}`.includes('nao-mostrar'));
    assert.ok(!existsSync(file));

    const good = make(download(APP));
    assert.equal(good.status, 0, good.stderr);
    assert.ok(!`${good.stdout}${good.stderr}`.includes(APP.secret));
    assert.deepEqual(Object.keys(JSON.parse(readFileSync(file, 'utf8'))).sort(), ['clientId', 'clientSecret']);
  });

  it('never reflects attacker-controlled error_description on OAuth error callback', async () => {
    pc.ship(APP);
    const { authUrl, flowId } = await pc.call('connect', {});
    const parsedAuth = new URL(authUrl);
    const redirectUri = parsedAuth.searchParams.get('redirect_uri');
    const state = parsedAuth.searchParams.get('state');
    const cbUrl = new URL(redirectUri);
    cbUrl.searchParams.set('state', state);
    cbUrl.searchParams.set('error', 'custom_error');
    cbUrl.searchParams.set('error_description', '<script>alert(1)</script>');

    const res = await fetch(cbUrl.href);
    const html = await res.text();
    assert.equal(res.status, 400);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'none'"));
    assert.ok(!html.includes('<script>alert(1)</script>'));
    assert.ok(!html.includes('custom_error'));
    assert.ok(!html.includes('alert(1)'));

    const end = await pc.call(`wait?flowId=${flowId}`);
    assert.equal(end.status, 'error');
    assert.ok(!String(end.error || '').includes('alert(1)'));
  });
});
