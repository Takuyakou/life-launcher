import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { pauseClock } from "../support/clock";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

type Control = {
  currentConfig: () => AppConfig;
  updateConfig: (config: AppConfig) => void;
  setConfigSilently: (config: AppConfig) => void;
  setSaveConfigFailure: (fail: boolean) => void;
  setRecordSessionFailure: (fail: boolean) => void;
  emit: (event: string, payload: unknown) => void;
  invokeCalls: { command: string; args: Record<string, unknown> }[];
};
const dialogName = "今日の分は完了にしますか？";

function fixtureForEarly(completed = 0) {
  const fixture = createPublicFixture();
  const project = fixture.config.projects[0];
  project.nextStep!.shortTimerMinutes = 3;
  fixture.config.today.items = [
    {
      text: project.nextStep!.text,
      done: false,
      sourceKey: `project:${project.id}`,
      projectId: project.id,
      shortTimerMinutes: 3,
      defaultTimerMinutes: 25,
    },
    {
      text: "本棚の資料を整理する",
      done: completed >= 1,
      sourceKey: "wishlist:sample-later",
      shortTimerMinutes: 3,
      defaultTimerMinutes: 25,
    },
    {
      text: "夕方の散歩に出かける",
      done: completed >= 2,
      sourceKey: "manual:third",
      shortTimerMinutes: 3,
      defaultTimerMinutes: 25,
    },
  ];
  return fixture;
}

async function prepare(page: Page, fixture = fixtureForEarly()) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  await pauseClock(page);
}

async function state(page: Page) {
  return page.evaluate(() => {
    const c = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: Control })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    return {
      config: c.currentConfig(),
      records: c.invokeCalls.filter((call) => call.command === "record_session"),
      calls: c.invokeCalls,
    };
  });
}

async function stopAtThreshold(page: Page, index = 0) {
  const card = page.locator(".todayRow").nth(index);
  await card.getByRole("button", { name: "通常タイマー25分で開始" }).click();
  await page.clock.fastForward(180_000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await card.getByRole("button", { name: "終了", exact: true }).click();
  await expect(page.getByRole("dialog", { name: dialogName })).toBeVisible();
  await page.clock.runFor(32);
}

async function failConfig(page: Page, value: boolean) {
  await page.evaluate(
    (fail) =>
      (
        window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: Control }
      ).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(fail),
    value,
  );
}

for (const early of [true, false]) {
  test(
    "retry only the failed Today update after " + (early ? "early stop" : "expiry"),
    async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await prepare(page, fixtureForEarly(2));
      if (early) {
        await stopAtThreshold(page);
        await expect(page.getByText(/Esc で閉じると/)).toBeVisible();
      } else {
        await page
          .locator(".todayRow")
          .first()
          .getByRole("button", { name: "短時間タイマー3分で開始" })
          .click();
        await page.clock.fastForward(180_500);
        await expect(page.getByRole("dialog", { name: "タイマー満了" })).toBeVisible();
      }
      await failConfig(page, true);
      await page
        .getByRole("button", { name: early ? "今日の分は完了" : "終わる", exact: true })
        .click();
      const retry = page.getByRole("button", { name: "もう一度", exact: true });
      await expect(retry).toBeEnabled();
      await page.clock.runFor(6000);
      await expect(
        page.getByText("記録は保存しました。今日の完了を保存できませんでした"),
      ).toBeVisible();
      await retry.evaluate((button: HTMLButtonElement) => {
        button.click();
        button.click();
      });
      await expect(retry).toBeEnabled();
      expect((await state(page)).config.today.items[0].done).toBe(false);
      await expect(page.getByText("もう少しやる")).toHaveCount(0);
      await failConfig(page, false);
      await retry.click();
      await expect(retry).toHaveCount(0);
      await page.clock.runFor(1400);
      await expect(page.locator(".completionParticleLayer")).toHaveCount(0);
      const follow = page.getByRole("dialog", { name: /一手進みました/ });
      await expect(follow).toBeVisible();
      await page.keyboard.press("Escape");
      await page.clock.runFor(500);
      await expect(page.getByText("もう少しやる")).toBeVisible();
      await expect(page.locator(".completionParticleLayer")).toHaveCount(1);
      await page.clock.runFor(1500);
      await expect(page.locator(".completionParticleLayer")).toHaveCount(0);
      expect((await state(page)).records).toHaveLength(1);
      expect((await state(page)).config.today.items.every((item) => item.done)).toBe(true);
      await page.getByText("もう少しやる").click();
      await expect(page.getByText("もう少しやる")).toHaveCount(0);
      expect((await state(page)).config.today.items.every((item) => item.done)).toBe(true);
    },
  );
}

async function update(page: Page, config: AppConfig) {
  await page.evaluate(
    (next) =>
      (
        window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: Control }
      ).__LIFE_LAUNCHER_VISUAL_QA__.updateConfig(next),
    config,
  );
  await page.clock.runFor(600);
}

test("rest is quiet after reload and the next set is explicit", async ({ page }) => {
  const fixture = fixtureForEarly(2);
  fixture.config.today.items[0]!.done = true;
  await prepare(page, fixture);
  await expect(page.locator(".todayRest")).toBeVisible();
  await page.clock.runFor(500);
  await expect(page.locator(".completionParticleLayer")).toHaveCount(0);
  const config = (await state(page)).config;
  const row = config.today.items.pop()!;
  await update(page, config);
  await expect(page.locator(".todayRow")).toHaveCount(2);
  await expect(page.locator(".todayRest")).toBeVisible();
  await expect(page.getByText("次の3件を選ぶ")).toHaveCount(0);
  config.today.items.push(row);
  await update(page, config);
  await expect(page.locator(".completionParticleLayer")).toHaveCount(0);
  await page.getByText("もう少しやる").click();
  await page.reload();
  await expect(page.locator(".doNowBand")).toBeVisible();
  await expect(page.locator(".todayRest")).toHaveCount(0);
  await expect(page.locator(".todayRow--complete")).toHaveCount(3);
  await page.getByText("次の3件を選ぶ").click();
  await expect(page.locator(".todayRow")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("life-launcher-v2-rest-v1"))).toBeNull();
});

for (const change of ["readopt", "day", "generation", "completed", "other timer"]) {
  test("pending completion and " + change, async ({ page }) => {
    await prepare(page);
    await stopAtThreshold(page);
    await failConfig(page, true);
    await page.getByRole("button", { name: "今日の分は完了", exact: true }).click();
    const retry = page.getByRole("button", { name: "もう一度", exact: true });
    await expect(retry).toBeEnabled();
    await failConfig(page, false);
    const config = (await state(page)).config;
    if (change === "readopt") {
      const row = config.today.items.shift()!;
      await update(page, config);
      await expect(page.locator(".todayRow")).toHaveCount(2);
      config.today.items.unshift(row);
    }
    if (change === "day") config.today.date = "2026-08-14";
    if (change === "generation") config.today.items[0]!.sourceGenerationId = "new";
    if (change === "completed") config.today.items[0]!.done = true;
    config.today.victory.text = "別の変更";
    await update(page, config);
    await expect(page.locator(".victoryBar")).toContainText("別の変更");
    if (change === "other timer") {
      await page
        .locator(".todayRow")
        .nth(1)
        .getByRole("button", { name: "通常タイマー25分で開始" })
        .click();
    }
    const before = (await state(page)).calls.filter((c) => c.command === "save_config").length;
    await retry.click();
    await expect(retry).toHaveCount(0);
    const after = await state(page);
    expect(after.calls.filter((c) => c.command === "save_config")).toHaveLength(
      before + Number(change === "other timer"),
    );
    expect(after.records).toHaveLength(1);
    expect(after.config.today.victory.text).toBe("別の変更");
    if (change === "other timer") await expect(page.locator(".todayRow--running")).toHaveCount(1);
  });
}

test("retry reads the latest file even before another window's change notification arrives", async ({
  page,
}) => {
  await prepare(page);
  await stopAtThreshold(page);
  await failConfig(page, true);
  await page.getByRole("button", { name: "今日の分は完了", exact: true }).click();
  const retry = page.getByRole("button", { name: "もう一度", exact: true });
  await expect(retry).toBeEnabled();
  await failConfig(page, false);
  await page.evaluate(() => {
    const control = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: Control })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    const updated = control.currentConfig();
    updated.today.victory.text = "別窓からの変更";
    control.setConfigSilently(updated);
  });
  await retry.click();
  await expect(retry).toHaveCount(0);
  const after = await state(page);
  expect(after.config.today.victory.text).toBe("別窓からの変更");
  expect(after.config.today.items[0]!.done).toBe(true);
  expect(after.records).toHaveLength(1);
  expect(
    after.calls.filter((c) => c.command === "set_today_retry_pending").map((c) => c.args.pending),
  ).toEqual([true, false]);
});
