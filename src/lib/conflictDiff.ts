/**
 * Pure side-by-side diff and per-hunk merge engine for the Google Drive Conflict Resolver.
 * Zero external dependencies so it runs directly under `node --test` and Vite.
 */

export type DiffRowKind = 'same' | 'changed' | 'left-only' | 'right-only';

export interface SideBySideRow {
  kind: DiffRowKind;
  leftLineNo: number | null;
  rightLineNo: number | null;
  leftText: string;
  rightText: string;
  /** Index of the conflict hunk when `kind !== 'same'`, or null for equal context lines. */
  hunkIndex: number | null;
}

export type HunkChoice = 'local' | 'cloud' | 'both';

export interface ConflictHunk {
  index: number;
  localLines: string[];
  cloudLines: string[];
}

export interface ConflictComparison {
  rows: SideBySideRow[];
  hunks: ConflictHunk[];
  addedCount: number;
  removedCount: number;
  changedCount: number;
  identical: boolean;
}

interface DiffOp {
  type: 'same' | 'del' | 'add';
  text: string;
}

const MAX_LCS_CELLS = 400_000;

function computeLineOps(leftLines: string[], rightLines: string[]): DiffOp[] {
  const m = leftLines.length;
  const n = rightLines.length;

  // Trim shared prefix and suffix first so large documents diff instantaneously.
  let prefix = 0;
  while (prefix < m && prefix < n && leftLines[prefix] === rightLines[prefix]) {
    prefix += 1;
  }
  let suffix = 0;
  while (
    suffix < m - prefix &&
    suffix < n - prefix &&
    leftLines[m - 1 - suffix] === rightLines[n - 1 - suffix]
  ) {
    suffix += 1;
  }

  const ops: DiffOp[] = [];
  for (let i = 0; i < prefix; i += 1) {
    ops.push({ type: 'same', text: leftLines[i] });
  }

  const midLeft = leftLines.slice(prefix, m - suffix);
  const midRight = rightLines.slice(prefix, n - suffix);
  const aLen = midLeft.length;
  const bLen = midRight.length;

  if (aLen === 0) {
    for (const line of midRight) ops.push({ type: 'add', text: line });
  } else if (bLen === 0) {
    for (const line of midLeft) ops.push({ type: 'del', text: line });
  } else if (aLen * bLen <= MAX_LCS_CELLS) {
    // Standard DP LCS table on middle slice
    const cols = bLen + 1;
    const dp = new Uint32Array((aLen + 1) * cols);
    for (let i = aLen - 1; i >= 0; i -= 1) {
      for (let j = bLen - 1; j >= 0; j -= 1) {
        if (midLeft[i] === midRight[j]) {
          dp[i * cols + j] = dp[(i + 1) * cols + (j + 1)] + 1;
        } else {
          const down = dp[(i + 1) * cols + j];
          const right = dp[i * cols + (j + 1)];
          dp[i * cols + j] = down >= right ? down : right;
        }
      }
    }
    let i = 0;
    let j = 0;
    while (i < aLen && j < bLen) {
      if (midLeft[i] === midRight[j]) {
        ops.push({ type: 'same', text: midLeft[i] });
        i += 1;
        j += 1;
      } else if (dp[(i + 1) * cols + j] >= dp[i * cols + (j + 1)]) {
        ops.push({ type: 'del', text: midLeft[i] });
        i += 1;
      } else {
        ops.push({ type: 'add', text: midRight[j] });
        j += 1;
      }
    }
    while (i < aLen) {
      ops.push({ type: 'del', text: midLeft[i] });
      i += 1;
    }
    while (j < bLen) {
      ops.push({ type: 'add', text: midRight[j] });
      j += 1;
    }
  } else {
    // Fallback for huge notes (> 400k middle cells): single conflict block
    for (const line of midLeft) ops.push({ type: 'del', text: line });
    for (const line of midRight) ops.push({ type: 'add', text: line });
  }

  for (let i = m - suffix; i < m; i += 1) {
    ops.push({ type: 'same', text: leftLines[i] });
  }
  return ops;
}

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

/**
 * Computes aligned side-by-side rows and discrete conflict hunks comparing `localText` (left)
 * against `cloudText` (right).
 */
export function buildConflictComparison(
  localText: string,
  cloudText: string,
): ConflictComparison {
  const leftLines = splitLines(localText);
  const rightLines = splitLines(cloudText);
  const ops = computeLineOps(leftLines, rightLines);

  const rows: SideBySideRow[] = [];
  const hunks: ConflictHunk[] = [];
  let leftNo = 1;
  let rightNo = 1;
  let addedCount = 0;
  let removedCount = 0;
  let changedCount = 0;

  let idx = 0;
  while (idx < ops.length) {
    if (ops[idx].type === 'same') {
      rows.push({
        kind: 'same',
        leftLineNo: leftNo++,
        rightLineNo: rightNo++,
        leftText: ops[idx].text,
        rightText: ops[idx].text,
        hunkIndex: null,
      });
      idx += 1;
      continue;
    }

    // Collect a contiguous non-same block into one mergeable hunk.
    const dels: string[] = [];
    const adds: string[] = [];
    while (idx < ops.length && ops[idx].type !== 'same') {
      if (ops[idx].type === 'del') dels.push(ops[idx].text);
      else adds.push(ops[idx].text);
      idx += 1;
    }

    const hunkIndex = hunks.length;
    hunks.push({ index: hunkIndex, localLines: dels, cloudLines: adds });

    const maxLen = Math.max(dels.length, adds.length);
    for (let k = 0; k < maxLen; k += 1) {
      const hasL = k < dels.length;
      const hasR = k < adds.length;
      if (hasL && hasR) {
        changedCount += 1;
        rows.push({
          kind: 'changed',
          leftLineNo: leftNo++,
          rightLineNo: rightNo++,
          leftText: dels[k],
          rightText: adds[k],
          hunkIndex,
        });
      } else if (hasL) {
        removedCount += 1;
        rows.push({
          kind: 'left-only',
          leftLineNo: leftNo++,
          rightLineNo: null,
          leftText: dels[k],
          rightText: '',
          hunkIndex,
        });
      } else {
        addedCount += 1;
        rows.push({
          kind: 'right-only',
          leftLineNo: null,
          rightLineNo: rightNo++,
          leftText: '',
          rightText: adds[k],
          hunkIndex,
        });
      }
    }
  }

  return {
    rows,
    hunks,
    addedCount,
    removedCount,
    changedCount,
    identical: hunks.length === 0,
  };
}

/**
 * Composes merged text from a comparison and per-hunk selections (`'local' | 'cloud' | 'both'`).
 */
export function buildMergedText(
  comparison: ConflictComparison,
  choices: Readonly<Record<number, HunkChoice>>,
  defaultChoice: HunkChoice = 'both',
): string {
  const out: string[] = [];
  let i = 0;
  while (i < comparison.rows.length) {
    const row = comparison.rows[i];
    if (row.kind === 'same') {
      out.push(row.leftText);
      i += 1;
      continue;
    }
    const hIdx = row.hunkIndex!;
    const hunk = comparison.hunks[hIdx];
    const choice = choices[hIdx] ?? defaultChoice;
    if (choice === 'local') {
      out.push(...hunk.localLines);
    } else if (choice === 'cloud') {
      out.push(...hunk.cloudLines);
    } else {
      out.push(...hunk.localLines, ...hunk.cloudLines);
    }
    while (i < comparison.rows.length && comparison.rows[i].hunkIndex === hIdx) {
      i += 1;
    }
  }
  return out.join('\n');
}
