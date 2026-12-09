import type { Db } from "mongodb";

export function migrateOwner(
  db: Db,
  username: string,
  options?: { dryRun?: boolean },
): Promise<{ owner: string; found: number; updated: number; dryRun: boolean }>;
