// `npm test` runs this first (pretest), so the app is built once for all the tests that open it.
import { buildApp, skip } from './app.mjs';

if (!skip) await buildApp();
