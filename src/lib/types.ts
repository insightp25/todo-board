import type { Period } from "./period";
import type { Progress } from "./progress";
import type { Status } from "./schema";

/** Item as sent over the wire (no server-only imports, safe for client code). */
export interface ItemDto {
  id: string;
  title: string;
  period: Period;
  periodKey: string;
  status: Status;
  order: number;
  /** Id of the parent item one period level up (day -> week, week -> year), or null. */
  parentId: string | null;
  /** Title of the parent, so a card can name it without loading the other view. */
  parentTitle: string | null;
  /** Active items linked to this one, ordered by period then position. */
  children: ChildDto[];
  createdAt: string;
  updatedAt: string;
}

/** A lower-level item linked to this one (week -> its day items, year -> its week items). */
export interface ChildDto {
  id: string;
  title: string;
  status: Status;
  periodKey: string;
}

export interface ItemList {
  items: ItemDto[];
  /** Present only for `period=week`. */
  progress?: Progress;
}

/** The logged-in GitHub user, as returned by GET /api/me. */
export interface User {
  username: string;
  avatarUrl: string;
}
