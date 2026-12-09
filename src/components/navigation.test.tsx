// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodoApp } from "./TodoApp";
import { createFakeApi } from "@/test/fakeApi";

const id = (c: string) => c.repeat(24);
const seed = [
  { id: id("1"), title: "오늘 일", period: "day", periodKey: "2026-12-05", status: "todo", order: 1 },
  { id: id("2"), title: "어제 일", period: "day", periodKey: "2026-12-04", status: "done", order: 1 },
  { id: id("3"), title: "내일 일", period: "day", periodKey: "2026-12-06", status: "doing", order: 1 },
  { id: id("4"), title: "이번 주 일", period: "week", periodKey: "2026-W49", status: "todo", order: 1 },
  // last week: 1 done of 2 => 50%
  { id: id("5"), title: "지난주 끝낸 일", period: "week", periodKey: "2026-W48", status: "done", order: 1 },
  { id: id("6"), title: "지난주 못한 일", period: "week", periodKey: "2026-W48", status: "todo", order: 2 },
  { id: id("7"), title: "올해 목표", period: "year", periodKey: "2026", status: "todo", order: 1 },
  { id: id("8"), title: "작년 목표", period: "year", periodKey: "2025", status: "done", order: 1 },
] as const;

let api: ReturnType<typeof createFakeApi>;

function setNow(iso: string) {
  vi.setSystemTime(new Date(iso));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  setNow("2026-12-05T12:00:00+09:00");
  api = createFakeApi([...seed]);
  vi.stubGlobal("fetch", api.fetch);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const label = () => screen.getByTestId("period-label");
// The board also asks for candidate parents, so check that the URL was requested at all.
const requested = () => api.calls.map((c) => c.url);

describe("moving between days", () => {
  it("shows the previous and next day and requests that day's items", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 일");

    await user.click(screen.getByRole("button", { name: "이전 일자" }));
    await screen.findByText("어제 일");
    expect(requested()).toContain("/api/items?period=day&periodKey=2026-12-04");
    expect(label()).toHaveTextContent("2026년 12월 4일 (금)");
    expect(screen.queryByText("오늘 일")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "다음 일자" }));
    await user.click(screen.getByRole("button", { name: "다음 일자" }));
    await screen.findByText("내일 일");
    expect(requested()).toContain("/api/items?period=day&periodKey=2026-12-06");
    expect(label()).toHaveTextContent("2026년 12월 6일 (일)");
  });

  it("returns to today with the 오늘 button, which is disabled while on today", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 일");
    const today = screen.getByRole("button", { name: "오늘" });
    expect(today).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "이전 일자" }));
    await screen.findByText("어제 일");
    expect(today).toBeEnabled();

    await user.click(today);
    await screen.findByText("오늘 일");
    expect(requested()).toContain("/api/items?period=day&periodKey=2026-12-05");
    expect(today).toBeDisabled();
  });

  it("creates new items in the day being viewed", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 일");
    await user.click(screen.getByRole("button", { name: "이전 일자" }));
    await screen.findByText("어제 일");

    await user.type(screen.getByLabelText("새 할 일 제목"), "소급 기록");
    await user.click(screen.getByRole("button", { name: "추가" }));
    await screen.findByText("소급 기록");
    expect(api.callsTo("POST")[0].body).toMatchObject({ period: "day", periodKey: "2026-12-04" });
  });
});

describe("moving between weeks", () => {
  it("shows last week's items and last week's progress", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 일");
    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    await screen.findByText("이번 주 일");
    expect(screen.getByTestId("progress-percent")).toHaveTextContent("0%");

    await user.click(screen.getByRole("button", { name: "이전 주차" }));
    await screen.findByText("지난주 끝낸 일");
    expect(requested()).toContain("/api/items?period=week&periodKey=2026-W48");
    expect(label()).toHaveTextContent("2026년 48주차 (11/23 – 11/29)");
    expect(screen.getByTestId("progress-percent")).toHaveTextContent("50%");
    expect(screen.getByTestId("weekly-progress")).toHaveTextContent("(1/2)");
    expect(screen.queryByText("이번 주 일")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "이번 주" }));
    await screen.findByText("이번 주 일");
    expect(screen.getByTestId("progress-percent")).toHaveTextContent("0%");
  });

  it("crosses the 2026-W53 / 2027-W01 boundary in both directions", async () => {
    setNow("2026-12-30T12:00:00+09:00"); // Wednesday of 2026-W53
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByRole("tab", { name: "주간 계획" });
    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    await screen.findByText(/2026년 53주차 \(12\/28 – 1\/3\)/);

    await user.click(screen.getByRole("button", { name: "다음 주차" }));
    await screen.findByText(/2027년 1주차 \(1\/4 – 1\/10\)/);
    expect(requested()).toContain("/api/items?period=week&periodKey=2027-W01");

    await user.click(screen.getByRole("button", { name: "이전 주차" }));
    await screen.findByText(/2026년 53주차/);
    expect(requested()).toContain("/api/items?period=week&periodKey=2026-W53");
  });
});

describe("moving between years and tabs", () => {
  it("shows the previous year", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 일");
    await user.click(screen.getByRole("tab", { name: "1년 목표" }));
    await screen.findByText("올해 목표");

    await user.click(screen.getByRole("button", { name: "이전 연도" }));
    await screen.findByText("작년 목표");
    expect(requested()).toContain("/api/items?period=year&periodKey=2025");
    expect(label()).toHaveTextContent("2025년");
  });

  it("remembers where each tab was looking", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 일");
    await user.click(screen.getByRole("button", { name: "이전 일자" }));
    await screen.findByText("어제 일");

    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    await screen.findByText("이번 주 일");
    expect(label()).toHaveTextContent("2026년 49주차");

    await user.click(screen.getByRole("tab", { name: "할 일" }));
    await screen.findByText("어제 일");
    expect(label()).toHaveTextContent("2026년 12월 4일 (금)");
  });

  it("disables the arrows at the end of the supported years", async () => {
    setNow("9999-12-31T12:00:00+09:00");
    api = createFakeApi([]);
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);
    await screen.findByTestId("period-label");
    expect(screen.getByRole("button", { name: "다음 일자" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "이전 일자" })).toBeEnabled();
    expect(within(document.body).getByTestId("period-label")).toHaveTextContent("9999년 12월 31일");
  });
});
