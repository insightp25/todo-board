import { planMove, resolveTarget, type MovePlan } from "./ordering";
import type { Status } from "./schema";

interface DragEndLike {
  active: { id: string | number };
  over: { id: string | number } | null;
}

/**
 * Turns a drag-end event into a move, or null when nothing should change
 * (dropped outside every column, in the same spot, or unknown card).
 * Columns are droppables whose id is the status name; cards are droppables
 * whose id is the item id.
 */
export function resolveDrop(
  event: DragEndLike,
  items: ReadonlyArray<{ id: string; status: Status; order: number }>,
): MovePlan | null {
  if (!event.over) return null;
  const target = resolveTarget(event.over.id, items);
  if (!target) return null;
  return planMove(items, String(event.active.id), target.to, target.overId);
}
