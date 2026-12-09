import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { MongoMemoryServer } from "mongodb-memory-server";
import { closeAllClients, getDb } from "../db";
import { ALICE, loginAs } from "@/test/auth";
import { requireUser, SESSION_COOKIE } from "./session";
import { SESSIONS, USERS, createSession, deleteSession, findSessionUser, hashToken, upsertUser } from "./store";
import { AuthConfigError, githubConfig } from "./config";

let server: MongoMemoryServer;

beforeAll(async () => {
  server = await MongoMemoryServer.create();
  process.env.MONGODB_URI = server.getUri();
  process.env.MONGODB_DB = "todo_auth_store_test";
});
afterAll(async () => {
  await closeAllClients();
  await server.stop();
});
beforeEach(async () => {
  const db = await getDb();
  await db.collection(USERS).deleteMany({});
  await db.collection(SESSIONS).deleteMany({});
});

const req = (cookie?: string) => new Request("http://test/api/items", { headers: cookie ? { cookie } : {} });

describe("users", () => {
  it("stores username and avatar, and refreshes them on the next login without duplicating the user", async () => {
    const first = await upsertUser(ALICE);
    expect(first).toMatchObject({ githubId: 1001, username: "alice", avatarUrl: ALICE.avatarUrl });
    const second = await upsertUser({ ...ALICE, username: "alice-renamed", avatarUrl: "https://avatars.test/new.png" });
    expect(second._id.equals(first._id)).toBe(true);
    expect(second.username).toBe("alice-renamed");
    expect(second.avatarUrl).toBe("https://avatars.test/new.png");
    expect(await (await getDb()).collection(USERS).countDocuments()).toBe(1);
  });

  it("has a unique githubId index", async () => {
    await upsertUser(ALICE);
    const db = await getDb();
    const index = (await db.collection(USERS).indexes()).find((i) => i.key.githubId === 1);
    expect(index?.unique).toBe(true);
  });
});

describe("sessions", () => {
  it("stores only the hash of the token, never the token", async () => {
    const { token } = await loginAs();
    const docs = await (await getDb()).collection(SESSIONS).find().toArray();
    expect(docs).toHaveLength(1);
    expect(docs[0].tokenHash).toBe(hashToken(token));
    expect(JSON.stringify(docs[0])).not.toContain(token);
    expect(token.length).toBeGreaterThanOrEqual(40);
  });

  it("expires after 7 days and has a TTL index", async () => {
    const user = await upsertUser(ALICE);
    const now = new Date("2026-12-01T00:00:00Z");
    const { token, expiresAt } = await createSession(user._id, now);
    expect(expiresAt.getTime() - now.getTime()).toBe(7 * 24 * 3600 * 1000);
    expect((await findSessionUser(token, new Date("2026-12-07T23:59:00Z")))?.username).toBe("alice");
    expect(await findSessionUser(token, new Date("2026-12-08T00:00:01Z"))).toBeNull();
    const db = await getDb();
    const ttl = (await db.collection(SESSIONS).indexes()).find((i) => i.key.expiresAt === 1);
    expect(ttl?.expireAfterSeconds).toBe(0);
  });

  it("deleteSession removes it for good", async () => {
    const { token } = await loginAs();
    expect(await deleteSession(token)).toBe(true);
    expect(await findSessionUser(token)).toBeNull();
    expect(await deleteSession(token)).toBe(false);
    expect(await (await getDb()).collection(SESSIONS).countDocuments()).toBe(0);
  });
});

describe("requireUser", () => {
  it("accepts a valid session cookie among other cookies", async () => {
    const { token, user } = await loginAs();
    const auth = await requireUser(req(`theme=dark; ${SESSION_COOKIE}=${token}; other=1`));
    expect(auth.user?._id.equals(user._id)).toBe(true);
    expect(auth.response).toBeUndefined();
  });

  it.each([
    ["no cookie", undefined],
    ["an unknown token", `${SESSION_COOKIE}=not-a-real-token`],
    ["an empty token", `${SESSION_COOKIE}=`],
    ["another cookie only", "theme=dark"],
  ])("answers 401 for %s", async (_name, cookie) => {
    const auth = await requireUser(req(cookie));
    expect(auth.user).toBeUndefined();
    expect(auth.response?.status).toBe(401);
  });

  it("answers 401 for an expired session", async () => {
    const { token } = await loginAs();
    await (await getDb()).collection(SESSIONS).updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await requireUser(req(`${SESSION_COOKIE}=${token}`))).response?.status).toBe(401);
  });
});

describe("GitHub config", () => {
  const saved = { id: process.env.GITHUB_CLIENT_ID, secret: process.env.GITHUB_CLIENT_SECRET };
  afterAll(() => {
    if (saved.id === undefined) delete process.env.GITHUB_CLIENT_ID; else process.env.GITHUB_CLIENT_ID = saved.id;
    if (saved.secret === undefined) delete process.env.GITHUB_CLIENT_SECRET; else process.env.GITHUB_CLIENT_SECRET = saved.secret;
  });

  it("fails clearly when the credentials are not set", () => {
    delete process.env.GITHUB_CLIENT_ID;
    delete process.env.GITHUB_CLIENT_SECRET;
    expect(() => githubConfig()).toThrow(AuthConfigError);
    expect(() => githubConfig()).toThrow(/GITHUB_CLIENT_ID/);
    process.env.GITHUB_CLIENT_ID = "id";
    expect(() => githubConfig()).toThrow(/GITHUB_CLIENT_SECRET/);
  });

  it("reads both from the environment and defaults to github.com", () => {
    process.env.GITHUB_CLIENT_ID = "the-id";
    process.env.GITHUB_CLIENT_SECRET = "the-secret";
    delete process.env.GITHUB_AUTHORIZE_URL;
    expect(githubConfig()).toMatchObject({
      clientId: "the-id",
      clientSecret: "the-secret",
      authorizeUrl: "https://github.com/login/oauth/authorize",
    });
  });

  it("has no client secret or id literal in the source tree", () => {
    const hits = execSync(
      `grep -rnE "(client_secret|clientSecret|CLIENT_SECRET)['\\"]?\\s*[:=]\\s*['\\"][A-Za-z0-9]{8,}" src e2e --include=*.ts --include=*.tsx --include=*.mjs || true`,
      { cwd: process.cwd(), encoding: "utf8" },
    );
    expect(hits.trim()).toBe("");
  });
});
