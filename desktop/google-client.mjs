// Puts the app's registration at Google where the server and the installer look for it, from the
// file that Google gives to download. It arrives in a secret, so nothing here ever shows it.
//   PORE_GOOGLE_CLIENT="$(cat client_secret_….json)" node desktop/google-client.mjs [where to write]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseGoogleCredentialsInput } from './google-auth.mjs';

const file = process.argv[2] || fileURLToPath(new URL('google-client.json', import.meta.url));
const credentialsJson = process.env.PORE_GOOGLE_CLIENT?.trim();

if (!credentialsJson) {
  console.log('Sem PORE_GOOGLE_CLIENT: o app vai pedir o registro no Google na primeira vez.');
} else {
  try {
    writeFileSync(file, JSON.stringify(parseGoogleCredentialsInput({ credentialsJson })), { mode: 0o600 });
    console.log('O app já vai registrado no Google.');
  } catch (error) {
    console.error(`PORE_GOOGLE_CLIENT não é o arquivo que o Google dá ao registrar o app: ${error.message}`);
    process.exitCode = 1;
  }
}
