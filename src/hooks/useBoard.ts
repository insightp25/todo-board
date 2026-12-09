import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api-client";
import { parentKeyOf, type Period } from "@/lib/period";
import type { MovePlan } from "@/lib/ordering";
import { UNDO_WINDOW_MS } from "@/lib/undo";
import type { Notify } from "./useToasts";
import type { ItemDto } from "@/lib/types";

const messageOf = (error: unknown) =>
  error instanceof ApiError ? error.message : "알 수 없는 오류가 발생했습니다.";

const NO_ITEMS: ItemDto[] = [];

export type BoardStatus = "loading" | "ready" | "error";

/**
 * Items of one period view (one period + one key) and the actions on them.
 * Server responses are the source of truth; the board never invents ids.
 */
export function useBoard(period: Period, periodKey: string, notify: Notify) {
  const viewKey = `${period}:${periodKey}`;
  const [data, setData] = useState<{ viewKey: string; items: ItemDto[] } | null>(null);
  const [failure, setFailure] = useState<{ viewKey: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [parentData, setParentData] = useState<{ viewKey: string; items: ItemDto[] } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api
      .list(period, periodKey, controller.signal)
      .then((result) => setData({ viewKey, items: result.items }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setFailure({ viewKey, message: messageOf(error) });
      });
    return () => controller.abort();
  }, [period, periodKey, viewKey, attempt]);

  // Items one period level up that a card here can be linked to.
  useEffect(() => {
    const target = parentKeyOf(period, periodKey);
    if (!target) return;
    const controller = new AbortController();
    api
      .list(target.period, target.key, controller.signal)
      .then((result) => setParentData({ viewKey, items: result.items }))
      .catch(() => {
        // Without candidates the link selectors just stay empty; the board still works.
      });
    return () => controller.abort();
  }, [period, periodKey, viewKey, attempt]);
  // null until the candidates are known (or when this level has no parent level).
  const parents = parentData?.viewKey === viewKey ? parentData.items : null;

  const status: BoardStatus =
    data?.viewKey === viewKey ? "ready" : failure?.viewKey === viewKey ? "error" : "loading";
  const items = data?.viewKey === viewKey ? data.items : NO_ITEMS;
  const errorMessage = failure?.viewKey === viewKey ? failure.message : null;

  /** Applies `fn` to the items of this view only (ignores stale views). */
  const mutate = useCallback(
    (fn: (items: ItemDto[]) => ItemDto[]) =>
      setData((prev) => (prev && prev.viewKey === viewKey ? { viewKey, items: fn(prev.items) } : prev)),
    [viewKey],
  );

  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  const create = useCallback(
    async (title: string, parentId?: string): Promise<boolean> => {
      try {
        const created = await api.create({ title, period, periodKey, ...(parentId ? { parentId } : {}) });
        mutate((current) => [...current, created]);
        return true;
      } catch (error) {
        notify(messageOf(error), { kind: "error" });
        return false;
      }
    },
    [period, periodKey, mutate, notify],
  );

  const rename = useCallback(
    async (id: string, title: string): Promise<boolean> => {
      try {
        const updated = await api.update(id, { title });
        mutate((current) => current.map((i) => (i.id === id ? updated : i)));
        return true;
      } catch (error) {
        notify(messageOf(error), { kind: "error" });
        return false;
      }
    },
    [mutate, notify],
  );

  const setParent = useCallback(
    async (id: string, parentId: string | null): Promise<boolean> => {
      try {
        const updated = await api.update(id, { parentId });
        mutate((current) => current.map((i) => (i.id === id ? updated : i)));
        return true;
      } catch (error) {
        notify(messageOf(error), { kind: "error" });
        return false;
      }
    },
    [mutate, notify],
  );

  /** Brings a deleted card back where it was (if this view is still showing). */
  const restore = useCallback(
    async (id: string): Promise<boolean> => {
      try {
        const restored = await api.restore(id);
        mutate((current) => (current.some((i) => i.id === id) ? current : [...current, restored]));
        return true;
      } catch (error) {
        notify(messageOf(error), { kind: "error" });
        return false;
      }
    },
    [mutate, notify],
  );

  const remove = useCallback(
    async (id: string): Promise<boolean> => {
      const removed = items.find((i) => i.id === id);
      try {
        await api.remove(id);
        mutate((current) => current.filter((i) => i.id !== id));
        if (removed) {
          notify(`"${removed.title}" 삭제됨`, {
            duration: UNDO_WINDOW_MS,
            action: { label: "실행 취소", run: () => void restore(id) },
          });
        }
        return true;
      } catch (error) {
        notify(messageOf(error), { kind: "error" });
        return false;
      }
    },
    [items, mutate, notify, restore],
  );

  // Latest move request per item. A slower, older response must not overwrite
  // (or roll back) the result of a newer move of the same card.
  const moveSeq = useRef(new Map<string, number>());

  /**
   * Applies a planned move (another column and/or another position). The UI
   * updates immediately; the server responses then replace the guess. On any
   * failure every card the move touched returns to where it was and an error
   * toast is shown. Weekly progress is derived from the items, so it follows
   * both directions.
   */
  const move = useCallback(
    async (plan: MovePlan): Promise<boolean> => {
      const touched = new Map<string, number>([
        [plan.id, plan.order],
        ...plan.renumbered.map((r) => [r.id, r.order] as [string, number]),
      ]);
      const originals = items.filter((i) => touched.has(i.id));
      const original = originals.find((i) => i.id === plan.id);
      if (!original) return true;

      const seq = (moveSeq.current.get(plan.id) ?? 0) + 1;
      moveSeq.current.set(plan.id, seq);
      const isLatest = () => moveSeq.current.get(plan.id) === seq;

      mutate((current) =>
        current.map((i) =>
          i.id === plan.id
            ? { ...i, status: plan.to, order: plan.order }
            : touched.has(i.id)
              ? { ...i, order: touched.get(i.id) as number }
              : i,
        ),
      );

      try {
        const updated = await Promise.all([
          api.update(plan.id, { status: plan.to, order: plan.order }),
          ...plan.renumbered.map((r) => api.update(r.id, { order: r.order })),
        ]);
        if (isLatest()) {
          mutate((current) => current.map((i) => updated.find((u) => u.id === i.id) ?? i));
        }
        return true;
      } catch (error) {
        if (isLatest()) {
          mutate((current) => current.map((i) => originals.find((o) => o.id === i.id) ?? i));
          notify(`"${original.title}" 이동에 실패했습니다. ${messageOf(error)}`, { kind: "error" });
        }
        return false;
      }
    },
    [items, mutate, notify],
  );

  return { items, parents, status, errorMessage, retry, create, rename, remove, setParent, move, mutate };
}
