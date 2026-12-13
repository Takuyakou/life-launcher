import { useSyncExternalStore } from "react";
import { currentPeriod, displayKey, parseDisplay, pickScene, readDisplay, type Display } from "./scenery";
const initialDisplay = readDisplay();
let display = initialDisplay ?? parseDisplay(null);
let saved = true;
const subscribers = new Set<() => void>();
let current = currentPeriod(new Date());
let hidden = document.hidden;
let alarm: number | undefined;

function saveDisplay() {
  try {
    localStorage.setItem(displayKey, JSON.stringify(display));
    saved = true;
    return true;
  } catch {
    saved = false;
    return false;
  }
}

// Only the main webview draws on launch. The mini window reads the same device setting.
export function startLandscape() {
  if (!display.randomScene) return;
  display = { ...display, scene: pickScene(initialDisplay?.scene) };
  saveDisplay();
}

function publish() {
  for (const notify of subscribers) notify();
}
function syncClock() {
  window.clearTimeout(alarm);
  const date = new Date();
  const period = currentPeriod(date);
  if (hidden !== document.hidden || current !== period) {
    if (!document.hidden && current !== period && display.period === -1 && display.randomScene) {
      // A visible mini window may already have advanced the scene while the main one slept.
      const shared = saved ? readDisplay() : null;
      if (shared && shared.scene !== display.scene) display = shared;
      else {
        display = { ...display, scene: pickScene(display.scene) };
        saveDisplay();
      }
    }
    if (!document.hidden) current = period;
    hidden = document.hidden;
    publish();
  }
  if (!hidden && display.period === -1)
    alarm = window.setTimeout(syncClock, 60000 - date.getSeconds() * 1000 - date.getMilliseconds());
}
function refresh(event: StorageEvent) {
  if (event.key && event.key !== displayKey) return;
  display = readDisplay() ?? parseDisplay(null);
  saved = true;
  current = currentPeriod(new Date());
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
  const next = { ...display, ...patch };
  const now = currentPeriod(new Date());
  const changedTime = (next.period === -1 ? now : next.period) !==
    (display.period === -1 ? current : display.period);
  if (next.randomScene && (!display.randomScene || changedTime)) {
    next.scene = pickScene(display.scene);
  }
  current = now;
  display = next;
  syncClock();
  publish();
  return saveDisplay();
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
