import { useEffect } from 'react';
import { closeKeySound, startKeySound } from '../lib/keySound/player';
import type { UserPrefs } from '../types/note';

/** Plays the chosen sound while typing, for as long as the setting is on. */
export function useKeySound({ keySound, keySoundPack, keySoundVolume }: UserPrefs): void {
  useEffect(() => {
    if (!keySound) return;
    return startKeySound(keySoundPack, keySoundVolume);
  }, [keySound, keySoundPack, keySoundVolume]);

  useEffect(() => {
    if (!keySound) return;
    return closeKeySound;
  }, [keySound]);
}
