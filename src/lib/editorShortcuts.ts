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
 * Replaces or toggles an inline tag wrapper (such as {cor:azul}...{/cor} or {sup}...{/sup}) cleanly.
 */
export function wrapWithTag(
  value: string,
  start: number,
  end: number,
  openTag: string,
  closeTag: string,
  tagName?: string,
): EditResult {
  const selected = value.slice(start, end);

  if (!tagName) {
    const before = openTag ? value.slice(Math.max(0, start - openTag.length), start) : '';
    const after = closeTag ? value.slice(end, end + closeTag.length) : '';
    if (openTag && before === openTag && after === closeTag) {
      const nextValue =
        value.slice(0, start - openTag.length) + selected + value.slice(end + closeTag.length);
      return {
        value: nextValue,
        selectionStart: start - openTag.length,
        selectionEnd: end - openTag.length,
      };
    }
    if (
      openTag &&
      selected.length >= openTag.length + closeTag.length &&
      selected.startsWith(openTag) &&
      selected.endsWith(closeTag)
    ) {
      const inner = selected.slice(openTag.length, selected.length - closeTag.length);
      const nextValue = value.slice(0, start) + inner + value.slice(end);
      return {
        value: nextValue,
        selectionStart: start,
        selectionEnd: start + inner.length,
      };
    }
    const nextValue = value.slice(0, start) + openTag + selected + closeTag + value.slice(end);
    return {
      value: nextValue,
      selectionStart: start + openTag.length,
      selectionEnd: end + openTag.length,
    };
  }

  const names = tagName === 'cor' ? '(?:cor|color)' : tagName;
  const surroundedRegex = new RegExp(`(\\{${names}:[^}]+\\})$`);
  const beforeSlice = value.slice(0, start);
  const openMatch = beforeSlice.match(surroundedRegex);
  const closeRegex = new RegExp(`^\\{\\/${names}\\}`);
  const afterSlice = value.slice(end);
  const closeMatch = afterSlice.match(closeRegex);

  if (openMatch && closeMatch) {
    const existingOpen = openMatch[1];
    const existingClose = closeMatch[0];
    const prefixStart = start - existingOpen.length;
    const suffixEnd = end + existingClose.length;
    if (!openTag || existingOpen === openTag) {
      const nextValue =
        value.slice(0, prefixStart) + selected + value.slice(suffixEnd);
      return {
        value: nextValue,
        selectionStart: prefixStart,
        selectionEnd: prefixStart + selected.length,
      };
    }
    const nextValue =
      value.slice(0, prefixStart) + openTag + selected + closeTag + value.slice(suffixEnd);
    return {
      value: nextValue,
      selectionStart: prefixStart + openTag.length,
      selectionEnd: prefixStart + openTag.length + selected.length,
    };
  }

  const innerMatchRegex = new RegExp(`^(\\{${names}:[^}]+\\})([\\s\\S]*)\\{\\/${names}\\}$`);
  const innerMatch = selected.match(innerMatchRegex);
  if (innerMatch) {
    const existingOpen = innerMatch[1];
    const inner = innerMatch[2];
    if (!openTag || existingOpen === openTag) {
      const nextValue = value.slice(0, start) + inner + value.slice(end);
      return {
        value: nextValue,
        selectionStart: start,
        selectionEnd: start + inner.length,
      };
    }
    const replacement = openTag + inner + closeTag;
    const nextValue = value.slice(0, start) + replacement + value.slice(end);
    return {
      value: nextValue,
      selectionStart: start,
      selectionEnd: start + replacement.length,
    };
  }

  if (!openTag) {
    return { value, selectionStart: start, selectionEnd: end };
  }

  const nextValue = value.slice(0, start) + openTag + selected + closeTag + value.slice(end);
  return {
    value: nextValue,
    selectionStart: start + openTag.length,
    selectionEnd: end + openTag.length,
  };
}

/**
 * Wraps, switches variant, or removes bracketed formatting such as ==[color]..== or ++[style]..++.
 */
export function wrapBracketedStyle(
  value: string,
  start: number,
  end: number,
  marker: '==' | '++',
  variant: string | null,
  defaultVariant: string,
): EditResult {
  const escaped = marker === '==' ? '==' : '\\+\\+';
  const targetOpen =
    variant === null
      ? ''
      : variant === defaultVariant
        ? marker
        : `${marker}[${variant}]`;

  const selected = value.slice(start, end);
  const beforeSlice = value.slice(0, start);
  const afterSlice = value.slice(end);
  const surroundingOpenRegex = new RegExp(`(${escaped}(?:\\[[a-z]+\\])?)$`, 'i');
  const surroundingOpenMatch = beforeSlice.match(surroundingOpenRegex);
  const hasClosingAfter = afterSlice.startsWith(marker);

  if (surroundingOpenMatch && hasClosingAfter) {
    const existingOpen = surroundingOpenMatch[1];
    const outerStart = start - existingOpen.length;
    const outerEnd = end + marker.length;
    if (!targetOpen || existingOpen.toLowerCase() === targetOpen.toLowerCase()) {
      const nextValue = value.slice(0, outerStart) + selected + value.slice(outerEnd);
      return {
        value: nextValue,
        selectionStart: outerStart,
        selectionEnd: outerStart + selected.length,
      };
    }
    const nextValue =
      value.slice(0, outerStart) + targetOpen + selected + marker + value.slice(outerEnd);
    return {
      value: nextValue,
      selectionStart: outerStart + targetOpen.length,
      selectionEnd: outerStart + targetOpen.length + selected.length,
    };
  }

  const innerRegex = new RegExp(`^(${escaped}(?:\\[[a-z]+\\])?)([\\s\\S]*?)${escaped}$`, 'i');
  const innerMatch = selected.match(innerRegex);
  if (innerMatch) {
    const existingOpen = innerMatch[1];
    const inner = innerMatch[2];
    if (!targetOpen || existingOpen.toLowerCase() === targetOpen.toLowerCase()) {
      const nextValue = value.slice(0, start) + inner + value.slice(end);
      return {
        value: nextValue,
        selectionStart: start,
        selectionEnd: start + inner.length,
      };
    }
    const replacement = targetOpen + inner + marker;
    const nextValue = value.slice(0, start) + replacement + value.slice(end);
    return {
      value: nextValue,
      selectionStart: start,
      selectionEnd: start + replacement.length,
    };
  }

  if (!targetOpen) {
    return { value, selectionStart: start, selectionEnd: end };
  }

  const nextValue = value.slice(0, start) + targetOpen + selected + marker + value.slice(end);
  return {
    value: nextValue,
    selectionStart: start + targetOpen.length,
    selectionEnd: end + targetOpen.length,
  };
}

/**
 * Strips inline formatting wrappers from the selected range while keeping plain text intact.
 */
export function clearInlineFormatting(
  value: string,
  start: number,
  end: number,
): EditResult {
  if (start === end) {
    return { value, selectionStart: start, selectionEnd: end };
  }
  const selected = value.slice(start, end);
  const cleaned = selected
    .replace(/\{(?:cor|color|size|font):[^}]+\}([\s\S]*?)\{\/(?:cor|color|size|font)\}/gi, '$1')
    .replace(/\{(sup|sub|kbd|caps)\}([\s\S]*?)\{\/\1\}/gi, '$2')
    .replace(/==\[[a-z]+\]|\+\+\[[a-z]+\]/gi, '')
    .replace(/(==|\+\+|\*\*|__|~~|::|!!|\|\||`|(?<!\\)\*|(?<!\\)_)/g, '');
  const nextValue = value.slice(0, start) + cleaned + value.slice(end);
  return {
    value: nextValue,
    selectionStart: start,
    selectionEnd: start + cleaned.length,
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
