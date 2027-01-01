import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import { hasMoves, itemKey, movePlan, type ExplorerModel, type ItemRef, type MovePlan, type PlaceRef } from '../lib/explorer';
import { plural } from '../lib/plural';

const EXPLORER_DND_MIME = 'application/x-pore-explorer';
/** Held this long over a closed folder of the tree, a drag opens it. */
const OPEN_AFTER_MS = 650;

/** A tag with how many things are being dragged, in place of a picture of only one of them. */
function dragBadge(e: DragEvent, count: number) {
  const badge = document.createElement('div');
  badge.className = 'explorer-drag-badge';
  badge.textContent = plural(count, 'item', 'itens');
  document.body.append(badge);
  e.dataTransfer.setDragImage(badge, -12, -8);
  window.setTimeout(() => badge.remove());
}

/** Dragging things of the explorer to where they should be: all that is picked goes together. */
export function useExplorerDrag({
  model,
  fileFolder,
  picked,
  movable,
  onMove,
  onLinger,
}: {
  model: ExplorerModel;
  fileFolder: ReadonlyMap<string, string | null>;
  picked: readonly ItemRef[];
  movable: boolean;
  onMove: (plan: MovePlan, target: PlaceRef) => void;
  /** The drag stopped over this target, as if waiting for it to open. */
  onLinger: (key: string) => void;
}) {
  const now = useRef({ model, fileFolder, picked, movable, onMove, onLinger });
  now.current = { model, fileFolder, picked, movable, onMove, onLinger };
  // What is dragged cannot be read from the event before the drop.
  const dragged = useRef<ItemRef[] | null>(null);
  const over = useRef<string | null>(null);
  const timer = useRef(0);
  const [dropTarget, setDropTarget] = useState<string | null>(null);

  const setOver = useCallback((key: string | null) => {
    if (over.current === key) return;
    over.current = key;
    setDropTarget(key);
    window.clearTimeout(timer.current);
    if (key) timer.current = window.setTimeout(() => now.current.onLinger(key), OPEN_AFTER_MS);
  }, []);

  const endDrag = useCallback(() => {
    dragged.current = null;
    setOver(null);
  }, [setOver]);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const startDrag = useCallback((item: ItemRef, e: DragEvent<HTMLElement>) => {
    if (!now.current.movable) return;
    const { picked: others } = now.current;
    const key = itemKey(item);
    const items = others.some((other) => itemKey(other) === key) ? [...others] : [item];
    dragged.current = items;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(EXPLORER_DND_MIME, String(items.length));
    if (items.length > 1) dragBadge(e, items.length);
  }, []);

  const getDropProps = useCallback(
    (key: string, place: PlaceRef) => {
      const planHere = () =>
        dragged.current && movePlan(now.current.model, now.current.fileFolder, dragged.current, place);
      return {
        onDragOver: (e: DragEvent<HTMLElement>) => {
          const plan = planHere();
          if (!plan) return;
          if (hasMoves(plan)) {
            e.preventDefault();
            e.stopPropagation();
            e.dataTransfer.dropEffect = 'move';
            setOver(key);
          } else if (plan.refused === 0) {
            // Already here: letting go changes nothing, and what is around this place is not the target.
            e.stopPropagation();
            setOver(null);
          }
        },
        onDragLeave: (e: DragEvent<HTMLElement>) => {
          if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
          if (over.current === key) setOver(null);
        },
        onDrop: (e: DragEvent<HTMLElement>) => {
          const plan = planHere();
          if (!plan || !hasMoves(plan)) return;
          e.preventDefault();
          e.stopPropagation();
          endDrag();
          now.current.onMove(plan, place);
        },
      };
    },
    [endDrag, setOver],
  );

  return { dropTarget, startDrag, endDrag, getDropProps };
}
