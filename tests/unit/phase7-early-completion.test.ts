// V165 PR 3 E2: the pure-function case from
// tests/e2e/regression/phase7-early-completion.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import { earlyCompletionItem, earlyCompletionThresholdSeconds } from "../../src/earlyCompletion";
import { findTodayEntryForTimer } from "../../src/timerSource";
import { todayEntries } from "../../src/app/helpers";
import { createPublicFixture } from "../e2e/support/fixtures";

function fixtureForEarly(completed = 0) {
  const fixture = createPublicFixture();
  const project = fixture.config.projects[0];
  project.nextStep!.shortTimerMinutes = 3;
  fixture.config.today.items = [
    {
      text: project.nextStep!.text,
      done: false,
      sourceKey: `project:${project.id}`,
      projectId: project.id,
      shortTimerMinutes: 3,
      defaultTimerMinutes: 25,
    },
    {
      text: "Wishlist audit",
      done: completed >= 1,
      sourceKey: "wishlist:sample-later",
      shortTimerMinutes: 3,
      defaultTimerMinutes: 25,
    },
    {
      text: "Third audit",
      done: completed >= 2,
      sourceKey: "manual:third",
      shortTimerMinutes: 3,
      defaultTimerMinutes: 25,
    },
  ];
  return fixture;
}

test("threshold uses validated snapshot minutes and defensive fallback, never a ratio", () => {
  for (const [snapshot, seconds] of [
    [1, 60],
    [2, 120],
    [3, 180],
    [5, 300],
    [10, 300],
    [240, 300],
  ]) {
    expect(earlyCompletionThresholdSeconds(snapshot)).toBe(seconds);
  }
  for (const invalid of [undefined, null, 0, -1, 241, 1.5, "3", NaN, Infinity]) {
    expect(earlyCompletionThresholdSeconds(invalid)).toBe(300);
  }
  const items = fixtureForEarly().config.today.items;
  const id = items[0].projectId!;
  const timer = { sourceId: id, projectId: id, targetMinutes: 25 };
  expect(earlyCompletionItem(items, timer, 179)).toBeUndefined();
  expect(earlyCompletionItem(items, timer, 180)).toBe(items[0]);
  expect(earlyCompletionItem([...items].reverse(), timer, 180)).toBe(items[0]);
  expect(earlyCompletionItem(items, timer, 1500)).toBeUndefined();
  expect(earlyCompletionItem(items, { ...timer, targetMinutes: 3 }, 180)).toBeUndefined();
  expect(
    earlyCompletionItem(
      items,
      { ...timer, sourceId: "not-adopted", projectId: "not-adopted" },
      600,
    ),
  ).toBeUndefined();
  expect(earlyCompletionItem([{ ...items[0], done: true }], timer, 600)).toBeUndefined();
  expect(earlyCompletionItem([items[0], items[0]], timer, 600)).toBeUndefined();
});

test("planned completion also rejects ambiguous matches, including already done duplicates", () => {
  const { config } = fixtureForEarly();
  const row = config.today.items[0]!;
  const timer = { sourceId: "today:" + row.sourceKey, projectId: row.projectId! };
  expect(findTodayEntryForTimer(todayEntries([row]), timer)?.item).toBe(row);
  expect(findTodayEntryForTimer(todayEntries([row, row]), timer)).toBeUndefined();
  expect(
    findTodayEntryForTimer(todayEntries([row, { ...row, done: true }]), timer),
  ).toBeUndefined();
});
