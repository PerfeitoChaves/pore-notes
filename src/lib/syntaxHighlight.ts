export type TokenType =
  | 'plain'
  | 'keyword'
  | 'string'
  | 'comment'
  | 'number'
  | 'type'
  | 'operator';

export interface SyntaxToken {
  type: TokenType;
  text: string;
}

const COMMON_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'default',
  'def',
  'delete',
  'do',
  'elif',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'from',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'interface',
  'lambda',
  'let',
  'new',
  'none',
  'null',
  'of',
  'pass',
  'private',
  'public',
  'raise',
  'return',
  'static',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typeof',
  'undefined',
  'var',
  'void',
  'while',
  'with',
  'yield',
  'select',
  'where',
  'insert',
  'into',
  'values',
  'update',
  'set',
  'join',
  'order',
  'group',
  'by',
  'limit',
  'echo',
  'export',
  'fi',
  'then',
]);

function normalizeLang(language: string): string {
  const lower = language.trim().toLowerCase();
  if (lower === 'ts' || lower === 'tsx') return 'typescript';
  if (lower === 'js' || lower === 'jsx') return 'javascript';
  if (lower === 'py') return 'python';
  if (lower === 'sh' || lower === 'shell' || lower === 'zsh') return 'bash';
  return lower || 'texto';
}

function pushToken(tokens: SyntaxToken[], type: TokenType, text: string) {
  if (!text) return;
  const last = tokens[tokens.length - 1];
  if (last && last.type === type) {
    last.text += text;
  } else {
    tokens.push({ type, text });
  }
}

/**
 * Lightweight single-pass syntax tokenizer with zero external dependencies.
 */
export function tokenizeCode(code: string, language: string): SyntaxToken[] {
  const lang = normalizeLang(language);
  if (lang === 'texto' || lang === 'text' || lang === 'markdown') {
    return [{ type: 'plain', text: code }];
  }

  const tokens: SyntaxToken[] = [];
  const usesHashComment = lang === 'python' || lang === 'bash';
  const usesDashComment = lang === 'sql';
  const usesSlashComment = !usesHashComment && !usesDashComment;

  let i = 0;
  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    // Line comments
    if (
      (usesSlashComment && ch === '/' && next === '/') ||
      (usesHashComment && ch === '#') ||
      (usesDashComment && ch === '-' && next === '-')
    ) {
      const end = code.indexOf('\n', i);
      const sliceEnd = end === -1 ? code.length : end;
      pushToken(tokens, 'comment', code.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }

    // Block comments /* ... */
    if (usesSlashComment && ch === '/' && next === '*') {
      const close = code.indexOf('*/', i + 2);
      const sliceEnd = close === -1 ? code.length : close + 2;
      pushToken(tokens, 'comment', code.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }

    // HTML/XML tag comments <!-- ... -->
    if (lang === 'html' && code.startsWith('<!--', i)) {
      const close = code.indexOf('-->', i + 4);
      const sliceEnd = close === -1 ? code.length : close + 3;
      pushToken(tokens, 'comment', code.slice(i, sliceEnd));
      i = sliceEnd;
      continue;
    }

    // Strings ("...", '...', `...`)
    if (ch === '"' || ch === "'" || ch === '`') {
      let j = i + 1;
      while (j < code.length) {
        if (code[j] === '\\') {
          j += 2;
          continue;
        }
        if (code[j] === ch) {
          j += 1;
          break;
        }
        if (code[j] === '\n' && ch !== '`') {
          break;
        }
        j += 1;
      }
      pushToken(tokens, 'string', code.slice(i, j));
      i = j;
      continue;
    }

    // Numbers
    if (/[0-9]/.test(ch) && (i === 0 || !/[a-zA-Z0-9_$]/.test(code[i - 1]))) {
      let j = i;
      while (j < code.length && /[0-9a-fA-FxXoObB._]/.test(code[j])) {
        j += 1;
      }
      pushToken(tokens, 'number', code.slice(i, j));
      i = j;
      continue;
    }

    // Identifiers & keywords
    if (/[a-zA-Z_$]/.test(ch)) {
      let j = i + 1;
      while (j < code.length && /[a-zA-Z0-9_$-]/.test(code[j])) {
        j += 1;
      }
      const word = code.slice(i, j);
      const lowerWord = word.toLowerCase();
      if (COMMON_KEYWORDS.has(word) || (lang === 'sql' && COMMON_KEYWORDS.has(lowerWord))) {
        pushToken(tokens, 'keyword', word);
      } else if (/^[A-Z][a-zA-Z0-9_]*$/.test(word)) {
        pushToken(tokens, 'type', word);
      } else {
        pushToken(tokens, 'plain', word);
      }
      i = j;
      continue;
    }

    // Operators / punctuation
    if (/[=<>!+\-*/%&|^~?:]+/.test(ch)) {
      pushToken(tokens, 'operator', ch);
      i += 1;
      continue;
    }

    pushToken(tokens, 'plain', ch);
    i += 1;
  }

  return tokens;
}
