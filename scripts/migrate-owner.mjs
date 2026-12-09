// Gives every item that has no owner yet to one GitHub user.
//
//   npm run migrate:owner -- <github-username> [--dry-run]
//
// Items created before login existed have no userId and are invisible to everyone.
// The user must have logged in once (so a users document exists). Safe to run again:
// it only touches items without an owner.
import { pathToFileURL } from "node:url";
import { MongoClient } from "mongodb";

export async function migrateOwner(db, username, { dryRun = false } = {}) {
  const owners = await db.collection("users").find({ username }).toArray();
  if (owners.length === 0) {
    throw new Error(`No user "${username}" found. Log in with GitHub once, then run this again.`);
  }
  if (owners.length > 1) {
    throw new Error(`More than one user is named "${username}"; fix the users collection first.`);
  }
  const items = db.collection("items");
  const unowned = { userId: { $exists: false } };
  const found = await items.countDocuments(unowned);
  if (dryRun) return { owner: username, found, updated: 0, dryRun: true };
  const result = await items.updateMany(unowned, { $set: { userId: owners[0]._id } });
  return { owner: username, found, updated: result.modifiedCount, dryRun: false };
}

async function main(argv) {
  const dryRun = argv.includes("--dry-run");
  const username = argv.find((a) => !a.startsWith("--"));
  if (!username) {
    console.error("Usage: npm run migrate:owner -- <github-username> [--dry-run]");
    return 1;
  }
  const { MONGODB_URI: uri, MONGODB_DB: dbName } = process.env;
  if (!uri || !dbName) {
    console.error("MONGODB_URI and MONGODB_DB must be set (.env.local or .env).");
    return 1;
  }
  const client = await new MongoClient(uri).connect();
  try {
    const r = await migrateOwner(client.db(dbName), username, { dryRun });
    console.log(
      r.dryRun
        ? `[dry run] ${r.found} item(s) without an owner would be assigned to ${r.owner}.`
        : `Assigned ${r.updated} of ${r.found} unowned item(s) to ${r.owner}.`,
    );
    return 0;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return 1;
  } finally {
    await client.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
