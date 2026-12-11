import { expect, test, type Page } from "@playwright/test";
import { createFullTodayFixture, createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.8.0 D6 (利用者 2026-12-11): a folder, file or app a button opens is found again after it (or a
// folder above it) was renamed or moved. After a config change the main window asks Rust where
// every path is (inspect_launch_targets), writes a moved path back to the buttons and keeps the
// identities in launchTargetIds; a launch that found a moved path is written back as well (the
// dictionary tells the main window, which is the one place that saves).

type Call = { command: string; args: Record<string, unknown> };
type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Call[];
    emit: (event: string, payload?: unknown) => void;
  };
};
type SavedConfig = {
  buttons: Array<{ id: string; actions: Array<{ payload: { path?: string } }> }>;
  launchTargetIds?: Record<string, string>;
};

const DOCUMENTS = "C:\\PublicDemo\\Documents";
const RENAMED = "C:\\PublicDemo\\03_Documents-資料";
const EDITOR = "C:\\PublicDemo\\Apps\\SampleEditor.exe";
const ID_DOCUMENTS = `00000000000000a1-${"1".repeat(32)}`;
const ID_EDITOR = `00000000000000a1-${"2".repeat(32)}`;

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

async function openMain(
  page: Page,
  launchTargets: Record<string, { fileId?: string; relocatedPath?: string }>,
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main", null, { launchTargets });
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".victoryBar")).toBeVisible();
}

test("v1.8.0 D6 a renamed folder is written back and the identities are kept", async ({ page }) => {
  await openMain(page, {
    [DOCUMENTS]: { relocatedPath: RENAMED, fileId: ID_DOCUMENTS },
    [EDITOR]: { fileId: ID_EDITOR },
  });
  await page.clock.runFor(600);
  await expect.poll(async () => (await saves(page)).length).toBe(1);
  const saved = (await saves(page))[0];
  expect(pathOf(saved, "sample-documents")).toBe(RENAMED);
  expect(pathOf(saved, "sample-editor")).toBe(EDITOR);
  expect(saved.launchTargetIds).toEqual({ [RENAMED]: ID_DOCUMENTS, [EDITOR]: ID_EDITOR });
  await expect(page.locator(".toast").last()).toContainText(
    "名前や場所が変わった 1 件を、新しい場所に直しました",
  );
  // The save checks once more: the new path is asked about, and nothing changes again.
  await page.clock.runFor(600);
  await expect
    .poll(async () =>
      (await calls(page, "inspect_launch_targets")).some((call) =>
        (call.args.paths as string[]).includes(RENAMED),
      ),
    )
    .toBe(true);
  await page.clock.runFor(600);
  expect(await saves(page)).toHaveLength(1);
});

test("v1.8.0 D6 learning identities alone saves quietly, and nothing found saves nothing", async ({
  page,
}) => {
  await openMain(page, { [EDITOR]: { fileId: ID_EDITOR } });
  await page.clock.runFor(600);
  await expect.poll(async () => (await saves(page)).length).toBe(1);
  expect((await saves(page))[0].launchTargetIds).toEqual({ [EDITOR]: ID_EDITOR });
  await expect(page.getByText(/新しい場所に直しました/)).toHaveCount(0);

  const other = await page.context().newPage();
  await openMain(other, {});
  await other.clock.runFor(1_200);
  expect(await saves(other)).toHaveLength(0);
});

test("v1.8.0 D6 a path the dictionary opened where it is now is written back by the main window", async ({
  page,
}) => {
  await openMain(page, {});
  await page.evaluate(
    ([from, to, id]) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.emit("launch-targets-relocated", [
        { path: from, relocatedPath: to, fileId: id },
      ]),
    [DOCUMENTS, RENAMED, ID_DOCUMENTS] as const,
  );
  await expect.poll(async () => (await saves(page)).length).toBe(1);
  const saved = (await saves(page))[0];
  expect(pathOf(saved, "sample-documents")).toBe(RENAMED);
  expect(saved.launchTargetIds).toEqual({ [RENAMED]: ID_DOCUMENTS });
});

test("v1.8.0 D6 the dictionary opens a moved path and tells the main window", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1000, height: 640 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const fixture = createPublicFixture();
  fixture.config.launchTargetIds = { [DOCUMENTS]: ID_DOCUMENTS };
  await installTauriMock(page, fixture, "dictionary", null, {
    launchTargets: { [DOCUMENTS]: { relocatedPath: RENAMED, fileId: ID_DOCUMENTS } },
  });
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  await page.locator(".dictionaryTile", { hasText: "サンプル資料" }).click();
  await expect.poll(async () => (await calls(page, "execute_actions")).length).toBe(1);
  const executed = (await calls(page, "execute_actions"))[0];
  expect(executed.args.targetIds).toEqual({ [DOCUMENTS]: ID_DOCUMENTS });
  const told = (await calls(page, "plugin:event|emit_to")).filter(
    (call) => call.args.event === "launch-targets-relocated",
  );
  expect(told).toHaveLength(1);
  expect(told[0].args.payload).toEqual([
    { path: DOCUMENTS, relocatedPath: RENAMED, fileId: ID_DOCUMENTS },
  ]);
  // The dictionary does not save the config itself.
  expect(await calls(page, "save_config")).toHaveLength(0);
});

test("v1.8.0 D6 the sidebar opens a moved path and writes it back", async ({ page }) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main", null, {
    launchTargets: { [DOCUMENTS]: { relocatedPath: RENAMED, fileId: ID_DOCUMENTS } },
    launchTargetsFoundOnLaunchOnly: true,
  });
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.clock.runFor(600);
  expect(await saves(page)).toHaveLength(0);
  await page.locator(".sidebar").getByText("サンプル資料", { exact: true }).click();
  await expect.poll(async () => (await saves(page)).length).toBe(1);
  expect(pathOf((await saves(page))[0], "sample-documents")).toBe(RENAMED);
  await expect(page.getByText("名前や場所が変わった 1 件を、新しい場所に直しました")).toBeVisible();
});
