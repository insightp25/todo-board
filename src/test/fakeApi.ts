import type { Period } from "@/lib/period";
import { progressOf } from "@/lib/progress";
import type { Status } from "@/lib/schema";
import type { ItemDto } from "@/lib/types";

export interface Call {
  method: string;
  url: string;
  body?: Record<string, unknown>;
}

type FailRule = (call: Call) => "network" | number | undefined;

/** In-memory stand-in for /api/items, installed as `fetch` in component tests. */
export interface FakeApiOptions {
  /** Start logged out: /api/me and every /api/items call answer 401. */
  loggedOut?: boolean;
}

export const FAKE_USER = { username: "octocat", avatarUrl: "https://avatars.example/octocat.png" };

export function createFakeApi(seed: Partial<ItemDto>[] = [], options: FakeApiOptions = {}) {
  let loggedIn = !options.loggedOut;
  let counter = 0;
  const items: ItemDto[] = [];
  const trash: ItemDto[] = [];
  let trashExpired = false;
  const calls: Call[] = [];
  let failRule: FailRule | undefined;
  // Requests held until released, so tests can look at the UI mid-request.
  const holds: { method: string; promise: Promise<void> }[] = [];

  const make = (partial: Partial<ItemDto>): ItemDto => ({
    id: partial.id ?? String(++counter).padStart(24, "0"),
    title: partial.title ?? "untitled",
    period: partial.period ?? "day",
    periodKey: partial.periodKey ?? "2026-12-05",
    status: partial.status ?? "todo",
    order: partial.order ?? items.length + 1,
    parentId: partial.parentId ?? null,
    parentTitle: null,
    children: [],
    createdAt: "2026-12-05T00:00:00.000Z",
    updatedAt: "2026-12-05T00:00:00.000Z",
  });
  seed.forEach((s) => items.push(make(s)));

  // Like the real server: every response names the parent and lists the children.
  const view = (item: ItemDto): ItemDto => ({
    ...item,
    parentTitle: items.find((i) => i.id === item.parentId)?.title ?? null,
    children: items
      .filter((i) => i.parentId === item.id)
      .sort((a, b) => a.periodKey.localeCompare(b.periodKey) || a.order - b.order)
      .map(({ id, title, status, periodKey }) => ({ id, title, status, periodKey })),
  });

  const respond = (body: unknown, status = 200) =>
    Promise.resolve(Response.json(body, { status }));

  async function fetchFake(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const url = new URL(String(input), "http://localhost");
    const method = (init?.method ?? "GET").toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    const call: Call = { method, url: url.pathname + url.search, body };
    calls.push(call);

    const heldIndex = holds.findIndex((h) => h.method === method);
    if (heldIndex !== -1) {
      const [held] = holds.splice(heldIndex, 1);
      await held.promise;
    }

    // Evaluated after any hold, so a rule changed while a request waits applies to it.
    const failure = failRule?.(call);
    if (failure === "network") throw new TypeError("Failed to fetch");
    if (typeof failure === "number") return respond({ error: "forced failure" }, failure);

    if (url.pathname === "/auth/logout" && method === "POST") {
      loggedIn = false;
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    if (!loggedIn && (url.pathname === "/api/me" || url.pathname.startsWith("/api/items"))) {
      return respond({ error: "Unauthorized" }, 401);
    }
    if (url.pathname === "/api/me" && method === "GET") return respond(FAKE_USER);

    if (url.pathname === "/api/items" && method === "GET") {
      const period = url.searchParams.get("period") as Period;
      const key = url.searchParams.get("periodKey");
      const list = items
        .filter((i) => i.period === period && i.periodKey === key)
        .sort((a, b) => a.order - b.order);
      const shown = list.map(view);
      return respond(period === "week" ? { items: shown, progress: progressOf(list) } : { items: shown });
    }
    if (url.pathname === "/api/items" && method === "POST") {
      const status: Status = "todo";
      const sameColumn = items.filter(
        (i) => i.period === body?.period && i.periodKey === body?.periodKey && i.status === status,
      );
      const created = make({
        title: String(body?.title),
        period: body?.period as Period,
        periodKey: String(body?.periodKey),
        status,
        order: Math.max(0, ...sameColumn.map((i) => i.order)) + 1,
        parentId: (body?.parentId as string | undefined) ?? null,
      });
      items.push(created);
      return respond(view(created), 201);
    }
    const restoreMatch = /^\/api\/items\/([^/]+)\/restore$/.exec(url.pathname);
    if (restoreMatch && method === "POST") {
      const at = trash.findIndex((i) => i.id === restoreMatch[1]);
      if (at === -1) return respond({ error: "Deleted item not found" }, 404);
      if (trashExpired) return respond({ error: "복구할 수 있는 시간이 지났습니다." }, 409);
      const [back] = trash.splice(at, 1);
      items.push(back);
      return respond(view(back));
    }
    const match = /^\/api\/items\/([^/]+)$/.exec(url.pathname);
    if (match) {
      const index = items.findIndex((i) => i.id === match[1]);
      if (index === -1) return respond({ error: "Item not found" }, 404);
      if (method === "PATCH") {
        items[index] = { ...items[index], ...(body as Partial<ItemDto>) };
        return respond(view(items[index]));
      }
      if (method === "DELETE") {
        trash.push(...items.splice(index, 1));
        return respond({ id: match[1] });
      }
    }
    return respond({ error: "not handled by fake" }, 500);
  }

  return {
    items,
    trash,
    /** Simulates the session ending on the server: the next API call answers 401. */
    expireSession() {
      loggedIn = false;
    },
    calls,
    /** From now on, restoring a deleted item answers 409 (undo window over). */
    expireTrash() {
      trashExpired = true;
    },
    fetch: fetchFake as typeof fetch,
    /** Makes matching requests fail with a network error or an HTTP status. */
    failWhen(rule: FailRule | undefined) {
      failRule = rule;
    },
    /** The next request with this method waits until the returned function is called. */
    holdNext(method: string): () => void {
      let release!: () => void;
      const promise = new Promise<void>((resolve) => (release = resolve));
      holds.push({ method: method.toUpperCase(), promise });
      return release;
    },
    callsTo(method: string) {
      return calls.filter((c) => c.method === method);
    },
  };
}
