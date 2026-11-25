export interface EditResult {
  value: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Wraps or unwraps the current selection with Markdown or inline formatting markers.
 */
export function wrapSelection(
  value: string,
  start: number,
  end: number,
  prefix: string,
  suffix = prefix,
): EditResult {
  const selected = value.slice(start, end);

  const before = value.slice(Math.max(0, start - prefix.length), start);
  const after = value.slice(end, end + suffix.length);
  if (before === prefix && after === suffix) {
    const nextValue =
      value.slice(0, start - prefix.length) + selected + value.slice(end + suffix.length);
    return {
      value: nextValue,
      selectionStart: start - prefix.length,
      selectionEnd: end - prefix.length,
    };
  }

  if (
    selected.length >= prefix.length + suffix.length &&
    selected.startsWith(prefix) &&
    selected.endsWith(suffix)
  ) {
    const inner = selected.slice(prefix.length, selected.length - suffix.length);
    const nextValue = value.slice(0, start) + inner + value.slice(end);
    return {
      value: nextValue,
      selectionStart: start,
      selectionEnd: start + inner.length,
    };
  }

  const nextValue = value.slice(0, start) + prefix + selected + suffix + value.slice(end);
  return {
    value: nextValue,
    selectionStart: start + prefix.length,
    selectionEnd: end + prefix.length,
  };
}

/**
 * Replaces an existing inline tag wrapper (such as {size:...}...{/size}) or wraps selection cleanly.
 */
export function wrapWithTag(
  value: string,
  start: number,
  end: number,
  openTag: string,
  closeTag: string,
): EditResult {
  const selected = value.slice(start, end);
  const nextValue = value.slice(0, start) + openTag + selected + closeTag + value.slice(end);
  return {
    value: nextValue,
    selectionStart: start + openTag.length,
    selectionEnd: end + openTag.length,
  };
}

/**
 * Handles Tab and Shift+Tab indentation using two spaces without losing selection context.
 */
export function handleTabIndent(
  value: string,
  start: number,
  end: number,
  shiftKey: boolean,
): EditResult {
  const indent = '  ';

  if (start === end && !shiftKey) {
    return {
      value: value.slice(0, start) + indent + value.slice(end),
      selectionStart: start + indent.length,
      selectionEnd: start + indent.length,
    };
  }

  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndIndex = value.indexOf('\n', end);
  const blockEnd = lineEndIndex === -1 ? value.length : lineEndIndex;

  const block = value.slice(lineStart, blockEnd);
  const lines = block.split('\n');

  let firstLineDelta = 0;
  let totalDelta = 0;

  const updatedLines = lines.map((line, index) => {
    if (shiftKey) {
      let removed = 0;
      if (line.startsWith('  ')) {
        removed = 2;
      } else if (line.startsWith(' ') || line.startsWith('\t')) {
        removed = 1;
      }
      if (index === 0) firstLineDelta = -removed;
      totalDelta -= removed;
      return line.slice(removed);
    }

    if (index === 0) firstLineDelta = indent.length;
    totalDelta += indent.length;
    return `${indent}${line}`;
  });

  const nextValue = value.slice(0, lineStart) + updatedLines.join('\n') + value.slice(blockEnd);
  const nextStart = Math.max(lineStart, start + firstLineDelta);
  const nextEnd = Math.max(nextStart, end + totalDelta);

  return {
    value: nextValue,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
  };
}

/**
 * Automatically continues Markdown lists and checklists on Enter,
 * or exits the list when pressing Enter on an empty list item.
 */
export function handleListContinuation(
  value: string,
  start: number,
  end: number,
): EditResult | null {
  if (start !== end) return null;

  const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
  const lineEndIdx = value.indexOf('\n', start);
  const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
  const fullLine = value.slice(lineStart, lineEnd);
  const beforeCursor = value.slice(lineStart, start);

  const taskMatch = fullLine.match(/^(\s*)([-*])\s+\[[ xX]\]\s(.*)$/);
  if (taskMatch) {
    const [, spaces, marker, body] = taskMatch;
    const prefixLen = `${spaces}${marker} [ ] `.length;
    if (beforeCursor.length < prefixLen) return null;
    if (body.trim() === '' && start === lineEnd) {
      return clearCurrentLine(value, lineStart, lineEnd);
    }
    return insertAtCursor(value, start, `\n${spaces}${marker} [ ] `);
  }

  const ulMatch = fullLine.match(/^(\s*)([-*])\s(.*)$/);
  if (ulMatch) {
    const [, spaces, marker, body] = ulMatch;
    const prefixLen = `${spaces}${marker} `.length;
    if (beforeCursor.length < prefixLen) return null;
    if (body.trim() === '' && start === lineEnd) {
      return clearCurrentLine(value, lineStart, lineEnd);
    }
    return insertAtCursor(value, start, `\n${spaces}${marker} `);
  }

  const olMatch = fullLine.match(/^(\s*)(\d+)\.\s(.*)$/);
  if (olMatch) {
    const [, spaces, numStr, body] = olMatch;
    const prefixLen = `${spaces}${numStr}. `.length;
    if (beforeCursor.length < prefixLen) return null;
    if (body.trim() === '' && start === lineEnd) {
      return clearCurrentLine(value, lineStart, lineEnd);
    }
    const nextNum = Number.parseInt(numStr, 10) + 1;
    return insertAtCursor(value, start, `\n${spaces}${nextNum}. `);
  }

  return null;
}

/**
 * Computes the continuation prefix when splitting a single-line block into a new block on Enter.
 */
export function getNextListPrefix(line: string): { prefix: string; isEmptyItem: boolean } | null {
  const taskMatch = line.match(/^(\s*)([-*])\s+\[[ xX]\]\s(.*)$/);
  if (taskMatch) {
    return {
      prefix: `${taskMatch[1]}${taskMatch[2]} [ ] `,
      isEmptyItem: taskMatch[3].trim() === '',
    };
  }

  const ulMatch = line.match(/^(\s*)([-*])\s(.*)$/);
  if (ulMatch) {
    return {
      prefix: `${ulMatch[1]}${ulMatch[2]} `,
      isEmptyItem: ulMatch[3].trim() === '',
    };
  }

  const olMatch = line.match(/^(\s*)(\d+)\.\s(.*)$/);
  if (olMatch) {
    const nextNum = Number.parseInt(olMatch[2], 10) + 1;
    return {
      prefix: `${olMatch[1]}${nextNum}. `,
      isEmptyItem: olMatch[3].trim() === '',
    };
  }

  return null;
}

function clearCurrentLine(value: string, lineStart: number, lineEnd: number): EditResult {
  const nextValue = value.slice(0, lineStart) + value.slice(lineEnd);
  return {
    value: nextValue,
    selectionStart: lineStart,
    selectionEnd: lineStart,
  };
}

function insertAtCursor(value: string, cursor: number, insertion: string): EditResult {
  const nextValue = value.slice(0, cursor) + insertion + value.slice(cursor);
  const nextPos = cursor + insertion.length;
  return {
    value: nextValue,
    selectionStart: nextPos,
    selectionEnd: nextPos,
  };
}
