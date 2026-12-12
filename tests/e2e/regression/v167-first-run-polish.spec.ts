import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.6.7 (利用者 2026-12-08): the first-run guide. 5分で始める is the same button as 今やる一手's,
// あとで始める looks like a button, the three steps fit the smallest window, the import box keeps
// its sentence on one block with its two buttons in one row, and the hint ends 「迷ったら小さく。」.

async function openFirstRun(page: Page, size: { width: number; height: number }) {
  const fixture = createPublicFixture();
  fixture.config.projects = [];
  fixture.config.inbox = [];
  fixture.config.today.items = [];
  fixture.doNowCandidates = [];
  delete fixture.config.settings.firstRunDoneAt;
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(size);
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  const band = page.locator(".firstRunBand");
  await expect(band).toBeVisible();
  return band;
}

test("5分で始める is the Do Now start button and あとで始める is a neutral button beside it", async ({ page }) => {
  const band = await openFirstRun(page, { width: 1440, height: 900 });
  const start = band.getByRole("button", { name: "5分で始める" });
  const later = band.getByRole("button", { name: "あとで始める" });

  await expect(start).toHaveClass(/\bdoNowStartPrimary\b/);
  await expect(start).toHaveAttribute("aria-label", "短時間タイマー5分で始める");
  await expect(start.locator(".timerStartDuration")).toHaveText("5分で始める");
  await expect(start.locator(".timerStartHoverGlyph")).toHaveCount(1);
  const startBox = (await start.boundingBox())!;
  expect(Math.round(startBox.width)).toBe(112);
  expect(Math.round(startBox.height)).toBe(38);
  await expect(start).toHaveCSS("border-top-color", "rgba(111, 207, 151, 0.45)");

  // Not ready yet: it cannot be pressed and says why.
  await expect(start).toBeDisabled();
  await expect(start).toHaveAttribute(
    "data-tooltip",
    "続けたいことと最初の一手を入れると始められます",
  );

  await expect(later).toHaveClass(/\bmainActionButton--neutral\b/);
  const laterBox = (await later.boundingBox())!;
  expect(Math.abs(laterBox.y + laterBox.height / 2 - (startBox.y + startBox.height / 2))).toBeLessThanOrEqual(1);
  expect(laterBox.x).toBeGreaterThan(startBox.x + startBox.width);
  await expect(later).not.toHaveCSS("border-top-style", "none");

  await band.locator("#first-run-project").fill("英語");
  await band.locator("#first-run-step").fill("英語の動画を1本見る");
  await expect(start).toBeEnabled();
  await expect(start).not.toHaveAttribute("data-tooltip", /.*/);
});

test("the hint for the first step ends 迷ったら小さく。", async ({ page }) => {
  const band = await openFirstRun(page, { width: 1440, height: 900 });
  await expect(band.locator(".firstRunHint")).toHaveText(
    "「〜する」で終わる、今すぐ始められる大きさにします。迷ったら小さく。",
  );
});

test("in the smallest window the three steps, up to 5分で始める, fit without scrolling", async ({ page }) => {
  const size = { width: 860, height: 560 };
  const band = await openFirstRun(page, size);
  const scrollTop = await page.locator(".mainScrollContent").evaluate((node) => node.scrollTop);
  expect(scrollTop).toBe(0);
  for (const name of ["5分で始める", "あとで始める"]) {
    const box = (await band.getByRole("button", { name }).boundingBox())!;
    expect(box.y + box.height, name).toBeLessThanOrEqual(size.height);
  }
});

test("the import box keeps its sentence on top and its two buttons in one row, copy first", async ({ page }) => {
  const band = await openFirstRun(page, { width: 1440, height: 900 });
  const box = band.locator(".firstRunImport");
  const sentence = box.locator(".firstRunImportCopy span");
  const copy = box.getByRole("button", { name: "プロンプトをコピー" });
  const open = box.getByRole("button", { name: "まとめて取り込むを開く" });

  // The sentence is one line (it used to leave its last character alone on a second line).
  const fontSize = await sentence.evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  const sentenceBox = (await sentence.boundingBox())!;
  expect(sentenceBox.height).toBeLessThan(fontSize * 2);

  const copyBox = (await copy.boundingBox())!;
  const openBox = (await open.boundingBox())!;
  expect(copyBox.y).toBeGreaterThan(sentenceBox.y + sentenceBox.height);
  expect(Math.abs(copyBox.y - openBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(copyBox.height - openBox.height)).toBeLessThanOrEqual(1);
  expect(copyBox.x + copyBox.width).toBeLessThan(openBox.x);

  await open.click();
  await expect(page.getByRole("dialog", { name: "まとめて取り込む" })).toBeVisible();
});

// v1.6.7 (利用者 2026-12-08 13:08 / 13:15 案A): what the guide registers also goes into 今日の3件.

type QaControl = {
  currentConfig: () => {
    projects: Array<{ id: string; name: string; nextStep?: { text: string; generationId?: string } }>;
    today: { items: Array<{ text: string; done: boolean; sourceKey?: string; projectId?: string; sourceGenerationId?: string }> };
    settings: { firstRunDoneAt?: string };
  };
  invokeCalls: Array<{ command: string }>;
};

async function savedConfig(page: Page) {
  return page.evaluate(() =>
    (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );
}

async function saveCount(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
        (call) => call.command === "save_config",
      ).length,
  );
}

async function fill(page: Page, project: string, step: string) {
  if (project) await page.locator("#first-run-project").fill(project);
  if (step) await page.locator("#first-run-step").fill(step);
}

test("5分で始める also puts the Next Step into 今日の3件, and finishing the Timer completes it", async ({ page }) => {
  await openFirstRun(page, { width: 1440, height: 900 });
  const before = await saveCount(page);
  await fill(page, "英語", "英語の動画を1本見る");
  await page.getByRole("button", { name: "5分で始める" }).click();
  await expect(page.locator(".firstRunBand")).toHaveCount(0);

  // One save holds the Project, the 今日の3件 item and the stamp.
  expect(await saveCount(page)).toBe(before + 1);
  const saved = await savedConfig(page);
  const project = saved.projects[0];
  expect(saved.today.items).toHaveLength(1);
  expect(saved.today.items[0]).toMatchObject({
    text: "英語の動画を1本見る",
    done: false,
    sourceKey: `project:${project.id}`,
    projectId: project.id,
    sourceGenerationId: project.nextStep?.generationId,
  });
  await expect(page.locator(".todayEmptyState")).toHaveCount(0);
  await expect(page.locator(".timerDock .timerStateBadge")).toHaveText("実行中");

  // The 5-minute Timer counts for that item.
  await page.clock.fastForward(5 * 60_000 + 1_000);
  const dialog = page.getByRole("dialog", { name: "タイマー満了" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "終わる", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => (await savedConfig(page)).today.items[0]?.done).toBe(true);
});

test("あとで始める with both fields keeps them: Project, Next Step and 今日の3件, no Timer", async ({ page }) => {
  await openFirstRun(page, { width: 1440, height: 900 });
  const before = await saveCount(page);
  await fill(page, "英語", "英語の動画を1本見る");
  await page.getByRole("button", { name: "あとで始める" }).click();
  await expect(page.locator(".firstRunBand")).toHaveCount(0);

  expect(await saveCount(page)).toBe(before + 1);
  const saved = await savedConfig(page);
  expect(saved.projects).toHaveLength(1);
  expect(saved.projects[0]).toMatchObject({ name: "英語", nextStep: { text: "英語の動画を1本見る" } });
  expect(saved.today.items).toHaveLength(1);
  expect(saved.today.items[0]).toMatchObject({
    text: "英語の動画を1本見る",
    done: false,
    sourceKey: `project:${saved.projects[0].id}`,
  });
  expect(saved.settings.firstRunDoneAt).toBeTruthy();
  await expect(page.locator(".timerDock")).toHaveCount(0);
  await expect(page.locator(".todayRow .todayStartButton--short")).toBeVisible();
});

test("あとで始める with a field left empty only closes the guide, as before", async ({ page }) => {
  await openFirstRun(page, { width: 1440, height: 900 });
  await fill(page, "英語", "");
  await page.getByRole("button", { name: "あとで始める" }).click();
  await expect(page.locator(".firstRunBand")).toHaveCount(0);
  const saved = await savedConfig(page);
  expect(saved.projects).toHaveLength(0);
  expect(saved.today.items).toHaveLength(0);
  expect(saved.settings.firstRunDoneAt).toBeTruthy();
});
