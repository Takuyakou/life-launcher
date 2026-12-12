// V165 PR 3 E2: the pure-function case from
// tests/e2e/regression/phase10-weekly.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import {
  IMPORT_JSON_FORMAT,
  IMPORT_PROMPT_FIRST,
  IMPORT_PROMPT_REPEAT,
} from "../../src/content/importPrompt";

test("P10-15 10 the repeated import prompt contains the JSON format", () => {
  expect(IMPORT_PROMPT_REPEAT).toContain(IMPORT_JSON_FORMAT);
  expect(IMPORT_PROMPT_REPEAT).toContain('"lifeLauncherImport": 1');
  expect(IMPORT_PROMPT_REPEAT).not.toContain("はじめて用と同じ");
  expect(IMPORT_PROMPT_FIRST).toContain(IMPORT_JSON_FORMAT);
  expect(IMPORT_PROMPT_FIRST).not.toContain("(はじめて用と同じ");
  expect(
    IMPORT_PROMPT_FIRST.startsWith(
      "Life Launcherを開いたときに、私が迷わず始められる「次の一手」を提案してください。",
    ),
  ).toBe(true);
  // V163-B2: no fill-in section at the end; the prompt is sent as it is.
  expect(IMPORT_PROMPT_FIRST).not.toContain("私の状況:");
});
