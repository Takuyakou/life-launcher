import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

type Control = {
  currentConfig: () => AppConfig;
  setSaveConfigFailure: (failed: boolean) => void;
  invokeCalls: { command: string; args: Record<string, unknown> }[];
};

function fixture3() {
  const fixture = createPublicFixture();
  fixture.config.today.items = [
    { ...fixture.config.today.items[0], shortTimerMinutes: 5, defaultTimerMinutes: 35 },
    { text: fixture.config.inbox[0].text, done: false, sourceKey: "wishlist:sample-later" },
    { ...fixture.config.today.items[1] },
  ];
  return fixture;
}

async function prepare(page: Page, fixture = fixture3()) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".todayRow")).toHaveCount(3);
}

async function state(page: Page) {
  return page.evaluate(() => {
    const c = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: Control })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    return { config: c.currentConfig(), calls: c.invokeCalls };
  });
}

test("removes only Today adoption, preserves both sources, candidates and sessions on reload", async ({
  page,
}) => {
  const fixture = fixture3();
  await prepare(page, fixture);
  const before = await state(page);
  await page.locator(".todayRow").first().hover();
  await page.locator(".todayRow").first().hover();
  await page.locator(".todayRemoveButton").first().click();
  await expect(page.locator(".toast").last()).toContainText("今日の3件から外しました");
  await expect(page.locator(".todayRow")).toHaveCount(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.locator(".todayRow").first().hover();
  await page.locator(".todayRow").first().hover();
  await page.locator(".todayRemoveButton").first().click();
  await expect(page.locator(".todayRow")).toHaveCount(1);
  const after = await state(page);
  expect(after.config.projects).toEqual(before.config.projects);
  expect(after.config.inbox).toEqual(before.config.inbox);
  expect(after.config.sourceCompletions).toEqual(before.config.sourceCompletions);
  expect(after.config.today.candidateExcludedSourceKeys).toEqual([]);
  expect(after.config.today.items).toEqual([fixture.config.today.items[2]]);
  const mutations = after.calls
    .slice(before.calls.length)
    .filter((c) => /session/.test(c.command) && !/^(get|list|load|read)_/.test(c.command));
  expect(mutations).toEqual([]);
  await page.reload();
  await expect(page.locator(".todayRow")).toHaveCount(1);
  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  await expect(
    page
      .locator(".todayPickerRow", { hasText: fixture.config.projects[0].nextStep!.text })
      .getByRole("button", { name: "＋ 今日へ", exact: true }),
  ).toBeEnabled();
  await expect(
    page
      .locator(".todayPickerRow", { hasText: fixture.config.inbox[0].text })
      .getByRole("button", { name: "＋ 今日へ", exact: true }),
  ).toBeEnabled();
});

test("Today card shows its effective instruction action beside remove and opens the viewer", async ({
  page,
}) => {
  await prepare(page);
  const card = page.locator(".todayRow").first();
  const instruction = card.getByRole("button", {
    name: "資料を1ページ読むの手順書を開く",
  });
  await expect(instruction).toBeVisible();
  await expect(page.locator(".todayInstructionButton")).toHaveCount(1);
  const actions = card.locator(".todayCardSecondaryActions button");
  await expect(actions).toHaveCount(3);
  await expect(actions.nth(0)).toHaveAccessibleName(/手順書を開く/);
  await expect(actions.nth(1)).toHaveAccessibleName(/きっかけ/);
  await expect(actions.nth(2)).toHaveAccessibleName("今日の3件から外す");
  await expect(instruction.locator("svg")).toBeVisible();
  const instructionBox = await instruction.boundingBox();
  const removeBox = await card.locator(".todayRemoveButton").boundingBox();
  expect(
    instructionBox && removeBox && instructionBox.x + instructionBox.width <= removeBox.x,
  ).toBe(true);

  const beforeCalls = (await state(page)).calls.length;
  await card.hover();
  await instruction.click();
  await expect
    .poll(async () =>
      (await state(page)).calls
        .slice(beforeCalls)
        .some((call) => call.command === "plugin:window|get_all_windows"),
    )
    .toBe(true);
});

test("active and paused item cannot be removed; another item can", async ({
  page,
}) => {
  await prepare(page);
  const card = page.locator(".todayRow").first();
  await card.getByRole("button", { name: "短時間タイマー5分で開始" }).click();
  const remove = card.locator(".todayRemoveButton");
  await expect(remove).toBeDisabled();
  await expect(remove).toHaveAttribute("data-tooltip", "タイマーを停止してから外してください");

  await expect(page.locator(".todayRow")).toHaveCount(3);
  await card.click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "今日の3件から外す" })).toBeDisabled();
  await page.locator(".todayCompletionSummary").click();
  await expect(page.getByRole("menu")).toHaveCount(0);
  const todayDisclosure = page.getByRole("button", { name: "今日の3件", exact: true });
  await expect(todayDisclosure).toHaveAttribute("aria-expanded", "false");
  await todayDisclosure.click();
  await card.getByRole("button", { name: "このセッションを一時停止", exact: true }).click();
  await expect(remove).toBeDisabled();
  await page.locator(".todayRow").nth(1).hover();
  await page.locator(".todayRemoveButton").nth(1).click();
  await expect(page.locator(".todayRow")).toHaveCount(2);
  await expect(card).toHaveClass(/todayRow--running/);
  await card.getByRole("button", { name: "終了", exact: true }).click();
  await expect(remove).toBeEnabled();
  await remove.click();
  await expect(page.locator(".todayRow")).toHaveCount(1);
});

test("failed save restores exact Today snapshots and order with no success toast", async ({
  page,
}) => {
  await prepare(page);
  const before = (await state(page)).config;
  await page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: Control }
    ).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(true),
  );
  await page.locator(".todayRow").nth(1).hover();
  await page.locator(".todayRemoveButton").nth(1).click();
  await expect(page.locator(".toast").last()).toContainText("保存できません");
  await expect(page.locator(".todayRow")).toHaveCount(3);
  expect((await state(page)).config).toEqual(before);
  await expect(page.locator(".todayTextButton")).toHaveText(before.today.items.map((i) => i.text));
  await page.reload();
  expect((await state(page)).config).toEqual(before);
});

test("remove drop accepts the dragged card top edge even when the pointer is below the zone", async ({
  page,
}) => {
  await prepare(page);
  const card = page.locator(".todayRow").first();
  const cardBox = await card.boundingBox();
  expect(cardBox).not.toBeNull();
  const offsetX = 6;
  const offsetY = cardBox!.height - 8;
  await page.mouse.move(cardBox!.x + offsetX, cardBox!.y + offsetY);
  await page.mouse.down();
  await page.mouse.move(cardBox!.x + offsetX, cardBox!.y + offsetY + 12, { steps: 3 });

  const zone = page.locator(".todayRemoveDropZone");
  await expect(zone).toBeVisible();
  const zoneBox = await zone.boundingBox();
  expect(zoneBox).not.toBeNull();
  const pointerY = zoneBox!.y + zoneBox!.height / 2 + offsetY;
  expect(pointerY).toBeGreaterThan(zoneBox!.y + zoneBox!.height);
  await page.mouse.move(zoneBox!.x + zoneBox!.width / 2, pointerY, { steps: 4 });
  await expect(zone).toHaveClass(/todayRemoveDropZone--active/);
  await page.mouse.up();

  await expect(page.locator(".todayRow")).toHaveCount(2);
  await expect(page.locator(".toast").last()).toContainText("今日の3件から外しました");
});

test("completed removal preserves existing batch rules and reusable sources", async ({ page }) => {
  const fixture = fixture3();
  fixture.config.today.items.forEach((item) => {
    item.done = true;
  });
  await prepare(page, fixture);
  await expect(page.getByRole("button", { name: "次の3件を選ぶ" })).toBeVisible();
  await page.locator(".todayRow").first().hover();
  await page.locator(".todayRemoveButton").first().click();
  await expect(page.getByRole("button", { name: "次の3件を選ぶ" })).toHaveCount(0);
  expect((await state(page)).config.today.items.every((item) => item.done)).toBe(true);
  expect((await state(page)).config.projects).toEqual(fixture.config.projects);
});

test("removing preceding legacy card does not change another active timer identity", async ({
  page,
}) => {
  const fixture = fixture3();
  delete fixture.config.today.items[1].sourceKey;
  await prepare(page, fixture);
  await page
    .locator(".todayRow")
    .nth(1)
    .getByRole("button", { name: "短時間タイマー5分で開始" })
    .click();
  await page.locator(".todayRow").first().hover();
  await page.locator(".todayRemoveButton").first().click();
  await expect(page.locator(".todayRow").first()).toHaveClass(/todayRow--running/);
  await expect(page.locator(".todayRemoveButton").first()).toBeDisabled();
});

test("trigger flag joins the upper actions and expands into a full-width editor", async ({
  page,
}) => {
  await prepare(page);
  const card = page.locator(".todayRow").first();
  const trigger = card.locator(".todayTriggerButton--empty");
  const timers = card.locator(".todayTimerActions");
  const footer = card.locator(".todayCardFooter");
  await expect(footer).toHaveCSS("opacity", "0");
  await card.locator(".todayTextButton").hover();
  await expect(footer).toHaveCSS("opacity", "1");
  await expect(trigger).toHaveAccessibleName("きっかけを設定");
  const before = await timers.boundingBox();
  await trigger.hover();
  expect(await timers.boundingBox()).toEqual(before);
  const a = await trigger.boundingBox();
  expect(a!.x + a!.width).toBeLessThanOrEqual(before!.x);
  await page.mouse.move(0, 0);
  await expect(footer).toHaveCSS("opacity", "0");
  await card.locator(".todayRemoveButton").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(trigger).toBeFocused();
  await expect(footer).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  const input = card.getByRole("textbox", { name: "いつ・何の後にやる？" });
  expect((await input.boundingBox())!.width).toBeGreaterThan(200);
  await input.fill("夕食後");
  await input.press("Enter");
  await page.mouse.move(0, 0);
  await expect(card.locator(".todayTriggerButton")).toHaveAccessibleName("きっかけを編集: 夕食後");
  expect((await state(page)).config.today.items[0].trigger).toBe("夕食後");
});

for (const [width, columns] of [
  [1440, 1],
  [1000, 1],
  [860, 1],
]) {
  test(`remove action layout, long text, hover, focus and running at ${width}`, async ({
    page,
  }) => {
    const fixture = fixture3();
    fixture.config.today.items[0].text =
      "長い行動文でも短時間と通常のタイマーおよび今日の3件から外すボタンが重ならず操作できることを確認する";
    await prepare(page, fixture);
    await page.setViewportSize({ width, height: 900 });
    const grid = page.locator(".todayGrid");
    expect(
      await grid.evaluate((node) => getComputedStyle(node).gridTemplateColumns.split(" ").length),
    ).toBe(columns);
    const card = page.locator(".todayRow").first();
    const remove = card.locator(".todayRemoveButton");
    const idleHeight = (await card.boundingBox())?.height;
    await card.hover();
    await remove.hover();
    await remove.focus();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await expect(remove).toBeFocused();
    expect(await remove.evaluate((node) => node.matches(":focus-visible"))).toBe(true);
    await card.getByRole("button", { name: "短時間タイマー5分で開始" }).click();
    const runningBadge = card.locator(".runningBadge");
    await expect(runningBadge).toHaveText("実行中");
    const identityBox = await card.locator(".todayProjectIdentity").boundingBox();
    const runningBadgeBox = await runningBadge.boundingBox();
    expect(
      identityBox && runningBadgeBox && runningBadgeBox.x >= identityBox.x + identityBox.width,
    ).toBe(true);
    // P10-14e: the running badge may add up to 2px, never a visible jump.
    expect(Math.abs((await card.boundingBox())!.height - idleHeight)).toBeLessThanOrEqual(2);
    await card.getByRole("button", { name: "このセッションを一時停止" }).click();
    await expect(card.locator(".runningBadge")).toHaveText("一時停止");
    expect(Math.abs((await card.boundingBox())!.height - idleHeight)).toBeLessThanOrEqual(2);
    await card.getByRole("button", { name: "このセッションを再開" }).click();
    await expect(card.locator(".runningBadge")).toHaveText("実行中");
    expect(Math.abs((await card.boundingBox())!.height - idleHeight)).toBeLessThanOrEqual(2);
    await expect(remove).toBeDisabled();
    for (const card of await page.locator(".todayRow").all()) {
      const footer = card.locator(".todayCardFooter");
      expect(await footer.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
      const cardWidth = await card.evaluate((node) => node.clientWidth - 20);
      expect(await footer.evaluate((node) => getComputedStyle(node).flexDirection)).toBe(
        "row",
      );
      const a = await card.locator(".todayRemoveButton").boundingBox();
      const b = await card.locator(".todayTimerActions, .todayCompletedLabel").boundingBox();
      expect(
        a && b && (a.x + a.width <= b.x || a.y + a.height <= b.y),
        JSON.stringify({ remove: a, timer: b, cardWidth }),
      ).toBeTruthy();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}
