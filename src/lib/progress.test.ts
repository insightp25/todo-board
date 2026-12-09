import { describe, expect, it } from "vitest";
import { computeProgress, progressOf } from "./progress";

const items = (...statuses: string[]) => statuses.map((status) => ({ status }));

describe("weekly progress", () => {
  it("is 0% when there are no items", () => {
    expect(computeProgress(0, 0)).toEqual({ done: 0, total: 0, percent: 0 });
    expect(progressOf([])).toEqual({ done: 0, total: 0, percent: 0 });
  });

  it("rounds to the nearest integer", () => {
    expect(computeProgress(1, 3).percent).toBe(33);
    expect(computeProgress(2, 3).percent).toBe(67);
    expect(computeProgress(1, 2).percent).toBe(50);
    expect(computeProgress(3, 3).percent).toBe(100);
    expect(computeProgress(0, 4).percent).toBe(0);
  });

  it("counts only done items", () => {
    expect(progressOf(items("todo", "doing", "done"))).toEqual({ done: 1, total: 3, percent: 33 });
    expect(progressOf(items("done", "done", "todo"))).toEqual({ done: 2, total: 3, percent: 67 });
    expect(progressOf(items("done", "todo"))).toEqual({ done: 1, total: 2, percent: 50 });
  });
});
