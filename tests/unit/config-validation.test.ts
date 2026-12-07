import { expect, test } from "vitest";
import { AppConfigSchema } from "../../src/types";
import { PROJECT_COLOR_IDS } from "../../src/projectIdentity";
import { createPublicFixture } from "../e2e/support/fixtures";

test("legacy configuration loads defaults without changing saved choices", () => {
  const config = createPublicFixture().config;
  config.settings.focusHotkey = null;
  config.buttons[0].showInSidebar = false;
  config.projects[0].nextStep!.updatedAt = "2026-08-13T09:30:00+09:00";
  const legacy = { ...config, groups: undefined, sourceCompletions: undefined };
  const today = { ...config.today, victory: undefined, selectionMutationTokens: undefined };
  const settings = {
    ...config.settings,
    shortTimerMinutes: undefined,
    instructionFolders: undefined,
  };
  const parsed = AppConfigSchema.parse({ ...legacy, today, settings });
  expect(parsed).toEqual({
    ...config,
    groups: [],
    sourceCompletions: [],
    today: { ...today, victory: { text: "", done: false }, selectionMutationTokens: {} },
    settings: { ...settings, shortTimerMinutes: 5, instructionFolders: [] },
  });
  expect(AppConfigSchema.parse(JSON.parse(JSON.stringify(parsed)))).toEqual(parsed);
});

test("configuration rejects conflicting steps and duplicate instruction roots", () => {
  const config = createPublicFixture().config;
  config.projects[0].legacyNextStepSettings = { buttonIds: [] };
  config.settings.instructionFolders = [
    "C:\\PublicDemo\\Instructions",
    "c:/publicdemo/instructions/",
  ];
  const result = AppConfigSchema.safeParse(config);
  expect(result.success).toBe(false);
  if (result.success) throw new Error("invalid configuration was accepted");
  expect(result.error.issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ path: ["projects", 0] }),
      expect.objectContaining({ path: ["settings", "instructionFolders", 1] }),
    ]),
  );
});

// V165 PR 4a.4: a custom dictionary page may carry one of the twelve project colors, and every
// config written before this version (no colorId at all) still loads unchanged.
test("a dictionary page takes the twelve colors and may leave the color out", () => {
  const config = createPublicFixture().config;
  for (const colorId of PROJECT_COLOR_IDS) {
    config.overlayPages = [{ id: "page-a", name: "開発", colorId }];
    expect(AppConfigSchema.parse(config).overlayPages?.[0]?.colorId).toBe(colorId);
  }
  config.overlayPages = [{ id: "page-a", name: "開発" }];
  expect(AppConfigSchema.parse(config).overlayPages?.[0]?.colorId).toBeUndefined();
  config.overlayPages = [{ id: "page-a", name: "開発", colorId: null }];
  expect(AppConfigSchema.parse(config).overlayPages?.[0]?.colorId).toBeNull();
});

test("a dictionary page rejects a color that is not one of the twelve", () => {
  const config = createPublicFixture().config;
  config.overlayPages = [{ id: "page-a", name: "開発", colorId: "chartreuse" as never }];
  const result = AppConfigSchema.safeParse(config);
  expect(result.success).toBe(false);
});

// V165 PR 4a.5: the two fixed tabs ("すべて" / "未分類") take the same twelve colors, and a config
// without the block still loads.
test("the fixed dictionary tabs take the twelve colors and may leave them out", () => {
  const config = createPublicFixture().config;
  for (const colorId of PROJECT_COLOR_IDS) {
    config.overlayFixedPageColors = { all: colorId, unclassified: colorId };
    expect(AppConfigSchema.parse(config).overlayFixedPageColors).toEqual({
      all: colorId,
      unclassified: colorId,
    });
  }
  config.overlayFixedPageColors = { all: "lime" };
  expect(AppConfigSchema.parse(config).overlayFixedPageColors).toEqual({ all: "lime" });
  config.overlayFixedPageColors = undefined;
  expect(AppConfigSchema.parse(config).overlayFixedPageColors).toBeUndefined();
});

test("a fixed dictionary tab rejects a color that is not one of the twelve", () => {
  const config = createPublicFixture().config;
  config.overlayFixedPageColors = { all: "chartreuse" as never };
  expect(AppConfigSchema.safeParse(config).success).toBe(false);
});
