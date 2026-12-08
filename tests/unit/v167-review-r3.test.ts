// v1.6.7 R3: two pure-function fixes from the adversarial review.
import { expect, test } from "vitest";
import { completeTodayItemAndPrepareSource } from "../../src/completionFollowup";
import { todaySourceKey } from "../../src/app/helpers";
import { mergeSavedNotesDate } from "../../src/notesHistoryMerge";
import type { NotesHistoryResponse, TodayItem } from "../../src/types";
import { createPublicFixture } from "../e2e/support/fixtures";

function todayItem(overrides: Partial<TodayItem>): TodayItem {
  return { text: "項目", done: false, ...overrides } as TodayItem;
}

test("R3-2 an item without a sourceKey is completed under the key the Timer uses", () => {
  const config = createPublicFixture().config;
  config.today.items = [todayItem({ text: "手で足した項目" })];
  const key = todaySourceKey(config.today.items[0], 0);
  expect(key.startsWith("legacy:0:")).toBe(true);

  const result = completeTodayItemAndPrepareSource(config, key, "2026-12-08T10:00:00+09:00", "c1");

  expect(result.config.today.items[0].done).toBe(true);
});

test("R3-2 only the item of the expected generation is completed", () => {
  const config = createPublicFixture().config;
  config.today.items = [
    todayItem({ text: "古い世代", sourceKey: "project:sample-learning", sourceGenerationId: "old" }),
    todayItem({ text: "新しい世代", sourceKey: "project:sample-learning", sourceGenerationId: "new" }),
  ];

  const result = completeTodayItemAndPrepareSource(
    config,
    "project:sample-learning",
    "2026-12-08T10:00:00+09:00",
    "c2",
    { sourceGenerationId: "new" },
  );

  expect(result.config.today.items.map((item) => item.done)).toEqual([false, true]);
  // Without the expectation the first match wins, as before.
  const legacy = completeTodayItemAndPrepareSource(
    config,
    "project:sample-learning",
    "2026-12-08T10:00:00+09:00",
    "c3",
  );
  expect(legacy.config.today.items.map((item) => item.done)).toEqual([true, false]);
});

const history = (entries: Array<[string, string[]]>): NotesHistoryResponse => ({
  path: "notes.json",
  entries: entries.map(([date, items]) => ({ date, items })),
});

test("R3-11 a saved day takes the response, other days keep what is being typed", () => {
  const current = history([
    ["2026-12-08", ["A を書き直し中"]],
    ["2026-12-07", ["B の書きかけ"]],
  ]);
  const response = history([
    ["2026-12-08", ["A の保存済み"]],
    ["2026-12-07", ["B の古い中身"]],
    ["2026-12-06", ["C"]],
  ]);

  const merged = mergeSavedNotesDate(current, response, "2026-12-08");

  expect(merged.entries).toEqual([
    { date: "2026-12-08", items: ["A の保存済み"] },
    { date: "2026-12-07", items: ["B の書きかけ"] },
    { date: "2026-12-06", items: ["C"] },
  ]);
  expect(mergeSavedNotesDate(null, response, "2026-12-08")).toBe(response);
});
