/**
 * Turns on the app's motion. Every part listens for itself, so a component
 * only has to say what it is: `data-opens` on what opens a page, `data-item`
 * on what can move between lists.
 */
import { installListMotion } from './lists.ts';
import { installPageMotion } from './pages.ts';
import { installMotionRuntime } from './runtime.ts';
import { installSheetMotion } from './sheets.ts';
import { installTouchMotion } from './touch.ts';

export function installMotion(): void {
  installMotionRuntime();
  installPageMotion();
  installListMotion();
  installSheetMotion();
  installTouchMotion();
}
