import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const EXE_PATH = path.join(ROOT_DIR, 'Pore.exe');

if (fs.existsSync(EXE_PATH)) {
  const child = spawn(EXE_PATH, [], {
    cwd: ROOT_DIR,
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
  console.log('pore. desktop iniciado.');
} else {
  console.error('Pore.exe nao encontrado. Execute: npm run desktop:build');
  process.exit(1);
}
