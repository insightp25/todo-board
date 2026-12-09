import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MongoMemoryServer } from "mongodb-memory-server";
import { closeAllClients, getClient, getDb } from "./db";

describe("db connection singleton", () => {
  const saved = { uri: process.env.MONGODB_URI, db: process.env.MONGODB_DB };

  afterEach(async () => {
    await closeAllClients();
    process.env.MONGODB_URI = saved.uri;
    process.env.MONGODB_DB = saved.db;
    if (saved.uri === undefined) delete process.env.MONGODB_URI;
    if (saved.db === undefined) delete process.env.MONGODB_DB;
  });

  describe("without configuration", () => {
    beforeEach(() => {
      delete process.env.MONGODB_URI;
      delete process.env.MONGODB_DB;
    });

    it("throws a clear error when MONGODB_URI is missing", async () => {
      await expect(getClient()).rejects.toThrow(/MONGODB_URI is not set/);
    });

    it("throws a clear error when MONGODB_DB is missing", async () => {
      process.env.MONGODB_URI = "mongodb://127.0.0.1:1";
      await expect(getDb()).rejects.toThrow(/MONGODB_DB is not set/);
    });
  });

  describe("with an in-memory server", () => {
    let server: MongoMemoryServer;

    beforeAll(async () => {
      server = await MongoMemoryServer.create();
    });
    afterAll(async () => {
      await server.stop();
    });

    it("reuses one cached client across calls", async () => {
      process.env.MONGODB_URI = server.getUri();
      process.env.MONGODB_DB = "todo_test";
      const a = await getClient();
      const b = await getClient();
      expect(a).toBe(b);
      const g = globalThis as unknown as { __todoMongoClients?: Map<string, unknown> };
      expect(g.__todoMongoClients?.size).toBe(1);
    });

    it("returns the database named by MONGODB_DB", async () => {
      process.env.MONGODB_URI = server.getUri();
      process.env.MONGODB_DB = "todo_test";
      const db = await getDb();
      expect(db.databaseName).toBe("todo_test");
      await db.collection("ping").insertOne({ ok: 1 });
      expect(await db.collection("ping").countDocuments()).toBe(1);
    });
  });
});
