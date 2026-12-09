import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { closeAllClients, getDb } from "./db";
import { GET, POST } from "@/app/api/items/route";
import { DELETE, PATCH } from "@/app/api/items/[id]/route";
import { POST as RESTORE } from "@/app/api/items/[id]/restore/route";
import { ObjectId } from "mongodb";
import { PURGE_AFTER_SECONDS } from "./undo";
import { ITEM_INDEX_KEY, COLLECTION } from "./items";
import { SESSIONS, USERS } from "./auth/store";
import { ALICE, loginAs } from "@/test/auth";

let server: MongoMemoryServer;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "todo_api_test";
});

afterAll(async () => {
  await closeAllClients();
  await server.stop();
});

// Every request is sent as this logged-in user (alice).
let cookie = "";

beforeEach(async () => {
  const db = await getDb();
  await db.collection(COLLECTION).deleteMany({});
  await db.collection(USERS).deleteMany({});
  await db.collection(SESSIONS).deleteMany({});
  cookie = (await loginAs(ALICE)).cookie;
});

const WEEK = "2026-W49";
const DAY = "2026-12-05";

const jsonReq = (method: string, body: unknown, url = "http://test/api/items") =>
  new Request(url, {
    method,
    headers: { "content-type": "application/json", cookie },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function create(title: string, period = "week", periodKey = WEEK) {
  const res = await POST(jsonReq("POST", { title, period, periodKey }));
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; status: string; order: number; title: string };
}

const patch = (id: string, body: unknown) => PATCH(jsonReq("PATCH", body), ctx(id));

async function list(period: string, periodKey: string) {
  const res = await GET(
    new Request(`http://test/api/items?period=${period}&periodKey=${periodKey}`, { headers: { cookie } }),
  );
  return { res, body: await res.json() };
}

describe("POST /api/items", () => {
  it("creates with status todo and returns 201", async () => {
    const item = await create("Write report");
    expect(item.status).toBe("todo");
    expect(item.title).toBe("Write report");
    expect(item.id).toMatch(/^[0-9a-f]{24}$/);
  });

  it("ignores a client-supplied status", async () => {
    const res = await POST(
      jsonReq("POST", { title: "x", period: "week", periodKey: WEEK, status: "done" }),
    );
    expect(res.status).toBe(201);
    expect((await res.json()).status).toBe("todo");
  });

  it("appends new items to the end of the todo column", async () => {
    const a = await create("a");
    const b = await create("b");
    const c = await create("c");
    expect(a.order).toBeLessThan(b.order);
    expect(b.order).toBeLessThan(c.order);
  });

  it.each([
    ["empty title", { title: "", period: "week", periodKey: WEEK }],
    ["whitespace title", { title: "   ", period: "week", periodKey: WEEK }],
    ["201-char title", { title: "a".repeat(201), period: "week", periodKey: WEEK }],
    ["unknown period", { title: "x", period: "month", periodKey: WEEK }],
    ["key not matching period", { title: "x", period: "day", periodKey: WEEK }],
    ["missing periodKey", { title: "x", period: "week" }],
  ])("rejects %s with 400", async (_name, body) => {
    expect((await POST(jsonReq("POST", body))).status).toBe(400);
  });

  it("accepts a 200-char title", async () => {
    const res = await POST(
      jsonReq("POST", { title: "a".repeat(200), period: "week", periodKey: WEEK }),
    );
    expect(res.status).toBe(201);
  });

  it("rejects malformed JSON with 400", async () => {
    expect((await POST(jsonReq("POST", "{not json"))).status).toBe(400);
  });
});

describe("PATCH /api/items/:id", () => {
  it("updates the title and the period key", async () => {
    const item = await create("old");
    const res = await patch(item.id, { title: "new", periodKey: "2026-W50" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.title).toBe("new");
    expect(body.periodKey).toBe("2026-W50");
  });

  it("allows every status transition in both directions", async () => {
    const item = await create("t");
    const path = ["doing", "done", "todo", "done", "doing", "todo", "done"] as const;
    for (const status of path) {
      const res = await patch(item.id, { status });
      expect(res.status).toBe(200);
      expect((await res.json()).status).toBe(status);
    }
  });

  it("appends to the target column when moved without an explicit order", async () => {
    const a = await create("a");
    const b = await create("b");
    await patch(a.id, { status: "done" });
    const moved = await (await patch(b.id, { status: "done" })).json();
    const first = (await list("week", WEEK)).body.items.find(
      (i: { id: string }) => i.id === a.id,
    );
    expect(moved.order).toBeGreaterThan(first.order);
  });

  it("stores an explicit order", async () => {
    const item = await create("a");
    expect((await (await patch(item.id, { order: 0.5 })).json()).order).toBe(0.5);
  });

  it.each([
    ["invalid status", { status: "finished" }],
    ["empty body", {}],
    ["empty title", { title: "" }],
    ["non-numeric order", { order: "first" }],
    ["period key not valid for the item's period", { periodKey: "2026-12-05" }],
  ])("rejects %s with 400", async (_name, body) => {
    const item = await create("a");
    expect((await patch(item.id, body)).status).toBe(400);
  });

  it("returns 404 for an unknown id and 400 for a malformed id", async () => {
    expect((await patch("a".repeat(24), { title: "x" })).status).toBe(404);
    expect((await patch("not-an-object-id", { title: "x" })).status).toBe(400);
  });
});

const del = (id: string) => DELETE(new Request("http://test", { method: "DELETE", headers: { cookie } }), ctx(id));
const restore = (id: string) => RESTORE(new Request("http://test", { method: "POST", headers: { cookie } }), ctx(id));

describe("DELETE /api/items/:id (soft delete)", () => {
  it("hides the item from lists but keeps the document for undo", async () => {
    const item = await create("gone");
    const res = await del(item.id);
    expect(res.status).toBe(200);
    expect((await list("week", WEEK)).body.items).toEqual([]);
    const db = await getDb();
    const doc = await db.collection(COLLECTION).findOne({ _id: new ObjectId(item.id) });
    expect(doc?.deletedAt).toBeInstanceOf(Date);
  });

  it("returns 404 for an unknown or already deleted id and 400 for a malformed id", async () => {
    const item = await create("once");
    expect((await del(item.id)).status).toBe(200);
    expect((await del(item.id)).status).toBe(404);
    expect((await del("b".repeat(24))).status).toBe(404);
    expect((await del("nope")).status).toBe(400);
  });

  it("cannot edit a deleted item", async () => {
    const item = await create("x");
    await del(item.id);
    expect((await patch(item.id, { title: "y" })).status).toBe(404);
  });
});

describe("POST /api/items/:id/restore", () => {
  it("brings the item back to its old column and position", async () => {
    const a = await create("a");
    const b = await create("b");
    const c = await create("c");
    await patch(b.id, { status: "doing" });
    const place = (items: { id: string; title: string; status: string; order: number }[]) =>
      items.map(({ id, title, status, order }) => ({ id, title, status, order }));
    const before = place((await list("week", WEEK)).body.items);

    await del(b.id);
    await del(c.id);
    expect((await list("week", WEEK)).body.items.map((i: { title: string }) => i.title)).toEqual(["a"]);

    const res = await restore(b.id);
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe("doing");
    await restore(c.id);
    expect(place((await list("week", WEEK)).body.items)).toEqual(before);
    expect(a.id).toBeDefined();
  });

  it("is excluded from weekly progress while deleted and counted again once restored", async () => {
    const a = await create("a");
    await create("b");
    await patch(a.id, { status: "done" });
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 1, total: 2, percent: 50 });

    await del(a.id);
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 0, total: 1, percent: 0 });

    await restore(a.id);
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 1, total: 2, percent: 50 });
  });

  it("returns 404 for an item that is not deleted or unknown, 400 for a malformed id", async () => {
    const item = await create("alive");
    expect((await restore(item.id)).status).toBe(404);
    expect((await restore("c".repeat(24))).status).toBe(404);
    expect((await restore("nope")).status).toBe(400);
  });

  it("returns 409 after the undo window and leaves the item deleted", async () => {
    const item = await create("late");
    await del(item.id);
    const db = await getDb();
    await db
      .collection(COLLECTION)
      .updateOne({ _id: new ObjectId(item.id) }, { $set: { deletedAt: new Date(Date.now() - 60_000) } });

    expect((await restore(item.id)).status).toBe(409);
    expect((await list("week", WEEK)).body.items).toEqual([]);
  });

  it("still works just inside the window", async () => {
    const item = await create("just in time");
    await del(item.id);
    const db = await getDb();
    await db
      .collection(COLLECTION)
      .updateOne({ _id: new ObjectId(item.id) }, { $set: { deletedAt: new Date(Date.now() - 9_000) } });
    expect((await restore(item.id)).status).toBe(200);
  });

  it("registers a TTL index that purges deleted items later", async () => {
    await create("trigger index creation");
    const db = await getDb();
    const ttl = (await db.collection(COLLECTION).indexes()).find((i) => i.key.deletedAt === 1);
    expect(ttl?.expireAfterSeconds).toBe(PURGE_AFTER_SECONDS);
  });
});

describe("GET /api/items", () => {
  it("returns only the requested period and key", async () => {
    await create("w49");
    await create("w50", "week", "2026-W50");
    await create("day", "day", DAY);
    const { res, body } = await list("week", WEEK);
    expect(res.status).toBe(200);
    expect(body.items.map((i: { title: string }) => i.title)).toEqual(["w49"]);
  });

  it("orders items by status then order", async () => {
    const a = await create("a");
    const b = await create("b");
    const c = await create("c");
    await patch(c.id, { status: "doing" });
    await patch(a.id, { order: 5 });
    await patch(b.id, { order: 2 });
    const { body } = await list("week", WEEK);
    expect(body.items.map((i: { title: string }) => i.title)).toEqual(["c", "b", "a"]);
  });

  it("includes weekly progress only for period=week", async () => {
    await create("a");
    expect((await list("week", WEEK)).body.progress).toBeDefined();
    expect((await list("day", DAY)).body.progress).toBeUndefined();
    expect((await list("year", "2026")).body.progress).toBeUndefined();
  });

  it("computes progress from week items and ignores day items", async () => {
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 0, total: 0, percent: 0 });

    const a = await create("a");
    const b = await create("b");
    const c = await create("c");
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 0, total: 3, percent: 0 });

    await patch(a.id, { status: "done" });
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 1, total: 3, percent: 33 });

    await patch(b.id, { status: "done" });
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 2, total: 3, percent: 67 });

    // Leaving done lowers progress again.
    await patch(b.id, { status: "doing" });
    expect((await list("week", WEEK)).body.progress.done).toBe(1);

    // Day items, even finished ones, never change weekly progress.
    const dayItem = await create("day", "day", DAY);
    await patch(dayItem.id, { status: "done" });
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 1, total: 3, percent: 33 });

    // Creating and deleting week items recomputes.
    const d = await create("d");
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 1, total: 4, percent: 25 });
    await DELETE(new Request("http://test", { method: "DELETE", headers: { cookie } }), ctx(d.id));
    await DELETE(new Request("http://test", { method: "DELETE", headers: { cookie } }), ctx(c.id));
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 1, total: 2, percent: 50 });
  });

  it("rejects a missing or invalid query with 400", async () => {
    expect((await GET(new Request("http://test/api/items", { headers: { cookie } }))).status).toBe(400);
    expect((await list("week", "2026-12-05")).res.status).toBe(400);
    expect((await list("decade", "2020")).res.status).toBe(400);
  });
});

describe("collection indexes", () => {
  it("creates the compound index { period, periodKey, status, order }", async () => {
    await create("trigger index creation");
    const db = await getDb();
    const indexes = await db.collection(COLLECTION).indexes();
    expect(indexes.some((i) => JSON.stringify(i.key) === JSON.stringify(ITEM_INDEX_KEY))).toBe(
      true,
    );
  });
});

describe("parent links (day -> week -> year)", () => {
  const YEAR = "2026";
  const make = async (title: string, period: string, periodKey: string, parentId?: string) => {
    const res = await POST(jsonReq("POST", { title, period, periodKey, ...(parentId ? { parentId } : {}) }));
    return { res, body: await res.json() };
  };

  it("lets a day item point at a week item and a week item at a year item", async () => {
    const year = (await make("연간", "year", YEAR)).body;
    const week = await make("주간", "week", WEEK, year.id);
    expect(week.res.status).toBe(201);
    expect(week.body.parentId).toBe(year.id);
    const day = await make("일일", "day", DAY, week.body.id);
    expect(day.res.status).toBe(201);
    expect(day.body.parentId).toBe(week.body.id);
    expect((await list("day", DAY)).body.items[0].parentId).toBe(week.body.id);
  });

  it("rejects a parent from a different week or year", async () => {
    const otherWeek = (await make("지난주", "week", "2026-W48")).body;
    const otherYear = (await make("작년", "year", "2025")).body;
    expect((await make("x", "day", DAY, otherWeek.id)).res.status).toBe(400);
    expect((await make("x", "week", WEEK, otherYear.id)).res.status).toBe(400);
    const day = (await make("y", "day", DAY)).body;
    expect((await patch(day.id, { parentId: otherWeek.id })).status).toBe(400);
  });

  it("names the parent and lists the children, in both directions", async () => {
    const year = (await make("연간", "year", YEAR)).body;
    const week = (await make("주간", "week", WEEK, year.id)).body;
    expect(week.parentTitle).toBe("연간");
    const d1 = (await make("화", "day", "2026-12-01", week.id)).body;
    await make("토", "day", DAY, week.id);
    await patch(d1.id, { status: "done" });

    const weekRow = (await list("week", WEEK)).body.items[0];
    expect(weekRow.parentTitle).toBe("연간");
    expect(weekRow.children.map((c: { title: string; status: string }) => [c.title, c.status])).toEqual([
      ["화", "done"], // 2026-12-01 comes before 2026-12-05
      ["토", "todo"],
    ]);
    const yearRow = (await list("year", YEAR)).body.items[0];
    expect(yearRow.parentTitle).toBeNull();
    expect(yearRow.children).toEqual([expect.objectContaining({ title: "주간", periodKey: WEEK })]);
    const dayRow = (await list("day", DAY)).body.items[0];
    expect(dayRow.parentTitle).toBe("주간");
    expect(dayRow.children).toEqual([]);
  });

  it("drops deleted children from the list and returns them after undo", async () => {
    const week = (await make("주간", "week", WEEK)).body;
    const day = (await make("일", "day", DAY, week.id)).body;
    await del(day.id);
    expect((await list("week", WEEK)).body.items[0].children).toEqual([]);
    await restore(day.id);
    expect((await list("week", WEEK)).body.items[0].children).toHaveLength(1);
  });

  it("returns the relations in update and restore responses too", async () => {
    const week = (await make("주간", "week", WEEK)).body;
    const day = (await make("일", "day", DAY)).body;
    expect((await (await patch(day.id, { parentId: week.id })).json()).parentTitle).toBe("주간");
    await del(week.id);
    const back = await (await restore(week.id)).json();
    expect(back.children.map((c: { id: string }) => c.id)).toEqual([day.id]);
  });

  it("starts without a parent", async () => {
    expect((await make("혼자", "day", DAY)).body.parentId).toBeNull();
  });

  it("rejects every other combination with 400", async () => {
    const year = (await make("연간", "year", YEAR)).body;
    const week = (await make("주간", "week", WEEK)).body;
    const day = (await make("일일", "day", DAY)).body;
    expect((await make("x", "day", DAY, year.id)).res.status).toBe(400); // day -> year
    expect((await make("x", "day", DAY, day.id)).res.status).toBe(400); // day -> day
    expect((await make("x", "week", WEEK, week.id)).res.status).toBe(400); // week -> week
    expect((await make("x", "week", WEEK, day.id)).res.status).toBe(400); // week -> day
    expect((await make("x", "year", YEAR, year.id)).res.status).toBe(400); // year -> anything
    expect((await make("x", "year", YEAR, week.id)).res.status).toBe(400);
    expect((await make("x", "day", DAY, "a".repeat(24))).res.status).toBe(400); // unknown parent
    expect((await make("x", "day", DAY, "not-an-id")).res.status).toBe(400);
  });

  it("validates the parent on update too, and can unlink", async () => {
    const year = (await make("연간", "year", YEAR)).body;
    const week = (await make("주간", "week", WEEK)).body;
    const day = (await make("일일", "day", DAY)).body;

    expect((await patch(day.id, { parentId: year.id })).status).toBe(400);
    const linked = await patch(day.id, { parentId: week.id });
    expect(linked.status).toBe(200);
    expect((await linked.json()).parentId).toBe(week.id);

    const unlinked = await patch(day.id, { parentId: null });
    expect((await unlinked.json()).parentId).toBeNull();
    expect((await patch(year.id, { parentId: week.id })).status).toBe(400);
  });

  it("drops the parent link when the item moves to another period", async () => {
    const week = (await make("주간", "week", WEEK)).body;
    const day = (await make("일일", "day", DAY, week.id)).body;
    const moved = await patch(day.id, { periodKey: "2026-12-06" });
    expect((await moved.json()).parentId).toBeNull();
  });

  it("keeps children when the parent is deleted, only unlinking them, and relinks on undo", async () => {
    const week = (await make("주간", "week", WEEK)).body;
    const a = (await make("a", "day", DAY, week.id)).body;
    const b = (await make("b", "day", DAY, week.id)).body;

    await del(week.id);
    const after = (await list("day", DAY)).body.items;
    expect(after.map((i: { title: string }) => i.title).sort()).toEqual(["a", "b"]);
    expect(after.every((i: { parentId: string | null }) => i.parentId === null)).toBe(true);

    await restore(week.id);
    const relinked = (await list("day", DAY)).body.items;
    expect(relinked.every((i: { parentId: string | null }) => i.parentId === week.id)).toBe(true);
    expect([a.id, b.id].sort()).toEqual(relinked.map((i: { id: string }) => i.id).sort());
  });

  it("does not relink a child that was given another parent meanwhile", async () => {
    const w1 = (await make("주1", "week", WEEK)).body;
    const w2 = (await make("주2", "week", WEEK)).body;
    const child = (await make("c", "day", DAY, w1.id)).body;
    await del(w1.id);
    await patch(child.id, { parentId: w2.id });
    await restore(w1.id);
    expect((await list("day", DAY)).body.items[0].parentId).toBe(w2.id);
  });

  it("never changes weekly progress: day items stay out even when linked", async () => {
    const week = (await make("주간", "week", WEEK)).body;
    const day = (await make("일일", "day", DAY, week.id)).body;
    await patch(day.id, { status: "done" });
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 0, total: 1, percent: 0 });
    await patch(week.id, { status: "done" });
    expect((await list("week", WEEK)).body.progress).toEqual({ done: 1, total: 1, percent: 100 });
  });
});
