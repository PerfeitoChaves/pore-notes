import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleGrammarCheck, handleIcsFetch, handleLinkPreview, handlePlaceSearch } from './desktop/web-bridge.mjs';
import { handleGoogleAuthRoute, resolveVaultDir } from './desktop/google-auth.mjs';
import { createNeuralVoice } from './desktop/neural-voice.mjs';
import { handleAiRoute } from './desktop/ai-bridge.mjs';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client chrome-extension: moz-extension:",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com/gsi/style chrome-extension: moz-extension:",
  "font-src 'self' data: blob: chrome-extension: moz-extension:",
  "img-src 'self' blob: data: https: http: chrome-extension: moz-extension:",
  "media-src 'self' blob: data: https: http:",
  "frame-src 'self' blob: https://www.youtube-nocookie.com https://player.vimeo.com https://accounts.google.com chrome-extension: moz-extension:",
  "connect-src 'self' blob: data: https: wss://*.supabase.co http://localhost:* http://127.0.0.1:* chrome-extension: moz-extension:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

const ANDROID_CSP = [
  "default-src 'self' https://localhost capacitor:",
  "script-src 'self' 'wasm-unsafe-eval' https://localhost capacitor:",
  "style-src 'self' 'unsafe-inline' https://localhost",
  "font-src 'self' data: blob:",
  "img-src 'self' https://localhost blob: data: https:",
  "media-src 'self' https://localhost blob: data: https:",
  "frame-src 'self' blob: https://www.youtube-nocookie.com https://player.vimeo.com",
  "connect-src 'self' https://localhost capacitor: blob: data: https: wss://*.supabase.co",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function readDevJsonBody(req: NodeJS.ReadableStream) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;
    req.on('data', (chunk: Buffer) => {
      if (settled) return;
      total += chunk.length;
      if (total > 1024 * 1024) {
        settled = true;
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function sendDevJson(
  res: { writeHead: (code: number, headers: Record<string, string>) => void; end: (body: string) => void },
  code: number,
  payload: unknown,
) {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(payload));
}

function webBridgeDevPlugin(): Plugin {
  const devVaultDir = resolveVaultDir(process.cwd());
  const neuralVoice = createNeuralVoice({ assets: join(process.cwd(), 'public/voice') });
  const isLocalOrigin = (origin: string | undefined) =>
    !origin || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);

  return {
    name: 'pore-dev-web-bridge',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
        if (urlObj.pathname.startsWith('/__pore_google/')) {
          if (req.headers['x-pore-client'] !== '1' || !isLocalOrigin(req.headers.origin)) {
            sendDevJson(res, 403, { ok: false, error: 'Não autorizado' });
            return;
          }
          await handleGoogleAuthRoute(req, res, urlObj, readDevJsonBody, sendDevJson, devVaultDir);
          return;
        }
        if (urlObj.pathname.startsWith('/__pore_voice/')) {
          if (req.headers['x-pore-client'] !== '1' || !isLocalOrigin(req.headers.origin)) {
            sendDevJson(res, 403, { ok: false, error: 'Não autorizado' });
            return;
          }
          await neuralVoice.handle(req, res, urlObj, readDevJsonBody, sendDevJson);
          return;
        }
        if (urlObj.pathname.startsWith('/__pore_ai/')) {
          if (req.headers['x-pore-client'] !== '1' || !isLocalOrigin(req.headers.origin)) {
            sendDevJson(res, 403, { ok: false, error: 'Não autorizado' });
            return;
          }
          await handleAiRoute(req, res, urlObj, readDevJsonBody, sendDevJson);
          return;
        }
        if (urlObj.pathname === '/__pore_web/preview' && req.method === 'GET') {
          if (req.headers['x-pore-client'] !== '1' || !isLocalOrigin(req.headers.origin)) {
            sendDevJson(res, 403, { ok: false, error: 'Não autorizado' });
            return;
          }
          await handleLinkPreview(res, urlObj.searchParams.get('url') || '', sendDevJson);
          return;
        }
        if (urlObj.pathname === '/__pore_web/ics' && req.method === 'POST') {
          if (req.headers['x-pore-client'] !== '1' || !isLocalOrigin(req.headers.origin)) {
            sendDevJson(res, 403, { ok: false, error: 'Não autorizado' });
            return;
          }
          const body = await readDevJsonBody(req).catch(() => null);
          await handleIcsFetch(res, body?.url || '', sendDevJson);
          return;
        }
        if (urlObj.pathname === '/__pore_web/places' && req.method === 'GET') {
          if (req.headers['x-pore-client'] !== '1' || !isLocalOrigin(req.headers.origin)) {
            sendDevJson(res, 403, { ok: false, error: 'Não autorizado' });
            return;
          }
          const p = urlObj.searchParams;
          await handlePlaceSearch(res, p.get('q') || '', Number(p.get('lat') ?? NaN), Number(p.get('lon') ?? NaN), sendDevJson);
          return;
        }
        if (urlObj.pathname === '/__pore_web/grammar' && req.method === 'POST') {
          if (req.headers['x-pore-client'] !== '1' || !isLocalOrigin(req.headers.origin)) {
            sendDevJson(res, 403, { ok: false, error: 'Não autorizado' });
            return;
          }
          await handleGrammarCheck(req, res, readDevJsonBody, sendDevJson);
          return;
        }
        next();
      });
    },
  };
}

function productionCspPlugin(): Plugin {
  const csp = process.env.PORE_TARGET === 'android' ? ANDROID_CSP : PRODUCTION_CSP;
  return {
    name: 'pore-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`,
      );
    },
  };
}

/**
 * What the PDF reader fetches by name while it draws: the standard fonts, for
 * files that rely on the reader having them, and the decoders of scanned pages,
 * in plain JavaScript because the app's content policy does not allow WebAssembly.
 */
function pdfFilesPlugin(): Plugin {
  const root = 'node_modules/pdfjs-dist';
  const folders = { wasm: /_nowasm_fallback\.js$|^LICENSE_(JBIG2|OPENJPEG|PDFJS_JBIG2|PDFJS_OPENJPEG)$/, standard_fonts: /./ };
  const list = async () =>
    (await Promise.all(Object.entries(folders).map(async ([folder, wanted]) =>
      (await readdir(join(root, folder))).filter(name => wanted.test(name)).map(name => ({ name, path: join(root, folder, name) })),
    ))).flat();
  return {
    name: 'pore-pdf-files',
    async generateBundle() {
      for (const { name, path } of await list()) {
        this.emitFile({ type: 'asset', fileName: 'pdf/' + name, source: await readFile(path) });
      }
    },
    configureServer(server) {
      server.middlewares.use('/pdf/', async (req, res, next) => {
        const file = (await list()).find(({ name }) => '/' + name === req.url?.split('?')[0]);
        if (!file) return next();
        res.setHeader('Content-Type', file.name.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
        res.end(await readFile(file.path));
      });
    },
  };
}

function precachePlugin(): Plugin {
  return {
    name: 'pore-offline-assets',
    apply: 'build',
    async writeBundle(output, bundle) {
      const dir = output.dir ?? 'dist';
      if (!output.dir) return;
      // The app's fonts (public/fonts) are cached up front too, so it looks right offline
      // from the first visit; pictures such as the bundled emoji are cached once shown.
      const fonts = (await readdir(join(dir, 'fonts')).catch(() => [] as string[]))
        .filter(file => /\.(?:css|woff2)$/.test(file))
        .map(file => 'fonts/' + file);
      // Keep optional on-demand AI runtimes out of initial SW precache.
      const files = [
        ...Object.keys(bundle).filter(
          file =>
            /\.(?:js|css|woff2?)$/.test(file) &&
            !file.includes('vendor-webllm') &&
            !file.includes('vendor-genai'),
        ),
        ...fonts,
      ].sort();
      const path = join(dir, 'sw.js');
      const template = await readFile('public/sw.js', 'utf8');
      const version = createHash('sha256').update(template).update(JSON.stringify(files))
        .update(await readFile(join(dir, 'index.html'))).update(await readFile(join(dir, 'theme-init.js')))
        .digest('hex').slice(0, 16);
      const worker = template.replace('pore-shell-v3', 'pore-shell-' + version)
        .replace('/* build-assets */', files.map(f => JSON.stringify('/' + f) + ',').join('\n  '));
      await writeFile(path, worker, 'utf8');
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfFilesPlugin(), precachePlugin(), productionCspPlugin(), webBridgeDevPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (normalized.includes('/node_modules/@mlc-ai/web-llm/')) {
            return 'vendor-webllm';
          }
          if (normalized.includes('/node_modules/@google/genai/')) {
            return 'vendor-genai';
          }
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/') ||
            normalized.includes('/node_modules/@capacitor/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/node_modules/fflate/')) {
            return 'vendor-zip';
          }
          if (
            normalized.includes('/src/components/Icons.tsx') ||
            normalized.includes('/src/data/poreIconCatalog.ts') ||
            normalized.includes('/src/components/NoteIcon.tsx') ||
            normalized.includes('/src/components/AnimatedEmoji.tsx') ||
            normalized.includes('/src/lib/localMedia.ts') ||
            normalized.includes('/src/data/mediaCatalog.ts') ||
            normalized.includes('/src/components/EmptyStateArt.tsx') ||
            normalized.includes('/src/components/PageTypeIcon.tsx')
          ) {
            return 'pore-icons';
          }
          if (
            normalized.includes('/src/lib/pageTypes.ts') ||
            normalized.includes('/src/lib/calendar.ts') ||
            normalized.includes('/src/lib/studySystem.ts') ||
            normalized.includes('/src/lib/plainExcerpt.ts')
          ) {
            return 'pore-structured-core';
          }
          if (
            normalized.includes('/src/lib/driveSync.ts') ||
            normalized.includes('/src/lib/mediaStore.ts') ||
            normalized.includes('/src/lib/noteLock.ts') ||
            normalized.includes('/src/lib/persistence.ts') ||
            normalized.includes('/src/lib/versionHistory.ts') ||
            normalized.includes('/src/data/seedNotes.ts')
          ) {
            return 'pore-storage-sync';
          }
          if (
            normalized.includes('/src/components/BlockEditor.tsx') ||
            normalized.includes('/src/components/MarkdownPreview.tsx') ||
            normalized.includes('/src/components/EditorPane.tsx') ||
            normalized.includes('/src/components/RichCodeRenderers.tsx') ||
            normalized.includes('/src/components/CodeBlockView.tsx') ||
            normalized.includes('/src/components/TableBlockEditor.tsx')
          ) {
            return 'pore-editor';
          }
          return undefined;
        },
      },
    },
  },
});
