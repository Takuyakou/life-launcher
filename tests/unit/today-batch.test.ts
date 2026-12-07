import { describe, expect, test } from "vitest";
import { todayBatchComplete } from "../../src/app/helpers";
import type { TodayItem } from "../../src/types";

// V165 PR 2.7: the display side and the save side must agree on when the Today3 batch is over.
// Exactly three items, all done. One or two done items keep today.items and its mutation tokens.

function items(doneFlags: boolean[]): TodayItem[] {
  return doneFlags.map((done, index) => ({ text: `項目${index + 1}`, done }));
}

describe("todayBatchComplete", () => {
  test("is false while fewer than three items exist, even when every one is done", () => {
    expect(todayBatchComplete([])).toBe(false);
    expect(todayBatchComplete(items([true]))).toBe(false);
    expect(todayBatchComplete(items([true, true]))).toBe(false);
  });

  test("is false when one or two of the three items are still open", () => {
    expect(todayBatchComplete(items([true, true, false]))).toBe(false);
    expect(todayBatchComplete(items([true, false, false]))).toBe(false);
    expect(todayBatchComplete(items([false, false, false]))).toBe(false);
  });

  test("is true only for exactly three items, all done", () => {
    expect(todayBatchComplete(items([true, true, true]))).toBe(true);
  });

  test("is false for more than three items, so the limit violation cannot clear them", () => {
    expect(todayBatchComplete(items([true, true, true, true]))).toBe(false);
  });
});
