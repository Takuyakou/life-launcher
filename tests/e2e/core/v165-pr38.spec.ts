import { expect, test, type Page } from "@playwright/test";
import {
  createFullTodayFixture,
  createPublicFixture,
  FIXTURE_NOW,
  type VisualQaFixture,
} from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V165 PR 3.8: five small fixes the owner asked for.
// 1 「タスクを初期化」 beside the software reset (keeps the sidebar, dictionary, settings, records).
// 2 The dictionary fades in when it is shown (Windows already fades it out on hide).
// 3 The dictionary page tabs move their chosen look like the settings tabs.
// 4 The records tabs: the chosen look (with its accent line) visibly slides to the new tab.
// 5 The idle mini shows the Do Now step and can start it.

type QaControl = {
  emit: (event: string, payload?: unknown) => void;
  invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
};

const qa = (page: Page, event: string, payload?: unknown) =>
  page.evaluate(
    ([name, body]) =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__.emit(
        name as string,
        body,
      ),
    [event, payload] as const,
  );

const calls = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__
        .invokeCalls,
  );

async function open(
  page: Page,
  fixture: VisualQaFixture,
  label: string,
  route = "/",
  viewport = { width: 1280, height: 800 },
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(viewport);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await installTauriMock(page, fixture, label);
  await page.goto(route);
  await waitForBundledFonts(page);
}

/** Samples the element's left edge and whether it is drawn, every frame, until stopped. */
async function sampleFace(page: Page, key: string, selector: string) {
  await page.evaluate(
    ({ sampleKey, sel }) => {
      const state = { frames: [] as Array<{ left: number; drawn: boolean; line: boolean }>, on: true };
      (window as unknown as Record<string, typeof state>)[sampleKey] = state;
      const tick = () => {
        const face = document.querySelector<HTMLElement>(sel);
        if (face) {
          const style = getComputedStyle(face);
          state.frames.push({
            left: face.getBoundingClientRect().left,
            drawn:
              style.visibility !== "hidden" &&
              style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
              style.backgroundColor !== "transparent",
            line: getComputedStyle(face, "::after").content !== "none",
          });
        }
        if (state.on) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    { sampleKey: key, sel: selector },
  );
}

async function readFace(page: Page, key: string) {
  return page.evaluate((sampleKey) => {
    const state = (window as unknown as Record<string, { frames: unknown[]; on: boolean }>)[
      sampleKey
    ];
    state.on = false;
    return state.frames as Array<{ left: number; drawn: boolean; line: boolean }>;
  }, key);
}

// ---------------------------------------------------------------------------------------------
// 1 「タスクを初期化」

function resetFixture(backupFolder: string | null = "C:\\PublicDemo\\Backups") {
  const fixture = createFullTodayFixture();
  fixture.config.settings.backupFolder = backupFolder;
  return fixture;
}

async function openReset(page: Page, fixture: VisualQaFixture) {
  await open(page, fixture, "main");
  await page.getByRole("button", { name: "設定を開く" }).click();
  await page.getByRole("tab", { name: "メンテナンス" }).click();
  return page.getByRole("region", { name: "初期化" });
}

test("V165-PR3.8 1 タスクを初期化 sits beside the software reset and says what it keeps", async ({
  page,
}) => {
  const reset = await openReset(page, resetFixture());
  await expect(reset.getByRole("button")).toHaveText(["タスクを初期化", "ソフトウェアリセット"]);
  await expect(reset).toContainText(
    "プロジェクト・次の一手・今日の3件・勝利条件・やりたいことを消します。サイドバーのボタン・辞書・設定・記録は残ります。",
  );
  await expect(reset).toContainText("Life Launcherを初回起動時の状態へ戻します。");
});

test("V165-PR3.8 1 タスクを初期化 backs up, then empties the tasks and keeps the rest", async ({
  page,
}) => {
  const fixture = resetFixture();
  const buttonsBefore = fixture.config.buttons.map((button) => button.id);
  const reset = await openReset(page, fixture);
  await reset.getByRole("button", { name: "タスクを初期化" }).click();

  const dialog = page.getByRole("dialog", { name: "タスクを初期化しますか？" });
  await expect(dialog).toContainText("サイドバーのボタン・辞書・設定・記録は残ります。");
  await expect(dialog.getByRole("button", { name: "キャンセル" })).toBeFocused();
  await dialog.getByRole("button", { name: "タスクを初期化", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".toast").last()).toContainText("タスクを初期化しました");

  const log = await calls(page);
  const backupAt = log.findIndex((call) => call.command === "create_software_reset_backup");
  const saves = log
    .map((call, index) => ({ call, index }))
    .filter(({ call }) => call.command === "save_config");
  expect(backupAt).toBeGreaterThanOrEqual(0);
  const last = saves.at(-1)!;
  expect(last.index).toBeGreaterThan(backupAt);
  const saved = last.call.args.config as VisualQaFixture["config"];
  expect(saved.projects).toEqual([]);
  expect(saved.inbox).toEqual([]);
  expect(saved.sourceCompletions).toEqual([]);
  expect(saved.today.items).toEqual([]);
  expect(saved.today.victory).toEqual({ text: "", done: false });
  expect(saved.today.date).toBe(fixture.config.today.date);
  // Kept: the sidebar buttons, the dictionary and the settings (no first-run guide comes back).
  expect(saved.buttons.map((button) => button.id)).toEqual(buttonsBefore);
  expect(saved.groups).toEqual(fixture.config.groups);
  expect(saved.overlayPages).toEqual(fixture.config.overlayPages);
  expect(saved.dictionaryOrder).toEqual(fixture.config.dictionaryOrder);
  expect(saved.settings).toEqual(fixture.config.settings);
  // No session or note is touched.
  expect(
    log.some((call) => /session|note/i.test(call.command) && /delete|clear|reset/i.test(call.command)),
  ).toBe(false);
});

test("V165-PR3.8 1 タスクを初期化 asks for a backup folder first and stops when none is chosen", async ({
  page,
}) => {
  const fixture = resetFixture(null);
  const reset = await openReset(page, fixture);
  await reset.getByRole("button", { name: "タスクを初期化" }).click();
  const dialog = page.getByRole("dialog", { name: "タスクを初期化しますか？" });
  await dialog.getByRole("button", { name: "タスクを初期化", exact: true }).click();
  await expect(page.locator(".toast").last()).toContainText("バックアップ保存先を選択してください");
  const log = await calls(page);
  expect(log.some((call) => call.command === "select_backup_folder")).toBe(true);
  expect(log.some((call) => call.command === "create_software_reset_backup")).toBe(false);
  expect(log.some((call) => call.command === "save_config")).toBe(false);
});

test("V165-PR3.8 1 タスクを初期化 waits for a running timer to end", async ({ page }) => {
  await open(page, resetFixture(), "main");
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".timerDock .timerControls button:first-child")).toBeVisible();
  await page.getByRole("button", { name: "設定を開く" }).click();
  await page.getByRole("tab", { name: "メンテナンス" }).click();
  await page
    .getByRole("region", { name: "初期化" })
    .getByRole("button", { name: "タスクを初期化" })
    .click();
  await expect(page.locator(".toast").last()).toContainText(
    "実行中のタイマーを終了してから初期化してください。",
  );
  await expect(page.getByRole("dialog", { name: "タスクを初期化しますか？" })).toHaveCount(0);
});

// ---------------------------------------------------------------------------------------------
// 2 The dictionary fades in when it is shown

test("V165-PR3.8 2 the dictionary waits faded after a hide and fades in on the next show", async ({
  page,
}) => {
  await open(page, createFullTodayFixture(), "dictionary", "/?view=dictionary", {
    width: 1000,
    height: 640,
  });
  const shell = page.locator(".dictionaryWindowShell");
  await expect(shell).toHaveAttribute("data-presence", "shown");

  await qa(page, "dictionary-hidden");
  await expect(shell).toHaveAttribute("data-presence", "resting");
  await expect(shell).toHaveCSS("opacity", "0");

  await qa(page, "dictionary-shown");
  await expect(shell).toHaveAttribute("data-presence", "entering");
  expect(
    await shell.evaluate((node) => node.getAnimations().map((a) => (a as CSSAnimation).animationName)),
  ).toContain("dictionary-window-enter");
  await expect(shell).toHaveAttribute("data-presence", "shown");
  await expect(shell).toHaveCSS("opacity", "1");
});

test("V165-PR3.8 2 the main window's dim behind the dictionary fades in", async ({ page }) => {
  await open(page, createFullTodayFixture(), "main");
  await qa(page, "dictionary-visibility-changed", true);
  const scrim = page.locator(".dictionaryMainScrim");
  await expect(scrim).toBeVisible();
  expect(
    await scrim.evaluate((node) => node.getAnimations().map((a) => (a as CSSAnimation).animationName)),
  ).toContain("ui-backdrop-enter");
});

// ---------------------------------------------------------------------------------------------
// 3 / 4 Tabs that slide like the settings tabs

test("V165-PR3.8 3 the dictionary page tabs slide the chosen look to the new tab", async ({
  page,
}) => {
  await open(page, createFullTodayFixture(), "dictionary", "/?view=dictionary", {
    width: 1000,
    height: 640,
  });
  const tabs = page.locator(".dictionaryPageTabs [role='tab']");
  await expect(tabs.nth(2)).toBeVisible();
  const face = page.locator(".dictionaryPageTabFace");
  await expect(face).toHaveCount(1);
  // At rest the chosen tab draws its own look; the face is not drawn.
  await expect(face).toHaveCSS("visibility", "hidden");

  const from = (await tabs.nth(0).boundingBox())!;
  const to = (await tabs.nth(2).boundingBox())!;
  await sampleFace(page, "dictFace", ".dictionaryPageTabFace");
  await tabs.nth(2).click();
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect(face).toHaveCSS("visibility", "hidden");
  const frames = await readFace(page, "dictFace");
  const between = frames.filter(
    (frame) => frame.drawn && frame.left > from.x + 4 && frame.left < to.x - 4,
  );
  expect(between.length, JSON.stringify(frames.slice(0, 12))).toBeGreaterThan(0);
});

test("V165-PR3.8 4 the records tabs slide the chosen look and its accent line to the new tab", async ({
  page,
}) => {
  await open(page, createFullTodayFixture(), "main");
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  const tabs = page.locator(".recordsTab");
  await expect(tabs.nth(2)).toBeVisible();
  const from = (await tabs.nth(0).boundingBox())!;
  const to = (await tabs.nth(2).boundingBox())!;

  await sampleFace(page, "recFace", ".recordsTabFace");
  // The pointer stays on the tab it clicked: the slide used to vanish under it.
  await tabs.nth(2).click();
  await expect(tabs.nth(2)).toHaveAttribute("aria-selected", "true");
  await expect
    .poll(async () => (await page.locator(".recordsTabFace").boundingBox())?.x ?? 0)
    .toBeCloseTo(to.x, 0);
  const frames = await readFace(page, "recFace");
  const between = frames.filter(
    (frame) => frame.drawn && frame.line && frame.left > from.x + 4 && frame.left < to.x - 4,
  );
  expect(between.length, JSON.stringify(frames.slice(0, 12))).toBeGreaterThan(0);
  // The chosen tab no longer draws a line of its own; the one line is on the face.
  expect(
    await tabs.nth(2).evaluate((node) => getComputedStyle(node, "::after").content),
  ).toBe("none");
  const last = frames.at(-1)!;
  expect(last.drawn && last.line).toBe(true);
});

// ---------------------------------------------------------------------------------------------
// 5 The idle mini shows the Do Now step

const READY = {
  kind: "ready",
  projectId: "sample-learning",
  projectName: "サンプル学習",
  projectColorId: "blue",
  actionText: "資料を1ページ読む",
  shortMinutes: 5,
} as const;

test("V165-PR3.8 5 the idle mini shows the Do Now step in the running layout", async ({ page }) => {
  await open(page, createFullTodayFixture(), "life-launcher-mini", "/?view=mini", {
    width: 340,
    height: 120,
  });
  // Until the main window answers, the old quiet line stays.
  await expect(page.locator(".miniQuietText")).toHaveText("開始ボタンから計測できます");

  await qa(page, "mini-do-now-snapshot", READY);
  const panel = page.locator(".timerPanel--mini");
  await expect(panel).toHaveClass(/timerPanel--idleStep/);
  await expect(panel).toHaveAttribute("data-project-color", "blue");
  await expect(panel.locator(".projectIdentityName")).toHaveText("サンプル学習");
  await expect(panel.locator(".timerClock--idle")).toHaveText("05:00");
  await expect(panel.locator(".timerActionText")).toHaveText("資料を1ページ読む");
  const start = panel.getByRole("button", { name: "5分で始める" });
  await expect(start).toHaveText("5分");
  await expect(panel.getByRole("button", { name: "タイマーを大きく表示" })).toBeVisible();
  // The same rows as the running mini: the top row and the bottom row sit where they do then.
  const top = (await panel.locator(".miniRow--top").boundingBox())!;
  const bottom = (await panel.locator(".miniRow--bottom").boundingBox())!;
  expect(top.y).toBeLessThan(bottom.y);

  await start.click();
  const command = (await calls(page)).filter(
    (call) => call.command === "plugin:event|emit" && call.args.event === "mini-timer-command",
  );
  expect(command.at(-1)?.args.payload).toEqual({
    action: "startDoNow",
    projectId: "sample-learning",
  });

  await qa(page, "mini-do-now-snapshot", { kind: "none" });
  await expect(page.locator(".miniQuietText")).toHaveText("今やる一手はありません");
  await expect(panel).not.toHaveAttribute("data-project-color");
  await qa(page, "mini-do-now-snapshot", { kind: "hold" });
  await expect(page.locator(".miniQuietText")).toHaveText("次の一手はメイン画面で選べます");
});

test("V165-PR3.8 5 the main window sends the Do Now step and starts it from the mini", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  await open(page, fixture, "main");
  await expect(page.locator(".doNowStartPrimary")).toBeVisible();
  const project = fixture.config.projects[0];
  await expect
    .poll(async () => {
      const sent = (await calls(page)).filter(
        (call) => call.command === "plugin:event|emit" && call.args.event === "mini-do-now-snapshot",
      );
      return sent.at(-1)?.args.payload as { kind: string; projectId?: string } | undefined;
    })
    .toMatchObject({ kind: "ready", projectId: project.id });

  // A command for another Project (an old snapshot) does nothing.
  await qa(page, "mini-timer-command", { action: "startDoNow", projectId: "not-shown" });
  await expect(page.locator(".timerDock .timerControls button:first-child")).toHaveCount(0);

  await qa(page, "mini-timer-command", { action: "startDoNow", projectId: project.id });
  await expect(page.locator(".timerDock .timerControls button:first-child")).toBeVisible();
});
