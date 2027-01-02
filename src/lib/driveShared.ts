/** What the sync of the pages and that of their files have in common. */

export class DriveAuthError extends Error {}

/** The app's registration at Google has one of its services switched off. */
export class GoogleOffError extends Error {
  /** Where to switch it on. */
  readonly url: string;
  constructor(what: string, service: string, activationUrl = '') {
    super(`O registro do pore. no Google está com ${what} desligado.`);
    // It came from the network and goes into a link: only a page of Google's will do.
    this.url = /^https:\/\/console\.(cloud|developers)\.google\.com\//.test(activationUrl)
      ? activationUrl
      : `https://console.cloud.google.com/apis/library/${service}`;
  }
}

export class DriveOffError extends GoogleOffError {
  constructor(activationUrl?: string) {
    super('o Drive', 'drive.googleapis.com', activationUrl);
  }
}

/** Why Google said no, as its services tell it. */
export interface GoogleRefusal {
  message?: string;
  errors?: { reason?: string }[];
  details?: { reason?: string; metadata?: { activationUrl?: string } }[];
}

/** Where to switch the service on, when it is that it is off (or '', if Google does not say). */
export function switchOnAt(error: GoogleRefusal | undefined): string | null {
  const off = error?.details?.find((d) => d.reason === 'SERVICE_DISABLED');
  if (off) return off.metadata?.activationUrl ?? '';
  return error?.errors?.some((e) => e.reason === 'accessNotConfigured') ? '' : null;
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
