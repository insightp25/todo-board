"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api-client";
import { describePeriod, type Period } from "@/lib/period";
import { progressOf } from "@/lib/progress";
import { STATUSES } from "@/lib/schema";
import type { ItemDto } from "@/lib/types";
import { STATUS_LABEL } from "./hierarchy";
import { ProgressBar } from "./ProgressBar";
import styles from "./todo.module.css";

type Keys = Record<Period, string>;
type Loaded = { keys: Keys; day: ItemDto[]; week: ItemDto[]; year: ItemDto[] };

interface Props {
  today: Keys;
  onOpen: (period: Period) => void;
}

/** Read-only overview of today, this week and this year. */
export function Dashboard({ today, onOpen }: Props) {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api.list("day", today.day, controller.signal),
      api.list("week", today.week, controller.signal),
      api.list("year", today.year, controller.signal),
    ])
      .then(([day, week, year]) =>
        setData({ keys: today, day: day.items, week: week.items, year: year.items }),
      )
      .catch((error) => {
        if (!(error instanceof DOMException && error.name === "AbortError")) setFailed(true);
      });
    return () => controller.abort();
  }, [today]);

  if (failed) {
    return (
      <p className={styles.error} role="alert">
        대시보드를 불러오지 못했습니다.
      </p>
    );
  }
  if (!data) {
    return (
      <p className={styles.loading} role="status">
        불러오는 중…
      </p>
    );
  }

  const count = (items: ItemDto[]) =>
    Object.fromEntries(STATUSES.map((s) => [s, items.filter((i) => i.status === s).length]));
  const dayCount = count(data.day);

  return (
    <div className={styles.dashboard} data-testid="dashboard">
      <section className={styles.dashCard} aria-labelledby="dash-day">
        <h2 id="dash-day" className={styles.dashTitle}>
          오늘 할 일
        </h2>
        <p className={styles.dashSub}>{describePeriod("day", today.day)}</p>
        <ul className={styles.dashCounts}>
          {STATUSES.map((status) => (
            <li key={status} data-testid={`day-count-${status}`}>
              <strong>{dayCount[status]}</strong>
              <span>{STATUS_LABEL[status]}</span>
            </li>
          ))}
        </ul>
        <button type="button" className={styles.dashLink} onClick={() => onOpen("day")}>
          할 일 보드 열기
        </button>
      </section>

      <section className={styles.dashCard} aria-labelledby="dash-week">
        <h2 id="dash-week" className={styles.dashTitle}>
          이번 주 계획
        </h2>
        <p className={styles.dashSub}>{describePeriod("week", today.week)}</p>
        <ProgressBar progress={progressOf(data.week)} />
        <button type="button" className={styles.dashLink} onClick={() => onOpen("week")}>
          주간 계획 열기
        </button>
      </section>

      <section className={`${styles.dashCard} ${styles.dashWide}`} aria-labelledby="dash-year">
        <h2 id="dash-year" className={styles.dashTitle}>
          올해 목표
        </h2>
        <p className={styles.dashSub}>{describePeriod("year", today.year)}</p>
        {data.year.length === 0 ? (
          <p className={styles.dashEmpty}>아직 올해 목표가 없습니다.</p>
        ) : (
          <ul className={styles.dashGoals}>
            {data.year.map((goal) => (
              <li key={goal.id} data-status={goal.status}>
                <span className={styles.dashGoalTitle}>{goal.title}</span>
                <span className={styles.dashGoalMeta}>
                  {STATUS_LABEL[goal.status]}
                  {goal.children.length > 0 &&
                    ` · 주간 목표 ${goal.children.length}개 중 ${
                      goal.children.filter((c) => c.status === "done").length
                    }개 완료`}
                </span>
              </li>
            ))}
          </ul>
        )}
        <button type="button" className={styles.dashLink} onClick={() => onOpen("year")}>
          1년 목표 열기
        </button>
      </section>
    </div>
  );
}
