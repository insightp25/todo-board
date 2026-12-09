import { describe, expect, it } from "vitest";
import {
  createItemSchema,
  listQuerySchema,
  statusSchema,
  periodSchema,
  updateItemSchema,
} from "./schema";

const valid = { title: "Write plan", period: "week", periodKey: "2026-W49" };

describe("createItemSchema", () => {
  it("accepts a valid body and trims the title", () => {
    const r = createItemSchema.safeParse({ ...valid, title: "  Write plan  " });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.title).toBe("Write plan");
  });

  it("rejects empty and whitespace-only titles", () => {
    expect(createItemSchema.safeParse({ ...valid, title: "" }).success).toBe(false);
    expect(createItemSchema.safeParse({ ...valid, title: "   " }).success).toBe(false);
  });

  it("allows 200 characters and rejects 201", () => {
    expect(createItemSchema.safeParse({ ...valid, title: "a".repeat(200) }).success).toBe(true);
    expect(createItemSchema.safeParse({ ...valid, title: "a".repeat(201) }).success).toBe(false);
  });

  it("rejects an unknown period", () => {
    expect(createItemSchema.safeParse({ ...valid, period: "month" }).success).toBe(false);
  });

  it("rejects a periodKey that does not fit the period", () => {
    expect(createItemSchema.safeParse({ ...valid, period: "day" }).success).toBe(false);
    expect(createItemSchema.safeParse({ ...valid, periodKey: "2026-W54" }).success).toBe(false);
    expect(
      createItemSchema.safeParse({ ...valid, period: "day", periodKey: "2026-12-05" }).success,
    ).toBe(true);
  });

  it("never carries a client-supplied status", () => {
    const r = createItemSchema.safeParse({ ...valid, status: "done" });
    expect(r.success).toBe(true);
    if (r.success) expect("status" in r.data).toBe(false);
  });
});

describe("updateItemSchema", () => {
  it("accepts each allowed field", () => {
    expect(updateItemSchema.safeParse({ title: "New" }).success).toBe(true);
    expect(updateItemSchema.safeParse({ periodKey: "2026-W50" }).success).toBe(true);
    expect(updateItemSchema.safeParse({ order: 1.5 }).success).toBe(true);
    for (const status of ["todo", "doing", "done"]) {
      expect(updateItemSchema.safeParse({ status }).success).toBe(true);
    }
  });

  it("rejects invalid status values and an empty body", () => {
    expect(updateItemSchema.safeParse({ status: "finished" }).success).toBe(false);
    expect(updateItemSchema.safeParse({}).success).toBe(false);
  });

  it("rejects non-finite order and over-long titles", () => {
    expect(updateItemSchema.safeParse({ order: Number.POSITIVE_INFINITY }).success).toBe(false);
    expect(updateItemSchema.safeParse({ title: "a".repeat(201) }).success).toBe(false);
  });
});

describe("enums and list query", () => {
  it("enforces the three statuses and three periods", () => {
    expect(statusSchema.options).toEqual(["todo", "doing", "done"]);
    expect(periodSchema.options).toEqual(["day", "week", "year"]);
  });

  it("validates the list query", () => {
    expect(listQuerySchema.safeParse({ period: "year", periodKey: "2026" }).success).toBe(true);
    expect(listQuerySchema.safeParse({ period: "year", periodKey: "x" }).success).toBe(false);
    expect(listQuerySchema.safeParse({ period: "week" }).success).toBe(false);
  });
});
