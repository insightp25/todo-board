import { describe, expect, it } from "vitest";
import { resolveDrop } from "./dnd";

const items = [
  { id: "a", status: "todo" as const, order: 1 },
  { id: "b", status: "doing" as const, order: 1 },
];

describe("resolveDrop", () => {
  it("moves to the end of another column when dropped on its empty space", () => {
    expect(resolveDrop({ active: { id: "a" }, over: { id: "done" } }, items)).toEqual({
      id: "a",
      to: "done",
      order: 1,
      renumbered: [],
    });
    expect(resolveDrop({ active: { id: "b" }, over: { id: "todo" } }, items)?.to).toBe("todo");
  });

  it("moves into the column of the card it is dropped on", () => {
    expect(resolveDrop({ active: { id: "a" }, over: { id: "b" } }, items)).toMatchObject({
      id: "a",
      to: "doing",
      order: 0,
    });
  });

  it("ignores drops outside any column", () => {
    expect(resolveDrop({ active: { id: "a" }, over: null }, items)).toBeNull();
  });

  it("ignores drops on its own column space, on itself, and unknown targets", () => {
    expect(resolveDrop({ active: { id: "a" }, over: { id: "todo" } }, items)).toBeNull();
    expect(resolveDrop({ active: { id: "a" }, over: { id: "a" } }, items)).toBeNull();
    expect(resolveDrop({ active: { id: "a" }, over: { id: "nope" } }, items)).toBeNull();
    expect(resolveDrop({ active: { id: "zzz" }, over: { id: "done" } }, items)).toBeNull();
  });
});
