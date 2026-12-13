export const SESSION_MINIMUM_MINUTES = 1;

export type TimerMode = "countdown" | "measure";

export type TimerTimingState = {
  mode: TimerMode;
  startedAtMs: number;
  targetMinutes: number | null;
  paused: boolean;
  pausedStartedAtMs: number | null;
  pausedTotalMs: number;
  // A backward clock adjustment while the expiry prompt was open.
  // Keep the original start instant for session and Today records.
  clockRollbackMs?: number;
  // V151-S7: the moment the planned time ran out, while the 「予定時間になりました」 prompt waits.
  // Time after it is not counted until 続ける(+15分) moves it into pausedTotalMs.
  expiredAtMs?: number | null;
};

export type TimerMetrics = {
  elapsedSeconds: number;
  remainingSeconds: number | null;
};

export function timerBaselineMs(timer: TimerTimingState): number {
  return timer.startedAtMs + timer.pausedTotalMs - (timer.clockRollbackMs ?? 0);
}

export function timerMetrics(timer: TimerTimingState, now: number): TimerMetrics {
  const at = timer.expiredAtMs ?? now;
  // v1.8.0 E3 (敵対的レビュー M-9): never a negative pause (a clock set back while paused).
  const currentPauseMs =
    timer.paused && timer.pausedStartedAtMs ? Math.max(0, at - timer.pausedStartedAtMs) : 0;
  const elapsedMs = Math.max(0, at - timerBaselineMs(timer) - currentPauseMs);
  const elapsedSeconds = Math.floor(elapsedMs / 1000);
  const remainingSeconds =
    timer.mode === "countdown" && timer.targetMinutes !== null
      ? timer.targetMinutes * 60 - elapsedSeconds
      : null;
  return { elapsedSeconds, remainingSeconds };
}

export function sessionMinutes(timer: TimerTimingState, now: number): number {
  return Math.floor(timerMetrics(timer, now).elapsedSeconds / 60);
}

export function isSessionRecordable(timer: TimerTimingState, now: number): boolean {
  return sessionMinutes(timer, now) >= SESSION_MINIMUM_MINUTES;
}

export function timerHasExpired(timer: TimerTimingState, now: number): boolean {
  const remaining = timerMetrics(timer, now).remainingSeconds;
  return remaining !== null && remaining <= 0;
}

/** V151-S7: the exact moment a running countdown reached its planned time. */
export function plannedEndAtMs(timer: TimerTimingState): number | null {
  if (timer.mode !== "countdown" || timer.targetMinutes === null || timer.paused) return null;
  return timerBaselineMs(timer) + timer.targetMinutes * 60_000;
}
