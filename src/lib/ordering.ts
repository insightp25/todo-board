import { STATUSES, type Status } from "./schema";

/** Below this gap between neighbours the column is renumbered 1..n. */
export const MIN_GAP = 1e-6;

interface Placed {
  id: string;
  status: Status;
  order: number;
}

export interface MovePlan {
  id: string;
  to: Status;
  /** New `order` of the moved item. */
  order: number;
  /** Other items whose `order` must change too (only when the column is renumbered). */
  renumbered: { id: string; order: number }[];
}

const byOrder = (a: Placed, b: Placed) => a.order - b.order || a.id.localeCompare(b.id);

/** An order value strictly between two neighbours (either may be missing). */
export function orderBetween(prev: number | undefined, next: number | undefined): number {
  if (prev === undefined && next === undefined) return 1;
  if (prev === undefined) return (next as number) - 1;
  if (next === undefined) return prev + 1;
  return (prev + next) / 2;
}

/**
 * Where `activeId` ends up when dropped.
 *  - `overId` is the card it was dropped on, or null when dropped on the column
 *    itself (then it goes to the end of that column).
 *  - Inside one column the card takes the place of the card it was dropped on
 *    (below it when moving down, above it when moving up). Across columns it is
 *    inserted above the card it was dropped on.
 * Returns null when nothing changes.
 */
export function planMove(
  items: ReadonlyArray<Placed>,
  activeId: string,
  to: Status,
  overId: string | null,
): MovePlan | null {
  const active = items.find((i) => i.id === activeId);
  if (!active || overId === activeId) return null;

  const column = items.filter((i) => i.status === to).sort(byOrder);
  const others = column.filter((i) => i.id !== activeId);
  const sameColumn = active.status === to;
  const oldIndex = column.findIndex((i) => i.id === activeId);

  let insertAt: number;
  if (overId === null) {
    if (sameColumn) return null; // dropped on its own column's empty space
    insertAt = others.length;
  } else {
    const over = others.findIndex((i) => i.id === overId);
    if (over === -1) return null;
    const overInColumn = column.findIndex((i) => i.id === overId);
    insertAt = sameColumn && oldIndex < overInColumn ? over + 1 : over;
  }
  if (sameColumn && insertAt === oldIndex) return null;

  const prev = others[insertAt - 1];
  const next = others[insertAt];
  const order = orderBetween(prev?.order, next?.order);

  const crowded = prev !== undefined && next !== undefined && (next.order - prev.order) / 2 <= MIN_GAP;
  if (!crowded) return { id: activeId, to, order, renumbered: [] };

  // Neighbours are too close for another midpoint: renumber the whole column.
  const sequence = [...others.slice(0, insertAt), active, ...others.slice(insertAt)];
  const renumbered = sequence
    .map((item, index) => ({ id: item.id, order: index + 1 }))
    .filter((entry) => entry.id !== activeId && items.find((i) => i.id === entry.id)?.order !== entry.order);
  return { id: activeId, to, order: sequence.indexOf(active) + 1, renumbered };
}

/** Resolves a drag-end into a column and (optionally) the card dropped on. */
export function resolveTarget(
  overId: string | number,
  items: ReadonlyArray<Placed>,
): { to: Status; overId: string | null } | null {
  const id = String(overId);
  const column = STATUSES.find((status) => status === id);
  if (column) return { to: column, overId: null };
  const card = items.find((i) => i.id === id);
  return card ? { to: card.status, overId: card.id } : null;
}
