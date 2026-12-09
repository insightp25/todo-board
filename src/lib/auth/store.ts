import { createHash, randomBytes } from "node:crypto";
import { ObjectId, type Collection, type Db, type MongoClient } from "mongodb";
import { getDb } from "../db";
import { SESSION_TTL_SECONDS } from "./config";

export interface UserDoc {
  _id: ObjectId;
  githubId: number;
  username: string;
  avatarUrl: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SessionDoc {
  _id: ObjectId;
  /** sha256 of the cookie token. The token itself is never stored. */
  tokenHash: string;
  userId: ObjectId;
  createdAt: Date;
  expiresAt: Date;
}

export const USERS = "users";
export const SESSIONS = "sessions";

const indexed = new WeakMap<MongoClient, Set<string>>();

async function ensureIndexes(db: Db): Promise<void> {
  const done = indexed.get(db.client) ?? new Set<string>();
  indexed.set(db.client, done);
  if (done.has(db.databaseName)) return;
  await db.collection(USERS).createIndex({ githubId: 1 }, { unique: true });
  await db.collection(SESSIONS).createIndex({ tokenHash: 1 }, { unique: true });
  // MongoDB removes a session once expiresAt has passed.
  await db.collection(SESSIONS).createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  done.add(db.databaseName);
}

export async function usersCollection(db?: Db): Promise<Collection<UserDoc>> {
  const database = db ?? (await getDb());
  await ensureIndexes(database);
  return database.collection<UserDoc>(USERS);
}

async function sessionsCollection(db?: Db): Promise<Collection<SessionDoc>> {
  const database = db ?? (await getDb());
  await ensureIndexes(database);
  return database.collection<SessionDoc>(SESSIONS);
}

export const hashToken = (token: string): string => createHash("sha256").update(token).digest("hex");

export interface GithubProfile {
  githubId: number;
  username: string;
  avatarUrl: string;
}

/** Creates the user on first login, and refreshes username and avatar on later ones. */
export async function upsertUser(profile: GithubProfile, now = new Date()): Promise<UserDoc> {
  const users = await usersCollection();
  const user = await users.findOneAndUpdate(
    { githubId: profile.githubId },
    {
      $set: { username: profile.username, avatarUrl: profile.avatarUrl, updatedAt: now },
      $setOnInsert: { _id: new ObjectId(), githubId: profile.githubId, createdAt: now },
    },
    { upsert: true, returnDocument: "after" },
  );
  if (!user) throw new Error("user upsert returned nothing");
  return user;
}

export async function createSession(
  userId: ObjectId,
  now = new Date(),
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SECONDS * 1000);
  const sessions = await sessionsCollection();
  await sessions.insertOne({
    _id: new ObjectId(),
    tokenHash: hashToken(token),
    userId,
    createdAt: now,
    expiresAt,
  });
  return { token, expiresAt };
}

/** The user behind a session token, or null for an unknown or expired one. */
export async function findSessionUser(token: string, now = new Date()): Promise<UserDoc | null> {
  const sessions = await sessionsCollection();
  const session = await sessions.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: now } });
  if (!session) return null;
  return (await usersCollection()).findOne({ _id: session.userId });
}

/** Removes the session for good. Returns whether one existed. */
export async function deleteSession(token: string): Promise<boolean> {
  const sessions = await sessionsCollection();
  return (await sessions.deleteOne({ tokenHash: hashToken(token) })).deletedCount === 1;
}
