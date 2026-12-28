import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const KEYSTORE_DIR = path.join(os.homedir(), '.pore-android');
const KEYSTORE_PATH = path.join(KEYSTORE_DIR, 'pore-release.keystore');
const META_PATH = path.join(KEYSTORE_DIR, 'keystore.json');
const ALIAS = 'pore';

function chmodStrict(filePath) {
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore on Windows
  }
}

function readMeta() {
  try {
    if (!fs.existsSync(META_PATH)) return null;
    const raw = JSON.parse(fs.readFileSync(META_PATH, 'utf8'));
    if (raw && typeof raw.password === 'string' && raw.password.length >= 8) {
      return {
        keystorePath: typeof raw.keystorePath === 'string' ? raw.keystorePath : KEYSTORE_PATH,
        alias: typeof raw.alias === 'string' ? raw.alias : ALIAS,
        password: raw.password,
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function ensureKeystore() {
  fs.mkdirSync(KEYSTORE_DIR, { recursive: true, mode: 0o700 });
  const existing = readMeta();
  if (existing && fs.existsSync(existing.keystorePath)) {
    return existing;
  }

  const password = crypto.randomBytes(18).toString('base64url');
  execFileSync(
    'keytool',
    [
      '-genkeypair',
      '-v',
      '-storetype',
      'PKCS12',
      '-keystore',
      KEYSTORE_PATH,
      '-alias',
      ALIAS,
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-storepass:env',
      'PORE_KS_PASS',
      '-keypass:env',
      'PORE_KS_PASS',
      '-dname',
      'CN=pore. Personal, OU=Personal, O=pore, C=BR',
    ],
    { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PORE_KS_PASS: password } },
  );
  chmodStrict(KEYSTORE_PATH);

  const meta = { keystorePath: KEYSTORE_PATH, alias: ALIAS, password };
  fs.writeFileSync(META_PATH, JSON.stringify(meta, null, 2), { encoding: 'utf8', mode: 0o600 });
  chmodStrict(META_PATH);
  return meta;
}

function getSha1(meta) {
  const out = execFileSync(
    'keytool',
    ['-list', '-v', '-keystore', meta.keystorePath, '-alias', meta.alias, '-storepass:env', 'PORE_KS_PASS'],
    { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', PORE_KS_PASS: meta.password } },
  );
  const match = out.match(/SHA1:\s*([0-9A-Fa-f:]{59})/);
  return match ? match[1].toUpperCase() : '';
}

const meta = ensureKeystore();
const sha1 = getSha1(meta);
const printSecrets = process.argv.includes('--github-secrets');

console.log('\n=== Keystore pessoal do pore. Android ===');
console.log(`Arquivo (fora do Git): ${meta.keystorePath}`);
console.log('Pacote Android:        app.pore.notes');
console.log(`SHA-1 (Google Cloud):  ${sha1 || '(não encontrado)'}`);
console.log('\nNo Google Cloud Console (no mesmo projeto do PC):');
console.log('  Google Auth Platform → Clientes → Criar cliente → Android');
console.log('  Cole o Pacote Android e o SHA-1 acima.');

if (printSecrets) {
  const b64 = fs.readFileSync(meta.keystorePath).toString('base64');
  const secretsPath = path.join(KEYSTORE_DIR, 'github-secrets.env');
  const lines = [
    `PORE_KEY_ALIAS=${meta.alias}`,
    `PORE_KEYSTORE_PASSWORD=${meta.password}`,
    `PORE_KEYSTORE_BASE64=${b64}`,
    '',
  ].join('\n');
  fs.writeFileSync(secretsPath, lines, { encoding: 'utf8', mode: 0o600 });
  chmodStrict(secretsPath);
  console.log('\n=== Secrets opcionais para GitHub Actions (Settings → Secrets → Actions) ===');
  console.log(`Arquivo salvo fora do Git (permissão 600): ${secretsPath}`);
  console.log('Copie os valores para os Secrets do GitHub Actions e apague esse arquivo temporário em seguida.');
} else {
  console.log('\nDica: rode "npm run android:keystore -- --github-secrets" para gerar o arquivo temporário de Secrets do GitHub Actions (mantém sempre o mesmo SHA-1 em todas as builds da nuvem).');
}
