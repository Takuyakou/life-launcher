import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { IMPORT_JSON_FORMAT, IMPORT_PROMPT_FIRST, IMPORT_PROMPT_REPEAT } from "../../src/content/importPrompt";
import { WEEKLY_PROMPT, buildWeeklyPrompt } from "../../src/content/weeklyPrompt";
import { buildImportCurrentState } from "../../src/importCurrentState";
import { PROJECT_ICON_LABELS } from "../../src/projectIdentity";
import { PROJECT_ICON_IDS, ProjectSchema, type AppConfig } from "../../src/types";

describe("project icons", () => {
  test("the app, generated config schema and three prompts agree on all 18 IDs", () => {
    const rust = readFileSync("src-tauri/src/commands/config/schema.rs", "utf8");
    const schema = JSON.parse(rust.split('r##"')[1].split('"##')[0]);
    expect(PROJECT_ICON_IDS).toHaveLength(18);
    expect(Object.keys(PROJECT_ICON_LABELS)).toEqual(PROJECT_ICON_IDS);
    expect(schema.$defs.project.properties.iconId.enum).toEqual(PROJECT_ICON_IDS);
    expect(schema.$defs.project.required).not.toContain("iconId");
    for (const prompt of [IMPORT_PROMPT_FIRST, IMPORT_PROMPT_REPEAT, WEEKLY_PROMPT]) {
      const entries = [...prompt.matchAll(/([a-zA-Z]+)（([^）]+)）/g)];
      expect(entries.map(([, id, label]) => [id, label])).toEqual(Object.entries(PROJECT_ICON_LABELS));
      expect(prompt).toContain(IMPORT_JSON_FORMAT);
    }
    expect(PROJECT_ICON_IDS).toContain(JSON.parse(IMPORT_JSON_FORMAT).projects[0].icon);
  });

  test("old projects and automatic colours remain valid, and icon IDs are case sensitive", () => {
    const project = { id: "p", name: "写真" };
    expect(ProjectSchema.parse(project)).toEqual(project);
    for (const iconId of PROJECT_ICON_IDS) {
      expect(ProjectSchema.parse({ ...project, iconId })).toEqual({ ...project, iconId });
    }
    for (const iconId of ["casework", "☀️", "<svg>", "https://example.org", 5, null]) {
      expect(ProjectSchema.safeParse({ ...project, iconId }).success).toBe(false);
    }
  });

  test("the shared state includes icon IDs but keeps project IDs private and text literal", () => {
    const config = {
      projects: [{ id: "private-id", name: "$& {WEEKLY_FACTS}", iconId: "caseWork" }],
      inbox: [],
    } as unknown as AppConfig;
    const state = buildImportCurrentState(config);
    expect(state).toBe("$& {WEEKLY_FACTS}(アイコン: caseWork)");
    expect(buildWeeklyPrompt(config, null, [])).toContain(state);
  });
});
