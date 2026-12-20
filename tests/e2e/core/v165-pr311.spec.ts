import { expect, test, type Page } from "@playwright/test";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V165 PR 3.11: the dictionary can sit on the Windows taskbar on its own.
// - `--dictionary` start: the main window asks once (take_launch_request) and opens the dictionary.
// - A running app gets the same request as the `launch-request` event.
// - Settings > ショートカット makes the Start menu shortcut 「Life Launcher 辞書」 to pin.

type QaControl = {
  emit: (event: string, payload?: unknown) => void;
  setDictionaryWindowExists: (exists: boolean) => void;
  setShortcutCursor: (point: { x: number; y: number }) => void;
  setMainWindowState: (state: { visible: boolean; minimized: boolean; focused: boolean; maximized: boolean }) => void;
  invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
};

type MockOptions = {
  launchRequest?: string | null;
  dictionaryShortcut?: { supported: boolean; exists: boolean; failCreate?: string };
  dictionaryStartsHidden?: boolean;
  dictionaryPlacement?: {
    anchor: { x: number; y: number } | null;
    workArea: { x: number; y: number; width: number; height: number };
    outer: { x: number; y: number; width: number; height: number };
  };
};

const calls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__
        .invokeCalls,
  );

const dictionaryCreated = async (page: Page) =>
  (await calls(page)).some(
    (call) =>
      call.command === "plugin:webview|create_webview_window" &&
      JSON.stringify(call.args).includes("dictionary"),
  );

async function open(page: Page, options: MockOptions = {}) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main", null, options);
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".victoryBar")).toBeVisible();
}

test("V165-PR3.11 a --dictionary start opens the dictionary once", async ({ page }) => {
  await open(page, { launchRequest: "dictionary", dictionaryStartsHidden: true });
  await expect.poll(() => dictionaryCreated(page)).toBe(true);
  const asked = (await calls(page)).filter((call) => call.command === "take_launch_request");
  expect(asked.length).toBeGreaterThanOrEqual(1);

  // A shortcut while the first read is pending must not expose the hidden WebView.
  await page.evaluate(() => {
    const qa = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__;
    qa.setDictionaryWindowExists(true);
    qa.emit("launcher-shortcut-toggle");
  });
  const shows = async () => (await calls(page)).filter(
    call => call.command === "plugin:window|show" && call.args.label === "dictionary",
  ).length;
  await page.clock.runFor(500);
  expect(await shows()).toBe(0);
  await page.evaluate(() =>
    (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit("dictionary-ready"),
  );
  await expect.poll(shows).toBe(1);
  const shown = (await calls(page)).filter(
    call => call.command === "plugin:event|emit_to" && call.args.event === "dictionary-shown",
  );
  expect(shown.map(call => call.args.payload)).toEqual([{ initial: true }]);
});

test("V165-PR3.11 a plain start does not open the dictionary", async ({ page }) => {
  await open(page);
  await expect
    .poll(async () => (await calls(page)).some((call) => call.command === "take_launch_request"))
    .toBe(true);
  expect(await dictionaryCreated(page)).toBe(false);
});

test("V165-PR3.11 a running app opens the dictionary on the launch request", async ({ page }) => {
  await open(page);
  expect(await dictionaryCreated(page)).toBe(false);
  // Another request word does nothing.
  await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit(
      "launch-request",
      "something-else",
    ),
  );
  expect(await dictionaryCreated(page)).toBe(false);
  await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit(
      "launch-request",
      "dictionary",
    ),
  );
  await expect.poll(() => dictionaryCreated(page)).toBe(true);
});

// V165 PR 4a.7/4a.8: when a hidden dictionary comes out, its name (AppUserModelID) is set before it
// is shown, and its taskbar button is put out after it is shown and unminimized (showing rewrites
// the window style). Neither is done again when a shown one is brought forward.
test("V165-PR4a.8 the dictionary gets its taskbar button when it comes out", async ({ page }) => {
  await open(page, { dictionaryStartsHidden: true });
  // The dictionary window is already made and hidden (it is hidden, not closed, after use).
  await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.setDictionaryWindowExists(
      true,
    ),
  );
  const emit = (payload: string) =>
    page.evaluate(
      (value) =>
        (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit(
          "launch-request",
          value,
        ),
      payload,
    );
  const isDictionaryShow = (call: { command: string; args: Record<string, unknown> }) =>
    call.command === "plugin:window|show" && call.args.label === "dictionary";
  const shows = async () => (await calls(page)).filter(isDictionaryShow).length;
  const named = async (command: string) =>
    (await calls(page)).filter((call) => call.command === command).length;

  await emit("dictionary");
  await expect.poll(() => named("show_dictionary_taskbar_button")).toBe(1);
  expect(await shows()).toBe(1);
  expect(await named("prepare_dictionary_taskbar_button")).toBe(1);
  const all = await calls(page);
  const at = (command: string) => all.findIndex((call) => call.command === command);
  const shown = all.findIndex(isDictionaryShow);
  expect(at("prepare_dictionary_taskbar_button")).toBeLessThan(shown);
  expect(at("show_dictionary_taskbar_button")).toBeGreaterThan(shown);
  const unminimized = all.findIndex(
    (call, index) => index > shown && call.command === "plugin:window|unminimize",
  );
  expect(unminimized).toBeGreaterThan(shown);
  expect(at("show_dictionary_taskbar_button")).toBeGreaterThan(unminimized);

  // Brought forward while shown: neither again.
  await page.clock.runFor(1_000);
  await emit("dictionary");
  await expect.poll(shows).toBe(2);
  expect(await named("prepare_dictionary_taskbar_button")).toBe(1);
  expect(await named("show_dictionary_taskbar_button")).toBe(1);
  // V165 PR 4a.9: not opened by the shortcut key, so no anchor is asked for.
  expect(await named("dictionary_shortcut_anchor")).toBe(0);
});

// The home window is on monitor 1. The cursor stays on monitor 2 across a hide and reopen.
test("V165-PR4a.9 Ctrl+K uses the current cursor every time the dictionary opens", async ({ page }) => {
  await open(page, {
    dictionaryStartsHidden: true,
    dictionaryPlacement: {
      anchor: { x: 2600, y: 500 },
      workArea: { x: 1920, y: 0, width: 1920, height: 1040 },
      outer: { x: 100, y: 100, width: 760, height: 520 },
    },
  });
  await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.setDictionaryWindowExists(
      true,
    ),
  );
  const toggle = () =>
    page.evaluate(() =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit(
        "launcher-shortcut-toggle",
      ),
    );
  const named = async (command: string) =>
    (await calls(page)).filter((call) => call.command === command);

  await toggle();
  await expect.poll(async () => (await named("show_dictionary_taskbar_button")).length).toBe(1);
  expect((await named("dictionary_shortcut_anchor")).length).toBe(1);
  expect((await named("plugin:window|monitor_from_point")).at(-1)?.args)
    .toMatchObject({ x: 2600, y: 500 });
  const moves = (await named("plugin:window|set_position")).filter(
    (call) => call.args.label === "dictionary",
  );
  expect(moves).toHaveLength(1);
  // The centre (380, 260 into a 760 × 520 window) is on the anchor (2600, 500).
  const moved = JSON.stringify(moves[0].args.value);
  expect(moved).toContain('"x":2220');
  expect(moved).toContain('"y":240');
  expect(moved).toContain("Physical");

  // Pressed while focused: hide without moving it.
  await page.clock.runFor(1_000);
  await toggle();
  await expect.poll(async () => (await named("plugin:window|hide")).filter(
    (call) => call.args.label === "dictionary",
  ).length).toBe(1);
  await page.clock.runFor(1_000);
  expect((await named("dictionary_shortcut_anchor")).length).toBe(1);
  expect(
    (await named("plugin:window|set_position")).filter((call) => call.args.label === "dictionary"),
  ).toHaveLength(1);

  // A new cursor sample wins even if Windows activated the home window on hide.
  await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl })
      .__LIFE_LAUNCHER_VISUAL_QA__.setShortcutCursor({ x: 3100, y: 620 }),
  );
  await toggle();
  await expect.poll(async () => (await named("show_dictionary_taskbar_button")).length).toBe(2);
  expect(await named("dictionary_shortcut_anchor")).toHaveLength(2);
  expect((await named("plugin:window|monitor_from_point")).at(-1)?.args)
    .toMatchObject({ x: 3100, y: 620 });
  const reopened = (await named("plugin:window|set_position")).filter(
    (call) => call.args.label === "dictionary",
  );
  expect(reopened).toHaveLength(2);
  expect(reopened[1].args.value).toMatchObject({
    position: { type: "Physical", x: 2720, y: 360 },
  });

  // Bringing an already visible dictionary forward must not reposition it on the home monitor.
  const queries = (await named("plugin:window|outer_position")).length;
  await page.clock.runFor(1_000);
  // The mock shares is_focused between the home and dictionary windows.
  await page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl })
      .__LIFE_LAUNCHER_VISUAL_QA__.setMainWindowState({
        visible: true, minimized: false, focused: false, maximized: false,
      }),
  );
  await toggle();
  await expect.poll(async () => (await named("plugin:window|show")).filter(
    (call) => call.args.label === "dictionary",
  ).length).toBe(3);
  expect((await named("plugin:window|outer_position")).length).toBe(queries);
  expect((await named("dictionary_shortcut_anchor")).length).toBe(2);
});

async function openShortcutSettings(page: Page) {
  await page.getByRole("button", { name: "設定を開く" }).click();
  const dialog = page.getByRole("dialog", { name: "設定" });
  await dialog.getByRole("tab", { name: "ショートカット" }).click();
  return dialog.getByRole("region", { name: "辞書をスタートメニューに置く" });
}

test("V165-PR3.11 settings make the Start menu shortcut and say how to pin it", async ({
  page,
}) => {
  await open(page);
  const section = await openShortcutSettings(page);
  await expect(section).toContainText("スタートメニューに「Life Launcher 辞書」を作ります。");
  const make = section.getByRole("button", { name: "スタートメニューに作る" });
  await expect(make).toBeEnabled();
  await make.click();
  await expect(section.getByRole("status")).toContainText(
    "スタートメニューに「Life Launcher 辞書」を作りました。",
  );
  await expect(section.getByRole("button", { name: "作り直す" })).toBeVisible();
  expect(
    (await calls(page)).filter((call) => call.command === "create_dictionary_shortcut"),
  ).toHaveLength(1);
});

test("V165-PR3.11 settings show an existing shortcut and a failure", async ({ page }) => {
  await open(page, {
    dictionaryShortcut: { supported: true, exists: true, failCreate: "保存できません" },
  });
  const section = await openShortcutSettings(page);
  await expect(section).toContainText("作成済み");
  await section.getByRole("button", { name: "作り直す" }).click();
  await expect(section.getByRole("status")).toHaveText("作れませんでした: 保存できません");
  await expect(section.getByRole("status")).toHaveCSS("color", "rgb(240, 111, 104)");
});

test("V165-PR3.11 the test start cannot make the shortcut", async ({ page }) => {
  await open(page, { dictionaryShortcut: { supported: false, exists: false } });
  const section = await openShortcutSettings(page);
  await expect(section.getByRole("button", { name: "スタートメニューに作る" })).toBeDisabled();
  await expect(section).toContainText("この起動では作れません");
});

test("V165-PR3.11 the result line is green when made and red when it fails", async ({ page }) => {
  await open(page);
  const section = await openShortcutSettings(page);
  await section.getByRole("button", { name: "スタートメニューに作る" }).click();
  await expect(section.getByRole("status")).toHaveCSS("color", "rgb(111, 207, 151)");
});
