// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodoApp } from "./TodoApp";
import { useToasts } from "@/hooks/useToasts";
import { UNDO_WINDOW_MS } from "@/lib/undo";
import { createFakeApi } from "@/test/fakeApi";

const id = (c: string) => c.repeat(24);
const item = (c: string, title: string, order: number, status: "todo" | "doing" | "done", period = "day", key = "2026-12-05") => ({
  id: id(c), title, period: period as "day" | "week", periodKey: key, status, order,
});

let api: ReturnType<typeof createFakeApi>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T12:00:00+09:00"));
  api = createFakeApi([
    item("a", "첫째", 1, "todo"),
    item("b", "둘째", 2, "todo"),
    item("c", "셋째", 3, "todo"),
    item("w", "주간 완료", 1, "done", "week", "2026-W49"),
    item("v", "주간 대기", 2, "todo", "week", "2026-W49"),
  ]);
  vi.stubGlobal("fetch", api.fetch);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const todoTitles = () =>
  within(document.querySelector('section[data-status="todo"]') as HTMLElement)
    .getAllByTestId("card")
    .map((el) => el.querySelector('button[title="제목 수정"]')?.textContent);

describe("undoing a delete", () => {
  it("shows an undo toast and puts the card back where it was", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("둘째");

    await user.click(screen.getByRole("button", { name: '"둘째" 삭제' }));
    await waitFor(() => expect(todoTitles()).toEqual(["첫째", "셋째"]));
    const toast = screen.getByText('"둘째" 삭제됨').closest("div") as HTMLElement;
    expect(within(toast).getByRole("button", { name: "실행 취소" })).toBeInTheDocument();

    await user.click(within(toast).getByRole("button", { name: "실행 취소" }));

    await waitFor(() => expect(todoTitles()).toEqual(["첫째", "둘째", "셋째"]));
    expect(api.callsTo("POST").at(-1)?.url).toBe(`/api/items/${id("b")}/restore`);
    expect(screen.queryByText('"둘째" 삭제됨')).not.toBeInTheDocument(); // toast closes
  });

  it("keeps the toast available for the whole undo window", async () => {
    const user = userEvent.setup();
    const timeouts = vi.spyOn(globalThis, "setTimeout");
    render(<TodoApp />);
    await screen.findByText("둘째");
    await user.click(screen.getByRole("button", { name: '"둘째" 삭제' }));
    await screen.findByText('"둘째" 삭제됨');
    expect(timeouts.mock.calls.some(([, ms]) => ms === UNDO_WINDOW_MS)).toBe(true);
    expect(UNDO_WINDOW_MS).toBe(10_000);
  });

  it("tells the user when the undo window has passed, and the card stays deleted", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("둘째");
    await user.click(screen.getByRole("button", { name: '"둘째" 삭제' }));
    await screen.findByText('"둘째" 삭제됨');
    api.expireTrash();

    await user.click(screen.getByRole("button", { name: "실행 취소" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("복구할 수 있는 시간이 지났습니다");
    expect(todoTitles()).toEqual(["첫째", "셋째"]);
  });

  it("changes weekly progress on delete and again on undo", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("첫째");
    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    await screen.findByText("주간 완료");
    expect(screen.getByTestId("progress-percent")).toHaveTextContent("50%");

    await user.click(screen.getByRole("button", { name: '"주간 완료" 삭제' }));
    await waitFor(() => expect(screen.getByTestId("progress-percent")).toHaveTextContent("0%"));

    await user.click(screen.getByRole("button", { name: "실행 취소" }));
    await waitFor(() => expect(screen.getByTestId("progress-percent")).toHaveTextContent("50%"));
    expect(within(document.querySelector('section[data-status="done"]') as HTMLElement).getByText("주간 완료")).toBeInTheDocument();
  });

  it("does not offer undo when the delete itself failed", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("둘째");
    api.failWhen((c) => (c.method === "DELETE" ? 500 : undefined));
    await user.click(screen.getByRole("button", { name: '"둘째" 삭제' }));
    await screen.findByRole("alert");
    expect(screen.queryByRole("button", { name: "실행 취소" })).not.toBeInTheDocument();
    expect(todoTitles()).toContain("둘째");
  });
});

describe("toast lifetime", () => {
  it("removes a toast after its duration and not before", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useToasts());
    act(() => {
      result.current.push("곧 사라짐", { duration: 10_000 });
    });
    act(() => {
      vi.advanceTimersByTime(9_999);
    });
    expect(result.current.toasts).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.toasts).toHaveLength(0);
  });
});
