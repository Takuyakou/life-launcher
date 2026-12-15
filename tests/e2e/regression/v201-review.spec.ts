import { expect, test, type Page } from "@playwright/test";
import { createFullTodayFixture, createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v2.0.1 (敵対的レビューの直し)
// H-03: an app or a script found only by a similar name is not run until the user says so. The
//   button is not moved to it on its own either; 「開く」 runs it and then writes the new place back.
// H-11: a backup is not restored while a timer is running (the same rule as the resets).

type Call = { command: string; args: Record<string, unknown> };
type QaWindow = Window & { __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: Call[] } };
type SavedConfig = {
  buttons: Array<{ id: string; actions: Array<{ payload: { path?: string } }> }>;
};

const EDITOR = "C:\\PublicDemo\\Apps\\SampleEditor.exe";
const LOOKALIKE = "C:\\PublicDemo\\Apps\\SampleEditor-old.exe";
const QUESTION = "名前の似たファイルを開きますか？";

const calls = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === name,
      ),
    command,
  );
const saves = async (page: Page) =>
  (await calls(page, "save_config")).map((call) => call.args.config as SavedConfig);
const pathOf = (config: SavedConfig, id: string) =>
  config.buttons.find((button) => button.id === id)?.actions[0]?.payload.path;
const executedPaths = async (page: Page) =>
  (await calls(page, "execute_actions")).map(
    (call) => (call.args.actions as Array<{ payload?: { path?: string } }>)[0]?.payload?.path,
  );

const guessed = { [EDITOR]: { relocatedPath: LOOKALIKE, guessed: true } };

async function openMain(page: Page) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main", null, { launchTargets: guessed });
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".victoryBar")).toBeVisible();
}

test("v2.0.1 H-03 a guessed app is not moved to on its own and waits for the user", async ({
  page,
}) => {
  await openMain(page);
  // The check after loading finds the look-alike, but does not move the button to it.
  await page.clock.runFor(1_200);
  expect(await saves(page)).toHaveLength(0);

  const sidebar = page.locator(".sidebar");
  await sidebar.getByText("サンプルエディター", { exact: true }).click();
  const dialog = page.getByRole("dialog", { name: QUESTION });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("「SampleEditor.exe」が見つかりません");
  await expect(dialog).toContainText(LOOKALIKE);
  // The safe answer has the focus.
  await expect(dialog.getByRole("button", { name: "開かない", exact: true })).toBeFocused();
  expect(await executedPaths(page)).toEqual([EDITOR]);

  await dialog.getByRole("button", { name: "開かない", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.clock.runFor(1_200);
  expect(await executedPaths(page)).toEqual([EDITOR]);
  expect(await saves(page)).toHaveLength(0);

  await sidebar.getByText("サンプルエディター", { exact: true }).click();
  await page
    .getByRole("dialog", { name: QUESTION })
    .getByRole("button", { name: "開く", exact: true })
    .click();
  await expect.poll(() => executedPaths(page)).toEqual([EDITOR, EDITOR, LOOKALIKE]);
  await expect.poll(async () => (await saves(page)).length).toBe(1);
  expect(pathOf((await saves(page))[0], "sample-editor")).toBe(LOOKALIKE);
});

test("v2.0.1 H-03 the dictionary asks too and tells the main window only after 「開く」", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, createPublicFixture(), "dictionary", null, {
    launchTargets: guessed,
  });
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  const told = async () =>
    (await calls(page, "plugin:event|emit_to")).filter(
      (call) => call.args.event === "launch-targets-relocated",
    );

  await page.locator(".dictionaryTile", { hasText: "サンプルエディター" }).click();
  const dialog = page.getByRole("dialog", { name: QUESTION });
  await expect(dialog).toBeVisible();
  expect(await told()).toHaveLength(0);

  await dialog.getByRole("button", { name: "開く", exact: true }).click();
  await expect.poll(() => executedPaths(page)).toEqual([EDITOR, LOOKALIKE]);
  await expect.poll(async () => (await told()).length).toBe(1);
  expect((await told())[0].args.payload).toEqual([
    { path: EDITOR, relocatedPath: LOOKALIKE, fileId: null },
  ]);
  expect(await calls(page, "save_config")).toHaveLength(0);
});

test("v2.0.1 H-11 a backup is not restored while a timer runs", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, createPublicFixture(), "main", null, {
    cleanStartReset: true,
    cleanStartNow: FIXTURE_NOW,
  });
  await page.goto("/");
  await expect(page.locator(".doNowBand")).toBeVisible();
  await page
    .locator(".todayRow")
    .first()
    .getByRole("button", { name: "通常タイマー25分で開始" })
    .click();

  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByRole("tab", { name: "バックアップ" }).click();
  await settings.getByRole("button", { name: "バックアップから復元", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText(
    "実行中のタイマーを終了してから復元してください。",
  );
  await expect(page.getByRole("dialog", { name: "バックアップから復元しますか？" })).toHaveCount(0);
  expect(await calls(page, "select_backup_zip")).toHaveLength(0);
  expect(await calls(page, "restore_backup")).toHaveLength(0);
});

for (const view of ["main", "dictionary"] as const) {
  test("v2.1.1 " + view + " asks about each guess even when the first one is declined", async ({ page }) => {
    const fixture = createPublicFixture();
    const second = "C:\\PublicDemo\\Apps\\Reader.exe";
    const reader = "C:\\PublicDemo\\Apps\\Reader-old.exe";
    const button = fixture.config.buttons.find((item) => item.id === "sample-editor")!;
    button.actions.push({ type: "open_app", payload: { path: second } });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installTauriMock(page, fixture, view, null, {
      launchTargets: { ...guessed, [second]: { relocatedPath: reader, guessed: true } },
    });
    await page.goto(view === "dictionary" ? "/?view=dictionary" : "/");
    const host = page.locator(view === "dictionary" ? ".dictionaryTile" : ".sidebar");
    await host.getByText("サンプルエディター", { exact: true }).first().click();
    const dialog = page.getByRole("dialog", { name: QUESTION });
    const decline = dialog.getByRole("button", { name: "開かない", exact: true });
    await expect(dialog).toContainText(LOOKALIKE);
    await decline.click();
    await expect(dialog).toContainText(reader);
    await expect(decline).toBeFocused();
    await dialog.getByRole("button", { name: "開く", exact: true }).click();
    await expect.poll(() => executedPaths(page)).toEqual([EDITOR, reader]);
    await expect(dialog).toHaveCount(0);
  });
}
