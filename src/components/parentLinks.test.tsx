// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodoApp } from "./TodoApp";
import { createFakeApi } from "@/test/fakeApi";

const id = (c: string) => c.repeat(24);
let api: ReturnType<typeof createFakeApi>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T12:00:00+09:00"));
  api = createFakeApi([
    { id: id("y"), title: "올해 목표", period: "year", periodKey: "2026", status: "todo", order: 1 },
    { id: id("w"), title: "이번 주 목표", period: "week", periodKey: "2026-W49", status: "todo", order: 1 },
    { id: id("x"), title: "다른 주 목표", period: "week", periodKey: "2026-W48", status: "todo", order: 1 },
    { id: id("d"), title: "오늘 할 일", period: "day", periodKey: "2026-12-05", status: "todo", order: 1, parentId: id("w") },
    { id: id("e"), title: "연결 안 됨", period: "day", periodKey: "2026-12-05", status: "todo", order: 2 },
  ]);
  vi.stubGlobal("fetch", api.fetch);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("parent links in the UI", () => {
  it("offers only this week's items as parents of a day card, and shows the current parent", async () => {
    render(<TodoApp />);
    await screen.findByText("오늘 할 일");
    const select = await screen.findByLabelText('"오늘 할 일" 상위 항목');
    await waitFor(() => expect(select).toHaveValue(id("w")));
    const options = Array.from((select as HTMLSelectElement).options).map((o) => o.text);
    expect(options).toEqual(["상위 항목 없음", "이번 주 목표"]); // not 다른 주 목표, not the year item
    expect(api.calls.map((c) => c.url)).toContain("/api/items?period=week&periodKey=2026-W49");
  });

  it("links and unlinks a card", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    const select = await screen.findByLabelText('"연결 안 됨" 상위 항목');
    await waitFor(() => expect(select).toHaveValue(""));

    await user.selectOptions(select, "이번 주 목표");
    await waitFor(() => expect(api.callsTo("PATCH").at(-1)?.body).toEqual({ parentId: id("w") }));
    await waitFor(() => expect(select).toHaveValue(id("w")));

    await user.selectOptions(select, "상위 항목 없음");
    await waitFor(() => expect(api.callsTo("PATCH").at(-1)?.body).toEqual({ parentId: null }));
    await waitFor(() => expect(select).toHaveValue(""));
  });

  it("creates a card under the chosen parent", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 할 일");
    const picker = await screen.findByLabelText("새 할 일의 상위 항목");
    await waitFor(() => expect(picker).toBeEnabled());
    await user.selectOptions(picker, "이번 주 목표");
    await user.type(screen.getByLabelText("새 할 일 제목"), "하위 일");
    await user.click(screen.getByRole("button", { name: "추가" }));
    await screen.findByText("하위 일");
    expect(api.callsTo("POST").at(-1)?.body).toMatchObject({ title: "하위 일", period: "day", parentId: id("w") });
  });

  it("offers year items as parents on the week tab and nothing on the year tab", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 할 일");
    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    const weekSelect = await screen.findByLabelText('"이번 주 목표" 상위 항목');
    await waitFor(() => expect(Array.from((weekSelect as HTMLSelectElement).options).map((o) => o.text)).toContain("올해 목표"));

    await user.click(screen.getByRole("tab", { name: "1년 목표" }));
    await screen.findByText("올해 목표");
    expect(screen.queryByLabelText('"올해 목표" 상위 항목')).not.toBeInTheDocument();
    expect(screen.queryByLabelText("새 할 일의 상위 항목")).not.toBeInTheDocument();
  });

  it("names the parent on a day card and on a week card", async () => {
    const user = userEvent.setup();
    render(<TodoApp />);
    await screen.findByText("오늘 할 일");
    const dayCard = screen.getByText("오늘 할 일").closest("li") as HTMLElement;
    expect(within(dayCard).getByTestId("parent-badge")).toHaveTextContent("주간: 이번 주 목표");
    expect(within(screen.getByText("연결 안 됨").closest("li") as HTMLElement).queryByTestId("parent-badge")).toBeNull();

    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    const weekCard = (await screen.findByText("이번 주 목표")).closest("li") as HTMLElement;
    expect(within(weekCard).queryByTestId("parent-badge")).toBeNull(); // no year goal linked yet
  });

  it("summarizes the children of a week goal and expands to list them", async () => {
    const user = userEvent.setup();
    api.items.find((i) => i.id === id("d"))!.status = "done";
    render(<TodoApp />);
    await screen.findByText("오늘 할 일");
    await user.click(screen.getByRole("tab", { name: "주간 계획" }));
    const weekCard = (await screen.findByText("이번 주 목표")).closest("li") as HTMLElement;
    const toggle = within(weekCard).getByTestId("children-toggle");
    expect(toggle).toHaveTextContent("하위 일일 1개 · 1개 완료");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    await user.click(toggle);
    const list = within(weekCard).getByRole("list", { name: '"이번 주 목표" 하위 항목' });
    expect(list).toHaveTextContent("12/05 오늘 할 일");
    expect(list).toHaveTextContent("완료");
    await user.click(toggle);
    expect(within(weekCard).queryByRole("list", { name: /하위 항목/ })).toBeNull();
  });

  it("shows week goals under a year goal", async () => {
    const user = userEvent.setup();
    api.items.find((i) => i.id === id("w"))!.parentId = id("y");
    render(<TodoApp />);
    await screen.findByText("오늘 할 일");
    await user.click(screen.getByRole("tab", { name: "1년 목표" }));
    const yearCard = (await screen.findByText("올해 목표")).closest("li") as HTMLElement;
    expect(within(yearCard).getByTestId("children-toggle")).toHaveTextContent("하위 주간 1개 · 0개 완료");
    await user.click(within(yearCard).getByTestId("children-toggle"));
    expect(yearCard).toHaveTextContent("이번 주 목표");
  });

  it("keeps the selector visible but disabled, with a reason, when nothing can be linked", async () => {
    api.items.splice(0, api.items.length, ...api.items.filter((i) => i.period === "day"));
    render(<TodoApp />);
    const select = await screen.findByLabelText('"연결 안 됨" 상위 항목');
    expect(select).toBeDisabled();
    expect(within(select).getByRole("option")).toHaveTextContent("이 주에 주간 목표 없음");
    const picker = screen.getByLabelText("새 할 일의 상위 항목");
    expect(picker).toBeDisabled();
    expect(picker).toHaveTextContent("이 주에 주간 목표 없음");
  });
});
