import { expect, test } from "vitest";
import { createFullTodayFixture } from "../e2e/support/fixtures";
import { eligibleSwapSlots, invalidateSwaps, planSwap } from "../../src/todaySwap";
import { todayCandidateFromConfig } from "../../src/todayCandidates";

function setup() {
  const opened = createFullTodayFixture().config;
  const incoming = todayCandidateFromConfig(opened, "project:sample-stretch")!;
  const choice = { opened, incoming, slots: eligibleSwapSlots(opened, undefined) };
  const token = "swap:test";
  const next = planSwap(choice, 0, opened, undefined, token)!.config;
  return { opened, choice, token, next };
}

test("completed and running slots are protected, including when a timer starts after opening", () => {
  const { opened, choice, token } = setup();
  expect(eligibleSwapSlots(opened, "sample-learning")).toEqual([2]);
  expect(planSwap(choice, 0, opened, "today:project:sample-learning", token)).toBeNull();
  expect(planSwap(choice, 0, opened, "sample-stretch", token)).toBeNull();
  expect(planSwap(choice, 1, opened, undefined, token)).toBeNull();
  const changed = structuredClone(opened);
  changed.projects[1]!.nextStep!.generationId = "other";
  expect(planSwap(choice, 0, changed, undefined, token)).toBeNull();
});

test("moving back or starting cannot revive the previous swap's undo", () => {
  const { choice, token, next } = setup();
  const moved = structuredClone(next);
  moved.today.items.reverse();
  const invalid = invalidateSwaps(next, moved);
  const back = invalidateSwaps(invalid, { ...invalid, today: { ...invalid.today, items: next.today.items } });
  expect(planSwap(choice, 0, back, undefined, token, true)).toBeNull();
  const started = invalidateSwaps(next, next, "project:sample-stretch");
  expect(planSwap(choice, 0, started, undefined, token, true)).toBeNull();
  const removed = structuredClone(next);
  removed.today.items.shift();
  expect(planSwap(choice, 0, removed, undefined, token, true)).toBeNull();
});

test("undo keeps other edits and refuses a second replay", () => {
  const { choice, token, next, opened } = setup();
  const changed = structuredClone(next);
  changed.today.victory.text = "別の変更";
  changed.today.items.push(changed.today.items.splice(1, 1)[0]!);
  const result = planSwap(choice, 0, invalidateSwaps(next, changed), undefined, token, true)!.config;
  expect(result.today.victory.text).toBe("別の変更");
  expect(result.today.items).toEqual([opened.today.items[0], ...changed.today.items.slice(1)]);
  expect(planSwap(choice, 0, result, undefined, token, true)).toBeNull();
});
