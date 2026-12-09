import { describe, expect, it } from "vitest";
import { MIN_GAP, orderBetween, planMove, resolveTarget } from "./ordering";
import type { Status } from "./schema";

const item = (id: string, status: Status, order: number) => ({ id, status, order });
// todo: a(1) b(2) c(3)   doing: d(1) e(2)   done: (empty)
const board = [
  item("a", "todo", 1),
  item("b", "todo", 2),
  item("c", "todo", 3),
  item("d", "doing", 1),
  item("e", "doing", 2),
];

describe("orderBetween", () => {
  it("uses the midpoint, or steps off the only neighbour", () => {
    expect(orderBetween(1, 3)).toBe(2);
    expect(orderBetween(1, 2)).toBe(1.5);
    expect(orderBetween(undefined, 5)).toBe(4);
    expect(orderBetween(5, undefined)).toBe(6);
    expect(orderBetween(undefined, undefined)).toBe(1);
  });
});

describe("planMove inside one column", () => {
  it("moves down: takes the place of the card it is dropped on (below it)", () => {
    // a dropped on b => b, a, c  => between b(2) and c(3)
    expect(planMove(board, "a", "todo", "b")).toEqual({ id: "a", to: "todo", order: 2.5, renumbered: [] });
    // a dropped on c => b, c, a  => after c
    expect(planMove(board, "a", "todo", "c")).toEqual({ id: "a", to: "todo", order: 4, renumbered: [] });
  });

  it("moves up: takes the place of the card it is dropped on (above it)", () => {
    // c dropped on a => c, a, b => before a(1)
    expect(planMove(board, "c", "todo", "a")).toEqual({ id: "c", to: "todo", order: 0, renumbered: [] });
    // c dropped on b => a, c, b => between a(1) and b(2)
    expect(planMove(board, "c", "todo", "b")).toEqual({ id: "c", to: "todo", order: 1.5, renumbered: [] });
  });

  it("changes nothing when dropped on itself, on its own column, or in the same spot", () => {
    expect(planMove(board, "b", "todo", "b")).toBeNull();
    expect(planMove(board, "b", "todo", null)).toBeNull();
    expect(planMove(board, "b", "todo", "a")).not.toBeNull();
    expect(planMove([item("a", "todo", 1), item("b", "todo", 2)], "a", "todo", "a")).toBeNull();
  });

  it("touches exactly one item (no renumbering) while there is room", () => {
    const plan = planMove(board, "a", "todo", "b");
    expect(plan?.renumbered).toEqual([]);
  });
});

describe("planMove across columns", () => {
  it("inserts above the card it is dropped on", () => {
    // a dropped on e => d, a, e => between d(1) and e(2)
    expect(planMove(board, "a", "doing", "e")).toEqual({ id: "a", to: "doing", order: 1.5, renumbered: [] });
    // a dropped on d => a, d, e => before d(1)
    expect(planMove(board, "a", "doing", "d")).toEqual({ id: "a", to: "doing", order: 0, renumbered: [] });
  });

  it("appends to the end when dropped on the column itself", () => {
    expect(planMove(board, "a", "doing", null)).toEqual({ id: "a", to: "doing", order: 3, renumbered: [] });
    expect(planMove(board, "a", "done", null)).toEqual({ id: "a", to: "done", order: 1, renumbered: [] });
  });

  it("ignores unknown cards", () => {
    expect(planMove(board, "zzz", "done", null)).toBeNull();
    expect(planMove(board, "a", "doing", "zzz")).toBeNull();
  });
});

describe("renumbering a crowded column", () => {
  it("renumbers 1..n when the neighbours are closer than the minimum gap", () => {
    const tight = [
      item("a", "todo", 1),
      item("b", "todo", 1 + MIN_GAP), // gap between b and c is below 2*MIN_GAP
      item("c", "todo", 1 + 2 * MIN_GAP),
      item("x", "todo", 9),
    ];
    // x dropped on c => a, b, x, c  (x moves up, goes above c)
    const plan = planMove(tight, "x", "todo", "c");
    expect(plan).not.toBeNull();
    expect(plan?.order).toBe(3);
    expect(plan?.renumbered).toEqual([
      { id: "b", order: 2 },
      { id: "c", order: 4 },
    ]); // "a" is already 1 and is not rewritten
  });

  it("keeps the resulting sequence correct after renumbering", () => {
    const tight = [item("a", "todo", 1), item("b", "todo", 1 + 1e-7), item("c", "todo", 5)];
    const plan = planMove(tight, "c", "todo", "b");
    const orders = new Map<string, number>(tight.map((i) => [i.id, i.order]));
    orders.set(plan!.id, plan!.order);
    plan!.renumbered.forEach((r) => orders.set(r.id, r.order));
    const sequence = [...orders.entries()].sort((x, y) => x[1] - y[1]).map(([id]) => id);
    expect(sequence).toEqual(["a", "c", "b"]);
  });

  it("does not renumber when the gap is still above the minimum", () => {
    const roomy = [item("a", "todo", 1), item("b", "todo", 1 + 10 * MIN_GAP), item("c", "todo", 9)];
    expect(planMove(roomy, "c", "todo", "b")?.renumbered).toEqual([]);
  });
});

describe("resolveTarget", () => {
  it("recognises columns and cards", () => {
    expect(resolveTarget("done", board)).toEqual({ to: "done", overId: null });
    expect(resolveTarget("d", board)).toEqual({ to: "doing", overId: "d" });
    expect(resolveTarget("nope", board)).toBeNull();
  });
});
