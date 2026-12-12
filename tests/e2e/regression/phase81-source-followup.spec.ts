import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { pauseClock } from "../support/clock";
import { waitForStableRects } from "../support/helpers";
import { installTauriMock } from "../support/tauriMock";

async function prepareUi(page: Page, fixture: VisualQaFixture, expectedTodayCount = 1) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await expect(page.locator(".todayRow")).toHaveCount(expectedTodayCount);
}

async function currentConfig(page: Page): Promise<AppConfig> {
  return page.evaluate(() => {
    const control = (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__?: { currentConfig: () => AppConfig };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__;
    if (!control) throw new Error("Visual QA control is unavailable");
    return control.currentConfig();
  });
}

async function setSaveFailure(page: Page, failed: boolean) {
  await page.evaluate((value) => {
    const control = (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__?: { setSaveConfigFailure: (failed: boolean) => void };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__;
    if (!control) throw new Error("Visual QA control is unavailable");
    control.setSaveConfigFailure(value);
  }, failed);
}

async function finishPlannedTimer(page: Page) {
  await page.locator(".todayRow").getByRole("button", { name: "短時間タイマー1分で開始" }).click();
  await page.clock.fastForward(60_500);
  await page
    .getByRole("dialog", { name: "タイマー満了" })
    .getByRole("button", { name: "終わる" })
    .click();
}

function snapshotCurrentNextStep(fixture: VisualQaFixture, todayIndex = 0) {
  const project = fixture.config.projects[0];
  const nextStep = project.nextStep!;
  const existing = fixture.config.today.items[todayIndex];
  fixture.config.today.items[todayIndex] = {
    text: nextStep.text.trim(),
    done: existing.done,
    sourceKey: `project:${project.id}`,
    ...(nextStep.generationId ? { sourceGenerationId: nextStep.generationId } : {}),
    projectId: project.id,
    ...(nextStep.trigger?.trim() ? { trigger: nextStep.trigger.trim() } : {}),
    ...(nextStep.buttonIds.length ? { buttonIds: [...nextStep.buttonIds] } : {}),
    ...(nextStep.instructionPath
      ? {
          instructionPath: nextStep.instructionPath,
          instructionOpenOnStart: nextStep.instructionOpenOnStart !== false,
        }
      : {}),
    defaultTimerMinutes:
      nextStep.defaultTimerMinutes ?? fixture.config.settings.defaultTimerMinutes,
    shortTimerMinutes: nextStep.shortTimerMinutes ?? fixture.config.settings.shortTimerMinutes,
  };
}

function nextStepUiFixture(withSameProjectWishlist = true) {
  const fixture = createPublicFixture();
  fixture.config.projects[0].nextStep!.shortTimerMinutes = 1;
  fixture.config.today.items = [{ ...fixture.config.today.items[0] }];
  snapshotCurrentNextStep(fixture);
  if (!withSameProjectWishlist) {
    fixture.config.inbox = fixture.config.inbox.filter(
      (item) => item.projectId !== "sample-learning",
    );
  }
  return fixture;
}

function wishlistUiFixture() {
  const fixture = createPublicFixture();
  const item = fixture.config.inbox.find((entry) => entry.id === "sample-weekend")!;
  fixture.config.today.items = [
    {
      text: item.text,
      done: false,
      sourceKey: `wishlist:${item.id}`,
      projectId: item.projectId,
      shortTimerMinutes: 1,
      defaultTimerMinutes: 25,
    },
  ];
  return fixture;
}

test("Phase 8.1 old Today A and current NextStep B stay separate in the real UI", async ({
  page,
}) => {
  const fixture = nextStepUiFixture();
  fixture.config.projects[0].nextStep!.generationId = "gen-a";
  snapshotCurrentNextStep(fixture);
  fixture.config.projects[0].nextStep!.text = "差し替え後の次の一手";
  fixture.config.projects[0].nextStep!.generationId = "gen-b";
  await prepareUi(page, fixture);
  await finishPlannedTimer(page);
  await page.clock.fastForward(2_000);

  const saved = await currentConfig(page);
  expect(saved.today.items[0].done).toBe(true);
  expect(saved.projects[0].nextStep?.text).toBe("差し替え後の次の一手");
  expect(saved.sourceCompletions).toEqual([]);
  await expect(page.getByRole("dialog", { name: "一手進みました" })).toHaveCount(0);
});

test("Phase 8.1 direct Wishlist timer completion cannot select same-project NextStep", async ({
  page,
}) => {
  const fixture = wishlistUiFixture();
  fixture.config.today.items.unshift({
    ...createPublicFixture().config.today.items[0],
    shortTimerMinutes: 1,
  });
  await prepareUi(page, fixture, 2);
  const wishlistCard = page.locator(".todayRow").nth(1);
  await wishlistCard.getByRole("button", { name: "短時間タイマー1分で開始" }).click();
  await page.clock.fastForward(60_500);
  await page
    .getByRole("dialog", { name: "タイマー満了" })
    .getByRole("button", { name: "終わる" })
    .click();

  const saved = await currentConfig(page);
  expect(saved.today.items[0].done).toBe(false);
  expect(saved.today.items[1].done).toBe(true);
  expect(saved.projects[0].nextStep?.text).toBeTruthy();
});

test("Phase 8.1 shows reward before NextStep follow-up and does not replay after reload", async ({
  page,
}) => {
  await prepareUi(page, nextStepUiFixture());
  await pauseClock(page);
  await finishPlannedTimer(page);
  await expect(page.locator(".todayRow")).toHaveClass(/todayRow--justCompleted/);
  await expect(page.getByRole("dialog", { name: "一手進みました" })).toHaveCount(0);

  await page.clock.fastForward(1_100);
  const followup = page.getByRole("dialog", { name: "一手進みました" });
  await expect(followup).toBeVisible();
  await expect(followup).toContainText("次はどこから始めますか");
  await expect(followup).toContainText("サンプル学習");
  await expect(followup).toContainText("資料を1ページ読む");
  await followup.getByRole("radio", { name: "今は決めない" }).check();
  await followup.getByRole("button", { name: "決定" }).click();
  await expect(followup).toHaveCount(0);
  expect((await currentConfig(page)).projects[0].nextStep).toBeUndefined();

  await page.reload();
  await pauseClock(page);
  await page.clock.fastForward(2_000);
  expect((await currentConfig(page)).today.items[0].done).toBe(true);
  await expect(page.locator(".todayRow")).not.toHaveClass(/todayRow--justCompleted/);
  await expect(page.getByRole("dialog", { name: "一手進みました" })).toHaveCount(0);
});

test("Phase 8.1 Wishlist follow-up can keep the source", async ({ page }) => {
  await prepareUi(page, wishlistUiFixture());
  await pauseClock(page);
  await finishPlannedTimer(page);
  await expect(page.locator(".todayRow")).toHaveClass(/todayRow--justCompleted/);
  await expect(
    page.getByRole("dialog", { name: "この「やりたいこと」はどうしますか？" }),
  ).toHaveCount(0);

  await page.clock.fastForward(1_100);
  const followup = page.getByRole("dialog", { name: "この「やりたいこと」はどうしますか？" });
  await expect(followup).toBeVisible();
  await followup.getByRole("button", { name: "まだやりたい" }).click();
  expect((await currentConfig(page)).inbox.some((item) => item.id === "sample-weekend")).toBe(true);
  expect((await currentConfig(page)).today.items[0].done).toBe(true);
});

test("Phase 8.1 Wishlist follow-up waits while another confirm dialog is busy", async ({
  page,
}) => {
  await prepareUi(page, wishlistUiFixture());
  // The follow-up opens 1.1 s after the finish: hold the clock so it only opens when the test moves it.
  const pausedAt = await page.evaluate(() => Date.now() + 1_000);
  await page.clock.pauseAt(pausedAt);
  await finishPlannedTimer(page);
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  // Let the 0.2 s section spring finish (still well before the 1.1 s follow-up).
  await page.clock.runFor(400);
  const otherWishlist = page.locator(".inboxRow", { hasText: "あとで確認するサンプル" });
  await expect(otherWishlist).toBeVisible();
  // The section opens with a height spring; wait for the row to hold still before right-clicking
  // it, otherwise the menu can open on a different element while the rows are still moving.
  await page.evaluate(async () => document.fonts.ready);
  const otherWishlistId = await otherWishlist.getAttribute("data-inbox-id");
  await waitForStableRects(page, [`[data-inbox-id="${otherWishlistId}"]`]);
  await otherWishlist.click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除" }).evaluate((button: HTMLButtonElement) => {
    button.click();
  });
  const busyDialog = page.getByRole("dialog", { name: "削除しますか？" });
  await expect(busyDialog).toBeVisible();

  await page.clock.fastForward(1_100);
  await expect(busyDialog).toBeVisible();
  await expect(
    page.getByRole("dialog", { name: "この「やりたいこと」はどうしますか？" }),
  ).toHaveCount(0);
  await busyDialog.getByRole("button", { name: "キャンセル" }).click();
  await page.clock.fastForward(250);
  await expect(
    page.getByRole("dialog", { name: "この「やりたいこと」はどうしますか？" }),
  ).toBeVisible();
});

test("Phase 8.1 Wishlist follow-up rolls back on save failure and completes on retry", async ({
  page,
}) => {
  await prepareUi(page, wishlistUiFixture());
  await finishPlannedTimer(page);
  await page.clock.fastForward(1_100);
  const followup = page.getByRole("dialog", { name: "この「やりたいこと」はどうしますか？" });
  await setSaveFailure(page, true);
  await followup.getByRole("button", { name: "完了にする" }).click();
  await expect(followup).toBeVisible();
  expect((await currentConfig(page)).inbox.some((item) => item.id === "sample-weekend")).toBe(true);

  await setSaveFailure(page, false);
  await followup.getByRole("button", { name: "完了にする" }).click();
  await expect(followup).toHaveCount(0);
  const saved = await currentConfig(page);
  expect(saved.inbox.some((item) => item.id === "sample-weekend")).toBe(false);
  expect(saved.today.items[0].done).toBe(true);
  expect(saved.sourceCompletions.at(-1)).toMatchObject({
    sourceType: "wishlist",
    sourceIdentity: "wishlist:sample-weekend",
  });
});

test("Phase 8.1 incomplete early stop never opens a completion follow-up", async ({ page }) => {
  const fixture = nextStepUiFixture();
  fixture.config.today.items[0].shortTimerMinutes = 3;
  await prepareUi(page, fixture);
  await pauseClock(page);
  const row = page.locator(".todayRow");
  await row.getByRole("button", { name: "通常タイマー25分で開始" }).click();
  await page.clock.fastForward(180_000);
  await row.getByRole("button", { name: "終了", exact: true }).click();
  await page
    .getByRole("dialog", { name: "今日の分は完了にしますか？" })
    .getByRole("button", { name: "未完了のまま終了" })
    .click();
  await page.clock.fastForward(2_000);
  await expect(page.getByRole("dialog", { name: "一手進みました" })).toHaveCount(0);
  expect((await currentConfig(page)).projects[0].nextStep?.text).toBe("資料を1ページ読む");
  expect((await currentConfig(page)).today.items[0].done).toBe(false);
});
