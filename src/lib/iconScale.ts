/**
 * The one ruler every icon and emoji of the interface is drawn with.
 *
 * A size is the box, in px on a computer; phones show the small ones a step larger
 * (`--icon-*` in styles/app/icons.css), where the text next to them is larger too.
 *   12 inside chips and tight labels · 14 lists, menus and buttons · 16 toolbars
 *   20 rail and phone bars · 28 pickers and empty states · 36 page title
 */
export const ICON_SIZES = [12, 14, 16, 20, 28, 36] as const;
export type IconSize = (typeof ICON_SIZES)[number];

/** Side of the square the UI icons are drawn in, and of the page icons' one. */
export const UI_GRID = 24;
export const PAGE_ICON_GRID = 30.4;

/**
 * Line width for a drawing of `grid` units shown at `size` px. A fixed width in drawing units
 * fades as the icon shrinks (0.7 px at 12, a grey blur), so it is set from the size instead:
 * 1 px at 12 and 1.1 px at 14, the stem of the text beside it, up to 2 px at 36.
 */
export function iconStroke(size: number, grid: number = UI_GRID): number {
  return Math.round((((0.55 + size * 0.04) * grid) / size) * 100) / 100;
}
