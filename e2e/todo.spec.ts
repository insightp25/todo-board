import { expect, test, type Page } from "@playwright/test";
import { describePeriod } from "../src/lib/period";
import {
  addItem,
  card,
  clearViews,
  column,
  dragCard,
  dragCardOnto,
  keys,
  openTab,
  previousKey,
  seed,
  titlesIn,
} from "./helpers";

test.beforeEach(async ({ request }) => {
  await clearViews(request);
});

const percent = (page: Page) => page.getByTestId("progress-percent");
// Next.js also renders an empty role="alert" route announcer, so match by text.
const errorToast = (page: Page) =>
  page.getByRole("alert").filter({ hasText: "이동에 실패했습니다" });

test.describe("default views and tabs", () => {
  test("opens on today / this week / this year and shows only that period's items", async ({
    page,
    request,
  }) => {
    await seed(request, "일일 항목", "day");
    await seed(request, "주간 항목", "week");
    await seed(request, "연간 항목", "year");
    const k = keys();

    await page.goto("/");
    await expect(page.getByRole("tab", { name: "할 일" })).toHaveAttribute("aria-selected", "true");
    await expect(page.getByTestId("period-label")).toHaveText(describePeriod("day", k.day));
    await expect(card(page, "일일 항목")).toBeVisible();
    await expect(card(page, "주간 항목")).toHaveCount(0);
    await expect(card(page, "연간 항목")).toHaveCount(0);

    await openTab(page, "주간 계획");
    await expect(page.getByTestId("period-label")).toHaveText(describePeriod("week", k.week));
    await expect(card(page, "주간 항목")).toBeVisible();
    await expect(card(page, "일일 항목")).toHaveCount(0);

    await openTab(page, "1년 목표");
    await expect(page.getByTestId("period-label")).toHaveText(describePeriod("year", k.year));
    await expect(card(page, "연간 항목")).toBeVisible();
    await expect(card(page, "주간 항목")).toHaveCount(0);
  });

  test("lists the three columns in order", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("section[data-status]")).toHaveCount(3);
    const order = await page
      .locator("section[data-status]")
      .evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.status));
    expect(order).toEqual(["todo", "doing", "done"]);
  });
});

test.describe("item CRUD", () => {
  test("creates, renames and deletes, and the server state survives a reload", async ({ page }) => {
    await page.goto("/");
    await addItem(page, "운동하기");
    await expect(column(page, "todo").getByText("운동하기")).toBeVisible();

    await page.getByRole("button", { name: "운동하기", exact: true }).click();
    const input = page.getByLabel('"운동하기" 제목 수정');
    await input.fill("달리기");
    await input.press("Enter");
    await expect(card(page, "달리기")).toBeVisible();

    await page.reload();
    await expect(card(page, "달리기")).toBeVisible();
    await expect(card(page, "운동하기")).toHaveCount(0);

    await page.getByRole("button", { name: '"달리기" 삭제' }).click();
    await expect(card(page, "달리기")).toHaveCount(0);
    await page.reload();
    await expect(page.getByTestId("period-label")).toBeVisible();
    await expect(card(page, "달리기")).toHaveCount(0);
  });
});

test.describe("drag and drop", () => {
  test("moves a card between columns and keeps the new status after a reload", async ({ page }) => {
    await page.goto("/");
    await addItem(page, "보고서 작성");

    await dragCard(page, "보고서 작성", "doing");
    await expect(column(page, "doing").getByText("보고서 작성")).toBeVisible();
    await expect(column(page, "todo").getByText("보고서 작성")).toHaveCount(0);

    await dragCard(page, "보고서 작성", "done");
    await expect(column(page, "done").getByText("보고서 작성")).toBeVisible();

    await page.reload();
    await expect(column(page, "done").getByText("보고서 작성")).toBeVisible();

    // and back again: every direction is allowed
    await dragCard(page, "보고서 작성", "todo");
    await expect(column(page, "todo").getByText("보고서 작성")).toBeVisible();
    await page.reload();
    await expect(column(page, "todo").getByText("보고서 작성")).toBeVisible();
  });

  test("clicking the title still edits (the drag handle is separate)", async ({ page }) => {
    await page.goto("/");
    await addItem(page, "클릭 테스트");
    await page.getByRole("button", { name: "클릭 테스트", exact: true }).click();
    await expect(page.getByLabel('"클릭 테스트" 제목 수정')).toBeVisible();
  });

  test("puts the card back and tells the user when the server rejects the move", async ({
    page,
  }) => {
    await page.goto("/");
    await addItem(page, "실패할 이동");
    await page.route("**/api/items/*", (route) =>
      route.request().method() === "PATCH" ? route.abort("failed") : route.continue(),
    );

    await dragCard(page, "실패할 이동", "done");

    await expect(errorToast(page)).toBeVisible();
    await expect(column(page, "todo").getByText("실패할 이동")).toBeVisible();
    await expect(column(page, "done").getByText("실패할 이동")).toHaveCount(0);

    await page.unroute("**/api/items/*");
    await page.reload();
    await expect(column(page, "todo").getByText("실패할 이동")).toBeVisible();
  });
});

test.describe("weekly progress", () => {
  test("follows create, delete, entering done and leaving done without a reload", async ({
    page,
  }) => {
    await page.goto("/");
    await openTab(page, "주간 계획");
    await expect(percent(page)).toHaveText("0%");

    await addItem(page, "목표 A");
    await addItem(page, "목표 B");
    await expect(percent(page)).toHaveText("0%");
    await expect(page.getByTestId("weekly-progress")).toContainText("(0/2)");

    await dragCard(page, "목표 A", "done"); // enter done
    await expect(percent(page)).toHaveText("50%");

    await addItem(page, "목표 C"); // create
    await expect(percent(page)).toHaveText("33%");
    await expect(page.getByTestId("weekly-progress")).toContainText("(1/3)");

    await page.getByRole("button", { name: '"목표 C" 삭제' }).click(); // delete
    await expect(card(page, "목표 C")).toHaveCount(0);
    await expect(percent(page)).toHaveText("50%");

    await dragCard(page, "목표 A", "doing"); // leave done
    await expect(percent(page)).toHaveText("0%");

    await dragCard(page, "목표 A", "done");
    await expect(percent(page)).toHaveText("50%");
    await page.reload();
    await openTab(page, "주간 계획");
    await expect(percent(page)).toHaveText("50%");
    await expect(page.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
  });

  test("ignores day items and is absent on the other tabs", async ({ page, request }) => {
    await seed(request, "끝낸 일일 항목", "day", "done");
    await seed(request, "주간 항목", "week");

    await page.goto("/");
    await expect(page.getByTestId("weekly-progress")).toHaveCount(0);

    await openTab(page, "주간 계획");
    await expect(percent(page)).toHaveText("0%"); // the finished day item is not counted
    await expect(page.getByTestId("weekly-progress")).toContainText("(0/1)");

    await openTab(page, "1년 목표");
    await expect(page.getByTestId("weekly-progress")).toHaveCount(0);
  });

  test("rolls the percentage back when a move to done fails", async ({ page, request }) => {
    await seed(request, "완료 예정", "week");
    await page.goto("/");
    await openTab(page, "주간 계획");
    await expect(percent(page)).toHaveText("0%");

    await page.route("**/api/items/*", (route) =>
      route.request().method() === "PATCH" ? route.abort("failed") : route.continue(),
    );
    await dragCard(page, "완료 예정", "done");

    await expect(errorToast(page)).toBeVisible();
    await expect(percent(page)).toHaveText("0%");
    await expect(column(page, "todo").getByText("완료 예정")).toBeVisible();
  });
});

test.describe("moving through time", () => {
  test("shows yesterday, last week (with its progress) and last year, then returns to the present", async ({
    page,
    request,
  }) => {
    await seed(request, "오늘 일", "day");
    await seed(request, "어제 일", "day", "todo", previousKey("day"));
    await seed(request, "지난주 완료", "week", "done", previousKey("week"));
    await seed(request, "지난주 미완료", "week", "todo", previousKey("week"));
    await seed(request, "작년 목표", "year", "done", previousKey("year"));
    const k = keys();

    await page.goto("/");
    await expect(card(page, "오늘 일")).toBeVisible();
    await expect(page.getByRole("button", { name: "오늘", exact: true })).toBeDisabled();

    await page.getByRole("button", { name: "이전 일자" }).click();
    await expect(card(page, "어제 일")).toBeVisible();
    await expect(card(page, "오늘 일")).toHaveCount(0);
    await expect(page.getByTestId("period-label")).toHaveText(
      describePeriod("day", previousKey("day")),
    );
    await page.getByRole("button", { name: "오늘", exact: true }).click();
    await expect(card(page, "오늘 일")).toBeVisible();

    await openTab(page, "주간 계획");
    await expect(percent(page)).toHaveText("0%");
    await page.getByRole("button", { name: "이전 주차" }).click();
    await expect(card(page, "지난주 완료")).toBeVisible();
    await expect(percent(page)).toHaveText("50%");
    await expect(page.getByTestId("weekly-progress")).toContainText("(1/2)");
    await expect(page.getByTestId("period-label")).toHaveText(
      describePeriod("week", previousKey("week")),
    );
    await page.getByRole("button", { name: "다음 주차" }).click();
    await expect(page.getByTestId("period-label")).toHaveText(describePeriod("week", k.week));
    await expect(percent(page)).toHaveText("0%");

    await openTab(page, "1년 목표");
    await page.getByRole("button", { name: "이전 연도" }).click();
    await expect(card(page, "작년 목표")).toBeVisible();
    await page.getByRole("button", { name: "올해" }).click();
    await expect(page.getByTestId("period-label")).toHaveText(describePeriod("year", k.year));

    // each tab kept its own position
    await openTab(page, "할 일");
    await expect(page.getByTestId("period-label")).toHaveText(describePeriod("day", k.day));
  });

  test("a past week stays editable: finishing a card there updates that week's progress", async ({
    page,
    request,
  }) => {
    await seed(request, "지난주 일", "week", "todo", previousKey("week"));
    await page.goto("/");
    await openTab(page, "주간 계획");
    await page.getByRole("button", { name: "이전 주차" }).click();
    await expect(percent(page)).toHaveText("0%");

    await dragCard(page, "지난주 일", "done");
    await expect(percent(page)).toHaveText("100%");

    await page.getByRole("button", { name: "이번 주", exact: true }).click();
    await expect(percent(page)).toHaveText("0%");
    await page.getByRole("button", { name: "이전 주차" }).click();
    await expect(percent(page)).toHaveText("100%");
  });
});

test.describe("ordering inside a column", () => {
  test("drags a card up and down, and the order survives a reload", async ({ page }) => {
    await page.goto("/");
    await addItem(page, "첫째");
    await addItem(page, "둘째");
    await addItem(page, "셋째");
    expect(await titlesIn(page, "todo")).toEqual(["첫째", "둘째", "셋째"]);

    await dragCardOnto(page, "셋째", "첫째"); // up, to the top
    await expect.poll(() => titlesIn(page, "todo")).toEqual(["셋째", "첫째", "둘째"]);

    await dragCardOnto(page, "셋째", "둘째"); // down, below the target
    await expect.poll(() => titlesIn(page, "todo")).toEqual(["첫째", "둘째", "셋째"]);

    await page.reload();
    expect(await titlesIn(page, "todo")).toEqual(["첫째", "둘째", "셋째"]);
  });

  test("drops a card from another column between two cards", async ({ page, request }) => {
    await seed(request, "위", "day");
    await seed(request, "아래", "day");
    await seed(request, "끼어들기", "day", "doing");
    await page.goto("/");

    await dragCardOnto(page, "끼어들기", "아래");
    await expect.poll(() => titlesIn(page, "todo")).toEqual(["위", "끼어들기", "아래"]);
    await expect(column(page, "doing").getByText("끼어들기")).toHaveCount(0);

    await page.reload();
    expect(await titlesIn(page, "todo")).toEqual(["위", "끼어들기", "아래"]);
  });

  test("restores the order when saving it fails", async ({ page }) => {
    await page.goto("/");
    await addItem(page, "가");
    await addItem(page, "나");
    await page.route("**/api/items/*", (route) =>
      route.request().method() === "PATCH" ? route.abort("failed") : route.continue(),
    );

    await dragCardOnto(page, "나", "가");

    await expect(errorToast(page)).toBeVisible();
    await expect.poll(() => titlesIn(page, "todo")).toEqual(["가", "나"]);
  });
});

test.describe("undoing a delete", () => {
  test("restores the card to its column and position, and weekly progress follows", async ({
    page,
    request,
  }) => {
    await seed(request, "완료한 목표", "week", "done");
    await seed(request, "첫째", "week");
    await seed(request, "둘째", "week");
    await page.goto("/");
    await openTab(page, "주간 계획");
    await expect(percent(page)).toHaveText("33%");

    await page.getByRole("button", { name: '"첫째" 삭제' }).click();
    await expect(card(page, "첫째")).toHaveCount(0);
    await expect(page.getByText('"첫째" 삭제됨')).toBeVisible();

    await page.getByRole("button", { name: "실행 취소" }).click();
    await expect.poll(() => titlesIn(page, "todo")).toEqual(["첫째", "둘째"]);
    await expect(percent(page)).toHaveText("33%");

    // the restore is saved, not just shown
    await page.reload();
    await openTab(page, "주간 계획");
    await expect.poll(() => titlesIn(page, "todo")).toEqual(["첫째", "둘째"]);
  });

  test("a delete that is not undone is still gone after a reload, and undo is not offered twice", async ({
    page,
    request,
  }) => {
    await seed(request, "지울 일", "day");
    await seed(request, "남길 일", "day");
    await page.goto("/");
    await page.getByRole("button", { name: '"지울 일" 삭제' }).click();
    await expect(page.getByText('"지울 일" 삭제됨')).toBeVisible();

    await page.reload();
    await expect(card(page, "남길 일")).toBeVisible();
    await expect(card(page, "지울 일")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "실행 취소" })).toHaveCount(0);
  });

  test("shows the reason when the restore is refused", async ({ page, request }) => {
    await seed(request, "늦은 취소", "day");
    await page.goto("/");
    await page.getByRole("button", { name: '"늦은 취소" 삭제' }).click();
    await expect(page.getByText('"늦은 취소" 삭제됨')).toBeVisible();

    await page.route("**/restore", (route) =>
      route.fulfill({ status: 409, json: { error: "복구할 수 있는 시간이 지났습니다." } }),
    );
    await page.getByRole("button", { name: "실행 취소" }).click();

    await expect(page.getByRole("alert").filter({ hasText: "복구할 수 있는 시간이 지났습니다" })).toBeVisible();
    await expect(card(page, "늦은 취소")).toHaveCount(0);
  });
});

test.describe("parent links", () => {
  test("links a day card to this week's goal and survives a reload; deleting the goal unlinks", async ({
    page,
    request,
  }) => {
    await seed(request, "주간 목표", "week");
    await seed(request, "오늘 일", "day");
    await page.goto("/");

    const picker = page.getByLabel('"오늘 일" 상위 항목');
    await expect(picker.locator("option")).toHaveText(["상위 항목 없음", "주간 목표"]);
    await picker.selectOption({ label: "주간 목표" });
    await page.reload();
    await expect(page.getByLabel('"오늘 일" 상위 항목').locator("option:checked")).toHaveText("주간 목표");

    await openTab(page, "주간 계획");
    await page.getByRole("button", { name: '"주간 목표" 삭제' }).click();
    await expect(card(page, "주간 목표")).toHaveCount(0);
    await openTab(page, "할 일");
    await expect(card(page, "오늘 일")).toBeVisible(); // child stays
    await expect(card(page, "오늘 일").getByTestId("parent-badge")).toHaveCount(0); // unlinked
    await expect(page.getByLabel('"오늘 일" 상위 항목')).toBeDisabled(); // and nothing left to link to
  });
});

test.describe("seeing the hierarchy", () => {
  test("year -> week -> day shows the parent on each card and the children above it", async ({
    page,
    request,
  }) => {
    await seed(request, "올해 목표", "year");
    await seed(request, "이번 주 목표", "week");
    await seed(request, "오늘 할 일", "day");
    await page.goto("/");

    // nothing is linked yet
    await expect(page.getByLabel('"오늘 할 일" 상위 항목').locator("option:checked")).toHaveText("상위 항목 없음");

    await page.getByLabel('"오늘 할 일" 상위 항목').selectOption({ label: "이번 주 목표" });
    await expect(card(page, "오늘 할 일").getByTestId("parent-badge")).toHaveText("↑ 주간: 이번 주 목표");

    await openTab(page, "주간 계획");
    await page.getByLabel('"이번 주 목표" 상위 항목').selectOption({ label: "올해 목표" });
    await expect(card(page, "이번 주 목표").getByTestId("parent-badge")).toHaveText("↑ 연간: 올해 목표");
    const toggle = card(page, "이번 주 목표").getByTestId("children-toggle");
    await expect(toggle).toHaveText(/하위 일일 1개 · 0개 완료/);
    await toggle.click();
    await expect(card(page, "이번 주 목표").getByRole("list", { name: /하위 항목/ })).toContainText("오늘 할 일");

    await openTab(page, "1년 목표");
    const yearToggle = card(page, "올해 목표").getByTestId("children-toggle");
    await expect(yearToggle).toHaveText(/하위 주간 1개/);
    await yearToggle.click();
    await expect(card(page, "올해 목표")).toContainText("이번 주 목표");
    await expect(card(page, "올해 목표").getByTestId("parent-badge")).toHaveCount(0);

    // survives a reload
    await page.reload();
    await openTab(page, "1년 목표");
    await expect(card(page, "올해 목표").getByTestId("children-toggle")).toHaveText(/하위 주간 1개/);
  });

  test("a day card with no weekly goal around shows a disabled selector that says so", async ({ page, request }) => {
    await seed(request, "혼자인 일", "day");
    await page.goto("/");
    const select = page.getByLabel('"혼자인 일" 상위 항목');
    await expect(select).toBeDisabled();
    await expect(select.locator("option")).toHaveText(["이 주에 주간 목표 없음"]);
    await expect(page.getByLabel("새 할 일의 상위 항목")).toBeDisabled();
  });
});

test.describe("left menu and dashboard", () => {
  test("has the four menu entries and the dashboard summarizes today, this week and this year", async ({
    page,
    request,
  }) => {
    await seed(request, "오늘 끝낸 일", "day", "done");
    await seed(request, "오늘 할 일", "day");
    await seed(request, "주간 끝", "week", "done");
    await seed(request, "주간 남음", "week");
    await seed(request, "올해 목표", "year");
    await page.goto("/");

    await expect(page.getByRole("tablist", { name: "메뉴" }).getByRole("tab")).toHaveText([
      "대시보드",
      "할 일",
      "주간 계획",
      "1년 목표",
    ]);

    await openTab(page, "대시보드");
    const board = page.getByTestId("dashboard");
    await expect(board.getByTestId("day-count-todo")).toContainText("1");
    await expect(board.getByTestId("day-count-done")).toContainText("1");
    await expect(board.getByTestId("progress-percent")).toHaveText("50%");
    await expect(board.getByText("올해 목표")).toHaveCount(2); // heading and the goal itself

    await board.getByRole("button", { name: "주간 계획 열기" }).click();
    await expect(page.getByRole("tab", { name: "주간 계획" })).toHaveAttribute("aria-selected", "true");
    await expect(card(page, "주간 남음")).toBeVisible();
  });

  test("the dashboard follows changes made on the boards", async ({ page, request }) => {
    await seed(request, "미완료", "week");
    await page.goto("/");
    await openTab(page, "주간 계획");
    await dragCard(page, "미완료", "done");
    await openTab(page, "대시보드");
    await expect(page.getByTestId("progress-percent")).toHaveText("100%");
  });
});
