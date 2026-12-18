import { test, expect } from "@playwright/test";
import { createPublicFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

test("shortcut capture ends on blur, leaving the settings draft open", async ({ page }) => {
  await installTauriMock(page, createPublicFixture());
  await page.goto("/");
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByRole("tab", { name: "ショートカット" }).click();
  const capture = settings.locator(".shortcutCaptureButton").first();
  await capture.click();
  await expect(capture).toHaveAttribute("aria-pressed", "true");
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await expect(capture).toHaveAttribute("aria-pressed", "false");
  const calls = await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: { command: string }[] } })
      .__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.map(({ command }) => command),
  );
  expect(calls.filter((name) => name === "resume_dashboard_shortcuts")).toHaveLength(1);
  expect(calls).not.toContain("save_config");
});

test("an open instruction viewer follows changes to the Ctrl+W binding", async ({ page }) => {
  const fixture = createPublicFixture();
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto("/?view=instruction");
  await expect(page.locator("main.instructionShell")).toBeVisible();
  const press = (binding: string) => page.evaluate(async (hotkey) => {
    type Config = typeof fixture.config;
    const qa = (window as unknown as {
      __LIFE_LAUNCHER_VISUAL_QA__: {
        currentConfig: () => Config;
        updateConfig: (config: Config) => void;
        invokeCalls: { command: string }[];
      };
    }).__LIFE_LAUNCHER_VISUAL_QA__;
    const config = qa.currentConfig();
    qa.updateConfig({ ...config, settings: { ...config.settings, instructionHotkey: hotkey } });
    // Let the mock load and the viewer's key listener update before sending the key.
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "w", ctrlKey: true, cancelable: true }));
    return qa.invokeCalls.filter(({ command }) => command === "plugin:window|close").length;
  }, binding);
  expect(await press("Ctrl+W")).toBe(0);
  expect(await press("Ctrl+Alt+T")).toBe(1);
});
