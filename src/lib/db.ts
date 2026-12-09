import { MongoClient, type Db } from "mongodb";

/**
 * MongoDB connection singleton.
 *
 * The client promise is cached on `globalThis` so that Next.js dev hot reloads
 * and Vercel serverless invocations reuse one connection instead of opening a
 * new one per module evaluation. The cache is keyed by URI so tests can point
 * at an in-memory server without leaking into each other.
 */
const globalForMongo = globalThis as unknown as {
  __todoMongoClients?: Map<string, Promise<MongoClient>>;
};

function requireEnv(name: "MONGODB_URI" | "MONGODB_DB"): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(
      `${name} is not set. Copy .env.example to .env.local and fill in your MongoDB Atlas values.`,
    );
  }
  return value;
}

function clientCache(): Map<string, Promise<MongoClient>> {
  globalForMongo.__todoMongoClients ??= new Map();
  return globalForMongo.__todoMongoClients;
}

export async function getClient(): Promise<MongoClient> {
  const uri = requireEnv("MONGODB_URI");
  const cache = clientCache();
  let promise = cache.get(uri);
  if (!promise) {
    promise = new MongoClient(uri).connect();
    cache.set(uri, promise);
    // Do not cache a failed connection, so the next call can retry.
    promise.catch(() => {
      if (cache.get(uri) === promise) cache.delete(uri);
    });
  }
  return promise;
}

export async function getDb(): Promise<Db> {
  const dbName = requireEnv("MONGODB_DB");
  const client = await getClient();
  return client.db(dbName);
}

/** Closes and forgets every cached client. Intended for tests. */
export async function closeAllClients(): Promise<void> {
  const cache = clientCache();
  const pending = [...cache.values()];
  cache.clear();
  await Promise.all(
    pending.map(async (p) => {
      try {
        await (await p).close();
      } catch {
        // connection never succeeded; nothing to close
      }
    }),
  );
}
