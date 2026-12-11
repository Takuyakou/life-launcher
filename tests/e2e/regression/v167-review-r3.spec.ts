import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import {
  createPickerFixture,
  createPublicFixture,
  FIXTURE_NOW,
  type VisualQaFixture,
} from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";
import { waitForStableRects } from "../support/helpers";

// v1.6.7 R3: screen-level fixes from the adversarial review (timer, records, settings, drag).

type InvokeCall = { command: string; args: Record<string, unknown> };
type QaControl = {
  currentConfig: () => AppConfig;
  invokeCalls: InvokeCall[];
  setSaveConfigFailure: (failed: boolean) => void;
};
type QaWindow = Window & { __LIFE_LAUNCHER_VISUAL_QA__: QaControl };

const calls = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter((call) => call.command === name)
        .map((call) => call.args),
    command,
  );

const currentConfig = (page: Page) =>
  page.evaluate(() => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig());

async function open(page: Page, fixture: VisualQaFixture, options: { clock?: boolean } = {}) {
  if (options.clock !== false) {
    await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
}

async function openAllRecords(page: Page) {
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  const records = page.locator(".recordsView");
  await expect(records).toBeVisible();
  await records.getByRole("tab", { name: "すべての記録" }).click();
  return records;
}

// ---------------------------------------------------------------------------------------------
// R3-1 stopping by hand right after the time ran out

test("R3-1 終了 right after the planned end freezes the clock at the planned end", async ({
  page,
}) => {
  const fixture = createPickerFixture();
  fixture.config.projects[0].nextStep!.shortTimerMinutes = 1;
  await open(page, fixture);
  const now = new Date(FIXTURE_NOW).getTime();
  // Only the time the test moves passes; the watcher has not run when 終了 is pressed.
  await page.clock.pauseAt(now + 600_000);
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".timerDock .timerStateBadge")).toHaveText("実行中");

  await page.clock.setFixedTime(now + 600_000 + 61_000);
  await page.locator(".timerDock").getByRole("button", { name: "終了" }).click();
  const dialog = page.getByRole("dialog", { name: "タイマー満了" });
  await expect(dialog).toBeVisible();

  await page.clock.setFixedTime(now + 600_000 + 61_000 + 180_000);
  await dialog.getByRole("button", { name: "終わる" }).click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(async () => (await calls(page, "record_session")).map((args) => (args.session as { minutes: number }).minutes))
    .toEqual([1]);
});

// ---------------------------------------------------------------------------------------------
// R3-4 / R3-5 execution records

test("R3-4 pressing 追加 twice in a row records one session", async ({ page }) => {
  await open(page, createPublicFixture(), { clock: false });
  // A slow answer keeps the first save in flight while the second click arrives.
  await page.evaluate(() => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (...args: unknown[]) => Promise<unknown> } })
      .__TAURI_INTERNALS__;
    const original = internals.invoke.bind(internals);
    internals.invoke = async (command: unknown, ...rest: unknown[]) => {
      if (command === "record_manual_session") {
        await new Promise((resolve) => setTimeout(resolve, 400)); // simulated-latency
      }
      return original(command, ...rest);
    };
  });
  const records = await openAllRecords(page);
  await records.getByRole("button", { name: "実行記録を追加" }).click();
  const dialog = page.getByRole("dialog", { name: "実行記録を追加" });
  await dialog.getByRole("button", { name: "追加", exact: true }).dblclick();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, "record_manual_session")).toHaveLength(1);
});

test("R3-5 the start time is checked only when it was changed", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.sessionEntries.entries = [
    {
      rowKey: "odd-start",
      id: "odd-start",
      date: fixture.config.today.date,
      projectId: fixture.config.projects[0].id,
      label: fixture.config.projects[0].name,
      startedAt: "9:5",
      minutes: 20,
      note: "",
      manual: false,
    },
  ];
  await open(page, fixture);
  const records = await openAllRecords(page);
  const openEdit = async () => {
    const row = records.locator(".recordsCompactRow").first();
    await row.focus();
    await row.press("Shift+F10");
    await page.getByRole("menuitem", { name: "編集" }).click();
    return page.getByRole("dialog", { name: "実行記録を編集" });
  };

  // An old record keeps its own form when only the minutes change.
  let dialog = await openEdit();
  await dialog.getByLabel("分数").fill("25");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, "update_session_entry")).toHaveLength(1);

  // A changed start time must be HH:mm.
  dialog = await openEdit();
  await dialog.getByLabel("開始").fill("9:00");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("開始時刻はHH:mm形式で入力してください")).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(await calls(page, "update_session_entry")).toHaveLength(1);

  await dialog.getByLabel("開始").fill("09:00");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(dialog).toHaveCount(0);
  expect(await calls(page, "update_session_entry")).toHaveLength(2);
});

// ---------------------------------------------------------------------------------------------
// R3-6 the day of a completed item

test.describe("R3-6 完了した項目", () => {
  test.use({ timezoneId: "Asia/Tokyo" });

  test("shows the local day, split at the day start hour", async ({ page }) => {
    const fixture = createPublicFixture();
    fixture.config.settings.dayStartHour = 4;
    const completion = (id: string, completedAt: string) => ({
      id,
      sourceType: "nextStep" as const,
      sourceIdentity: `project:${id}`,
      textSnapshot: id,
      projectId: fixture.config.projects[0].id,
      projectNameSnapshot: fixture.config.projects[0].name,
      completedAt,
    });
    fixture.config.sourceCompletions = [
      // 06:00 on 13 August in Japan (the 12th in UTC)
      completion("morning", "2026-08-12T21:00:00.000Z"),
      // 03:30 on 14 August in Japan: before the day start, so still the 13th
      completion("night", "2026-08-13T18:30:00.000Z"),
    ];
    await open(page, fixture);
    await page.getByRole("button", { name: "記録ビューを開く" }).click();
    const rows = page.locator(".sourceCompletionRow");
    await expect(rows).toHaveCount(2);
    await expect(rows.filter({ hasText: "morning" }).locator(".sourceCompletionMeta span").first()).toHaveText(
      "2026-08-13",
    );
    await expect(rows.filter({ hasText: "night" }).locator(".sourceCompletionMeta span").first()).toHaveText(
      "2026-08-13",
    );
  });
});

// ---------------------------------------------------------------------------------------------
// R3-8 / R3-9 settings

test("R3-8 a failed save puts the OS auto-start back and shows no success toast", async ({
  page,
}) => {
  await open(page, createPublicFixture());
  await page.evaluate(() => (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(true));
  await page.getByRole("button", { name: "Windows自動起動" }).click();

  await expect
    .poll(async () => {
      const autostart = await page.evaluate(() =>
        (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
          .filter((call) => call.command.includes("autostart"))
          // v1.8.0 E2 (H-13): the screen calls set_autostart with { enabled } now.
          .map((call) =>
            call.args.enabled === false ? `${call.command}:disable` : call.command,
          ),
      );
      return autostart.at(-1) ?? "";
    })
    .toContain("disable");
  await expect(page.getByText("PC起動時に開くようにしました")).toHaveCount(0);
});

test("R3-9 an empty timer minutes field keeps the old value and still saves", async ({ page }) => {
  await open(page, createPublicFixture());
  const before = (await currentConfig(page)).settings.defaultTimerMinutes;
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByLabel("通常タイマー分数").fill("");
  await settings.getByRole("button", { name: "保存", exact: true }).click();
  await expect(settings).toHaveCount(0);
  await expect.poll(async () => (await calls(page, "save_config")).length).toBeGreaterThan(0);
  expect((await currentConfig(page)).settings.defaultTimerMinutes).toBe(before);
});

// ---------------------------------------------------------------------------------------------
// R3-10 the Wishlist group drag

test("R3-10 Escape cancels a Wishlist group drag", async ({ page }) => {
  const fixture = createPublicFixture();
  const first = fixture.config.projects[0];
  const second = fixture.config.projects[1];
  fixture.config.inbox = [
    { id: "group-first", text: "一番目の項目", projectId: first.id },
    { id: "group-second", text: "二番目の項目", projectId: second.id },
  ];
  await open(page, fixture);
  const disclosure = page.locator(".inboxBand .disclosure");
  if ((await disclosure.getAttribute("aria-expanded")) !== "true") await disclosure.click();
  await expect(page.locator(".inboxBody")).toBeVisible();
  const firstSelector = `[data-wishlist-group="project:${first.id}"] .wishlistGroupHeader`;
  const secondSelector = `[data-wishlist-group="project:${second.id}"] .wishlistGroupHeader`;
  await page.locator(".wishlistGroup").first().scrollIntoViewIfNeeded();
  await page.mouse.move(700, 500);
  await page.mouse.wheel(0, 120);
  await page.evaluate(async () => document.fonts.ready);
  const rects = await waitForStableRects(page, [firstSelector, secondSelector]);
  const from = rects[secondSelector];
  const to = rects[firstSelector];

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 12, from.y + from.height / 2, { steps: 2 });
  await expect(page.locator(".wishlistGroupDragGhost")).toBeVisible();
  await page.mouse.move(to.x + to.width / 2, to.y + 3, { steps: 5 });
  await expect(page.locator(".wishlistGroupDropIndicator")).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(page.locator(".wishlistGroupDragGhost")).toHaveCount(0);
  await page.mouse.up();
  expect((await currentConfig(page)).inbox.map((item) => item.id)).toEqual([
    "group-first",
    "group-second",
  ]);
});
