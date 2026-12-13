import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { measureRects, waitForAnimations } from "../support/helpers";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

async function prepare(
  page: Page,
  viewport = { width: 1180, height: 760 },
  fixture = createPublicFixture(),
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(viewport);
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
}

test("Main button edit shares the group control and positive/cancel footer grammar", async ({
  page,
}) => {
  await prepare(page, { width: 760, height: 520 });
  await page.locator(".quickButton").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集" }).click();
  const dialog = page.getByRole("dialog", { name: "ボタン編集" });
  await expect(dialog.getByRole("button", { name: "既存から選ぶ" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "新規グループを作成" })).toBeVisible();
  await expect(dialog.getByText("アイコン", { exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "アクションを上へ" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "ボタン編集を閉じる" })).toBeVisible();
  const footerButtons = dialog.locator(".buttonEditDialogFooter").getByRole("button");
  await expect(footerButtons).toHaveText(["保存", "キャンセル"]);
  await expect(footerButtons.first()).toHaveCSS("color", "rgb(111, 207, 151)");
  await expect(footerButtons.last()).toHaveCSS("color", "rgb(255, 180, 173)");
  await dialog.getByRole("button", { name: "ボタン編集を閉じる" }).click();
  await expect(dialog).toHaveCount(0);
});

test("Today header collapses and dashboard metadata keeps one vertical rhythm", async ({
  page,
}) => {
  await prepare(page);
  const todayToggle = page.locator(".todaySectionDisclosure");
  await expect(todayToggle).toHaveAttribute("aria-expanded", "true");
  await todayToggle.click();
  await expect(todayToggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".todayGridRegion")).toHaveCount(0);
  await todayToggle.click();
  await expect(page.locator(".todayGridRegion")).toBeVisible();

  const toolbar = page.locator(".listToolbar");
  const offsets = await toolbar.locator('[role="tab"], .disclosureCount').evaluateAll(nodes =>
    nodes.map(node => {
      const box = node.getBoundingClientRect();
      return box.top + box.height / 2;
    }));
  expect(offsets).toHaveLength(4);
  expect(Math.max(...offsets) - Math.min(...offsets)).toBeLessThanOrEqual(3);
  const active = page.locator(".projectsTab");
  const inactive = page.locator(".wishlistTab");
  const color = (el: typeof active) => el.evaluate(node => getComputedStyle(node).color);
  const muted = await color(inactive);
  await inactive.hover();
  await expect.poll(() => color(inactive)).not.toBe(muted);
  await inactive.click();
  await expect(inactive).toHaveAttribute("aria-selected", "true");
  await expect(active).toHaveAttribute("aria-selected", "false");
  await expect( toolbar.locator(".disclosureCount").last()).toBeVisible();
  await expect(page.locator(".todaySectionBar")).toBeVisible();
});

test("Dictionary entry aligns with item rows and Guide footer stays inside its dialog", async ({
  page,
}) => {
  await prepare(page, { width: 1064, height: 703 });
  const launcherIconSlot = page.locator(".launcherOpenButtonIcon");
  const launcherIcon = launcherIconSlot.locator(".uiIcon");
  await expect
    .poll(async () => {
      const rects = await measureRects(page, [
        ".launcherOpenButtonLabel > span:last-child",
        ".quickButton span:last-child",
        ".launcherOpenButtonIcon",
        ".launcherOpenButtonIcon .uiIcon",
      ]);
      const launcherBox = rects[".launcherOpenButtonLabel > span:last-child"];
      const itemBox = rects[".quickButton span:last-child"];
      const launcherIconSlotBox = rects[".launcherOpenButtonIcon"];
      const launcherIconBox = rects[".launcherOpenButtonIcon .uiIcon"];
      return {
        xDiff: Math.abs(launcherBox.x - itemBox.x),
        slotW: launcherIconSlotBox.width,
        iconH: launcherIconBox.height,
        iconW: launcherIconBox.width,
      };
    })
    .toMatchObject({ slotW: 28, iconH: 16, iconW: 16 });
  const initialRects = await measureRects(page, [
    ".launcherOpenButtonLabel > span:last-child",
    ".quickButton span:last-child",
  ]);
  expect(
    Math.abs(
      initialRects[".launcherOpenButtonLabel > span:last-child"].x -
        initialRects[".quickButton span:last-child"].x,
    ),
  ).toBeLessThanOrEqual(11);
  // V165 PR 2.6: the launcher opens the Dictionary, so its icon is the four-cell grid, not the
  // magnifier that belongs to the top bar search.
  await expect(launcherIcon).toHaveAttribute("data-icon", "grid");
  await expect(launcherIcon.locator("rect")).toHaveCount(4);
  await expect(launcherIcon.locator("circle")).toHaveCount(0);
  await expect(page.locator(".topBar .uiIcon[data-icon='search']")).toHaveCount(1);

  // P10-02: the Guide opens from Settings now (the top bar button is gone).
  await page.getByRole("button", { name: "設定を開く" }).click();
  await page.getByRole("button", { name: "使い方を開く" }).click();
  const footer = page.locator(".helpGuideFooter");
  const dialog = page.getByRole("dialog", { name: "使い方" });
  await expect(dialog).toBeVisible();
  await waitForAnimations(dialog);
  const close = footer.getByRole("button", { name: "閉じる", exact: true });
  await expect(close).toBeVisible();
  const guideRects = await measureRects(page, [
    ".helpGuideDialog",
    ".helpGuideFooter",
    ".helpGuideFooter button",
  ]);
  const dialogBox = guideRects[".helpGuideDialog"];
  const footerBox = guideRects[".helpGuideFooter"];
  const closeBox = guideRects[".helpGuideFooter button"];
  expect(closeBox.y - footerBox.y).toBeGreaterThanOrEqual(8);
  expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(footerBox.y + footerBox.height + 1);
  expect(footerBox.y + footerBox.height).toBeLessThanOrEqual(
    dialogBox.y + dialogBox.height + 1,
  );
  expect(closeBox.y + closeBox.height).toBeLessThanOrEqual(dialogBox.y + dialogBox.height + 1);
});

test("Dictionary shortcut badge follows config and actual registration", async ({ page }) => {
  await prepare(page);
  const badge = page.locator(".launcherOpenButton .uiKey");
  await expect(page.getByRole("button", { name: /辞書を開く/ }).locator(".uiIcon")).toHaveCount(1);
  await expect(badge).toHaveText("Ctrl+K");
  await expect(badge).toHaveCSS("font-size", "11px");
  await expect(badge).toHaveCSS("border-top-style", "solid");
  await expect(badge).toHaveCSS("background-color", "rgba(231, 185, 77, 0.12)");
  await expect(badge).toHaveCSS("font-weight", "700");

  await page.evaluate(() => {
    const control = (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__: {
        currentConfig: () => ReturnType<typeof createPublicFixture>["config"];
        updateConfig: (config: ReturnType<typeof createPublicFixture>["config"]) => void;
        setReapplyDashboardSettingsFailure: (failed: boolean) => void;
        emit: (event: string) => void;
      };
    }).__LIFE_LAUNCHER_VISUAL_QA__;
    const config = control.currentConfig();
    control.updateConfig({
      ...config,
      settings: { ...config.settings, launcherHotkey: null },
    });
  });
  await expect(badge).toHaveCount(0);

  await page.evaluate(() => {
    const control = (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__: {
        currentConfig: () => ReturnType<typeof createPublicFixture>["config"];
        updateConfig: (config: ReturnType<typeof createPublicFixture>["config"]) => void;
        setReapplyDashboardSettingsFailure: (failed: boolean) => void;
        emit: (event: string) => void;
      };
    }).__LIFE_LAUNCHER_VISUAL_QA__;
    const config = control.currentConfig();
    control.updateConfig({
      ...config,
      settings: { ...config.settings, launcherHotkey: "Ctrl+Alt+Shift+K" },
    });
  });
  await expect(badge).toHaveText("Ctrl+Alt+Shift+K");
  await expect(badge).toHaveAttribute("aria-label", "辞書: Ctrl+Alt+Shift+K");
  // v1.6.5 PR 3.6: 「辞書を開く」 is beside the key, so the badge repeats only the key, and only
  // while the key is cut off.
  await expect(badge).not.toHaveAttribute("data-tooltip");
  await expect(badge).toHaveAttribute("data-tooltip-key", "Ctrl+Alt+Shift+K");
  await expect(badge).toHaveAttribute("data-tooltip-overflow", "");

  await page.evaluate(() => {
    const control = (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__: {
        setReapplyDashboardSettingsFailure: (failed: boolean) => void;
        emit: (event: string) => void;
      };
    }).__LIFE_LAUNCHER_VISUAL_QA__;
    control.setReapplyDashboardSettingsFailure(true);
    control.emit("config-changed");
  });
  await expect(badge).toHaveClass(/shortcutBadge--unavailable/);
  await expect(badge).toHaveAttribute("data-tooltip", "ショートカットを登録できていません");
  await expect(badge).toHaveCSS("color", "rgb(231, 185, 77)");
  await expect(badge).toHaveCSS("border-top-style", "dashed");
});
