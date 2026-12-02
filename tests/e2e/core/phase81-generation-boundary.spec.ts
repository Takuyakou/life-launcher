import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

const PROJECT_KEY = "project:sample-learning";

function replacementFixture(sameText = false): VisualQaFixture {
  const fixture = createPublicFixture();
  const project = fixture.config.projects[0];
  const oldText = "世代Aの一手";
  project.nextStep = {
    ...project.nextStep!,
    text: sameText ? oldText : "世代Bの一手",
    generationId: "gen-b",
    defaultTimerMinutes: 1,
    shortTimerMinutes: 1,
  };
  fixture.config.today.items = [
    {
      text: oldText,
      done: false,
      sourceKey: PROJECT_KEY,
      sourceGenerationId: "gen-a",
      projectId: project.id,
      defaultTimerMinutes: 1,
      shortTimerMinutes: 1,
    },
  ];
  fixture.doNowCandidates = [
    { projectId: project.id, reason: "manualOrder", restartEligible: false },
  ];
  return fixture;
}

async function prepare(page: Page, fixture: VisualQaFixture, expectedTodayCount = 1) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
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

async function finishExpiredTimer(page: Page) {
  await page.clock.fastForward(60_500);
  await page
    .getByRole("dialog", { name: "タイマー満了" })
    .getByRole("button", { name: "終わる" })
    .click();
}

test("generation boundary: adoption copies the marker and editing preserves it", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  const project = fixture.config.projects[0];
  project.nextStep!.generationId = "gen-a";
  fixture.config.today.items = [];
  await prepare(page, fixture, 0);

  await page.getByRole("button", { name: "今日やるものを選ぶ" }).click();
  await page
    .locator(".todayPickerRow", { hasText: project.nextStep!.text })
    .getByRole("button", { name: "＋ 今日へ", exact: true })
    .click();
  await expect(
    page.locator(".todayPickerSlot--selected", { hasText: project.nextStep!.text }),
  ).toHaveCount(1);
  expect((await currentConfig(page)).today.items).toHaveLength(0);
  await page.getByRole("button", { name: "決定", exact: true }).click();

  let saved = await currentConfig(page);
  expect(saved.today.items).toHaveLength(1);
  expect(saved.today.items[0]).toMatchObject({
    sourceKey: PROJECT_KEY,
    sourceGenerationId: "gen-a",
  });

  await page.locator(".todayRow").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: "編集", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "次の一手を編集", exact: true });
  await editor.getByRole("textbox", { name: "行動", exact: true }).fill("編集した世代Aの一手");
  await editor.getByRole("button", { name: "保存", exact: true }).click();

  saved = await currentConfig(page);
  expect(saved.projects[0].nextStep).toMatchObject({
    text: "編集した世代Aの一手",
    generationId: "gen-a",
  });
  expect(saved.today.items[0]).toMatchObject({
    text: "編集した世代Aの一手",
    sourceGenerationId: "gen-a",
  });
});

test("generation boundary: clearing A and recreating same-text B leaves adopted A unchanged", async ({
  page,
}) => {
  const fixture = replacementFixture(true);
  fixture.config.projects[0].nextStep!.generationId = "gen-a";
  fixture.config.today.items[0].sourceGenerationId = "gen-a";
  fixture.config.today.items[0].done = true;
  const adoptedA = structuredClone(fixture.config.today.items[0]);
  await prepare(page, fixture);

  const action = page.locator('[data-project-id="sample-learning"] .nextStepActionRegion');
  await action.click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手を未設定にする", exact: true }).click();
  await page
    .getByRole("dialog", { name: "次の一手を未設定にしますか？", exact: true })
    .getByRole("button", { name: "削除して未設定にする", exact: true })
    .click();
  expect((await currentConfig(page)).today.items[0]).toEqual(adoptedA);

  await action.getByRole("button", { name: "次の一手を設定", exact: true }).click();
  const setup = page.getByRole("dialog", { name: "次の一手を設定", exact: true });
  await setup.getByRole("tab", { name: "＋ 新しく入力" }).click();
  await setup.getByRole("textbox", { name: "行動", exact: true }).fill(adoptedA.text);
  await setup.getByRole("button", { name: "保存", exact: true }).click();

  let saved = await currentConfig(page);
  const generationB = saved.projects[0].nextStep?.generationId;
  expect(generationB).toBeTruthy();
  expect(generationB).not.toBe("gen-a");
  expect(saved.today.items[0]).toEqual(adoptedA);

  await action.click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手を編集", exact: true }).click();
  const editor = page.getByRole("dialog", { name: "次の一手を編集", exact: true });
  await editor.getByRole("textbox", { name: "行動", exact: true }).fill("編集した世代Bの一手");
  await editor.getByRole("button", { name: "保存", exact: true }).click();

  saved = await currentConfig(page);
  expect(saved.projects[0].nextStep).toMatchObject({
    text: "編集した世代Bの一手",
    generationId: generationB,
  });
  expect(saved.today.items[0]).toEqual(adoptedA);
});

test("generation boundary: Do Now B planned completion does not mark adopted A", async ({
  page,
}) => {
  await prepare(page, replacementFixture());
  await page.locator(".doNowStartSecondary").click();
  await finishExpiredTimer(page);

  const saved = await currentConfig(page);
  expect(saved.today.items[0].done).toBe(false);
  expect(saved.projects[0].nextStep).toMatchObject({ text: "世代Bの一手", generationId: "gen-b" });
  expect(saved.sourceCompletions).toEqual([]);
});

test("generation boundary: Do Now B early stop does not offer completion for A", async ({
  page,
}) => {
  const fixture = replacementFixture();
  fixture.config.projects[0].nextStep!.defaultTimerMinutes = 25;
  await prepare(page, fixture);
  await page.locator(".doNowStartSecondary").click();
  await page.clock.fastForward(60_000);
  await page.locator(".doNowBand").getByRole("button", { name: "終了", exact: true }).click();

  await expect(page.getByRole("dialog", { name: "今日の分は完了にしますか？" })).toHaveCount(0);
  expect((await currentConfig(page)).today.items[0].done).toBe(false);
});
