// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TodoApp } from "./TodoApp";
import { AUTH_ERRORS } from "./LoginScreen";
import { createFakeApi, FAKE_USER } from "@/test/fakeApi";

const seed = [{ title: "내 할 일", period: "day" as const, periodKey: "2026-12-05", status: "todo" as const }];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-05T12:00:00+09:00"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("logged out", () => {
  it("shows the login screen with a GitHub link and never asks for items", async () => {
    const api = createFakeApi(seed, { loggedOut: true });
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);

    const link = await screen.findByRole("link", { name: "GitHub로 로그인" });
    expect(link).toHaveAttribute("href", "/auth/github");
    expect(screen.queryByText("내 할 일")).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist", { name: "메뉴" })).not.toBeInTheDocument();
    expect(api.calls.filter((c) => c.url.startsWith("/api/items"))).toEqual([]);
  });

  it.each(Object.keys(AUTH_ERRORS))("explains ?auth_error=%s in Korean and cleans the URL", async (code) => {
    window.history.replaceState(null, "", `/?auth_error=${code}`);
    vi.stubGlobal("fetch", createFakeApi(seed, { loggedOut: true }).fetch);
    render(<TodoApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent(AUTH_ERRORS[code]);
    expect(window.location.search).toBe("");
  });

  it("does not echo an unknown auth_error value", async () => {
    window.history.replaceState(null, "", "/?auth_error=%3Cb%3Ehacked%3C%2Fb%3E");
    vi.stubGlobal("fetch", createFakeApi(seed, { loggedOut: true }).fetch);
    render(<TodoApp />);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(AUTH_ERRORS.server);
    expect(alert).not.toHaveTextContent("hacked");
  });

  it("offers a retry when /api/me cannot be reached, instead of claiming you are logged out", async () => {
    const api = createFakeApi(seed);
    api.failWhen((call) => (call.url === "/api/me" ? "network" : undefined));
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);

    expect(await screen.findByRole("alert")).toHaveTextContent("서버에 연결할 수 없습니다");
    expect(screen.queryByRole("link", { name: "GitHub로 로그인" })).not.toBeInTheDocument();

    api.failWhen(undefined);
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("내 할 일")).toBeInTheDocument();
  });
});

describe("logged in", () => {
  it("shows the avatar, the username and a logout button in the sidebar", async () => {
    vi.stubGlobal("fetch", createFakeApi(seed).fetch);
    const { container } = render(<TodoApp />);

    expect(await screen.findByText("내 할 일")).toBeInTheDocument();
    expect(screen.getByText(FAKE_USER.username)).toBeInTheDocument();
    expect(container.querySelector(`img[src="${FAKE_USER.avatarUrl}"]`)).not.toBeNull();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "GitHub로 로그인" })).not.toBeInTheDocument();
  });

  it("logout posts to /auth/logout and returns to the login screen", async () => {
    const api = createFakeApi(seed);
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);
    await screen.findByText("내 할 일");

    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: "로그아웃" }));

    expect(await screen.findByRole("link", { name: "GitHub로 로그인" })).toBeInTheDocument();
    expect(api.callsTo("POST").map((c) => c.url)).toContain("/auth/logout");
    expect(screen.queryByText("내 할 일")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("stays logged in and says so when logout fails", async () => {
    const api = createFakeApi(seed);
    api.failWhen((call) => (call.url === "/auth/logout" ? 500 : undefined));
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);
    await screen.findByText("내 할 일");

    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("button", { name: "로그아웃" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("로그아웃하지 못했습니다");
    expect(screen.getByText("내 할 일")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "로그아웃" })).toBeEnabled();
  });

  it("switches to the login screen when an API call answers 401 (session expired)", async () => {
    const api = createFakeApi(seed);
    vi.stubGlobal("fetch", api.fetch);
    render(<TodoApp />);
    await screen.findByText("내 할 일");

    api.expireSession();
    await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).click(screen.getByRole("tab", { name: "주간 계획" }));

    await waitFor(() => expect(screen.getByRole("link", { name: "GitHub로 로그인" })).toBeInTheDocument());
    expect(screen.queryByRole("tablist", { name: "메뉴" })).not.toBeInTheDocument();
  });
});
