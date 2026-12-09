import { ObjectId, type Collection, type Db, type MongoClient } from "mongodb";
import { getDb } from "./db";
import { isValidPeriodKey, parentKeyOf, type Period } from "./period";
import { progressOf } from "./progress";
import type { CreateItemInput, Status, UpdateItemInput } from "./schema";
import { PURGE_AFTER_SECONDS, UNDO_GRACE_MS, UNDO_WINDOW_MS } from "./undo";
import type { ChildDto, ItemDto, ItemList } from "./types";

export type { ItemDto, ItemList } from "./types";

export interface ItemDoc {
  _id: ObjectId;
  title: string;
  period: Period;
  periodKey: string;
  status: Status;
  /** Position inside a column. Lower comes first. */
  order: number;
  /** Owner. Missing only on items created before login existed; those belong to nobody until migrated. */
  userId?: ObjectId;
  parentId?: ObjectId;
  /** On a deleted parent: the children that were linked to it, so undo can relink them. */
  orphanedChildIds?: ObjectId[];
  createdAt: Date;
  updatedAt: Date;
  /** Set when the item was deleted. It can be restored for a short while, then a TTL index purges it. */
  deletedAt?: Date;
}

/** Matches items that have not been deleted (field absent). */
const ACTIVE = { deletedAt: { $exists: false } } as const;

/** Every query is limited to the owner's own, not deleted items. */
const mine = (owner: ObjectId) => ({ userId: owner, ...ACTIVE });

export const COLLECTION = "items";
export const ITEM_INDEX_KEY = { userId: 1, period: 1, periodKey: 1, status: 1, order: 1 } as const;

const ID_RE = /^[0-9a-f]{24}$/i;
export const isValidId = (id: string): boolean => ID_RE.test(id);

function toDto(doc: ItemDoc, parentTitle: string | null = null, children: ChildDto[] = []): ItemDto {
  return {
    id: doc._id.toHexString(),
    title: doc.title,
    period: doc.period,
    periodKey: doc.periodKey,
    status: doc.status,
    order: doc.order,
    parentId: doc.parentId?.toHexString() ?? null,
    parentTitle,
    children,
    createdAt: doc.createdAt.toISOString(),
    updatedAt: doc.updatedAt.toISOString(),
  };
}

// Indexes are created once per (client, database) for the life of the process.
const indexed = new WeakMap<MongoClient, Set<string>>();

export async function itemsCollection(db: Db): Promise<Collection<ItemDoc>> {
  const collection = db.collection<ItemDoc>(COLLECTION);
  const done = indexed.get(db.client) ?? new Set<string>();
  indexed.set(db.client, done);
  if (!done.has(db.databaseName)) {
    await collection.createIndex({ ...ITEM_INDEX_KEY });
    // Removes soft-deleted items for good once the undo window is long gone.
    await collection.createIndex({ deletedAt: 1 }, { expireAfterSeconds: PURGE_AFTER_SECONDS });
    done.add(db.databaseName);
  }
  return collection;
}

/** Collection for the configured database (MONGODB_URI / MONGODB_DB). */
export async function getItemsCollection(): Promise<Collection<ItemDoc>> {
  return itemsCollection(await getDb());
}

/** DTOs for the given documents, with each one's parent title and active children filled in. */
async function withRelations(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  docs: ItemDoc[],
): Promise<ItemDto[]> {
  if (docs.length === 0) return [];
  const parentIds = docs.flatMap((d) => (d.parentId ? [d.parentId] : []));
  const [parents, children] = await Promise.all([
    parentIds.length
      ? col.find({ _id: { $in: parentIds }, ...mine(owner) }, { projection: { title: 1 } }).toArray()
      : [],
    col
      .find({ parentId: { $in: docs.map((d) => d._id) }, ...mine(owner) })
      .sort({ periodKey: 1, status: 1, order: 1, _id: 1 })
      .toArray(),
  ]);
  const titleById = new Map(parents.map((p) => [p._id.toHexString(), p.title]));
  const childrenByParent = new Map<string, ChildDto[]>();
  for (const child of children) {
    const key = child.parentId!.toHexString();
    const list = childrenByParent.get(key) ?? [];
    list.push({
      id: child._id.toHexString(),
      title: child.title,
      status: child.status,
      periodKey: child.periodKey,
    });
    childrenByParent.set(key, list);
  }
  return docs.map((d) =>
    toDto(
      d,
      d.parentId ? (titleById.get(d.parentId.toHexString()) ?? null) : null,
      childrenByParent.get(d._id.toHexString()),
    ),
  );
}

/** Order value that places an item after everything in the column. */
async function endOfColumn(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  period: Period,
  periodKey: string,
  status: Status,
): Promise<number> {
  const last = await col
    .find({ period, periodKey, status, ...mine(owner) })
    .sort({ order: -1 })
    .limit(1)
    .next();
  return last ? last.order + 1 : 1;
}

export async function listItems(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  period: Period,
  periodKey: string,
): Promise<ItemList> {
  const docs = await col
    .find({ period, periodKey, ...mine(owner) })
    .sort({ status: 1, order: 1, _id: 1 })
    .toArray();
  const items = await withRelations(col, owner, docs);
  // Only items of this one week count; day items live under other periods.
  return period === "week" ? { items, progress: progressOf(items) } : { items };
}

/** Which period level a parent must have: day -> week, week -> year, year -> none. */
const PARENT_PERIOD: Record<Period, Period | null> = { day: "week", week: "year", year: null };

type ParentCheck = { ok: true; id: ObjectId } | { ok: false; message: string };

/** A parent must be an existing (not deleted) item exactly one period level up. */
async function checkParent(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  period: Period,
  periodKey: string,
  parentId: string,
): Promise<ParentCheck> {
  const wanted = PARENT_PERIOD[period];
  if (!wanted) return { ok: false, message: `a ${period} item cannot have a parent` };
  const parent = await col.findOne({ _id: new ObjectId(parentId), ...mine(owner) });
  if (!parent) return { ok: false, message: "parent item not found" };
  if (parent.period !== wanted) {
    return { ok: false, message: `the parent of a ${period} item must be a ${wanted} item` };
  }
  if (parent.periodKey !== parentKeyOf(period, periodKey)?.key) {
    return { ok: false, message: "the parent must belong to the same week or year" };
  }
  return { ok: true, id: parent._id };
}

export type CreateResult = { ok: true; item: ItemDto } | { ok: false; message: string };

export async function createItem(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  input: CreateItemInput,
): Promise<CreateResult> {
  let parent: ObjectId | undefined;
  if (input.parentId !== undefined) {
    const check = await checkParent(col, owner, input.period, input.periodKey, input.parentId);
    if (!check.ok) return check;
    parent = check.id;
  }
  const now = new Date();
  const doc: ItemDoc = {
    _id: new ObjectId(),
    title: input.title,
    period: input.period,
    periodKey: input.periodKey,
    status: "todo",
    order: await endOfColumn(col, owner, input.period, input.periodKey, "todo"),
    userId: owner,
    ...(parent ? { parentId: parent } : {}),
    createdAt: now,
    updatedAt: now,
  };
  await col.insertOne(doc);
  return { ok: true, item: (await withRelations(col, owner, [doc]))[0] };
}

export type UpdateResult =
  | { ok: true; item: ItemDto }
  | { ok: false; reason: "not-found" }
  | { ok: false; reason: "invalid-period-key" | "invalid-parent"; message: string };

export async function updateItem(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  id: string,
  patch: UpdateItemInput,
): Promise<UpdateResult> {
  const current = await col.findOne({ _id: new ObjectId(id), ...mine(owner) });
  if (!current) return { ok: false, reason: "not-found" };

  const periodKey = patch.periodKey ?? current.periodKey;
  if (!isValidPeriodKey(current.period, periodKey)) {
    return {
      ok: false,
      reason: "invalid-period-key",
      message: `periodKey "${periodKey}" is not a valid ${current.period} key`,
    };
  }
  const status = patch.status ?? current.status;

  const set: Partial<ItemDoc> = { updatedAt: new Date() };
  const unset: Record<string, ""> = {};
  if (patch.parentId) {
    const check = await checkParent(col, owner, current.period, patch.periodKey ?? current.periodKey, patch.parentId);
    if (!check.ok) return { ok: false, reason: "invalid-parent", message: check.message };
    set.parentId = check.id;
  } else if (patch.parentId === null) {
    unset.parentId = "";
  } else if (patch.periodKey !== undefined && patch.periodKey !== current.periodKey) {
    unset.parentId = ""; // moved to another period: the old parent no longer applies
  }
  if (patch.title !== undefined) set.title = patch.title;
  if (patch.periodKey !== undefined) set.periodKey = periodKey;
  if (patch.status !== undefined) set.status = status;

  if (patch.order !== undefined) {
    set.order = patch.order;
  } else if (status !== current.status || periodKey !== current.periodKey) {
    // Moved to another column or period without an explicit position: append.
    set.order = await endOfColumn(col, owner, current.period, periodKey, status);
  }

  const updated = await col.findOneAndUpdate(
    { _id: current._id, ...mine(owner) },
    { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
    { returnDocument: "after" },
  );
  if (!updated) return { ok: false, reason: "not-found" };
  return { ok: true, item: (await withRelations(col, owner, [updated]))[0] };
}

/**
 * Soft delete: the item disappears from lists and progress but can be restored
 * briefly. Its children stay, just unlinked (and are relinked if it is restored).
 */
export async function deleteItem(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  id: string,
): Promise<boolean> {
  const _id = new ObjectId(id);
  const result = await col.updateOne({ _id, ...mine(owner) }, { $set: { deletedAt: new Date() } });
  if (result.matchedCount !== 1) return false;

  const children = await col.find({ parentId: _id, userId: owner }, { projection: { _id: 1 } }).toArray();
  if (children.length > 0) {
    const ids = children.map((c) => c._id);
    await col.updateMany({ _id: { $in: ids }, userId: owner }, { $unset: { parentId: "" } });
    await col.updateOne({ _id, userId: owner }, { $set: { orphanedChildIds: ids } });
  }
  return true;
}

export type RestoreResult =
  | { ok: true; item: ItemDto }
  | { ok: false; reason: "not-found" | "expired" };

/** Brings a deleted item back to its old column and position, if still within the undo window. */
export async function restoreItem(
  col: Collection<ItemDoc>,
  owner: ObjectId,
  id: string,
  now: Date = new Date(),
): Promise<RestoreResult> {
  const doc = await col.findOne({ _id: new ObjectId(id), userId: owner, deletedAt: { $exists: true } });
  if (!doc || !doc.deletedAt) return { ok: false, reason: "not-found" };
  if (now.getTime() - doc.deletedAt.getTime() > UNDO_WINDOW_MS + UNDO_GRACE_MS) {
    return { ok: false, reason: "expired" };
  }
  const restored = await col.findOneAndUpdate(
    { _id: doc._id, userId: owner, deletedAt: { $exists: true } },
    { $unset: { deletedAt: "", orphanedChildIds: "" }, $set: { updatedAt: now } },
    { returnDocument: "after" },
  );
  if (restored && doc.orphanedChildIds?.length) {
    // Relink the children that are still alive and have not been given another parent.
    await col.updateMany(
      { _id: { $in: doc.orphanedChildIds }, parentId: { $exists: false }, ...mine(owner) },
      { $set: { parentId: doc._id } },
    );
  }
  if (!restored) return { ok: false, reason: "not-found" };
  // Reload so the item reflects the children that were just relinked.
  const fresh = (await col.findOne({ _id: restored._id, userId: owner })) ?? restored;
  return { ok: true, item: (await withRelations(col, owner, [fresh]))[0] };
}
