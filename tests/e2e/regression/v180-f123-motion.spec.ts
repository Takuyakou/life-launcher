import { expect, test, type Page } from "@playwright/test";
import { waitForBundledFonts } from "../support/bundledFonts";
import {
  createFullTodayFixture,
  createPublicFixture,
  FIXTURE_NOW,
  type VisualQaFixture,
} from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

// v1.8.0 F1〜F3 (利用者 2026-12-10):
// F1 Back from the mini timer, the main window comes in with the dictionary's motion (not at once).
// F2 With the window behind, a hovered window button is fully there at once (the red is not slow).
// F3 The Project editor's 「行動」 opens and closes with the sections' motion.

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    emit: (event: string, payload?: unknown) => void;
    invokeCalls: Array<{ command: string; args?: Record<string, unknown> }>;
  };
};

const emit = (page: Page, event: string, payload: unknown = null) =>
  page.evaluate(
    ([name, value]) => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.emit(name, value),
    [event, payload] as const,
  );

async function openMain(page: Page, fixture: VisualQaFixture, reducedMotion: "reduce" | "no-preference") {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ reducedMotion });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
}

test("v1.8.0 F1 the main window fades back in from the mini timer", async ({ page }) => {
  const fixture = createFullTodayFixture();
  fixture.config.settings.miniMode = true;
  await openMain(page, fixture, "no-preference");
  const shell = page.locator("main.appShell--dashboard");
  await expect(shell).toHaveAttribute("data-presence", "shown");

  await page.locator(".timerDock").getByRole("button", { name: "ミニタイマーにする" }).click();
  // The mini window is created; the mock has no real window, so its two signals are sent here.
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.some(
          (call) => call.command === "plugin:webview|create_webview_window",
        ),
      ),
    )
    .toBe(true);
  await emit(page, "tauri://created");
  await emit(page, "mini-ready");
  // Hidden behind the mini timer, the main page waits faded.
  await expect(shell).toHaveAttribute("data-presence", "resting");
  await expect(shell).toHaveCSS("opacity", "0");

  // The mini timer asks for the main window: it comes in, then settles.
  await emit(page, "mini-return-requested");
  await expect(shell).toHaveAttribute("data-presence", "entering");
  await page.clock.runFor(400);
  await expect(shell).toHaveAttribute("data-presence", "shown");
  await expect(shell).toHaveCSS("opacity", "1");
});

test("v1.8.0 F1 a faded main window shown another way comes back in (safety net)", async ({
  page,
}) => {
  const fixture = createFullTodayFixture();
  fixture.config.settings.miniMode = true;
  await openMain(page, fixture, "reduce");
  const shell = page.locator("main.appShell--dashboard");
  await page.locator(".timerDock").getByRole("button", { name: "ミニタイマーにする" }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.some(
          (call) => call.command === "plugin:webview|create_webview_window",
        ),
      ),
    )
    .toBe(true);
  await emit(page, "tauri://created");
  await emit(page, "mini-ready");
  await expect(shell).toHaveAttribute("data-presence", "resting");

  // e.g. the tray's 開く: the window gets the focus without the mini's request.
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  // Reduced motion: no animation runs, and the page is fully there at once.
  await expect(shell).not.toHaveAttribute("data-presence", "resting");
  await expect(shell).toHaveCSS("opacity", "1");
});

test("v1.8.0 F2 a hovered window button behind is fully there at once", async ({ page }) => {
  await openMain(page, createFullTodayFixture(), "no-preference");
  await emit(page, "tauri://blur");
  const controls = page.locator(".windowControls--dashboard");
  await expect(controls).toHaveClass(/windowControls--unfocused/);
  const close = controls.getByRole("button", { name: "閉じる" });
  await expect(close).toHaveCSS("opacity", "0.45");
  await close.hover();
  // No opacity transition on the way in: the next frame is already 1.
  await page.evaluate(
    () => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
  expect(await close.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");
  const opacityDuration = await close.evaluate((element) => {
    const style = getComputedStyle(element);
    const properties = style.transitionProperty.split(",").map((value) => value.trim());
    const durations = style.transitionDuration.split(",").map((value) => value.trim());
    return durations[properties.indexOf("opacity")] ?? null;
  });
  expect(opacityDuration).toBe("0s");
});

test("v1.8.0 F3 「行動」 opens and closes with the sections' motion", async ({ page }) => {
  await openMain(page, createPublicFixture(), "no-preference");
  await page.locator(".nextStepCard").filter({ hasText: "資料を1ページ読む" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  const dialog = page.getByRole("dialog", { name: "プロジェクトを編集" });
  await expect(dialog).toBeVisible();
  const toggle = dialog.getByRole("button", { name: /^行動/ });
  await toggle.click();
  const body = dialog.locator("#project-actions-body");
  await expect(body).toBeVisible();
  // The body sits in the sections' collapse (a motion wrapper that animates its height).
  const wrapper = body.locator("xpath=..");
  await expect(wrapper).toHaveAttribute("style", /height|opacity/);
  await page.clock.runFor(600);
  await expect(dialog.getByRole("textbox", { name: "次の一手" })).toBeVisible();

  await toggle.click();
  await page.clock.runFor(600);
  await expect(body).toHaveCount(0);
});
