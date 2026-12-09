import type { Period } from "@/lib/period";
import styles from "./todo.module.css";

interface Props {
  period: Period;
  label: string;
  canPrev: boolean;
  canNext: boolean;
  isCurrent: boolean;
  onPrev: () => void;
  onNext: () => void;
  onCurrent: () => void;
}

const UNIT: Record<Period, string> = { day: "일자", week: "주차", year: "연도" };
const CURRENT: Record<Period, string> = { day: "오늘", week: "이번 주", year: "올해" };

export function PeriodNav({
  period,
  label,
  canPrev,
  canNext,
  isCurrent,
  onPrev,
  onNext,
  onCurrent,
}: Props) {
  return (
    <nav className={styles.periodNav} aria-label="기간 이동">
      <button
        type="button"
        className={styles.navButton}
        aria-label={`이전 ${UNIT[period]}`}
        disabled={!canPrev}
        onClick={onPrev}
      >
        ‹
      </button>
      <p className={styles.periodLabel} data-testid="period-label" aria-live="polite">
        {label}
      </p>
      <button
        type="button"
        className={styles.navButton}
        aria-label={`다음 ${UNIT[period]}`}
        disabled={!canNext}
        onClick={onNext}
      >
        ›
      </button>
      <button
        type="button"
        className={styles.currentButton}
        disabled={isCurrent}
        onClick={onCurrent}
      >
        {CURRENT[period]}
      </button>
    </nav>
  );
}
