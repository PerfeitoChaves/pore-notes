// Runs all unit tests with Node's native coverage reporter and posts a clean summary.
import { spawnSync } from 'node:child_process';
import { appendFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const files = readdirSync(join(process.cwd(), 'tests'))
  .filter((f) => f.endsWith('.test.ts'))
  .sort()
  .map((f) => join('tests', f));

const res = spawnSync(
  process.execPath,
  [
    '--test',
    '--experimental-test-coverage',
    '--test-reporter=spec',
    '--test-reporter=lcov',
    '--test-reporter-destination=stdout',
    '--test-reporter-destination=coverage.lcov',
    ...files,
  ],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
);

process.stdout.write(res.stdout || '');
process.stderr.write(res.stderr || '');

// Parse overall coverage lines from Node's spec output when present
const allLines = (res.stdout || '').split('\n');
const lineMatch = allLines.find((l) => /all files\s+\|/.test(l));
if (process.env.GITHUB_STEP_SUMMARY) {
  const md = [
    '### Unit Tests & Coverage',
    '',
    `- Files tested: **${files.length}**`,
    `- Status: **${res.status === 0 ? 'PASSED' : 'FAILED'}**`,
    ...(lineMatch ? [`- Coverage: \`${lineMatch.replace(/^#\s*/, '').trim()}\``] : []),
    '',
  ].join('\n');
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
}

process.exit(res.status ?? 1);
