import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const src = fileURLToPath(new URL('../src/', import.meta.url));

/** The sheets that are there from the start, in the order in which src/index.css brings them, which is the order that counts. */
export const APP_SHEETS = [...readFileSync(`${src}index.css`, 'utf8').matchAll(/^@import '\.\/(.+?)';$/gm)].map((m) => m[1]);

/** Those that a screen brings when it opens. They come after all the others, and win over them. */
export const SCREEN_SHEETS = readdirSync(`${src}styles`).filter((name) => name.endsWith('.css')).map((name) => `styles/${name}`);

/** What is in some sheets, as the browser gets it: one after the other. */
export const styles = (sheets: string[]) => sheets.map((sheet) => readFileSync(src + sheet, 'utf8').replace(/\r\n/g, '\n')).join('\n');
