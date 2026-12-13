export const sceneryNames = ["山", "海", "宇宙", "無地"] as const;
export const periods = ["朝方", "朝", "昼", "午後", "夕方", "夜", "真夜中"] as const;
export const displayKey = "life-launcher-v2-display-v1";
export function currentPeriod(date: Date) {
  const minute = date.getHours() * 60 + date.getMinutes();
  return [270, 360, 600, 840, 990, 1140, 1380].reduce(
    (index, start, i) => (minute >= start ? i : index),
    6,
  );
}
export type Display = {
  scene: number;
  randomScene: boolean;
  period: number;
  moving: boolean;
  focus: boolean;
  hideToday: boolean;
};
export function parseDisplay(value: string | null): Display {
  let item;
  try {
    item = JSON.parse(value ?? "{}");
  } catch {
    item = {};
  }
  const index = (n: number, count: number, fallback: number) =>
    Number.isInteger(n) && n >= 0 && n < count ? n : fallback;
  return {
    scene: index(item?.scene, sceneryNames.length, 0),
    randomScene: item?.randomScene !== false,
    period: index(item?.period, 7, -1),
    moving: item?.moving !== false,
    focus: item?.focus !== false,
    hideToday: item?.hideToday === true,
  };
}
// Plain is a manual choice. A new draw always looks different from the previous one.
export function pickScene(previous?: number) {
  const choices = [0, 1, 2].filter((scene) => scene !== previous);
  return choices[Math.floor(Math.random() * choices.length)]!;
}

export function readDisplay() {
  try {
    const value = localStorage.getItem(displayKey);
    return value === null ? null : parseDisplay(value);
  } catch {
    return null;
  }
}
