import { expect, test, type Browser, type Page } from "@playwright/test";
import { loginAsNext } from "./github";
import { card, keys } from "./helpers";

const LOGGED_OUT = { cookies: [], origins: [] };
const loginButton = (page: Page) => page.getByRole("link", { name: "GitHub로 로그인" });

/** A browser context with no cookies, logged in through the real button flow. */
async function freshLoginAs(browser: Browser, baseURL: string | undefined, login: "e2e-user" | "second-user") {
  await loginAsNext(login);
  const context = await browser.newContext({ baseURL, storageState: LOGGED_OUT });
  const page = await context.newPage();
  await page.goto("/");
  await loginButton(page).click();
  await expect(page.getByTestId("period-label")).toBeVisible();
  return { context, page };
}

test.describe("logged out", () => {
  test.use({ storageState: LOGGED_OUT });

  test("shows the login screen, not the todo list, and the API answers 401", async ({ page, request }) => {
    await page.goto("/");
    await expect(loginButton(page)).toHaveAttribute("href", "/auth/github");
    await expect(page.getByRole("tab", { name: "할 일" })).toHaveCount(0);
    await expect(page.getByLabel("새 할 일 제목")).toHaveCount(0);

    const list = await request.get("/api/items", { params: { period: "day", periodKey: keys().day } });
    expect(list.status()).toBe(401);
    const created = await request.post("/api/items", { data: { title: "x", period: "day", periodKey: keys().day } });
    expect(created.status()).toBe(401);
    expect((await request.get("/api/me")).status()).toBe(401);
  });

  test("a failed GitHub login explains itself in Korean and keeps the user logged out", async ({ page }) => {
    await page.goto("/auth/github/callback?code=nope&state=forged");
    await expect(page.getByRole("alert").filter({ hasText: "로그인 요청이" })).toBeVisible();
    await expect(loginButton(page)).toBeVisible();
    expect(new URL(page.url()).search).toBe("");
  });

  test("the login button signs in through GitHub and shows the user in the sidebar", async ({ page }) => {
    await loginAsNext("e2e-user");
    await page.goto("/");
    await loginButton(page).click();

    await expect(page.getByTestId("period-label")).toBeVisible();
    await expect(page.getByText("e2e-user", { exact: true })).toBeVisible();
    await expect(page.locator("aside img")).toBeVisible();
    await expect.poll(() => page.locator("aside img").evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

    await page.reload();
    await expect(page.getByText("e2e-user", { exact: true })).toBeVisible();
  });
});

test.describe("two users", () => {
  test("never see, change or delete each other's items", async ({ page, request, browser, baseURL, playwright }) => {
    const { day } = keys();
    const title = `비공개 ${Date.now()}`;
    const created = await request.post("/api/items", { data: { title, period: "day", periodKey: day } });
    expect(created.status()).toBe(201);
    const { id } = (await created.json()) as { id: string };
    const goal = await request.post("/api/items", { data: { title: `주간 목표 ${Date.now()}`, period: "week", periodKey: keys().week } });
    expect(goal.status()).toBe(201);
    const { id: goalId } = (await goal.json()) as { id: string };

    await loginAsNext("second-user");
    const other = await playwright.request.newContext({ baseURL });
    try {
      expect((await other.get("/auth/github")).ok()).toBe(true);
      expect(((await (await other.get("/api/me")).json()) as { username: string }).username).toBe("second-user");

      const list = await other.get("/api/items", { params: { period: "day", periodKey: day } });
      expect(((await list.json()) as { items: { id: string }[] }).items.find((i) => i.id === id)).toBeUndefined();
      expect((await other.patch(`/api/items/${id}`, { data: { title: "해킹" } })).status()).toBe(404);
      expect((await other.patch(`/api/items/${id}`, { data: { status: "done" } })).status()).toBe(404);
      expect((await other.delete(`/api/items/${id}`)).status()).toBe(404);
      expect((await other.post(`/api/items/${id}/restore`)).status()).toBe(404);

      // The second user cannot attach their items to the first user's goal either.
      const stolen = await other.post("/api/items", { data: { title: "끼어들기", period: "day", periodKey: day, parentId: goalId } });
      expect(stolen.ok()).toBe(false);

      const mine = await other.post("/api/items", { data: { title: "두 번째 사용자의 할 일", period: "day", periodKey: day } });
      expect(mine.status()).toBe(201);
    } finally {
      await other.dispose();
      await loginAsNext("e2e-user");
    }

    // The first user's item is untouched, and the second user's item is not visible to them.
    await page.goto("/");
    await expect(card(page, title)).toBeVisible();
    await expect(card(page, "두 번째 사용자의 할 일")).toHaveCount(0);
    const after = await request.get("/api/items", { params: { period: "day", periodKey: day } });
    const items = ((await after.json()) as { items: { id: string; title: string }[] }).items;
    expect(items.find((i) => i.id === id)?.title).toBe(title);

    // And in the browser: a second user's board does not show the first user's card.
    const second = await freshLoginAs(browser, baseURL, "second-user");
    try {
      await expect(card(second.page, "두 번째 사용자의 할 일")).toBeVisible();
      await expect(card(second.page, title)).toHaveCount(0);
      await expect(second.page.getByText("second-user", { exact: true })).toBeVisible();
    } finally {
      await second.context.close();
      await loginAsNext("e2e-user");
    }

    await request.delete(`/api/items/${id}`);
    await request.delete(`/api/items/${goalId}`);
  });
});

test.describe("logout", () => {
  test("deletes the session: the login screen returns and the old cookie no longer works", async ({ browser, baseURL, playwright }) => {
    const { context, page } = await freshLoginAs(browser, baseURL, "e2e-user");
    try {
      const cookie = (await context.cookies()).find((c) => c.name === "todo_session");
      expect(cookie).toBeDefined();

      await page.getByRole("button", { name: "로그아웃" }).click();
      await expect(loginButton(page)).toBeVisible();
      await expect(page.getByRole("tab", { name: "할 일" })).toHaveCount(0);
      expect((await context.cookies()).find((c) => c.name === "todo_session")).toBeUndefined();

      await page.reload();
      await expect(loginButton(page)).toBeVisible();

      // Even someone who kept a copy of the cookie is locked out: the session is gone on the server.
      const replay = await playwright.request.newContext({
        baseURL,
        storageState: { cookies: [cookie!], origins: [] },
      });
      try {
        expect((await replay.get("/api/me")).status()).toBe(401);
        const list = await replay.get("/api/items", { params: { period: "day", periodKey: keys().day } });
        expect(list.status()).toBe(401);
      } finally {
        await replay.dispose();
      }
    } finally {
      await context.close();
    }
  });

  test("a session that ends while the app is open sends the user back to the login screen", async ({ browser, baseURL, request }) => {
    const { context, page } = await freshLoginAs(browser, baseURL, "e2e-user");
    try {
      // Another tab (same cookie) logs out; this tab only finds out on its next request.
      expect((await context.request.post("/auth/logout")).status()).toBe(204);
      await page.getByRole("tab", { name: "주간 계획" }).click();
      await expect(loginButton(page)).toBeVisible();
    } finally {
      await context.close();
    }
    // The shared test session is unaffected.
    expect((await request.get("/api/me")).status()).toBe(200);
  });
});
