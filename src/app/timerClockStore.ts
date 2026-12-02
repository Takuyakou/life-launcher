// V165 PR 2.7: the timer tick lives outside React so one second of clock movement does not
// re-render the dashboard. Only the parts that show the clock or the progress bar subscribe here;
// the expiry controller in App also subscribes, which keeps it independent of any display part
// being mounted (Records open, mini window, expanded timer closed, and so on).

import { useSyncExternalStore } from "react";
import type { ActiveTimer } from "./dashboardTypes";
import { timerMetrics } from "../timerRuntime";
import { formatClock } from "./helpers";

let currentNow = Date.now();
const listeners = new Set<() => void>();

/** The current tick, for code that only needs a value at this moment. */
export function timerNowSnapshot(): number {
  return currentNow;
}

/** Publish a new tick. Every subscriber (the clock parts and the expiry controller) is notified. */
export function publishTimerNow(value: number): void {
  if (value === currentNow) return;
  currentNow = value;
  for (const listener of Array.from(listeners)) listener();
}

/** Subscribe without React (used by the expiry controller). */
export function subscribeTimerNow(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Subscribe from a component that draws the clock or the progress bar. */
export function useTimerNow(): number {
  return useSyncExternalStore(subscribeTimerNow, timerNowSnapshot, timerNowSnapshot);
}

/** "mm:ss" for a running timer; the given text when there is none. */
export function timerClockText(timer: ActiveTimer | null, now: number, idleText = "00:00"): string {
  if (!timer) return idleText;
  const metrics = timerMetrics(timer, now);
  return formatClock(
    timer.mode === "measure"
      ? metrics.elapsedSeconds
      : Math.max(0, metrics.remainingSeconds ?? 0),
  );
}

/** 0-100 while a countdown runs, null for measure timers and when idle. */
export function timerPercent(timer: ActiveTimer | null, now: number): number | null {
  if (!timer || timer.mode !== "countdown" || timer.targetMinutes === null) return null;
  const metrics = timerMetrics(timer, now);
  return Math.min(100, Math.max(0, (metrics.elapsedSeconds / (timer.targetMinutes * 60)) * 100));
}
