import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.8.0 F5 (利用者 2026-12-10): the instruction viewer behaves like the dictionary.
// - × / Ctrl+W / the shortcut key hide it (never destroy), so the next show is instant.
// - The lock next to the window buttons: locked keeps it on top when the focus goes;
//   unlocked hides it then, but not over unsaved edits or one of its dialogs.
// - A hidden viewer waits faded and comes back in with the dictionary's motion.
// - The instruction shortcut key follows the cursor on every opening, just like Ctrl+K.

type VisualQaWindow = Window & {
  __TAURI_INTERNALS__: {
    invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
  };
  releaseInfo?: () => void;
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
    emit: (event: string, payload?: unknown) => void;
    setShortcutCursor: (point: { x: number; y: number }) => void;
    setInstructionWindowState: (state: { visible: boolean; focused: boolean }) => void;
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

test("a resumed external check survives the entrance fade without a second poll", async ({ page }) => {
  await prepareViewer(page, { reducedMotion: false });
  const shell = page.locator("main.instructionShell");
  await emit(page, "tauri://close-requested");
  await expect(shell).toHaveAttribute("data-presence", "resting");
  const reads = await calls(page, "read_instruction_info");
  await page.clock.pauseAt(new Date(FIXTURE_NOW).getTime() + 60_000);
  expect(await calls(page, "read_instruction_info")).toBe(reads);
  await page.evaluate(() => {
    const host = window as VisualQaWindow;
    const runtime = host.__TAURI_INTERNALS__;
    const invoke = runtime.invoke.bind(runtime);
    runtime.invoke = async (command, args) => {
      const response = await invoke(command, args);
      if (command === "read_instruction_info") {
        await new Promise<void>((resolve) => { host.releaseInfo = resolve; });
        return { ...(response as object), modifiedAt: 2 };
      }
      if (command === "read_instruction") {
        return { ...(response as object), modifiedAt: 2, content: "# 外部更新" };
      }
      return response;
    };
  });
  await emit(page, "instruction-shown");
  await expect.poll(() => calls(page, "read_instruction_info")).toBe(reads + 1);
  await page.clock.runFor(400);
  await expect(shell).toHaveAttribute("data-presence", "shown");
  await page.evaluate(() => (window as VisualQaWindow).releaseInfo?.());
  await expect(page.getByText("外部で更新されています")).toBeVisible();
  expect(await calls(page, "read_instruction_info")).toBe(reads + 1);
  await expect(page.getByRole("heading", { name: "ようこそ" })).toBeVisible();
});

const topmost = (page: Page) => page.evaluate(() =>
  (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
    (call) => call.command === "plugin:window|set_always_on_top" && call.args.label === "life-launcher-instruction",
  ).at(-1)?.args.value,
);

test("v1.8.0 F5 the lock sits next to the window buttons and is off by default", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("life-launcher-instruction-always-on-top", "true"));
  await prepareViewer(page);
  const lock = page.getByRole("button", { name: /^範囲外クリックで閉じる/ });
  await expect(lock).toHaveAttribute("aria-pressed", "false");
  await expect(lock).toHaveAccessibleName("範囲外クリックで閉じる: オン");

  await expect.poll(() => topmost(page)).toBe(false);
  await expect(page.getByRole("button", { name: /常に手前/ })).toHaveCount(0);
  const names = await page
    .locator(".instructionHeaderActions > button")
    .evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  expect(names.slice(-4)).toEqual([
    "手順書を再読み込み",
    expect.stringMatching(/で開く$|保存した場所を開く/),
    "範囲外クリックで閉じる: オン",
    "ビューアーのサイズを切り替える",
  ]);
  const lockBox = await lock.boundingBox();
  const minimizeBox = await page.getByRole("button", { name: "最小化", exact: true }).boundingBox();
  expect(lockBox && minimizeBox && lockBox.x + lockBox.width <= minimizeBox.x).toBe(true);

  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  await expect(lock).toHaveAccessibleName("範囲外クリックで閉じる: オフ");
  await expect(lock).toHaveAttribute("data-tooltip", "ロック中: 常に手前に表示します");
  await expect.poll(() => topmost(page)).toBe(true);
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
  await expect.poll(() => topmost(page)).toBe(true);
  await lock.press("Space");
  await expect.poll(() => topmost(page)).toBe(false);
  await emit(page, "tauri://blur");
  await expect.poll(() => calls(page, "plugin:window|hide")).toBe(1);
});

test("timer opens the viewer without taking focus and only a lock keeps it pinned", async ({ page }) => {
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await expect(page.locator(".doNowBand")).toBeVisible();
  for (const locked of [false, true]) {
    await page.evaluate(({ key, locked }) => {
      localStorage.setItem(key, String(locked));
      const qa = (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__;
      qa.setInstructionWindowState({ visible: false, focused: false });
      qa.invokeCalls.length = 0;
      qa.emit("instruction-window-show", { focus: false });
    }, { key: LOCK_KEY, locked });
    const events = () => page.evaluate(() =>
      (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter(({ args, command }) => args.label === "life-launcher-instruction" &&
          /^plugin:window\|(set_focusable|set_focus|show|set_always_on_top)$/.test(command))
        .map(({ command, args }) => [command.split("|")[1], args.value ?? null]),
    );
    await expect.poll(events).toEqual([
      ["set_focusable", false], ["set_always_on_top", true], ["show", null],
      ...(locked ? [] : [["set_always_on_top", false]]),
      ["set_focusable", true],
    ]);
  }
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

test("v1.8.0 F5 Ctrl+Alt+T centres the viewer on the current cursor only when opening", async ({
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
      outer: { x: 100, y: 100, width: 900, height: 680 },
    },
  });
  await page.goto("/");
  await waitForBundledFonts(page);

  const viewerCalls = (command: string) => page.evaluate((name) =>
    (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
      (call) => call.command === name && call.args.label === "life-launcher-instruction",
    ), command);
  const positions = async () =>
    (await viewerCalls("plugin:window|set_position")).map((call) => call.args.value);
  const toggle = async (visible: boolean, focused: boolean) => {
    await page.clock.runFor(1_000);
    await page.evaluate((state) =>
      (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setInstructionWindowState(state),
      { visible, focused },
    );
    await emit(page, "instruction-shortcut-toggle");
  };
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
  await emit(page, "instruction-ready");
  await expect.poll(() => viewerCalls("plugin:window|set_focus")).toHaveLength(1);
  const first = { position: { type: "Physical", x: 1950, y: 160 } };
  expect(await positions()).toMatchObject([first]);

  // Closing still routes through the viewer's unsaved-edit check.
  await toggle(true, true);
  await expect.poll(() => viewerCalls("plugin:window|close")).toHaveLength(1);
  expect(await calls(page, "dictionary_shortcut_anchor")).toBe(1);
  await page.evaluate(() =>
    (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setShortcutCursor({ x: 3100, y: 600 }),
  );
  await toggle(false, false);
  await expect.poll(() => viewerCalls("plugin:window|set_focus")).toHaveLength(2);
  expect(await positions()).toMatchObject([first, { position: { type: "Physical", x: 2650, y: 260 } }]);

  // Refocusing a visible viewer must not move it. A later opening near an edge stays on screen.
  await page.evaluate(() =>
    (window as VisualQaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setShortcutCursor({ x: 3830, y: 1030 }),
  );
  await toggle(true, false);
  await expect.poll(() => viewerCalls("plugin:window|set_focus")).toHaveLength(3);
  expect(await positions()).toHaveLength(2);
  expect(await calls(page, "dictionary_shortcut_anchor")).toBe(2);
  await toggle(false, false);
  await expect.poll(() => viewerCalls("plugin:window|set_focus")).toHaveLength(4);
  expect((await positions()).at(-1)).toMatchObject({ position: { type: "Physical", x: 2924, y: 344 } });
  expect(await calls(page, "dictionary_shortcut_anchor")).toBe(3);
  // The main window is not brought out by it.
  expect(await calls(page, "focus_dashboard_window")).toBe(0);
});
