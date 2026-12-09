import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { MongoMemoryServer } from "mongodb-memory-server";
import { ObjectId } from "mongodb";
import { closeAllClients, getDb } from "@/lib/db";
import { SESSIONS, USERS } from "@/lib/auth/store";
import { COLLECTION } from "@/lib/items";
import { ALICE, BOB, loginAs } from "@/test/auth";
import { GET } from "@/app/api/items/route";
import { migrateOwner } from "./migrate-owner.mjs";

let server: MongoMemoryServer;
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "todo_migrate_test";
});
afterAll(async () => {
  await closeAllClients();
  await server.stop();
});
beforeEach(async () => {
  const db = await getDb();
  await Promise.all([COLLECTION, USERS, SESSIONS].map((c) => db.collection(c).deleteMany({})));
});

const doc = (title: string, extra: object = {}) => ({
  _id: new ObjectId(),
  title,
  period: "week",
  periodKey: "2026-W49",
  status: "todo",
  order: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...extra,
});

describe("migrateOwner", () => {
  it("assigns only unowned items to the user and leaves other owners alone", async () => {
    const db = await getDb();
    const alice = await loginAs(ALICE);
    const bob = await loginAs(BOB);
    await db.collection(COLLECTION).insertMany([
      doc("old 1"),
      doc("old 2", { deletedAt: new Date() }),
      doc("bobs", { userId: bob.user._id }),
    ]);

    const result = await migrateOwner(db, "alice");
    expect(result).toEqual({ owner: "alice", found: 2, updated: 2, dryRun: false });

    const docs = await db.collection(COLLECTION).find().toArray();
    const byTitle = Object.fromEntries(docs.map((d) => [d.title, d.userId.toHexString()]));
    expect(byTitle).toEqual({
      "old 1": alice.user._id.toHexString(),
      "old 2": alice.user._id.toHexString(),
      bobs: bob.user._id.toHexString(),
    });
  });

  it("is idempotent: a second run changes nothing", async () => {
    const db = await getDb();
    await loginAs(ALICE);
    await db.collection(COLLECTION).insertMany([doc("a"), doc("b")]);
    await migrateOwner(db, "alice");
    const before = await db.collection(COLLECTION).find().toArray();
    const again = await migrateOwner(db, "alice");
    expect(again).toMatchObject({ found: 0, updated: 0 });
    expect(await db.collection(COLLECTION).find().toArray()).toEqual(before);
  });

  it("--dry-run reports but changes nothing", async () => {
    const db = await getDb();
    await loginAs(ALICE);
    await db.collection(COLLECTION).insertOne(doc("a"));
    expect(await migrateOwner(db, "alice", { dryRun: true })).toEqual({
      owner: "alice",
      found: 1,
      updated: 0,
      dryRun: true,
    });
    expect(await db.collection(COLLECTION).countDocuments({ userId: { $exists: true } })).toBe(0);
  });

  it("fails clearly for an unknown user, modifying nothing", async () => {
    const db = await getDb();
    await db.collection(COLLECTION).insertOne(doc("a"));
    await expect(migrateOwner(db, "nobody")).rejects.toThrow(/No user "nobody" found/);
    expect(await db.collection(COLLECTION).countDocuments({ userId: { $exists: true } })).toBe(0);
  });

  it("refuses an ambiguous username", async () => {
    const db = await getDb();
    const now = new Date();
    await db.collection(USERS).insertMany([
      { githubId: 1, username: "dup", avatarUrl: "x", createdAt: now, updatedAt: now },
      { githubId: 2, username: "dup", avatarUrl: "x", createdAt: now, updatedAt: now },
    ]);
    await expect(migrateOwner(db, "dup")).rejects.toThrow(/More than one user/);
  });
});

describe("the command line", () => {
  // Async on purpose: a blocking spawnSync would freeze this process's event loop while the
  // child talks to the in-memory mongod, and the run hung until the timeout.
  const run = (...args: string[]) =>
    new Promise<{ status: number; stdout: string; stderr: string }>((resolve) => {
      execFile(
        process.execPath,
        ["scripts/migrate-owner.mjs", ...args],
        {
          timeout: 20_000,
          env: { ...process.env, MONGODB_URI: server.getUri(), MONGODB_DB: "todo_migrate_test" },
        },
        (error, stdout, stderr) => {
          const code = (error as { code?: number | string } | null)?.code;
          resolve({ status: error ? (typeof code === "number" ? code : -1) : 0, stdout, stderr });
        },
      );
    });

  it("migrates, reports, and exits 0; a repeat reports nothing left", async () => {
    const db = await getDb();
    await loginAs(ALICE);
    await db.collection(COLLECTION).insertMany([doc("a"), doc("b")]);
    const dry = await run("alice", "--dry-run");
    expect(dry.status).toBe(0);
    expect(dry.stdout).toContain("2 item(s) without an owner would be assigned to alice");
    const real = await run("alice");
    expect(real.status).toBe(0);
    expect(real.stdout).toContain("Assigned 2 of 2 unowned item(s) to alice");
    expect((await run("alice")).stdout).toContain("Assigned 0 of 0");
  });

  it("exits 1 with a message for a missing argument or unknown user", async () => {
    const missing = await run();
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain("Usage:");
    const unknown = await run("ghost");
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toContain('No user "ghost" found');
  });

  it("is wired up as npm run migrate:owner", () => {
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(pkg.scripts["migrate:owner"]).toContain("scripts/migrate-owner.mjs");
  });
});

describe("unowned and owned data", () => {
  it("items without a userId are invisible to every user until migrated", async () => {
    const db = await getDb();
    const alice = await loginAs(ALICE);
    await db.collection(COLLECTION).insertOne(doc("legacy"));
    const view = () =>
      GET(new Request("http://t/api/items?period=week&periodKey=2026-W49", { headers: { cookie: alice.cookie } }))
        .then((r) => r.json());
    expect((await view()).items).toEqual([]);
    await migrateOwner(db, "alice");
    expect((await view()).items.map((i: { title: string }) => i.title)).toEqual(["legacy"]);
  });

  it("the items collection has an index that starts with userId", async () => {
    const db = await getDb();
    await loginAs(ALICE);
    await GET(new Request("http://t/api/items?period=week&periodKey=2026-W49", { headers: { cookie: (await loginAs(ALICE)).cookie } }));
    const indexes = await db.collection(COLLECTION).indexes();
    expect(indexes.some((i) => Object.keys(i.key)[0] === "userId")).toBe(true);
  });
});

describe("setup files", () => {
  const example = readFileSync(".env.example", "utf8");
  it(".env.example lists every variable, with no secret value", () => {
    for (const name of ["MONGODB_URI", "MONGODB_DB", "GITHUB_CLIENT_ID", "GITHUB_CLIENT_SECRET"]) {
      expect(example).toMatch(new RegExp(`^${name}=`, "m"));
    }
    expect(example).toMatch(/^GITHUB_CLIENT_SECRET=$/m);
    expect(example).toMatch(/^GITHUB_CLIENT_ID=$/m);
  });

  it("docs/AUTH.md explains the OAuth App, the callback URL and the migration", () => {
    const guide = readFileSync("docs/AUTH.md", "utf8");
    expect(guide).toContain("/auth/github/callback");
    expect(guide).toContain("GITHUB_CLIENT_SECRET");
    expect(guide).toContain("npm run migrate:owner");
  });
});
