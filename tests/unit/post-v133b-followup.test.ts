// V165 PR 3 E2: the pure-function case from
// tests/e2e/regression/post-v133b-followup.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import { findShortcutConflicts } from "../../src/shortcutConflicts";

test("shortcut matching ignores modifier order and alias spelling", () => {
  const conflicts = findShortcutConflicts([
    { field: "main", label: "メイン呼び出し", value: "Ctrl+Alt+K" },
    { field: "dictionary", label: "辞書", value: "Alt+Ctrl+K" },
    { field: "mini", label: "ミニタイマー切替", value: "Ctrl+K" },
    { field: "instructions", label: "手順書", value: "Command+Shift+J" },
  ]);
  expect(conflicts).toHaveLength(1);
  expect(conflicts[0].bindings.map((binding) => binding.field)).toEqual(["main", "dictionary"]);
});
