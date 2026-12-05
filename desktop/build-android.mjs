import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT_DIR, 'android');
const SYNC_ONLY = process.argv.includes('--sync-only');
const IS_WIN = process.platform === 'win32';

function runStep(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    shell: IS_WIN,
    ...opts,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function loadPersonalKeystoreEnv() {
  if (process.env.PORE_KEYSTORE_PATH && fs.existsSync(process.env.PORE_KEYSTORE_PATH)) {
    return {};
  }
  const metaPath = path.join(os.homedir(), '.pore-android', 'keystore.json');
  try {
    if (!fs.existsSync(metaPath)) return {};
    const raw = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    if (raw?.keystorePath && fs.existsSync(raw.keystorePath) && raw.password) {
      return {
        PORE_KEYSTORE_PATH: raw.keystorePath,
        PORE_KEYSTORE_PASSWORD: raw.password,
        PORE_KEY_ALIAS: raw.alias || 'pore',
        PORE_KEY_PASSWORD: raw.password,
      };
    }
  } catch {
    // ignore
  }
  return {};
}

function findAndroidSdk() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(os.homedir(), 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Android', 'Sdk') : null,
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return null;
}

console.log('1/2 Compilando bundle Android (PORE_TARGET=android)...');
runStep(IS_WIN ? 'npm.cmd' : 'npm', ['run', 'build'], {
  env: { ...process.env, PORE_TARGET: 'android' },
});

console.log('2/2 Sincronizando projeto Capacitor Android...');
runStep(IS_WIN ? 'npx.cmd' : 'npx', ['cap', 'sync', 'android']);

if (SYNC_ONLY) {
  console.log('Projeto Android sincronizado com sucesso.');
  process.exit(0);
}

const sdkDir = findAndroidSdk();
if (!sdkDir) {
  console.log('\nAndroid SDK não encontrado nesta máquina.');
  console.log('Você pode gerar e baixar o Pore.apk pronto na nuvem sem instalar o Android Studio:');
  console.log('  1. Faça git push deste repositório para o GitHub.');
  console.log('  2. Abra a aba Actions → "Build Android APK" → baixe o artefato "Pore-Android-APK".');
  console.log('Ou instale o Android SDK e defina ANDROID_HOME para compilar localmente.');
  process.exit(0);
}

const ksEnv = loadPersonalKeystoreEnv();
const gradlew = IS_WIN ? 'gradlew.bat' : './gradlew';
if (!IS_WIN) {
  try {
    fs.chmodSync(path.join(ANDROID_DIR, 'gradlew'), 0o755);
  } catch {
    // ignore
  }
}

console.log('Compilando Pore.apk via Gradle...');
runStep(gradlew, ['assembleRelease'], {
  cwd: ANDROID_DIR,
  env: {
    ...process.env,
    ANDROID_HOME: sdkDir,
    ANDROID_SDK_ROOT: sdkDir,
    ...ksEnv,
  },
});

const releaseDir = path.join(ANDROID_DIR, 'app', 'build', 'outputs', 'apk', 'release');
const apkFile = fs
  .readdirSync(releaseDir)
  .find((name) => name.endsWith('.apk') && !name.includes('unsigned'));
if (!apkFile) {
  console.error('APK assinado não encontrado em:', releaseDir);
  process.exit(1);
}

const outApk = path.join(ROOT_DIR, 'Pore.apk');
fs.copyFileSync(path.join(releaseDir, apkFile), outApk);
console.log(`\nPore.apk gerado em: ${outApk}`);

try {
  const certOut = execFileSync('keytool', ['-printcert', '-jarfile', outApk], {
    encoding: 'utf8',
    env: { ...process.env, LC_ALL: 'C' },
  });
  const m = certOut.match(/SHA1:\s*([0-9A-Fa-f:]{59})/);
  if (m) console.log(`SHA-1 do APK: ${m[1].toUpperCase()}`);
} catch {
  // keytool optional
}
