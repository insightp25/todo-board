import type { Period } from "@/lib/period";
import type { Status } from "@/lib/schema";

/** Text for "nothing to link to" by the level of the item being linked. */
export const EMPTY_PARENT_HINT: Record<Period, string> = {
  day: "이 주에 주간 목표 없음",
  week: "올해 연간 목표 없음",
  year: "",
};

/** What the parent is called one level up, for the badge. */
export const PARENT_KIND: Record<Period, string> = { day: "주간", week: "연간", year: "" };

/** What the children are called, for the summary. */
export const CHILD_KIND: Record<Period, string> = { day: "", week: "일일", year: "주간" };

export const STATUS_LABEL: Record<Status, string> = { todo: "할 일", doing: "진행 중", done: "완료" };
