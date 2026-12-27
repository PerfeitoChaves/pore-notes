// Audits built `dist/` for leaked secrets, forbidden files, and bundle-size budgets.
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

const DIST = join(process.cwd(), 'dist');
if (!existsSync(DIST)) {
  console.error('dist/ not found. Run `npm run build` first.');
  process.exit(1);
}

const FORBIDDEN_FILE_RE = /(^\.env($|\.)|\.keystore$|\.jks$|\.pem$|\.p12$|\.key$)/i;
const FORBIDDEN_TEXT_PATTERNS = [
  { name: 'Supabase secret key (sb_secret_)', re: /sb_secret_[A-Za-z0-9_-]{12,}/ },
  { name: 'Private key block', re: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'GitHub PAT', re: /ghp_[A-Za-z0-9]{20,}/ },
  { name: 'Local devbox absolute path', re: /\/home\/antigravity\// },
  { name: 'Hardcoded JWT service_role', re: /eyJhbGciOi[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]*InJvbGUiOiJzZXJ2aWNlX3JvbGUi/ },
];

// Budget ceilings (raw KB) to catch accidental bloat while keeping room for WebLLM/PDF.js lazy chunks.
const MAX_ENTRY_JS_GZIP_KB = 300;
const MAX_ENTRY_CSS_GZIP_KB = 120;

const files = [];
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full);
    else files.push({ full, rel: relative(DIST, full), name, size: st.size });
  }
}
walk(DIST);

const errors = [];
const warnings = [];
const jsAssets = [];
const cssAssets = [];

for (const f of files) {
  if (FORBIDDEN_FILE_RE.test(f.name)) {
    errors.push(`Forbidden file in dist/: ${f.rel}`);
  }
  const ext = extname(f.name).toLowerCase();
  if (['.js', '.mjs', '.css', '.html', '.json', '.txt'].includes(ext) && f.size < 20_000_000) {
    const content = readFileSync(f.full, 'utf8');
    for (const pat of FORBIDDEN_TEXT_PATTERNS) {
      if (pat.re.test(content)) {
        errors.push(`Leak detected in dist/${f.rel}: ${pat.name}`);
      }
    }
    if (ext === '.js' && f.rel.startsWith('assets/')) {
      jsAssets.push({ rel: f.rel, raw: f.size, gz: gzipSync(Buffer.from(content)).length });
    }
    if (ext === '.css' && f.rel.startsWith('assets/')) {
      cssAssets.push({ rel: f.rel, raw: f.size, gz: gzipSync(Buffer.from(content)).length });
    }
  }
}

jsAssets.sort((a, b) => b.raw - a.raw);
cssAssets.sort((a, b) => b.raw - a.raw);

const entryJs = jsAssets.find((a) => /^assets\/index-/.test(a.rel));
const entryCss = cssAssets.find((a) => /^assets\/index-/.test(a.rel));

if (entryJs && entryJs.gz / 1024 > MAX_ENTRY_JS_GZIP_KB) {
  warnings.push(
    `Main JS bundle gzip size (${(entryJs.gz / 1024).toFixed(1)} kB) exceeds ${MAX_ENTRY_JS_GZIP_KB} kB budget.`,
  );
}
if (entryCss && entryCss.gz / 1024 > MAX_ENTRY_CSS_GZIP_KB) {
  warnings.push(
    `Main CSS bundle gzip size (${(entryCss.gz / 1024).toFixed(1)} kB) exceeds ${MAX_ENTRY_CSS_GZIP_KB} kB budget.`,
  );
}

const totalBytes = files.reduce((s, f) => s + f.size, 0);
const summaryLines = [
  '### Bundle & Secret Audit (`dist/`)',
  '',
  `- Files in \`dist/\`: **${files.length}** (${(totalBytes / 1024 / 1024).toFixed(2)} MB total)`,
  entryJs ? `- Entry JS: \`${entryJs.rel}\` — **${(entryJs.raw / 1024).toFixed(1)} kB** raw / **${(entryJs.gz / 1024).toFixed(1)} kB** gzip (budget ≤ ${MAX_ENTRY_JS_GZIP_KB} kB)` : '- Entry JS: not found',
  entryCss ? `- Entry CSS: \`${entryCss.rel}\` — **${(entryCss.raw / 1024).toFixed(1)} kB** raw / **${(entryCss.gz / 1024).toFixed(1)} kB** gzip (budget ≤ ${MAX_ENTRY_CSS_GZIP_KB} kB)` : '- Entry CSS: not found',
  '',
  'Top 5 JS chunks:',
  '| Asset | Raw | Gzip |',
  '|---|---:|---:|',
  ...jsAssets.slice(0, 5).map((a) => `| \`${a.rel}\` | ${(a.raw / 1024).toFixed(1)} kB | ${(a.gz / 1024).toFixed(1)} kB |`),
  '',
];

if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summaryLines.join('\n')}\n`);
}
console.log(summaryLines.join('\n'));

for (const w of warnings) console.warn(`::warning::${w}`);
if (errors.length > 0) {
  for (const e of errors) console.error(`::error::${e}`);
  process.exit(1);
}
console.log('Bundle & secret audit passed.');
