/**
 * Which reader opens each kind of file. Pure, by name and type only: what is
 * inside is looked at later, by the reader itself.
 */

/** A file wherever it is: kept by the app, or still inside a ZIP. */
export interface ReadableFile {
  /** Changes when the file does; readers start over with it. */
  key: string;
  name: string;
  mime: string;
  size: number;
  load: () => Promise<Blob | null>;
  /** It came from a stranger: what is in it fetches nothing from outside. */
  offline?: boolean;
  /** An address that plays it from any point, without loading all of it first. */
  url?: string;
  /** Set for files of the Cofre, which are not just downloaded: takes this one out, or one from inside it. */
  saveOutside?: (inner?: ReadableFile) => void;
}

export type ReaderId =
  | 'image'
  | 'pdf'
  | 'audio'
  | 'video'
  | 'book'
  | 'docx'
  | 'sheet'
  | 'slides'
  | 'markdown'
  | 'web'
  | 'json'
  | 'text'
  | 'zip';

/** Text formats by extension, with the language that colours them ('texto' = none). */
const TEXT_LANGUAGES: Record<string, string> = {
  txt: 'texto', log: 'texto', srt: 'texto', vtt: 'texto', tex: 'texto', diff: 'texto', patch: 'texto', reg: 'texto',
  yml: 'yaml', yaml: 'yaml', toml: 'yaml', ini: 'yaml', conf: 'yaml', cfg: 'yaml', env: 'yaml', properties: 'yaml',
  service: 'yaml', tf: 'yaml',
  sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash', ps1: 'bash', bat: 'texto', cmd: 'texto',
  py: 'python', rb: 'python', r: 'python', jl: 'python', pl: 'python',
  js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript',
  java: 'java', kt: 'java', c: 'c', h: 'c', cpp: 'c', hpp: 'c', cs: 'java', go: 'go', rs: 'rust', swift: 'swift',
  php: 'php', lua: 'sql', sql: 'sql', css: 'css', scss: 'css', less: 'css', xml: 'html', vue: 'html', svelte: 'html',
  gradle: 'java', dart: 'java', ics: 'texto', vcf: 'texto',
};

/** Names without an extension that are still known to be text. */
const TEXT_NAMES = /^(dockerfile|makefile|readme|license|changelog|hosts|fstab|crontab|\.?(env|gitignore|bashrc|zshrc|profile))$/;

export function extensionOf(name: string): string {
  return /\.([a-z0-9]{1,10})$/i.exec(name.trim())?.[1].toLowerCase() ?? '';
}

/** The language that colours a text file, or null when the name does not tell that it is one. */
export function textLanguageOf(name: string): string | null {
  const base = name.trim().toLowerCase().split(/[\\/]/).pop() ?? '';
  if (TEXT_NAMES.test(base)) return base.includes('docker') || base.includes('make') ? 'bash' : 'yaml';
  return TEXT_LANGUAGES[extensionOf(base)] ?? null;
}

/** The reader for a file, or null when the app has none for it. */
export function readerOf(file: { name: string; mime: string }): ReaderId | null {
  const mime = file.mime.toLowerCase().split(';')[0].trim();
  const ext = extensionOf(file.name);
  if (ext === 'epub' || mime === 'application/epub+zip') return 'book';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (ext === 'docx' || mime.endsWith('wordprocessingml.document')) return 'docx';
  if (ext === 'pptx' || mime.endsWith('presentationml.presentation')) return 'slides';
  if (/^(xlsx|xlsm|xls|csv|tsv)$/.test(ext) || mime === 'text/csv' || mime.endsWith('spreadsheetml.sheet')) return 'sheet';
  // By name before by type: systems call a .ts file a video and a .md one plain text.
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'html' || ext === 'htm') return 'web';
  if (/^(json|geojson|webmanifest|ipynb)$/.test(ext)) return 'json';
  if (ext === 'zip' || ext === 'jar' || ext === 'apk' || mime === 'application/zip' || mime === 'application/x-zip-compressed') {
    return 'zip';
  }
  if (textLanguageOf(file.name)) return 'text';
  if (mime.startsWith('image/') || /^(png|jpe?g|gif|webp|avif|bmp|svg|ico)$/.test(ext)) return 'image';
  if (mime.startsWith('video/') || /^(mp4|m4v|webm|mov|mkv|ogv)$/.test(ext)) return 'video';
  if (mime.startsWith('audio/') || /^(mp3|wav|ogg|m4a|aac|flac|opus)$/.test(ext)) return 'audio';
  if (mime === 'text/markdown') return 'markdown';
  if (mime === 'text/html') return 'web';
  if (mime === 'application/json') return 'json';
  if (mime.startsWith('text/')) return 'text';
  return null;
}

/** Whether these first bytes read as text, for files whose name says nothing. */
export function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  if (bytes.includes(0)) return false;
  try {
    // The cut may fall in the middle of a letter: `stream` lets the last one be incomplete.
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/** Text of a file, whatever it was saved with: UTF-8, UTF-16 or the old Windows alphabet. */
export function decodeText(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}
