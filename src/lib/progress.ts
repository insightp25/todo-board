export interface Progress {
  done: number;
  total: number;
  /** 0-100, rounded to the nearest integer. 0 when there are no items. */
  percent: number;
}

export function computeProgress(done: number, total: number): Progress {
  const percent = total === 0 ? 0 : Math.round((done / total) * 100);
  return { done, total, percent };
}

/**
 * Weekly progress from the items of ONE week (period=week, one weekKey).
 * Day items must never be passed in: the caller filters by period.
 */
export function progressOf(items: ReadonlyArray<{ status: string }>): Progress {
  const done = items.filter((item) => item.status === "done").length;
  return computeProgress(done, items.length);
}
