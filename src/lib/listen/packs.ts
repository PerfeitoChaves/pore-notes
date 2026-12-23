import { RATE } from './voices.ts';

/**
 * Voices that live inside the app: downloaded once, they speak without the internet.
 * On a phone PoreNeural.java keeps them; on a computer, desktop/neural-voice.mjs.
 */
export interface VoicePack {
  id: string;
  name: string;
  about: string;
  license: string;
  /** The voice it is known by. */
  voice: string;
  bytes: number;
  /** Bytes that arrived so far. */
  done: number;
  /** The device has the memory it asks for. */
  fits: boolean;
  /** Seconds of voice made in one second here; 0 until it was timed. */
  speed: number;
  state: 'absent' | 'downloading' | 'wifi' | 'checking' | 'ready' | 'failed';
  /** 'network', 'space', 'damaged' or 'voice', when it failed. */
  error: string;
}

export interface PackHost {
  list(): Promise<VoicePack[]>;
  /** `metered` allows the phone's data plan. */
  install(id: string, metered: boolean): Promise<void>;
  cancel(id: string): Promise<void>;
  remove(id: string): Promise<void>;
}

export const isArriving = (pack: VoicePack) => pack.state === 'downloading' || pack.state === 'wifi' || pack.state === 'checking';

/** Makes voice quicker than it is heard, with something to spare for the longer sentences. */
export const keepsUp = (pack: VoicePack, rate: number) => pack.speed === 0 || pack.speed >= rate * 1.2;

const megabytes = (bytes: number) => Math.max(0, Math.round(bytes / 1e6)).toLocaleString('pt-BR');
const times = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}×`;

const TROUBLE: Record<string, string> = {
  network: 'O download parou. Veja a conexão',
  space: 'Falta espaço no aparelho',
  damaged: 'O arquivo chegou com defeito',
  voice: 'Este aparelho não conseguiu usar esta voz',
};

/** How a pack stands, in a line. */
export function packLine(pack: VoicePack, rate: number): string {
  switch (pack.state) {
    case 'downloading':
      return `${megabytes(pack.done)} de ${megabytes(pack.bytes)} MB`;
    case 'wifi':
      return `Esperando o Wi-Fi para baixar ${megabytes(pack.bytes)} MB`;
    case 'checking':
      return 'Conferindo e testando a voz…';
    case 'failed':
      return TROUBLE[pack.error] ?? TROUBLE.network;
    case 'ready':
      if (!keepsUp(pack, rate)) return `Lenta neste aparelho: a ${times(rate)} vai fazer pausas para carregar`;
      // Only worth telling when the speed can be set beyond it.
      return pack.speed > 0 && !keepsUp(pack, RATE.max)
        ? `Pronta. Neste aparelho, acompanha até ${times(Math.floor((pack.speed / 1.2) * 10) / 10)}`
        : 'Pronta';
    default:
      return pack.fits ? `${megabytes(pack.bytes)} MB` : `${megabytes(pack.bytes)} MB. Este aparelho tem pouca memória para ela`;
  }
}
