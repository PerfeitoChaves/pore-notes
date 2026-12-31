import type { KeyboardEvent } from 'react';

/**
 * Enter and Space on a row that opens something. The keys pressed on a button inside
 * the row belong to that button: taking them here would leave it dead to the keyboard.
 */
export function onRowKey(e: KeyboardEvent<HTMLElement>, action: () => void): void {
  if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
  e.preventDefault();
  action();
}
