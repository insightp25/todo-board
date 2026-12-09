// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DragEndEvent } from "@dnd-kit/core";
import { createFakeApi } from "@/test/fakeApi";

// Real DndContext, but we capture its props so a test can fire onDragEnd.
// (jsdom has no layout, so pointer-driven dragging is covered by the e2e suite.)
const dnd = vi.hoisted(() => ({
  onDragEnd: undefined as undefined | ((event: DragEndEvent) => void),
}));
vi.mock("@dnd-kit/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@dnd-kit/core")>();
  return {
    ...actual,
    DndContext: (props: React.ComponentProps<typeof actual.DndContext>) => {
      dnd.onDragEnd = props.onDragEnd;
      return <actual.DndContext {...props} />;
    },
  };
});

import { TodoApp } from "./TodoApp";

const id = (c: string) => c.repeat(24);
const seed = [
  { id: id("a"), title: "보고서", period: "day", periodKey: "2026-12-05", status: "todo", order: 1 },
  { id: id("b"), title: "청소", period: "day", periodKey: "2026-12-05", status: "doing", order: 1 },
  // week 2026-W49: 1 done of 3 => 33%
  { id: id("1"), title: "기획서", period: "week", periodKey: "2026-W49", status: "done", order: 1 },
  { id: id("2"), title: "디자인 리뷰", period: "week", periodKey: "2026-W49", status: "todo", order: 1 },
  { id: id("3"), title: "배포 준비", period: "week", periodKey: "2026-W49", status: "doing", order: 1 },
  // another week, must not count
  { id: id("4"), title: "지난주 일", period: "week", periodKey: "2026-W48", status: "done", order: 1 },
  { id: id("5"), title: "연간", period: "year", periodKey: "2026", status: "todo", order: 1 },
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
  dnd.onDragEnd = undefined;
});

const column = (status: string) =>
  document.querySelector<HTMLElement>(`section[data-status="${status}"]`) as HTMLElement;

const drop = (itemId: string, over: string | null) =>
  act(() => {
    dnd.onDragEnd?.({
      active: { id: itemId },
      over: over === null ? null : { id: over },
    } as unknown as DragEndEvent);
  });

const percent = () => screen.getByTestId("progress-percent").textContent;

async function openWeek() {
  const user = userEvent.setup();
  render(<TodoApp />);
  await screen.findByText("보고서");
  await user.click(screen.getByRole("tab", { name: "주간 계획" }));
  await screen.findByText("기획서");
  return user;
}

describe("dropping a card on a column", () => {
  it("moves the card immediately, before the server answers, then confirms with PATCH", async () => {
    render(<TodoApp />);
    await screen.findByText("보고서");
    const release = api.holdNext("PATCH");

    drop(id("a"), "done");

    // Optimistic: already in "done" while the request is still pending.
    await waitFor(() => expect(within(column("done")).getByText("보고서")).toBeInTheDocument());
    expect(within(column("todo")).queryByText("보고서")).not.toBeInTheDocument();

    release();
    await waitFor(() => expect(api.callsTo("PATCH")).toHaveLength(1));
    expect(api.callsTo("PATCH")[0]).toMatchObject({
      url: `/api/items/${id("a")}`,
      body: { status: "done" },
    });
    expect(api.items.find((i) => i.id === id("a"))?.status).toBe("done");
    expect(within(column("done")).getByText("보고서")).toBeInTheDocument();
  });

  it("supports every direction between columns", async () => {
    render(<TodoApp />);
    await screen.findByText("보고서");
    drop(id("a"), "doing");
    await waitFor(() => expect(within(column("doing")).getByText("보고서")).toBeInTheDocument());
    drop(id("a"), "done");
    await waitFor(() => expect(within(column("done")).getByText("보고서")).toBeInTheDocument());
    drop(id("a"), "todo");
    await waitFor(() => expect(within(column("todo")).getByText("보고서")).toBeInTheDocument());
    await waitFor(() => expect(api.callsTo("PATCH").map((c) => c.body?.status)).toEqual(["doing", "done", "todo"]));
  });

  it("does nothing when dropped outside a column or on its own column", async () => {
    render(<TodoApp />);
    await screen.findByText("보고서");
    drop(id("a"), null);
    drop(id("a"), "todo");
    expect(api.callsTo("PATCH")).toHaveLength(0);
    expect(within(column("todo")).getByText("보고서")).toBeInTheDocument();
  });

  it("returns the card to its column and shows an error toast when the server rejects", async () => {
    render(<TodoApp />);
    await screen.findByText("보고서");
    const release = api.holdNext("PATCH");
    api.failWhen((c) => (c.method === "PATCH" ? 500 : undefined));

    drop(id("a"), "done");
    await waitFor(() => expect(within(column("done")).getByText("보고서")).toBeInTheDocument());

    release();
    expect(await screen.findByRole("alert")).toHaveTextContent("이동에 실패했습니다");
    expect(within(column("todo")).getByText("보고서")).toBeInTheDocument();
    expect(within(column("done")).queryByText("보고서")).not.toBeInTheDocument();
    expect(api.items.find((i) => i.id === id("a"))?.status).toBe("todo");
  });

  it("rolls back on a network error too", async () => {
    render(<TodoApp />);
    await screen.findByText("보고서");
    api.failWhen((c) => (c.method === "PATCH" ? "network" : undefined));

    drop(id("b"), "done");

    expect(await screen.findByRole("alert")).toHaveTextContent("서버에 연결할 수 없습니다");
    expect(within(column("doing")).getByText("청소")).toBeInTheDocument();
  });

  it("ignores the stale failure of an earlier move once a newer move succeeded", async () => {
    render(<TodoApp />);
    await screen.findByText("보고서");
    const releaseFirst = api.holdNext("PATCH");
    api.failWhen((c) => (c.body?.status === "doing" ? 500 : undefined));

    drop(id("a"), "doing"); // will fail, but only after the second move is done
    await waitFor(() => expect(within(column("doing")).getByText("보고서")).toBeInTheDocument());
    drop(id("a"), "done"); // succeeds
    await waitFor(() => expect(api.items.find((i) => i.id === id("a"))?.status).toBe("done"));

    releaseFirst();
    await waitFor(() => expect(api.callsTo("PATCH")).toHaveLength(2));
    await act(async () => {});

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(within(column("done")).getByText("보고서")).toBeInTheDocument();
  });
});

describe("weekly progress bar", () => {
  it("is shown on the week tab only", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("보고서");
    expect(screen.queryByTestId("weekly-progress")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    await screen.findByText("기획서");
    expect(screen.getByTestId("weekly-progress")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "1년 목표" }));
    await screen.findByText("연간");
    expect(screen.queryByTestId("weekly-progress")).not.toBeInTheDocument();
  });

  it("shows percent, count and a progressbar for this week's items only", async () => {
    await openWeek();
    expect(percent()).toBe("33%");
    expect(screen.getByTestId("weekly-progress")).toHaveTextContent("(1/3)");
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "33");
    expect(bar.firstElementChild).toHaveStyle({ width: "33%" });
  });

  it("rises right away when a card enters done and falls when it leaves", async () => {
    await openWeek();
    const release = api.holdNext("PATCH");

    drop(id("2"), "done");
    await waitFor(() => expect(percent()).toBe("67%")); // before the server answered
    release();
    await waitFor(() => expect(api.callsTo("PATCH")).toHaveLength(1));
    expect(percent()).toBe("67%");

    drop(id("1"), "todo");
    await waitFor(() => expect(percent()).toBe("33%"));
    drop(id("2"), "doing");
    await waitFor(() => expect(percent()).toBe("0%"));
  });

  it("goes back to the previous value when the move fails", async () => {
    await openWeek();
    const release = api.holdNext("PATCH");
    api.failWhen((c) => (c.method === "PATCH" ? 500 : undefined));

    drop(id("2"), "done");
    await waitFor(() => expect(percent()).toBe("67%"));
    release();

    await screen.findByRole("alert");
    expect(percent()).toBe("33%");
    expect(screen.getByTestId("weekly-progress")).toHaveTextContent("(1/3)");
  });

  it("recomputes when a week item is created or deleted", async () => {
    const user = await openWeek();

    await user.type(screen.getByLabelText("새 할 일 제목"), "새 목표");
    await user.click(screen.getByRole("button", { name: "추가" }));
    await screen.findByText("새 목표");
    expect(percent()).toBe("25%"); // 1 of 4

    await user.click(screen.getByRole("button", { name: '"새 목표" 삭제' }));
    await waitFor(() => expect(screen.queryByText("새 목표")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: '"디자인 리뷰" 삭제' }));
    await waitFor(() => expect(screen.queryByText("디자인 리뷰")).not.toBeInTheDocument());
    expect(percent()).toBe("50%"); // 1 of 2
  });

  it("is 0% for an empty week and ignores day items", async () => {
    api = createFakeApi([seed[0], seed[1]]);
    vi.stubGlobal("fetch", api.fetch);
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("보고서");
    drop(id("b"), "done"); // a finished day item
    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    await waitFor(() => expect(percent()).toBe("0%"));
    expect(screen.getByTestId("weekly-progress")).toHaveTextContent("(0/0)");
  });
});

describe("reordering inside a column", () => {
  const day = (c: string, title: string, order: number, status = "todo") => ({
    id: id(c),
    title,
    period: "day" as const,
    periodKey: "2026-12-05",
    status: status as "todo" | "doing" | "done",
    order,
  });
  const titles = () =>
    within(column("todo"))
      .getAllByTestId("card")
      .map((el) => el.querySelector('button[title="제목 수정"]')?.textContent);

  beforeEach(() => {
    api = createFakeApi([day("x", "엑스", 1), day("y", "와이", 2), day("z", "제트", 3), day("d", "진행", 1, "doing")]);
    vi.stubGlobal("fetch", api.fetch);
  });

  it("shows the cards in order and reorders at once, saving exactly one item", async () => {
    render(<TodoApp />);
    await screen.findByText("엑스");
    expect(titles()).toEqual(["엑스", "와이", "제트"]);
    const release = api.holdNext("PATCH");

    drop(id("z"), id("x")); // move up: above x
    await waitFor(() => expect(titles()).toEqual(["제트", "엑스", "와이"]));

    release();
    await waitFor(() => expect(api.callsTo("PATCH")).toHaveLength(1));
    expect(api.callsTo("PATCH")[0]).toMatchObject({
      url: `/api/items/${id("z")}`,
      body: { status: "todo", order: 0 },
    });
    expect(titles()).toEqual(["제트", "엑스", "와이"]);
  });

  it("moves down below the card it is dropped on", async () => {
    render(<TodoApp />);
    await screen.findByText("엑스");
    drop(id("x"), id("y"));
    await waitFor(() => expect(titles()).toEqual(["와이", "엑스", "제트"]));
    await waitFor(() => expect(api.callsTo("PATCH")[0].body).toEqual({ status: "todo", order: 2.5 }));
  });

  it("puts a card from another column between two cards", async () => {
    render(<TodoApp />);
    await screen.findByText("엑스");
    drop(id("d"), id("y")); // doing -> todo, above y
    await waitFor(() => expect(titles()).toEqual(["엑스", "진행", "와이", "제트"]));
    expect(api.callsTo("PATCH")[0].body).toEqual({ status: "todo", order: 1.5 });
  });

  it("restores the previous order when the save fails", async () => {
    render(<TodoApp />);
    await screen.findByText("엑스");
    const release = api.holdNext("PATCH");
    api.failWhen((c) => (c.method === "PATCH" ? 500 : undefined));

    drop(id("z"), id("x"));
    await waitFor(() => expect(titles()).toEqual(["제트", "엑스", "와이"]));
    release();

    await screen.findByRole("alert");
    expect(titles()).toEqual(["엑스", "와이", "제트"]);
  });

  it("does nothing when a card is dropped back on itself", async () => {
    render(<TodoApp />);
    await screen.findByText("엑스");
    drop(id("y"), id("y"));
    expect(api.callsTo("PATCH")).toHaveLength(0);
    expect(titles()).toEqual(["엑스", "와이", "제트"]);
  });

  it("renumbers the column when neighbours are too close, restoring all on failure", async () => {
    api = createFakeApi([
      day("x", "엑스", 1),
      day("y", "와이", 1 + 1e-7),
      day("z", "제트", 1 + 2e-7),
      day("w", "더블유", 9),
    ]);
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);
    await screen.findByText("엑스");

    drop(id("w"), id("z")); // above z, between y and z which are 1e-7 apart
    await waitFor(() => expect(titles()).toEqual(["엑스", "와이", "더블유", "제트"]));
    await waitFor(() => expect(api.callsTo("PATCH").length).toBeGreaterThan(1));
    const saved = new Map(api.items.map((i) => [i.title, i.order]));
    expect([...saved.keys()].sort((a, b) => (saved.get(a) as number) - (saved.get(b) as number)).filter((t) => t !== "진행")).toEqual(["엑스", "와이", "더블유", "제트"]);
    expect(saved.get("엑스")).toBe(1);
    expect(saved.get("제트")).toBe(4);

    // failure case
    api.failWhen((c) => (c.method === "PATCH" ? 500 : undefined));
    drop(id("w"), id("x"));
    await screen.findByRole("alert");
    expect(titles()).toEqual(["엑스", "와이", "더블유", "제트"]);
  });
});
