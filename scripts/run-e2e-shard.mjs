// Runs a deterministic shard of desktop/tests/*.test.mjs with controlled concurrency.
// Usage: node scripts/run-e2e-shard.mjs <shardIndex 1..N> <totalShards>
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';

const shardIndex = Number.parseInt(process.argv[2] || '1', 10);
const totalShards = Number.parseInt(process.argv[3] || '1', 10);

if (
  !Number.isInteger(shardIndex) ||
  !Number.isInteger(totalShards) ||
  shardIndex < 1 ||
  totalShards < 1 ||
  shardIndex > totalShards
) {
  console.error('Usage: node scripts/run-e2e-shard.mjs <shardIndex 1..N> <totalShards>');
  process.exit(1);
}

const testsDir = join(process.cwd(), 'desktop', 'tests');
const allFiles = readdirSync(testsDir)
  .filter((f) => f.endsWith('.test.mjs'))
  .sort()
  .map((f) => join('desktop', 'tests', f));

// Round-robin distribution balances heavy/light suites across shards naturally.
const mine = allFiles.filter((_, idx) => idx % totalShards === shardIndex - 1);

console.log(`Shard ${shardIndex}/${totalShards}: running ${mine.length} of ${allFiles.length} E2E test files:`);
for (const f of mine) console.log(`  - ${f}`);

if (mine.length === 0) process.exit(0);

const res = spawnSync(
  process.execPath,
  ['--test', '--test-concurrency=1', '--test-reporter=spec', ...mine],
  { stdio: 'inherit', env: process.env },
);

process.exit(res.status ?? 1);
