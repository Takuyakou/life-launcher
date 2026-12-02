import type { ActiveTimer } from "../app/dashboardTypes";
import { timerClockText, timerPercent, useTimerNow } from "../app/timerClockStore";

// V165 PR 2.7: the two small live parts of the timer UI. Each subscribes to the tick store itself,
// so the dashboard does not re-render once a second just to move the clock or the line.

/** The top-of-window progress line (countdown timers only). */
export function WindowTimerLine({ timer }: { timer: ActiveTimer | null }) {
  const now = useTimerNow();
  const percent = timerPercent(timer, now);
  if (!timer || timer.mode !== "countdown" || timer.targetMinutes === null || percent === null) {
    return null;
  }
  return (
    <div
      aria-hidden="true"
      className={
        timer.paused
          ? "windowTimerLine windowTimerLine--paused"
          : "windowTimerLine windowTimerLine--running"
      }
    >
      <div className="windowTimerLineGroove" />
      <div
        className="windowTimerLineFill"
        key={`${timer.instanceId}:${timer.targetMinutes}`}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

/** The elapsed clock of a measure timer, on Do Now and Today3. */
export function MeasureElapsedClock({ timer }: { timer: ActiveTimer }) {
  const now = useTimerNow();
  return <span className="measureElapsedClock">{timerClockText(timer, now)}</span>;
}
