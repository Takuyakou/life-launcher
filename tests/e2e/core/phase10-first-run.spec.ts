import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";

type QaControl = {
  currentConfig: () => AppConfig;
  setSaveConfigFailure: (failed: boolean) => void;
  invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
};

type QaWindow = Window & { __LIFE_LAUNCHER_VISUAL_QA__: QaControl };

test.use({ reducedMotion: "no-preference" });

async function prepare(
  page: Page,
  fixture: VisualQaFixture,
  options: { saveBlocked?: boolean } = {},
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 900 });
  await installTauriMock(page, fixture, "main", null, options);
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".mainScrollContent")).toBeVisible();
}

function emptyFirstRunFixture() {
  const fixture = createPublicFixture();
  fixture.config.projects = [];
  fixture.config.inbox = [];
  fixture.config.today.items = [];
  delete fixture.config.settings.firstRunDoneAt;
  return fixture;
}

async function currentConfig(page: Page): Promise<AppConfig> {
  return page.evaluate(() => {
    const control = (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__;
    if (!control) throw new Error("Visual QA control is unavailable");
    return control.currentConfig();
  });
}

async function saveConfigCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === "save_config",
      ).length,
  );
}

async function setSaveFailure(page: Page, shouldFail: boolean) {
  await page.evaluate((value) => {
    (window as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(value);
  }, shouldFail);
}

async function fillFirstRun(page: Page, project = "英語", step = "英語の動画を1本見る") {
  await page.getByLabel("続けたいこと").fill(project);
  await page.getByLabel("最初の一手").fill(step);
}

test("P10-11 the guide appears for an empty config without the stamp", async ({ page }) => {
  await prepare(page, emptyFirstRunFixture());
  await expect(page.locator(".firstRunBand")).toBeVisible();
  await expect(page.getByRole("heading", { name: "まず、1つだけ始めましょう" })).toBeVisible();
  await expect(page.getByLabel("続けたいこと")).toBeVisible();
  await expect(page.getByRole("button", { name: "5分で始める" })).toBeDisabled();
});

test("P10-11 a stamp hides the guide even when everything is empty", async ({ page }) => {
  const stamped = emptyFirstRunFixture();
  stamped.config.settings.firstRunDoneAt = "2026-08-01T09:00:00+09:00";
  await prepare(page, stamped);
  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  await expect(page.locator(".doNowBand")).toBeVisible();
});

test("P10-11 one Project is enough to skip the guide", async ({ page }) => {
  const withProject = emptyFirstRunFixture();
  withProject.config.projects = [createPublicFixture().config.projects[0]];
  await prepare(page, withProject);
  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  await expect(page.locator(".doNowBand")).toBeVisible();
});

test("P10-11 a blocked save keeps the guide away", async ({ page }) => {
  await prepare(page, emptyFirstRunFixture(), { saveBlocked: true });
  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  await expect(page.locator(".doNowBand")).toBeVisible();
});

test("P10-11 5分で始める saves once and starts the short Timer", async ({ page }) => {
  await prepare(page, emptyFirstRunFixture());
  await expect(page.locator(".firstRunBand")).toBeVisible();
  const before = await saveConfigCount(page);

  await fillFirstRun(page);
  await page.getByRole("button", { name: "5分で始める" }).click();

  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  expect(await saveConfigCount(page)).toBe(before + 1);
  const saved = await currentConfig(page);
  expect(saved.projects).toHaveLength(1);
  expect(saved.projects[0]).toMatchObject({
    name: "英語",
    nextStep: {
      text: "英語の動画を1本見る",
      shortTimerMinutes: 5,
      defaultTimerMinutes: 25,
    },
  });
  expect(saved.projects[0].nextStep?.generationId).toBeTruthy();
  expect(saved.settings.firstRunDoneAt).toBeTruthy();
  await expect(page.locator(".timerDock .timerStateBadge")).toHaveText("実行中");
});

test("P10-11 a failed first save keeps the guide and retries with one Project", async ({
  page,
}) => {
  await prepare(page, emptyFirstRunFixture());
  await fillFirstRun(page);
  await setSaveFailure(page, true);
  await page.getByRole("button", { name: "5分で始める" }).click();

  await expect(page.locator(".firstRunBand")).toBeVisible();
  await expect(page.getByLabel("続けたいこと")).toHaveValue("英語");
  await expect(page.locator(".toast", { hasText: "保存できません" })).toBeVisible();
  expect((await currentConfig(page)).projects).toHaveLength(0);

  await setSaveFailure(page, false);
  await page.getByRole("button", { name: "5分で始める" }).click();
  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  const saved = await currentConfig(page);
  expect(saved.projects).toHaveLength(1);
  expect(saved.projects[0].name).toBe("英語");
  expect(saved.projects[0].nextStep?.text).toBe("英語の動画を1本見る");
});

test("P10-11 あとで始める stamps the config and stays gone after reload", async ({ page }) => {
  await prepare(page, emptyFirstRunFixture());
  await page.getByRole("button", { name: "あとで始める" }).click();

  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  await expect(page.locator(".doNowBand")).toBeVisible();
  const saved = await currentConfig(page);
  expect(saved.settings.firstRunDoneAt).toBeTruthy();
  expect(saved.projects).toHaveLength(0);

  await page.reload();
  await expect(page.locator(".doNowBand")).toBeVisible();
  await expect(page.locator(".firstRunBand")).toHaveCount(0);
});

test("P10-11 the copy button swaps its label and keeps the failure path", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as Window & { __copiedText?: string }).__copiedText = text;
        },
      },
    });
  });
  await prepare(page, emptyFirstRunFixture());

  const copy = page.getByRole("button", { name: /AIに渡す文をコピー/ });
  await copy.click();
  await expect(page.getByRole("button", { name: /コピーしました/ })).toBeVisible();
  const copied = await page.evaluate(
    () => (window as Window & { __copiedText?: string }).__copiedText ?? "",
  );
  expect(copied).toContain(
    "Life Launcherを開いたときに、私が迷わず始められる「次の一手」を提案してください。",
  );
  expect(await page.locator(".toast").count()).toBe(0);

  await page.clock.fastForward(1_500);
  await expect(page.getByRole("button", { name: /AIに渡す文をコピー/ })).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => Promise.reject(new Error("denied")) },
    });
  });
  await page.getByRole("button", { name: /AIに渡す文をコピー/ }).click();
  await expect(
    page.locator(".toast", { hasText: "プロンプトをコピーできませんでした" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: /AIに渡す文をコピー/ })).toBeVisible();
});

test("P10-11 まとめて取り込む opens the import dialog", async ({ page }) => {
  await prepare(page, emptyFirstRunFixture());
  await page.getByRole("button", { name: "まとめて取り込む" }).click();
  await expect(page.getByRole("dialog", { name: "まとめて取り込む" })).toBeVisible();
  await expect(page.locator(".firstRunBand")).toBeVisible();
});

test("an example supplies the step, color and icon and preserves a manual edit", async ({
  page,
}) => {
  await prepare(page, emptyFirstRunFixture());
  const before = await saveConfigCount(page);
  const project = page.getByLabel("続けたいこと");
  const step = page.getByLabel("最初の一手");
  await expect(project).toBeFocused();
  await expect(step).toBeDisabled();
  await page.getByRole("button", { name: "運動", exact: true }).click();
  await expect(step).toHaveValue("肩をゆっくり10回まわす");
  await page.getByRole("button", { name: "部屋の片付け" }).click();
  await expect(step).toHaveValue("机の上のものを3つだけ戻す");
  await step.fill("図書館の本を開く");
  await page.getByRole("button", { name: "読書", exact: true }).click();
  await expect(step).toBeFocused();
  await expect(step).toHaveValue("図書館の本を開く");
  await step.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  expect(await saveConfigCount(page)).toBe(before);
  await step.press("Enter");
  await expect(page.locator(".timerDock .timerStateBadge")).toHaveText("実行中");
  expect(await saveConfigCount(page)).toBe(before + 1);
  const saved = await currentConfig(page);
  expect(saved.projects).toMatchObject([
    { name: "読書", colorId: "blue", iconId: "book", nextStep: { text: "図書館の本を開く" } },
  ]);
  expect(saved.today.items).toMatchObject([{ text: "図書館の本を開く", done: false }]);
});

test("a skipped draft is recoverable in memory and the empty home can start from an example", async ({
  page,
}) => {
  const fixture = emptyFirstRunFixture();
  fixture.config.buttons = [];
  fixture.doNowCandidates = [];
  await prepare(page, fixture);
  await page.setViewportSize({ width: 860, height: 560 });
  const project = page.getByLabel("続けたいこと");
  await expect(page.locator(".firstRunImportOpen")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".quickListHint")).toHaveCount(1);
  await project.fill("写真");
  await project.press("Enter");
  await expect(page.getByLabel("最初の一手")).toBeFocused();
  await page.getByRole("button", { name: "あとで始める" }).click();
  const before = await saveConfigCount(page);
  await expect(page.locator(".emptyHomeToday")).toBeVisible();
  await expect(page.getByRole("button", { name: "今日やるものを選ぶ" })).toHaveCount(0);
  await page.getByRole("button", { name: "入力を続ける" }).click();
  await expect(project).toHaveValue("写真");
  await page.getByRole("button", { name: "あとで始める" }).click();
  await page.getByRole("button", { name: "他の例を見る" }).click();
  const example = page.locator(".stepExample").filter({ hasText: "日記" });
  await expect(example).toBeInViewport({ ratio: 1 });
  await example.hover();
  await expect(example).toHaveCSS("transform", "matrix(1, 0, 0, 1, 0, -1)");
  await example.click();
  await expect(project).toHaveValue("日記");
  expect(await saveConfigCount(page)).toBe(before);
  await setSaveFailure(page, true);
  await page.getByRole("button", { name: "保存してあとで始める" }).click();
  await expect(page.locator(".toast", { hasText: "保存できません" })).toBeVisible();
  await expect(project).toHaveValue("日記");
  const toast = page.locator(".toastStack--top .toast--error");
  await expect(toast).toBeVisible();
  const retry = page.getByRole("button", { name: "保存してあとで始める" });
  const retryBox = (await retry.boundingBox())!;
  const toastBox = (await toast.boundingBox())!;
  expect(toastBox.y + toastBox.height).toBeLessThan(retryBox.y);
  await setSaveFailure(page, false);
  await retry.click();
  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  await expect(page.locator(".timerDock")).toHaveCount(0);
  const saved = await currentConfig(page);
  expect(saved.projects).toMatchObject([{ name: "日記", iconId: "pen" }]);
  expect(saved.today.items).toMatchObject([{ text: "今日よかったことを1行書く" }]);
});

test("the empty home offers the shared primary action and direct import", async ({ page }) => {
  const fixture = emptyFirstRunFixture();
  fixture.config.settings.firstRunDoneAt = FIXTURE_NOW;
  fixture.doNowCandidates = [];
  await prepare(page, fixture);
  const home = page.locator(".emptyHomeCard");
  const primary = home.getByRole("button", { name: "一手を決める" });
  const bulk = home.getByRole("button", { name: "まとめて取り込む" });
  await expect(primary).toHaveClass(/mainActionButton--gold/);
  await expect(primary).toHaveCSS("background-color", "rgb(27, 26, 23)");
  await primary.hover();
  await expect(primary).toHaveCSS("border-top-color", "rgb(231, 185, 77)");
  await page.mouse.move(1, 1);
  await expect(bulk).toHaveClass(/mainActionButton--neutral/);
  await expect(page.getByRole("button", { name: "まとめて取り込む" })).toHaveCount(1);
  await bulk.click();
  const dialog = page.getByRole("dialog", { name: "まとめて取り込む" });
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await primary.click();
  await expect(page.getByLabel("続けたいこと")).toBeFocused();
  await page.getByRole("button", { name: "読書", exact: true }).click();
  await expect(page.getByLabel("最初の一手")).toHaveValue("気になっていた本を1ページ読む");
  await page.getByRole("button", { name: "5分で始める" }).click();
  await expect(page.locator(".timerDock .timerStateBadge")).toHaveText("実行中");
});
