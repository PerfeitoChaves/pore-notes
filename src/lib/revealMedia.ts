import { stageMoves } from './motion/pages';

/** How long to wait for the page to be there, and then for its pictures. */
const PAGE_WAIT_MS = 4000;
const PICTURES_WAIT_MS = 1500;

const loading = (el: Element) => el instanceof HTMLImageElement && !el.complete;

/**
 * Brings the block that shows a file into view and points at it. The page may
 * still be on its way in, and pictures above the block push it down as they
 * load, so this waits for both. `onMissing` runs when the page shows its text
 * instead of blocks.
 */
export function revealMedia(root: () => HTMLElement | null, src: string, onMissing?: () => void): () => void {
  const started = performance.now();
  let foundAt = 0;
  let frame = 0;
  const look = () => {
    const now = performance.now();
    const blocks = Array.from(root()?.querySelectorAll<HTMLElement>('[data-media-src]') ?? []);
    const at = blocks.findIndex((el) => el.dataset.mediaSrc === src);
    if (at >= 0 && !stageMoves()) {
      foundAt ||= now;
      const unsettled = blocks
        .slice(0, at + 1)
        .some((el) => el.querySelector('.pore-image-stage > .pore-media-placeholder') || [...el.querySelectorAll('img')].some(loading));
      if (!unsettled || now - foundAt > PICTURES_WAIT_MS) {
        const block = blocks[at];
        block.scrollIntoView({ block: 'center' });
        block.classList.add('pore-media-flash');
        window.setTimeout(() => block.classList.remove('pore-media-flash'), 1300);
        return;
      }
    }
    if (at < 0 && now - started > PAGE_WAIT_MS) {
      onMissing?.();
      return;
    }
    frame = requestAnimationFrame(look);
  };
  frame = requestAnimationFrame(look);
  return () => cancelAnimationFrame(frame);
}
