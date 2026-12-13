import { test, expect } from "vitest";
import { currentPeriod, parseDisplay } from "../../src/scenery";
test("the local sky follows seven boundaries independently of the task day", () => {
  const starts = [270, 360, 600, 840, 990, 1140, 1380];
  starts.forEach((minute, i) => {
    expect(currentPeriod(new Date(2026, 0, 1, 0, minute - 1))).toBe((i + 6) % 7);
    expect(currentPeriod(new Date(2026, 0, 1, 0, minute))).toBe(i);
  });
  expect(currentPeriod(new Date(2026, 0, 2, 0, 0))).toBe(6);
});
test("unknown or corrupt device preferences fall back safely", () => {
  const defaults = { scene: 0, randomScene: true, period: -1, focus: true, moving: true, hideToday: false };
  for (const source of [
    null,
    "false",
    "{",
    "null",
    '{"scene":9,"period":7,"focus":0,"moving":"off"}',
  ])
    expect(parseDisplay(source)).toEqual(defaults);
  expect(parseDisplay('{"hideToday":true}')).toEqual({ ...defaults, hideToday: true });
});
