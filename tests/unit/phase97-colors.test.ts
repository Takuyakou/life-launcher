// V165 PR 3 E2: the pure-function case from
// tests/e2e/regression/phase97-colors.spec.ts moved to Vitest unchanged.
import { expect, test } from "vitest";
import {
  AUTO_PROJECT_COLOR_IDS,
  PROJECT_COLOR_IDS,
  PROJECT_COLOR_LABELS,
  resolveProjectColorId,
} from "../../src/projectIdentity";

const LEGACY_PROJECT_COLOR_IDS = [
  "amber",
  "blue",
  "green",
  "violet",
  "rose",
  "cyan",
  "orange",
  "slate",
];

/** The pre-P97-08 automatic color function, copied so the test does not depend on the change. */
function legacyResolveProjectColorId(projectId: string): string {
  let hash = 0;
  for (const character of projectId) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return LEGACY_PROJECT_COLOR_IDS[hash % LEGACY_PROJECT_COLOR_IDS.length];
}

test("twelve project colors keep the old automatic colors", () => {
  expect(AUTO_PROJECT_COLOR_IDS).toEqual(LEGACY_PROJECT_COLOR_IDS);
  expect(PROJECT_COLOR_IDS).toEqual([
    ...LEGACY_PROJECT_COLOR_IDS,
    "lime",
    "magenta",
    "sand",
    "coral",
  ]);
  expect(PROJECT_COLOR_IDS).toHaveLength(12);
  for (const color of PROJECT_COLOR_IDS) {
    expect(PROJECT_COLOR_LABELS[color]).toBeTruthy();
  }
  for (let index = 0; index < 1000; index += 1) {
    const projectId = `project-${index}`;
    expect(resolveProjectColorId(projectId)).toBe(legacyResolveProjectColorId(projectId));
  }
});
