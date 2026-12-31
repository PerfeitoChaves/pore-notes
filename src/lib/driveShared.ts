/** What the sync of the pages and that of their files have in common. */

export class DriveAuthError extends Error {}

/** The app's registration at Google has the Drive switched off. */
export class DriveOffError extends Error {
  /** Where to switch it on. */
  readonly url: string;
  constructor(activationUrl = '') {
    super('O registro do pore. no Google está com o Drive desligado.');
    // It came from the network and goes into a link: only a page of Google's will do.
    this.url = /^https:\/\/console\.(cloud|developers)\.google\.com\//.test(activationUrl)
      ? activationUrl
      : 'https://console.cloud.google.com/apis/library/drive.googleapis.com';
  }
}

/** Google was not reached, or no longer is. */
export class DriveDropError extends Error {
  constructor() {
    super('A conexão com o Google Drive caiu.');
  }
}

export class DriveFullError extends Error {
  constructor() {
    super('Seu Google Drive está sem espaço.');
  }
}

/** Short stable hash (FNV-1a, 53-bit) of a string. */
export function hashText(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
  }
  return ((h1 >>> 0).toString(36) + (h2 >>> 0).toString(36)).slice(0, 14);
}

export async function pool<T>(items: T[], size: number, fn: (item: T) => Promise<void>): Promise<void> {
  let i = 0;
  const run = async () => {
    while (i < items.length) await fn(items[i++]);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, run));
}

/** A sync ends well with files that the Drive did not take: this device has the only copy of them. */
export const onlyHere = (stuck: { way: 'up' | 'down' }[]) => stuck.some((file) => file.way === 'up');
