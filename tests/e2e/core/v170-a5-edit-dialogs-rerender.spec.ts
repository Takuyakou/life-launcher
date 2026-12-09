import { expect, test, type Locator, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// V170 A5: プロジェクトを編集 and 次の一手を編集 keep the draft being edited (ProjectEditHost /
// NextStepEditHost). Typing in them must not re-render the dashboard (DashboardApp) or the dialog
// layer (DashboardModals); only the dialog does. Escape still asks before throwing the change away,
// and 保存 saves what was typed.
// Same probe as v165-pr27-rerender: installed before the app loads, counts only when present.

type ProbeWindow = Window & { __LIFE_LAUNCHER_RENDER_PROBE__?: Record<string, number> };

const renderCounts = (page: Page) =>
  page.evaluate(() => ({ ...(window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ }));

/** Waits until every CSS animation / transition that has an end has finished. */
async function waitForAnimations(page: Page) {
  await page.evaluate(async () => {
    const finite = document
      .getAnimations()
      .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);
    await Promise.all(finite.map((animation) => animation.finished.catch(() => null)));
  });
}

async function openApp(page: Page) {
  await page.addInitScript(() => {
    (window as ProbeWindow).__LIFE_LAUNCHER_RENDER_PROBE__ = {};
  });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

async function typeAndCount(page: Page, field: Locator, host: string, text: string) {
  await field.click();
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const fakeNow = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(fakeNow + 1_000);

  const before = await renderCounts(page);
  await field.pressSequentially(text);
  await page.clock.runFor(1_000);
  await waitForAnimations(page);
  const after = await renderCounts(page);

  expect(after[host] ?? 0).toBeGreaterThan(before[host] ?? 0);
  for (const name of ["DashboardApp", "DashboardModals"]) {
    expect(after[name] ?? 0, `${name} re-rendered while typing in ${host}`).toBe(before[name] ?? 0);
  }
}

test("V170-A5 typing in プロジェクトを編集 re-renders only the dialog; Escape asks, 保存 saves", async ({
  page,
}) => {
  await openApp(page);
  await page.locator(".nextStepCard[data-project-id]").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  const dialog = page.getByRole("dialog", { name: "プロジェクトを編集" });
  const name = dialog.getByRole("textbox", { name: "プロジェクト名" });
  await name.fill("");
  await typeAndCount(page, name, "ProjectEditHost", "A5 project");
  await expect(name).toHaveValue("A5 project");

  await page.keyboard.press("Escape");
  const confirm = page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "戻る" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(name).toHaveValue("A5 project");

  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("プロジェクトを保存しました")).toBeVisible();
  await expect(page.locator(".nextStepCard[data-project-id]").first()).toContainText("A5 project");
});

test("V170-A5 typing in 次の一手を編集 re-renders only the dialog; Escape asks, 保存 saves", async ({
  page,
}) => {
  await openApp(page);
  // The first rows are in Today 3 and cannot be edited; take the first row whose edit is enabled.
  const rows = page.locator(".nextStepRow");
  const editItem = page.getByRole("menuitem", { name: "次の一手を編集", exact: true });
  let opened = false;
  for (let index = 0; index < (await rows.count()) && !opened; index += 1) {
    await rows.nth(index).click({ button: "right" });
    await expect(editItem).toBeVisible();
    if (await editItem.isEnabled()) {
      await editItem.click();
      opened = true;
    } else {
      await page.keyboard.press("Escape");
      await expect(editItem).toHaveCount(0);
    }
  }
  expect(opened, "no Next Step row could be edited").toBe(true);
  const editor = page.getByRole("dialog", { name: "次の一手を編集" });
  const input = editor.locator('input[aria-label="行動"]');
  await input.fill("");
  await typeAndCount(page, input, "NextStepEditHost", "A5 next step");
  await expect(input).toHaveValue("A5 next step");

  await page.keyboard.press("Escape");
  const confirm = page.getByRole("dialog", { name: "入力内容を破棄して閉じますか？" });
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "戻る" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(input).toHaveValue("A5 next step");

  await editor.getByRole("button", { name: "保存", exact: true }).click();
  await expect(editor).toHaveCount(0);
  await expect(page.locator(".nextStepRow", { hasText: "A5 next step" })).toBeVisible();
});
