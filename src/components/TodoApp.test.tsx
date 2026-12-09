// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodoApp } from "./TodoApp";
import { createFakeApi } from "@/test/fakeApi";

// 2026-12-05 (Sat) KST is day 2026-12-05, week 2026-W49, year 2026.
const seed = [
  { id: "a".repeat(24), title: "오늘 아침 운동", period: "day", periodKey: "2026-12-05", status: "todo", order: 1 },
  { id: "b".repeat(24), title: "보고서 작성", period: "day", periodKey: "2026-12-05", status: "doing", order: 1 },
  { id: "c".repeat(24), title: "장보기", period: "day", periodKey: "2026-12-05", status: "done", order: 1 },
  { id: "d".repeat(24), title: "다른 날 할 일", period: "day", periodKey: "2026-12-04", status: "todo", order: 1 },
  { id: "e".repeat(24), title: "주간 리뷰", period: "week", periodKey: "2026-W49", status: "todo", order: 1 },
  { id: "f".repeat(24), title: "연간 목표", period: "year", periodKey: "2026", status: "doing", order: 1 },
] as const;

let api: ReturnType<typeof createFakeApi>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T12:00:00+09:00"));
  api = createFakeApi([...seed]);
  vi.stubGlobal("fetch", api.fetch);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const column = (status: string) =>
  document.querySelector<HTMLElement>(`section[data-status="${status}"]`) as HTMLElement;

describe("board columns", () => {
  it("renders todo, doing and done columns with each item in its own column", async () => {
    render(<TodoApp />);
    await screen.findByText("보고서 작성");

    const statuses = Array.from(document.querySelectorAll("section[data-status]")).map(
      (el) => (el as HTMLElement).dataset.status,
    );
    expect(statuses).toEqual(["todo", "doing", "done"]);

    expect(within(column("todo")).getByText("오늘 아침 운동")).toBeInTheDocument();
    expect(within(column("doing")).getByText("보고서 작성")).toBeInTheDocument();
    expect(within(column("done")).getByText("장보기")).toBeInTheDocument();
    expect(within(column("todo")).queryByText("보고서 작성")).not.toBeInTheDocument();
  });

  it("shows an empty hint for empty columns", async () => {
    api = createFakeApi([]);
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);
    await waitFor(() => expect(column("todo")).toBeInTheDocument());
    expect(within(column("done")).getByText("비어 있음")).toBeInTheDocument();
  });
});

describe("period tabs", () => {
  it("opens on the day tab for today and requests today's key", async () => {
    render(<TodoApp />);
    await screen.findByText("오늘 아침 운동");
    expect(screen.getByRole("tab", { name: "할 일" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("period-label")).toHaveTextContent("2026년 12월 5일 (토)");
    // /api/me comes first; the board asks for items only once the user is known.
    expect(api.calls.map((c) => c.url).find((u) => u.startsWith("/api/items"))).toBe("/api/items?period=day&periodKey=2026-12-05");
    // Another day's item is not shown.
    expect(screen.queryByText("다른 날 할 일")).not.toBeInTheDocument();
  });

  it("switches to this week and shows only week items", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 아침 운동");

    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    await screen.findByText("주간 리뷰");

    expect(screen.getByRole("tab", { name: "주간 계획" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("period-label")).toHaveTextContent("2026년 49주차 (11/30 – 12/6)");
    expect(api.calls.map((c) => c.url)).toContain("/api/items?period=week&periodKey=2026-W49");
    expect(screen.queryByText("오늘 아침 운동")).not.toBeInTheDocument();
  });

  it("switches to this year and shows only year items", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 아침 운동");

    await user.click(screen.getByRole("tab", { name: "1년 목표" }));
    await screen.findByText("연간 목표");

    expect(api.calls.map((c) => c.url)).toContain("/api/items?period=year&periodKey=2026");
    expect(screen.getByTestId("period-label")).toHaveTextContent("2026년");
    expect(screen.queryByText("주간 리뷰")).not.toBeInTheDocument();
    expect(within(column("doing")).getByText("연간 목표")).toBeInTheDocument();
  });
});

describe("item CRUD", () => {
  it("creates an item in the todo column of the current view", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 아침 운동");

    await user.type(screen.getByLabelText("새 할 일 제목"), "  책 읽기  ");
    await user.click(screen.getByRole("button", { name: "추가" }));

    expect(await within(column("todo")).findByText("책 읽기")).toBeInTheDocument();
    expect(api.callsTo("POST")[0].body).toEqual({
      title: "책 읽기",
      period: "day",
      periodKey: "2026-12-05",
    });
    expect(screen.getByLabelText("새 할 일 제목")).toHaveValue("");
  });

  it("does not submit a blank title", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 아침 운동");
    await user.type(screen.getByLabelText("새 할 일 제목"), "   ");
    expect(screen.getByRole("button", { name: "추가" })).toBeDisabled();
    expect(api.callsTo("POST")).toHaveLength(0);
  });

  it("renames a card", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await user.click(await screen.findByRole("button", { name: "보고서 작성" }));

    const input = screen.getByLabelText('"보고서 작성" 제목 수정');
    await user.clear(input);
    await user.type(input, "보고서 제출{Enter}");

    expect(await screen.findByText("보고서 제출")).toBeInTheDocument();
    expect(screen.queryByText("보고서 작성")).not.toBeInTheDocument();
    expect(api.callsTo("PATCH")[0]).toMatchObject({
      url: `/api/items/${"b".repeat(24)}`,
      body: { title: "보고서 제출" },
    });
  });

  it("cancels renaming with Escape without calling the API", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await user.click(await screen.findByRole("button", { name: "보고서 작성" }));
    await user.type(screen.getByLabelText('"보고서 작성" 제목 수정'), "xyz{Escape}");
    expect(screen.getByText("보고서 작성")).toBeInTheDocument();
    expect(api.callsTo("PATCH")).toHaveLength(0);
  });

  it("deletes a card", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("장보기");

    await user.click(screen.getByRole("button", { name: '"장보기" 삭제' }));

    await waitFor(() => expect(screen.queryByText("장보기")).not.toBeInTheDocument());
    expect(api.callsTo("DELETE")[0].url).toBe(`/api/items/${"c".repeat(24)}`);
    expect(api.items.some((i) => i.title === "장보기")).toBe(false);
  });

  it("keeps the card and shows an error toast when the server rejects a delete", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("장보기");
    api.failWhen((c) => (c.method === "DELETE" ? 500 : undefined));

    await user.click(screen.getByRole("button", { name: '"장보기" 삭제' }));

    expect(await screen.findByRole("alert")).toHaveTextContent("forced failure");
    expect(screen.getByText("장보기")).toBeInTheDocument();
  });
});

describe("load failures", () => {
  it("shows an error with a retry button, then loads", async () => {
    const user = userEvent.setup();
    api.failWhen(() => "network");
    render(<TodoApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent("서버에 연결할 수 없습니다");
    api.failWhen(undefined);
    await user.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("오늘 아침 운동")).toBeInTheDocument();
  });
});
