import type { Progress } from "@/lib/progress";
import styles from "./todo.module.css";

export function ProgressBar({ progress }: { progress: Progress }) {
  return (
    <div className={styles.progress} data-testid="weekly-progress">
      <div className={styles.progressHead}>
        <span className={styles.progressLabel} id="weekly-progress-label">
          주간 진행률
        </span>
        <span className={styles.progressValue}>
          <strong data-testid="progress-percent">{progress.percent}%</strong>
          <span className={styles.progressCount}>
            {" "}
            ({progress.done}/{progress.total})
          </span>
        </span>
      </div>
      <div
        className={styles.progressTrack}
        role="progressbar"
        aria-labelledby="weekly-progress-label"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={progress.percent}
      >
        <div className={styles.progressFill} style={{ width: `${progress.percent}%` }} />
      </div>
    </div>
  );
}
