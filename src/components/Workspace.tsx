"use client";

import { startTransition, useEffect, useState } from "react";
import { useToasts } from "@/hooks/useToasts";
import { currentKeys, describePeriod, shiftKey, type Period } from "@/lib/period";
import { Board } from "./Board";
import { Dashboard } from "./Dashboard";
import { PeriodNav } from "./PeriodNav";
import { Toaster } from "./Toaster";
import type { User } from "@/lib/types";
import { UserBadge } from "./UserBadge";
import styles from "./todo.module.css";

type View = "dashboard" | Period;

/** Left menu, top to bottom. */
const MENU: { view: View; label: string }[] = [
  { view: "dashboard", label: "대시보드" },
  { view: "day", label: "할 일" },
  { view: "week", label: "주간 계획" },
  { view: "year", label: "1년 목표" },
];

type Keys = Record<Period, string>;

export function Workspace({ user, onLogout }: { user: User; onLogout: () => void }) {
  // Opens on today's board; the dashboard is one click away.
  const [view, setView] = useState<View>("day");
  // Today / this week / this year (KST), and where each tab is currently looking.
  // Read after mount, never during render: the server prerender must not bake
  // "now" into the HTML.
  const [today, setToday] = useState<Keys | null>(null);
  const [cursor, setCursor] = useState<Keys | null>(null);
  const { toasts, push, dismiss } = useToasts();

  useEffect(() => {
    startTransition(() => {
      const now = currentKeys();
      setToday(now);
      setCursor(now);
    });
  }, []);

  const period = view === "dashboard" ? null : view;
  const key = period ? cursor?.[period] : undefined;
  const prevKey = period && key ? shiftKey(period, key, -1) : null;
  const nextKey = period && key ? shiftKey(period, key, 1) : null;

  const moveTo = (target: string | null) => {
    if (target && period) setCursor((current) => (current ? { ...current, [period]: target } : current));
  };

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <h1 className={styles.title}>할 일 보드</h1>
        <div className={styles.menu} role="tablist" aria-label="메뉴" aria-orientation="vertical">
          {MENU.map((entry) => (
            <button
              key={entry.view}
              type="button"
              role="tab"
              id={`tab-${entry.view}`}
              aria-selected={view === entry.view}
              aria-controls="board-panel"
              className={`${styles.menuItem} ${view === entry.view ? styles.menuItemActive : ""}`}
              onClick={() => setView(entry.view)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <UserBadge user={user} onLogout={onLogout} />
      </aside>

      <main className={styles.content}>
        <div id="board-panel" role="tabpanel" aria-labelledby={`tab-${view}`}>
          {!today ? (
            <p className={styles.loading} role="status">
              불러오는 중…
            </p>
          ) : period === null ? (
            <Dashboard today={today} onOpen={setView} />
          ) : key ? (
            <>
              <PeriodNav
                period={period}
                label={describePeriod(period, key)}
                canPrev={prevKey !== null}
                canNext={nextKey !== null}
                isCurrent={key === today[period]}
                onPrev={() => moveTo(prevKey)}
                onNext={() => moveTo(nextKey)}
                onCurrent={() => moveTo(today[period])}
              />
              <Board key={period} period={period} periodKey={key} notify={push} />
            </>
          ) : null}
        </div>
        <Toaster toasts={toasts} onDismiss={dismiss} />
      </main>
    </div>
  );
}
