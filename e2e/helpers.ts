import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { currentKeys, shiftKey, type Period } from "../src/lib/period";

export type Status = "todo" | "doing" | "done";

export const keys = () => currentKeys();
const PERIODS: Period[] = ["day", "week", "year"];

/** The key one step before the current one, e.g. yesterday or last week. */
export const previousKey = (period: Period) => shiftKey(period, keys()[period], -1) as string;

/**
 * Removes every item in the current and previous views of each period
 * (public API only), so tests start from an empty board.
 */
export async function clearViews(request: APIRequestContext) {
  const current = keys();
  for (const period of PERIODS) {
    for (const periodKey of [current[period], previousKey(period)]) {
      const res = await request.get("/api/items", { params: { period, periodKey } });
      const { items } = (await res.json()) as { items: { id: string }[] };
      for (const item of items) await request.delete(`/api/items/${item.id}`);
    }
  }
}

export async function seed(
  request: APIRequestContext,
  title: string,
  period: Period,
  status: Status = "todo",
  periodKey: string = keys()[period],
) {
  const created = await request.post("/api/items", {
    data: { title, period, periodKey },
  });
  expect(created.status()).toBe(201);
  const item = (await created.json()) as { id: string };
  if (status !== "todo") {
    const moved = await request.patch(`/api/items/${item.id}`, { data: { status } });
    expect(moved.ok()).toBe(true);
  }
  return item.id;
}

export const column = (page: Page, status: Status) =>
  page.locator(`section[data-status="${status}"]`);

// Match on the title button: a card's parent <select> also contains other items' titles.
export const card = (page: Page, title: string) =>
  page
    .getByTestId("card")
    .filter({ has: page.locator('button[title="제목 수정"]').getByText(title, { exact: true }) });

/** Drags a card by its handle with real mouse events to the point (x, y). */
async function dragHandleTo(page: Page, title: string, pointOf: () => Promise<{ x: number; y: number }>) {
  const handle = page.getByRole("button", { name: `"${title}" 이동` });
  const from = await handle.boundingBox();
  if (!from) throw new Error("drag source is not visible");
  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  // First move past the activation distance, then travel to the target.
  await page.mouse.move(startX + 12, startY + 12, { steps: 4 });
  const end = await pointOf();
  await page.mouse.move(end.x, end.y, { steps: 20 });
  await page.mouse.up();
  // dnd-kit swallows every click on the page for 50 ms after a drop (so the
  // dragged card is not "clicked" too). No person clicks that fast; a test must
  // wait it out before its next click.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 80)));
}

/** Drags a card and drops it on empty space of a column (it goes to the end). */
export async function dragCard(page: Page, title: string, to: Status) {
  await dragHandleTo(page, title, async () => {
    const dest = await column(page, to).boundingBox();
    if (!dest) throw new Error("target column is not visible");
    return { x: dest.x + dest.width / 2, y: dest.y + Math.min(dest.height / 2, 80) };
  });
}

/** Drags a card and drops it on another card (it takes that card's place). */
export async function dragCardOnto(page: Page, title: string, targetTitle: string) {
  await dragHandleTo(page, title, async () => {
    const dest = await card(page, targetTitle).boundingBox();
    if (!dest) throw new Error("target card is not visible");
    return { x: dest.x + dest.width / 2, y: dest.y + dest.height / 2 };
  });
}

/** Titles of the cards in a column, top to bottom. */
export async function titlesIn(page: Page, status: Status) {
  return column(page, status)
    .getByTestId("card")
    .locator('button[title="제목 수정"]')
    .allTextContents();
}

export async function openTab(page: Page, label: "대시보드" | "할 일" | "주간 계획" | "1년 목표") {
  await page.getByRole("tab", { name: label }).click();
  await expect(page.getByRole("tab", { name: label })).toHaveAttribute("aria-selected", "true");
}

export async function addItem(page: Page, title: string) {
  await page.getByLabel("새 할 일 제목").fill(title);
  await page.getByRole("button", { name: "추가" }).click();
  await expect(card(page, title)).toBeVisible();
}
