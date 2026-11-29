import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { handleGrammarCheck, handleWebExtract, handleWebProxy, handleWebSearch } from './desktop/web-bridge.mjs';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self' chrome-extension: moz-extension:",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com chrome-extension: moz-extension:",
  "font-src 'self' https://fonts.gstatic.com data: chrome-extension: moz-extension:",
  "img-src 'self' blob: data: https: http: chrome-extension: moz-extension:",
  "media-src 'self' blob: data: https: http:",
  "frame-src 'self' blob: https://www.youtube-nocookie.com https://player.vimeo.com chrome-extension: moz-extension:",
  "connect-src 'self' blob: data: https: chrome-extension: moz-extension:",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'self' blob:",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

function readDevJsonBody(req: NodeJS.ReadableStream) {
  return new Promise<Record<string, unknown>>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > 1024 * 1024) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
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
  return {
    name: 'pore-dev-web-bridge',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
        if (urlObj.pathname === '/__pore_web/extract' && req.method === 'POST') {
          await handleWebExtract(req, res, readDevJsonBody, sendDevJson);
          return;
        }
        if (urlObj.pathname === '/__pore_web/proxy' && req.method === 'GET') {
          await handleWebProxy(res, urlObj.searchParams.get('url') || '');
          return;
        }
        if (urlObj.pathname === '/__pore_web/grammar' && req.method === 'POST') {
          await handleGrammarCheck(req, res, readDevJsonBody, sendDevJson);
          return;
        }
        if (urlObj.pathname === '/__pore_web/search' && req.method === 'POST') {
          await handleWebSearch(req, res, readDevJsonBody, sendDevJson);
          return;
        }
        next();
      });
    },
  };
}

function productionCspPlugin(): Plugin {
  return {
    name: 'pore-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      return html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), productionCspPlugin(), webBridgeDevPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'vendor-react';
          }
          if (normalized.includes('/node_modules/fflate/')) {
            return 'vendor-zip';
          }
          return undefined;
        },
      },
    },
  },
});
