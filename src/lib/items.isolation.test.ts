import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ObjectId } from "mongodb";
import { closeAllClients, getDb } from "./db";
import { GET, POST } from "@/app/api/items/route";
import { DELETE, PATCH } from "@/app/api/items/[id]/route";
import { POST as RESTORE } from "@/app/api/items/[id]/restore/route";
import { COLLECTION } from "./items";
import { SESSIONS, USERS } from "./auth/store";
import { ALICE, BOB, loginAs } from "@/test/auth";

let server: MongoMemoryServer;
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "todo_isolation_test";
});
afterAll(async () => {
  await closeAllClients();
  await server.stop();
});

let alice: Awaited<ReturnType<typeof loginAs>>;
let bob: Awaited<ReturnType<typeof loginAs>>;

beforeEach(async () => {
  const db = await getDb();
  await Promise.all([COLLECTION, USERS, SESSIONS].map((c) => db.collection(c).deleteMany({})));
  alice = await loginAs(ALICE);
  bob = await loginAs(BOB);
});

type As = { cookie: string } | null;
const headers = (as: As, json = false) => ({
  ...(json ? { "content-type": "application/json" } : {}),
  ...(as ? { cookie: as.cookie } : {}),
});
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const WEEK = "2026-W49";
const DAY = "2026-12-05";

const create = (as: As, body: object) =>
  POST(new Request("http://t/api/items", { method: "POST", headers: headers(as, true), body: JSON.stringify(body) }));
const list = (as: As, period = "week", key = WEEK) =>
  GET(new Request(`http://t/api/items?period=${period}&periodKey=${key}`, { headers: headers(as) }));
const patch = (as: As, id: string, body: object) =>
  PATCH(new Request("http://t", { method: "PATCH", headers: headers(as, true), body: JSON.stringify(body) }), ctx(id));
const del = (as: As, id: string) => DELETE(new Request("http://t", { method: "DELETE", headers: headers(as) }), ctx(id));
const restore = (as: As, id: string) => RESTORE(new Request("http://t", { method: "POST", headers: headers(as) }), ctx(id));

const mk = async (as: As, title: string, period = "week", periodKey = WEEK, extra: object = {}) => {
  const res = await create(as, { title, period, periodKey, ...extra });
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; title: string; status: string; parentTitle: string | null };
};

describe("without a session every items route answers 401", () => {
  const someId = "a".repeat(24);
  it.each([
    ["GET /api/items", () => list(null)],
    ["POST /api/items", () => create(null, { title: "x", period: "week", periodKey: WEEK })],
    ["PATCH /api/items/:id", () => patch(null, someId, { title: "y" })],
    ["DELETE /api/items/:id", () => del(null, someId)],
    ["POST /api/items/:id/restore", () => restore(null, someId)],
  ])("%s", async (_name, call) => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Authentication required" });
  });

  it("also for a garbage or logged-out cookie, and before any validation", async () => {
    expect((await list({ cookie: "todo_session=garbage" })).status).toBe(401);
    expect((await patch({ cookie: "todo_session=garbage" }, "not-an-id", {})).status).toBe(401);
    expect(
      (await POST(new Request("http://t/api/items", { method: "POST", body: "{not json" }))).status,
    ).toBe(401);
  });

  it("creates nothing", async () => {
    await create(null, { title: "x", period: "week", periodKey: WEEK });
    expect(await (await getDb()).collection(COLLECTION).countDocuments()).toBe(0);
  });
});

describe("ownership", () => {
  it("stores the owner's userId on the document but never sends it to the client", async () => {
    const item = await mk(alice, "mine");
    const doc = await (await getDb()).collection(COLLECTION).findOne({ _id: new ObjectId(item.id) });
    expect(doc?.userId.equals(alice.user._id)).toBe(true);
    expect(JSON.stringify(item)).not.toContain(alice.user._id.toHexString());
    expect(item).not.toHaveProperty("userId");
  });

  it("each user lists only their own items", async () => {
    await mk(alice, "alice 1");
    await mk(alice, "alice 2");
    await mk(bob, "bob 1");
    expect((await (await list(alice)).json()).items.map((i: { title: string }) => i.title)).toEqual(["alice 1", "alice 2"]);
    expect((await (await list(bob)).json()).items.map((i: { title: string }) => i.title)).toEqual(["bob 1"]);
  });

  it("another user cannot update, delete or restore, and the item is untouched", async () => {
    const item = await mk(alice, "private");
    expect((await patch(bob, item.id, { title: "hacked", status: "done" })).status).toBe(404);
    expect((await del(bob, item.id)).status).toBe(404);

    expect((await del(alice, item.id)).status).toBe(200);
    expect((await restore(bob, item.id)).status).toBe(404);
    expect((await restore(alice, item.id)).status).toBe(200);

    const [only] = (await (await list(alice)).json()).items;
    expect(only).toMatchObject({ title: "private", status: "todo" });
  });

  it("a bob delete does not hide alice's item from alice", async () => {
    const item = await mk(alice, "keep");
    await del(bob, item.id);
    expect((await (await list(alice)).json()).items).toHaveLength(1);
  });

  it("weekly progress counts only the caller's own week items", async () => {
    const a = await mk(alice, "a1");
    await patch(alice, a.id, { status: "done" });
    await mk(bob, "b1");
    await mk(bob, "b2");
    expect((await (await list(alice)).json()).progress).toEqual({ done: 1, total: 1, percent: 100 });
    expect((await (await list(bob)).json()).progress).toEqual({ done: 0, total: 2, percent: 0 });
  });

  it("two users can both have an item at the same position", async () => {
    await mk(alice, "a");
    await mk(bob, "b");
    const orders = await (await getDb()).collection(COLLECTION).find().toArray();
    expect(orders.map((d) => d.order)).toEqual([1, 1]); // order is per user, not global
  });
});

describe("hierarchy stays inside one user's data", () => {
  it("rejects another user's item as a parent (create and update), 400", async () => {
    const bobWeek = await mk(bob, "bob goal");
    const create1 = await create(alice, { title: "x", period: "day", periodKey: DAY, parentId: bobWeek.id });
    expect(create1.status).toBe(400);
    expect((await create1.json()).error).toMatch(/parent item not found/);

    const day = await mk(alice, "alice day", "day", DAY);
    expect((await patch(alice, day.id, { parentId: bobWeek.id })).status).toBe(400);
  });

  it("never shows another user's titles as parentTitle or children", async () => {
    const aliceWeek = await mk(alice, "alice goal");
    const aliceDay = await mk(alice, "alice day", "day", DAY, { parentId: aliceWeek.id });
    // Even if bob's data somehow pointed at alice's item, alice's view is unaffected and bob sees nothing of hers.
    const db = await getDb();
    await db.collection(COLLECTION).insertOne({
      _id: new ObjectId(),
      title: "bob stray",
      period: "day",
      periodKey: DAY,
      status: "todo",
      order: 9,
      userId: bob.user._id,
      parentId: new ObjectId(aliceWeek.id),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const aliceView = (await (await list(alice)).json()).items[0];
    expect(aliceView.children.map((c: { title: string }) => c.title)).toEqual(["alice day"]);
    const bobDay = (await (await list(bob, "day", DAY)).json()).items[0];
    expect(bobDay.title).toBe("bob stray");
    expect(bobDay.parentTitle).toBeNull(); // alice's title is not revealed to bob
    expect(aliceDay.id).toBeDefined();
  });

  it("deleting and restoring a parent only relinks the owner's children", async () => {
    const week = await mk(alice, "goal");
    await mk(alice, "child", "day", DAY, { parentId: week.id });
    await del(alice, week.id);
    expect((await (await list(alice, "day", DAY)).json()).items[0].parentTitle).toBeNull();
    await restore(alice, week.id);
    expect((await (await list(alice, "day", DAY)).json()).items[0].parentTitle).toBe("goal");
  });
});
