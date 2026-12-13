import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { PROJECT_COLOR_IDS, PROJECT_COLOR_LABELS } from "../../../src/projectIdentity";
import { createFullTodayFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

async function prepare(page: Page, fixture: VisualQaFixture = createFullTodayFixture()) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

async function currentConfig(page: Page): Promise<AppConfig> {
  return page.evaluate(() =>
    (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__: { currentConfig: () => AppConfig };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );
}

async function openProjectEditor(page: Page, projectId: string) {
  const card = page.locator(`.nextStepCard[data-project-id="${projectId}"]`);
  await card.click({ button: "right" });
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  return page.getByRole("dialog", { name: "プロジェクトを編集" });
}

test("the project editor shows twelve colors", async ({ page }) => {
  await prepare(page);

  const editor = await openProjectEditor(page, "sample-learning");
  const palette = editor.locator(".projectColorPalette");
  await expect(palette.getByRole("radio")).toHaveCount(12);
  for (const color of PROJECT_COLOR_IDS) {
    await expect(palette.getByRole("radio", { name: PROJECT_COLOR_LABELS[color] })).toBeVisible();
  }
  await expect(palette).toHaveScreenshot("phase97-project-colors.png");
  await editor.getByRole("button", { name: "キャンセル" }).click();
});

// One test per color: twelve save-and-reload rounds in a single test ran close to the 30 s limit
// on a busy machine (23 s alone on Linux). Each color is still saved, reloaded and checked.
for (const color of PROJECT_COLOR_IDS) {
  test(`the project color ${color} survives save and reload`, async ({ page }) => {
    const fixture = createFullTodayFixture();
    delete fixture.config.projects.find((project) => project.id === "sample-learning")!.colorId;
    await prepare(page, fixture);

    const open = await openProjectEditor(page, "sample-learning");
    await open
      .locator(".projectColorPalette")
      .getByRole("radio", { name: PROJECT_COLOR_LABELS[color] })
      .click();
    await open.getByRole("button", { name: "保存", exact: true }).click();
    await expect(open).toHaveCount(0);

    const saved = await currentConfig(page);
    expect(saved.projects.find((project) => project.id === "sample-learning")?.colorId).toBe(color);

    await page.reload();
    await expect(page.locator(".doNowBand")).toBeVisible();
    const reopened = await openProjectEditor(page, "sample-learning");
    await expect(
      reopened
        .locator(".projectColorPalette")
        .getByRole("radio", { name: PROJECT_COLOR_LABELS[color] }),
    ).toHaveAttribute("aria-checked", "true");
    await reopened.getByRole("button", { name: "キャンセル" }).click();
  });
}

test("the twelve-color palette stays inside the editor without overlapping at 560px", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 560, height: 900 });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();

  const editor = await openProjectEditor(page, "sample-learning");
  const palette = editor.locator(".projectColorPalette");
  await expect(palette.getByRole("radio")).toHaveCount(12);

  const dialogBox = await editor.boundingBox();
  expect(dialogBox).not.toBeNull();
  const boxes = await palette.getByRole("radio").evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    }),
  );
  for (const box of boxes) {
    expect(box.left).toBeGreaterThanOrEqual(dialogBox!.x);
    expect(box.right).toBeLessThanOrEqual(dialogBox!.x + dialogBox!.width);
  }
  for (let index = 0; index < boxes.length; index += 1) {
    for (let other = index + 1; other < boxes.length; other += 1) {
      const left = boxes[index];
      const right = boxes[other];
      const overlaps =
        left.left < right.right &&
        right.left < left.right &&
        left.top < right.bottom &&
        right.top < left.bottom;
      expect(overlaps).toBe(false);
    }
  }
});

test("mixed old and new project colors survive reload and editing", async ({ page }) => {
  const fixture = createFullTodayFixture();
  const existing = fixture.config.projects;
  fixture.config.projects = PROJECT_COLOR_IDS.map((color, index) => {
    const project = existing[index];
    return project
      ? { ...project, colorId: color }
      : { id: `color-${color}`, name: `色${index}`, colorId: color };
  });
  await prepare(page, fixture);

  const colorsOf = async () =>
    (await currentConfig(page)).projects.map((project) => project.colorId);
  expect(await colorsOf()).toEqual(PROJECT_COLOR_IDS);
  await page.reload();
  await expect(page.locator(".doNowBand")).toBeVisible();
  expect(await colorsOf()).toEqual(PROJECT_COLOR_IDS);

  const editor = await openProjectEditor(page, "sample-learning");
  await editor.getByRole("textbox", { name: "プロジェクト名" }).fill("サンプル学習（色）");
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(editor).toHaveCount(0);
  expect(await colorsOf()).toEqual(PROJECT_COLOR_IDS);
});

test("icons preserve automatic color and project data across save, reload and removal", async ({ page }) => {
  const fixture = createFullTodayFixture();
  const project = fixture.config.projects.find((item) => item.id === "sample-learning")!;
  delete project.colorId;
  await prepare(page, fixture);
  const original = (await currentConfig(page)).projects;
  const tile = page.locator('.nextStepCard[data-project-id="sample-learning"] .projectAppearanceButton');
  const dialog = page.getByRole("dialog", { name: "色とアイコン", exact: true });
  const save = dialog.getByRole("button", { name: "保存", exact: true });
  await tile.click();
  await expect(save).toBeDisabled();
  await expect(dialog.getByRole("group", { name: "プロジェクトアイコン" }).getByRole("button")).toHaveCount(18);
  await dialog.getByRole("button", { name: "開発", exact: true }).click();
  await expect(dialog.locator('.appearancePreview [data-project-icon="code"]')).toBeVisible();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect((await currentConfig(page)).projects).toEqual(
    original.map((item) => item.id === project.id ? { ...item, iconId: "code" } : item),
  );

  await page.reload();
  await expect(tile.locator('[data-project-icon="code"]')).toBeVisible();
  await expect(page.locator('.doNowBand [data-project-icon="code"]')).toBeVisible();
  await tile.click();
  await dialog.getByRole("button", { name: "色のみ", exact: true }).click();
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect((await currentConfig(page)).projects).toEqual(original);
});

test("a failed appearance save retains the selection for retry", async ({ page }) => {
  await prepare(page);
  const original = (await currentConfig(page)).projects;
  const failSave = (failed: boolean) => page.evaluate((value) => {
    (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__: { setSaveConfigFailure: (failed: boolean) => void };
    }).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(value);
  }, failed);
  await page.locator('.nextStepCard[data-project-id="sample-learning"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "色とアイコン" }).click();
  const dialog = page.getByRole("dialog", { name: "色とアイコン", exact: true });
  const icon = dialog.getByRole("button", { name: "開発", exact: true });
  const save = dialog.getByRole("button", { name: "保存", exact: true });
  await icon.click();
  await failSave(true);
  await save.click();
  await expect(page.locator(".toast").filter({ hasText: /失敗|できません/ }).first()).toBeVisible();
  await expect(icon).toHaveAttribute("aria-pressed", "true");
  expect((await currentConfig(page)).projects).toEqual(original);
  await failSave(false);
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect((await currentConfig(page)).projects.find((item) => item.id === "sample-learning")?.iconId).toBe("code");
});

test("editing an icon keeps changes received from another window while the form is open", async ({ page }) => {
  await prepare(page);
  const editor = await openProjectEditor(page, "sample-learning");
  await editor.getByRole("button", { name: "仕事", exact: true }).click();
  const updated = await currentConfig(page);
  const project = updated.projects.find((item) => item.id === "sample-learning")!;
  project.weeklyFocus = !project.weeklyFocus;
  project.name = "別窓で更新";
  updated.settings.miniWindowPosition = { x: 225, y: 314 };
  await page.evaluate((config) => {
    (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__: { updateConfig: (config: AppConfig) => void };
    }).__LIFE_LAUNCHER_VISUAL_QA__.updateConfig(config);
  }, updated);
  await expect(page.locator('.nextStepCard[data-project-id="sample-learning"] .projectIdentityName'))
    .toHaveText(project.name);
  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(editor).toHaveCount(0);
  const saved = await currentConfig(page);
  expect(saved.projects.find((item) => item.id === project.id)).toEqual({ ...project, iconId: "caseWork" });
  expect(saved.settings.miniWindowPosition).toEqual(updated.settings.miniWindowPosition);
});
