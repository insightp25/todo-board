import type { Period } from "./period";
import type { Status } from "./schema";
import type { ItemDto, ItemList, User } from "./types";

/** Fired on window when any API call answers 401, so the app can show the login screen. */
export const UNAUTHORIZED_EVENT = "todo:unauthorized";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new ApiError("서버에 연결할 수 없습니다.", 0);
  }
  if (!response.ok) {
    if (response.status === 401 && typeof window !== "undefined") {
      window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
    }
    let message = `요청에 실패했습니다 (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // keep the generic message
    }
    throw new ApiError(message, response.status);
  }
  return (await response.json()) as T;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export interface ItemPatch {
  title?: string;
  periodKey?: string;
  status?: Status;
  order?: number;
  parentId?: string | null;
}

export const api = {
  me(): Promise<User> {
    return request<User>("/api/me");
  },
  async logout(): Promise<void> {
    let response: Response;
    try {
      response = await fetch("/auth/logout", { method: "POST" });
    } catch {
      throw new ApiError("서버에 연결할 수 없습니다.", 0);
    }
    if (!response.ok) throw new ApiError(`로그아웃에 실패했습니다 (${response.status})`, response.status);
  },
  list(period: Period, periodKey: string, signal?: AbortSignal): Promise<ItemList> {
    const query = new URLSearchParams({ period, periodKey });
    return request<ItemList>(`/api/items?${query}`, { signal });
  },
  create(input: {
    title: string;
    period: Period;
    periodKey: string;
    parentId?: string;
  }): Promise<ItemDto> {
    return request<ItemDto>("/api/items", jsonInit("POST", input));
  },
  update(id: string, patch: ItemPatch): Promise<ItemDto> {
    return request<ItemDto>(`/api/items/${id}`, jsonInit("PATCH", patch));
  },
  remove(id: string): Promise<{ id: string }> {
    return request<{ id: string }>(`/api/items/${id}`, { method: "DELETE" });
  },
  restore(id: string): Promise<ItemDto> {
    return request<ItemDto>(`/api/items/${id}/restore`, { method: "POST" });
  },
};
