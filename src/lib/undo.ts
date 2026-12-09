/** How long the "undo" toast (and the matching server-side restore) stays available. */
export const UNDO_WINDOW_MS = 10_000;
/** Extra time the server allows, so a click at the very end of the toast still works. */
export const UNDO_GRACE_MS = 2_000;
/** Soft-deleted items are removed from the database by a TTL index after this long. */
export const PURGE_AFTER_SECONDS = 3_600;
