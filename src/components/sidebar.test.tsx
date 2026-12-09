// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodoApp } from "./TodoApp";
import { createFakeApi } from "@/test/fakeApi";

const id = (c: string) => c.repeat(24);
let api: ReturnType<typeof createFakeApi>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T12:00:00+09:00"));
  api = createFakeApi([
    { id: id("a"), title: "할 일 A", period: "day", periodKey: "2026-12-05", status: "todo", order: 1 },
    { id: id("b"), title: "할 일 B", period: "day", periodKey: "2026-12-05", status: "done", order: 1 },
    { id: id("c"), title: "할 일 C", period: "day", periodKey: "2026-12-05", status: "done", order: 2 },
    { id: id("w"), title: "주간 완료", period: "week", periodKey: "2026-W49", status: "done", order: 1 },
    { id: id("v"), title: "주간 대기", period: "week", periodKey: "2026-W49", status: "todo", order: 2 },
    { id: id("y"), title: "책 12권 읽기", period: "year", periodKey: "2026", status: "doing", order: 1 },
    { id: id("z"), title: "마라톤 완주", period: "year", periodKey: "2026", status: "todo", order: 2 },
  ]);
  api.items.find((i) => i.id === id("w"))!.parentId = id("y");
  vi.stubGlobal("fetch", api.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("left menu", () => {
  it("lists 대시보드, 할 일, 주간 계획, 1년 목표 in that order and opens on 할 일", async () => {
    render(<TodoApp />);
    const menu = await screen.findByRole("tablist", { name: "메뉴" });
    expect(within(menu).getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "대시보드",
      "할 일",
      "주간 계획",
      "1년 목표",
    ]);
    expect(screen.getByRole("tab", { name: "할 일" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("할 일 A")).toBeInTheDocument();
  });

  it("switches between every entry, showing the matching content", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("할 일 A");

    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    expect(await screen.findByText("주간 대기")).toBeInTheDocument();
    expect(screen.getByTestId("weekly-progress")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "1년 목표" }));
    expect(await screen.findByText("마라톤 완주")).toBeInTheDocument();
    expect(screen.queryByTestId("weekly-progress")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "대시보드" }));
    expect(await screen.findByTestId("dashboard")).toBeInTheDocument();
    expect(screen.queryByLabelText("새 할 일 제목")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "기간 이동" })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "대시보드" })).toHaveAttribute("aria-selected", "true");
  });
});

describe("dashboard", () => {
  const open = async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("할 일 A");
    await user.click(screen.getByRole("tab", { name: "대시보드" }));
    await screen.findByTestId("dashboard");
    return user;
  };

  it("counts today's items by status", async () => {
    await open();
    expect(screen.getByTestId("day-count-todo")).toHaveTextContent("1");
    expect(screen.getByTestId("day-count-doing")).toHaveTextContent("0");
    expect(screen.getByTestId("day-count-done")).toHaveTextContent("2");
  });

  it("shows this week's progress from week items only", async () => {
    await open();
    expect(screen.getByTestId("progress-percent")).toHaveTextContent("50%"); // 1 of 2, the 3 day items are not counted
  });

  it("lists this year's goals with how many of their weekly goals are done", async () => {
    await open();
    const goals = screen.getByRole("region", { name: "올해 목표" });
    expect(within(goals).getByText("책 12권 읽기")).toBeInTheDocument();
    expect(goals).toHaveTextContent("주간 목표 1개 중 1개 완료"); // 주간 완료 is linked and done
    expect(within(goals).getByText("마라톤 완주").closest("li")).not.toHaveTextContent("주간 목표");
  });

  it("jumps to the matching board from each card", async () => {
    const user = await open();
    await user.click(screen.getByRole("button", { name: "주간 계획 열기" }));
    expect(screen.getByRole("tab", { name: "주간 계획" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByText("주간 대기")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "대시보드" }));
    await user.click(await screen.findByRole("button", { name: "1년 목표 열기" }));
    expect(await screen.findByText("마라톤 완주")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "대시보드" }));
    await user.click(await screen.findByRole("button", { name: "할 일 보드 열기" }));
    expect(await screen.findByText("할 일 A")).toBeInTheDocument();
  });

  it("shows an empty message when there are no year goals", async () => {
    api.items.splice(0, api.items.length, ...api.items.filter((i) => i.period !== "year"));
    await open();
    expect(screen.getByText("아직 올해 목표가 없습니다.")).toBeInTheDocument();
  });

  it("reports a failed load", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("할 일 A");
    api.failWhen(() => 500);
    await user.click(screen.getByRole("tab", { name: "대시보드" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("대시보드를 불러오지 못했습니다");
  });
});
