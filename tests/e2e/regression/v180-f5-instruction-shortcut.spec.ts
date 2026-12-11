import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.8.0 F5 (利用者 2026-12-10): the instruction viewer behaves like the dictionary.
// - × / Ctrl+W / the shortcut key hide it (never destroy), so the next show is instant.
// - The lock next to the window buttons: locked (the default) keeps it when the focus goes;
//   unlocked hides it then, but not over unsaved edits or one of its dialogs.
// - A hidden viewer waits faded and comes back in with the dictionary's motion.
// - The instruction shortcut key toggles it from the main window, at the dictionary's anchor.

type VisualQaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
    emit: (event: string, payload?: unknown) => void;
  };
};

const VIEWER_DOCUMENT_PATH = "C:\\PublicDemo\\Instructions\\welcome.md";
const LOCK_KEY = "life-launcher-instruction-focus-lock";

const calls = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === name,
      ).length,
    command,
  );

const emit = (page: Page, event: string) =>
  page.evaluate(
    (name) => (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.emit(name),
    event,
  );

async function prepareViewer(page: Page, options: { reducedMotion?: boolean } = {}) {
  const fixture = createPublicFixture();
  fixture.instructionDocuments = {
    [VIEWER_DOCUMENT_PATH]: "# ようこそ\n\n最初の内容です。",
  };
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1000, height: 680 });
  await page.emulateMedia({ reducedMotion: options.reducedMotion === false ? "no-preference" : "reduce" });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto("/?view=instruction&path=" + encodeURIComponent(VIEWER_DOCUMENT_PATH));
  await expect(page.getByRole("heading", { name: "ようこそ" })).toBeVisible();
  await waitForBundledFonts(page);
}

test("v1.8.0 F5 a close request hides the viewer instead of destroying it", async ({ page }) => {
  await prepareViewer(page);
  const shell = page.locator("main.instructionShell");
  await expect(shell).toHaveAttribute("data-presence", "shown");

  await emit(page, "tauri://close-requested");
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
  expect(await calls(page, "plugin:window|destroy")).toBe(0);
  expect(await calls(page, "release_instruction_books")).toBe(1);
  expect(await calls(page, "plugin:window-state|save_window_state")).toBeGreaterThanOrEqual(1);
  // Hidden, the page waits faded; the document is still there for the next show.
  await expect(shell).toHaveAttribute("data-presence", "resting");
  await expect(page.getByRole("heading", { name: "ようこそ" })).toBeAttached();
});

test("v1.8.0 F5 a hidden viewer fades back in when it is shown", async ({ page }) => {
  await prepareViewer(page, { reducedMotion: false });
  const shell = page.locator("main.instructionShell");
  await emit(page, "tauri://close-requested");
  await expect(shell).toHaveAttribute("data-presence", "resting");
  await expect(shell).toHaveCSS("opacity", "0");

  await emit(page, "instruction-shown");
  await expect(shell).toHaveAttribute("data-presence", "entering");
  await page.clock.runFor(400);
  await expect(shell).toHaveAttribute("data-presence", "shown");
  await expect(shell).toHaveCSS("opacity", "1");
});

// v1.8.0 D1: off by default (it was on in F5); the choice is still remembered.
test("v1.8.0 F5 the lock sits next to the window buttons and is off by default", async ({ page }) => {
  await prepareViewer(page);
  const lock = page.getByRole("button", { name: /^範囲外クリックで閉じる/ });
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  await expect(lock).toHaveAccessibleName("範囲外クリックで閉じる: オン");

  // v1.8.0 G3 (利用者 2026-12-11): 再読み込み・保存した場所を開く・手前・ロック・サイズ, then the
  // window buttons.
  const names = await page
    .locator(".instructionHeaderActions > button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(names.slice(-5)).toEqual([
    "手順書を再読み込み",
    expect.stringMatching(/で開く$|保存した場所を開く/),
    expect.stringMatching(/常に手前/),
    "範囲外クリックで閉じる: オン",
    "ビューアーのサイズを切り替える",
  ]);
  const lockBox = await lock.boundingBox();
  const minimizeBox = await page.getByRole("button", { name: "最小化", exact: true }).boundingBox();
  expect(lockBox && minimizeBox && lockBox.x + lockBox.width <= minimizeBox.x).toBe(true);

  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  await expect(lock).toHaveAccessibleName("範囲外クリックで閉じる: オフ");
  expect(await page.evaluate((key) => window.localStorage.getItem(key), LOCK_KEY)).toBe("true");

  // Locked, losing the focus keeps the viewer.
  await emit(page, "tauri://blur");
  await page.clock.runFor(100);
  expect(await calls(page, "plugin:window|hide")).toBe(0);

  // The state is remembered for the next viewer.
  await page.reload();
  await expect(page.getByRole("heading", { name: "ようこそ" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^範囲外クリックで閉じる/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

test("v1.8.0 F5 unlocked, losing the focus hides the viewer", async ({ page }) => {
  await prepareViewer(page);
  // Unlocked by default (v1.8.0 D1).
  await expect(page.getByRole("button", { name: "範囲外クリックで閉じる: オン" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await emit(page, "tauri://blur");
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
  await expect(page.locator("main.instructionShell")).toHaveAttribute("data-presence", "resting");
});

test("v1.8.0 F5 unlocked, the viewer stays over unsaved edits and its own dialogs", async ({
  page,
}) => {
  await prepareViewer(page);
  // Unlocked by default (v1.8.0 D1).
  await expect(page.getByRole("button", { name: "範囲外クリックで閉じる: オン" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );

  // Unsaved edits.
  await page.getByRole("button", { name: "手順書を編集" }).click();
  const editor = page.getByRole("textbox", { name: /を編集/ });
  await editor.fill("# ようこそ\n\n変更した内容です。");
  await emit(page, "tauri://blur");
  await page.clock.runFor(100);
  expect(await calls(page, "plugin:window|hide")).toBe(0);

  // Its own dialog (the unsaved-changes question of the close request).
  await emit(page, "tauri://close-requested");
  const dialog = page.getByRole("dialog", { name: "変更を保存しますか？" });
  await expect(dialog).toBeVisible();
  await emit(page, "tauri://blur");
  await page.clock.runFor(100);
  expect(await calls(page, "plugin:window|hide")).toBe(0);

  // Choosing to discard hides it, as the close request asked.
  await dialog.getByRole("button", { name: /破棄/ }).click();
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
  await expect(editor).toHaveCount(0);
});

test("v1.8.0 F5 the instruction shortcut key opens the viewer at the dictionary's anchor", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.settings.instructionHotkey = "Ctrl+Alt+T";
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, fixture, "main", null, {
    dictionaryPlacement: {
      anchor: { x: 2400, y: 500 },
      workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
    },
  });
  await page.goto("/");
  await waitForBundledFonts(page);

  await emit(page, "instruction-shortcut-toggle");
  await expect.poll(() => calls(page, "dictionary_shortcut_anchor")).toBe(1);
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.some(
          (call) =>
            call.command === "plugin:webview|create_webview_window" &&
            JSON.stringify(call.args).includes("life-launcher-instruction"),
        ),
      ),
    )
    .toBe(true);
  // The main window is not brought out by it.
  expect(await calls(page, "focus_dashboard_window")).toBe(0);
});
