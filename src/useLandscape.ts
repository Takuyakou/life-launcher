import { useSyncExternalStore } from "react";
import { currentPeriod, displayKey, readDisplay, type Display } from "./scenery";
let display = readDisplay();
const subscribers = new Set<() => void>();
let current = currentPeriod(new Date());
let hidden = document.hidden;
let alarm: number | undefined;

function publish() {
  for (const notify of subscribers) notify();
}
function syncClock() {
  window.clearTimeout(alarm);
  const date = new Date();
  const period = currentPeriod(date);
  if (hidden !== document.hidden || current !== period) {
    current = period;
    hidden = document.hidden;
    publish();
  }
  if (!hidden && display.period === -1)
    alarm = window.setTimeout(syncClock, 60000 - date.getSeconds() * 1000 - date.getMilliseconds());
}
function refresh(event: StorageEvent) {
  if (event.key && event.key !== displayKey) return;
  display = readDisplay();
  syncClock();
  publish();
}
function subscribe(notify: () => void) {
  subscribers.add(notify);
  if (subscribers.size === 1) {
    window.addEventListener("storage", refresh);
    window.addEventListener("focus", syncClock);
    document.addEventListener("visibilitychange", syncClock);
    syncClock();
  }
  return () => {
    subscribers.delete(notify);
    if (!subscribers.size) {
      window.clearTimeout(alarm);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("focus", syncClock);
      document.removeEventListener("visibilitychange", syncClock);
    }
  };
}
export function setDisplay(patch: Partial<Display>) {
  display = { ...display, ...patch };
  syncClock();
  publish();
  try {
    localStorage.setItem(displayKey, JSON.stringify(display));
    return true;
  } catch {
    return false;
  }
}
export function useHideToday() {
  return useSyncExternalStore(subscribe, () => display.hideToday);
}
export function useLandscape() {
  const settings = useSyncExternalStore(subscribe, () => display);
  const time = useSyncExternalStore(subscribe, () =>
    display.period === -1 ? current : display.period,
  );
  return { settings, time };
}

export function useHiddenWindow() {
  return useSyncExternalStore(subscribe, () => hidden);
}
