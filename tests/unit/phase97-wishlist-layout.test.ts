// V165 PR 3 E2: the pure-function cases from
// tests/e2e/visual/phase97-wishlist-layout.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import {
  groupWishlist,
  groupWishlistForDisplay,
  reorderWishlistGroups,
} from "../../src/nextStepWishlist";
import { createFullTodayFixture } from "../e2e/support/fixtures";

// Array.prototype.at is ES2022; tsconfig.vitest.json targets ES2020, so this keeps the same value.
function last<T>(items: T[]): T | undefined {
  return items[items.length - 1];
}

test("the display puts 未分類 last without changing config.inbox", () => {
  const config = createFullTodayFixture().config;
  const before = structuredClone(config.inbox);
  const display = groupWishlistForDisplay(config);

  expect(groupWishlist(config).map((group) => group.key)).toEqual([
    "unassigned",
    "project:sample-learning",
    "project:sample-writing",
    "project:sample-stretch",
    "project:sample-home",
  ]);
  expect(display.map((group) => group.key)).toEqual([
    "project:sample-learning",
    "project:sample-writing",
    "project:sample-stretch",
    "project:sample-home",
    "unassigned",
  ]);
  expect(config.inbox).toEqual(before);
});

test("未分類 cannot be dragged, and a group dropped after it goes before it", () => {
  const config = createFullTodayFixture().config;
  const learning = "project:sample-learning";

  expect(reorderWishlistGroups(config, "unassigned", learning, "before")).toBe(config);

  const moved = reorderWishlistGroups(config, learning, "unassigned", "after");
  expect(moved.inbox[0]).toMatchObject({ id: "sample-book", projectId: "sample-writing" });
  expect(last(groupWishlistForDisplay(moved))?.key).toBe("unassigned");
  expect(groupWishlist(moved).map((group) => group.key)).toEqual([
    "project:sample-writing",
    "project:sample-stretch",
    "project:sample-home",
    "project:sample-learning",
    "unassigned",
  ]);
});
