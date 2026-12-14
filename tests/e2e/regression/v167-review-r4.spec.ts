import { expect, test, type Page } from "@playwright/test";
import type { AppConfig, ImportPreviewResponse, LauncherButton } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForStableRects } from "../support/helpers";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V167 R4: wishlist → next step for an item without a project, the import counts, a confirmation
// that saves the latest config, and the sidebar drop that lands where the line was drawn.

type VisualQaControl = {
  currentConfig: () => AppConfig;
  updateConfig: (config: AppConfig) => void;
};

const control = (page: Page) =>
  page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );

async function prepareWishlist(page: Page, fixture: VisualQaFixture) {
  fixture.config.today.items = [];
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.getByRole("tab", { name: /^やりたいこと / }).click();
  await expect(page.locator(".inboxBody")).toBeVisible();
  await page.evaluate(async () => document.fonts.ready);
  await waitForStableRects(page, [".inboxBody"]);
}

async function openPromotion(page: Page, itemId: string) {
  await page.locator(`[data-inbox-id="${itemId}"]`).click({ button: "right" });
  await page.getByRole("menu").getByRole("menuitem", { name: "次の一手にする" }).click();
  const dialog = page.getByRole("dialog", { name: /次の一手を(設定|入れ替える)/ });
  await expect(dialog).toBeVisible();
  return dialog;
}

test("R4-1 an item without a project becomes the next step of the chosen project, with its button and instruction", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.projects[1].nextStep = undefined;
  fixture.config.inbox.push({
    id: "unassigned-with-button",
    text: "未分類でボタン付きのやりたいこと",
    buttonIds: ["sample-editor"],
    instructionPath: "C:\\PublicDemo\\Instructions\\guide.md",
    instructionOpenOnStart: true,
  });
  await prepareWishlist(page, fixture);

  const dialog = await openPromotion(page, "unassigned-with-button");
  await dialog.locator("select").selectOption("sample-stretch");
  const candidate = dialog.getByRole("radio", { name: /未分類でボタン付きのやりたいこと/ });
  await expect(candidate).toHaveAttribute("aria-checked", "true");
  const chips = dialog.locator(".nextStepOpenChip");
  await expect(chips).toHaveCount(2);
  await expect(chips.first()).toContainText("サンプルエディター");

  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toBeHidden();
  const saved = await control(page);
  const stretch = saved.projects.find((project) => project.id === "sample-stretch")!;
  expect(stretch.nextStep).toMatchObject({
    text: "未分類でボタン付きのやりたいこと",
    sourceWishlistId: "unassigned-with-button",
    buttonIds: ["sample-editor"],
    instructionPath: "C:\\PublicDemo\\Instructions\\guide.md",
    instructionOpenOnStart: true,
  });
  expect(saved.inbox.find((item) => item.id === "unassigned-with-button")?.projectId).toBe(
    "sample-stretch",
  );
});

test("R4-1 choosing another wishlist item in the dialog brings its button along", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.inbox = [
    { id: "plain", text: "ボタンなしのやりたいこと", projectId: "sample-learning" },
    {
      id: "with-button",
      text: "ボタン付きのやりたいこと",
      projectId: "sample-learning",
      buttonIds: ["sample-editor"],
    },
  ];
  await prepareWishlist(page, fixture);

  const dialog = await openPromotion(page, "plain");
  await expect(dialog.locator(".nextStepOpenChip")).toHaveCount(0);
  await dialog.getByRole("radio", { name: /ボタン付きのやりたいこと/ }).click();
  const chips = dialog.locator(".nextStepOpenChip");
  await expect(chips).toHaveCount(1);
  await expect(chips.first()).toContainText("サンプルエディター");
});

test("R4-4 deleting a wishlist item after the config changed keeps what was added meanwhile", async ({
  page,
}) => {
  await prepareWishlist(page, createPublicFixture());
  await page.locator('[data-inbox-id="sample-later"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "削除", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "削除しますか？" });
  await expect(dialog).toBeVisible();

  await page.evaluate(() => {
    const qa = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    const config = structuredClone(qa.currentConfig());
    config.inbox.push({ id: "added-outside", text: "確認の間に外から足した項目" });
    qa.updateConfig(config);
  });
  await expect(page.locator('[data-inbox-id="added-outside"]')).toBeVisible();

  await dialog.getByRole("button", { name: "削除", exact: true }).click();
  await expect(dialog).toBeHidden();
  expect((await control(page)).inbox.map((item) => item.id)).toEqual([
    "sample-weekend",
    "added-outside",
  ]);
});

function importPreview(withNewProject: boolean): ImportPreviewResponse {
  return {
    preview: {
      newProjects: withNewProject
        ? [
            {
              key: "p0",
              name: "英語",
              color: "lime",
              goal: "字幕なしで映画を楽しむ",
              nextStep: null,
            },
          ]
        : [],
      existingProjects: [
        {
          key: "p1",
          name: "サンプル学習",
          fillColor: null,
          fillGoal: "小さな一手から理解を深める",
          nextStepAction: "wishlist",
          nextStepReason: null,
          nextStepText: null,
        },
      ],
      nextSteps: [],
      wishes: withNewProject
        ? [{ key: "p0.w0", projectKey: "p0", text: "好きな曲の歌詞を1曲だけ訳す", project: "英語" }]
        : [],
      rejected: [],
      ignored: [],
      merged: [],
      skipped: [],
      counts: {
        newProjects: withNewProject ? 1 : 0,
        existingProjects: 1,
        nextSteps: 0,
        wishes: withNewProject ? 1 : 0,
        rejected: 0,
      },
    },
    fingerprint: "fp-r4",
  };
}

async function openImport(page: Page, response: ImportPreviewResponse) {
  const fixture = createPublicFixture();
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1366, height: 900 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".doNowBand")).toBeVisible();
  await page.evaluate((preview) => {
    const target = window as typeof window & {
      __TAURI_INTERNALS__: {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    };
    const original = target.__TAURI_INTERNALS__.invoke;
    target.__TAURI_INTERNALS__.invoke = async (command, args = {}) =>
      command === "preview_import" ? preview : original(command, args);
  }, response);
  await page.getByRole("button", { name: "次の一手の操作", exact: true }).click();
  await page.getByRole("menuitem", { name: "まとめて取り込む" }).click();
  const dialog = page.getByRole("dialog", { name: "まとめて取り込む" });
  await expect(dialog).toBeVisible();
  await page
    .getByLabel("取り込みのJSON")
    .fill(JSON.stringify({ lifeLauncherImport: 1, projects: [], wishes: [] }));
  await page.clock.runFor(300);
  await expect(dialog.getByText("✓ 読み取りました")).toBeVisible();
  return dialog;
}

test("R4-2 a project that only gets its goal filled in counts as one and can be imported", async ({
  page,
}) => {
  const dialog = await openImport(page, importPreview(false));
  const commit = dialog.locator(".importDialogCommitButton");
  await expect(commit).toHaveText("取り込む(1件)");
  await expect(commit).toBeEnabled();
});

test("R4-2 a new project with every row left out still counts as one, because it is still created", async ({
  page,
}) => {
  const dialog = await openImport(page, importPreview(true));
  const commit = dialog.locator(".importDialogCommitButton");
  await expect(commit).toHaveText("取り込む(2件)");
  await dialog.getByRole("checkbox", { name: "「好きな曲の歌詞を1曲だけ訳す」を取り込む" }).uncheck();
  await expect(commit).toHaveText("取り込む(2件)");
  await expect(commit).toBeEnabled();
});

function sidebarFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  const buttons: LauncherButton[] = ["s1", "s2", "s3"].map((id) => ({
    id,
    label: `並び ${id}`,
    icon: "◇",
    group: "資料",
    showInSidebar: true,
    showInOverlay: true,
    aliases: [],
    actions: [{ type: "open_file", payload: { path: `C:\\PublicDemo\\Grid\\${id}.txt` } }],
  }));
  fixture.config.buttons = buttons;
  fixture.config.dictionaryOrder = buttons.map((button) => button.id);
  return fixture;
}

test("Sidebar previews the new slot and Escape cancels before pointer release", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 640 });
  await installTauriMock(page, sidebarFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  const first = '[data-sidebar-button-id="s1"]';
  const last = '[data-sidebar-button-id="s3"]';
  const rects = await waitForStableRects(page, [first, last]);
  const a = rects[first]!;
  const b = rects[last]!;
  await page.mouse.move(a.x + 20, a.y + 18);
  await page.mouse.down();
  await page.mouse.move(b.x + 20, b.bottom - 5, { steps: 6 });
  await expect(page.locator(".sidebarDragGhost")).toBeVisible();
  const offsets = await page.locator(".sidebarDragGhost, .sidebarGroupDragGhost").evaluate(ghost => {
    const frame = ghost.getBoundingClientRect();
    return Array.from(ghost.children, child => {
      const box = child.getBoundingClientRect();
      return Math.abs(box.y + box.height / 2 - (frame.y + frame.height / 2));
    });
  });
  expect(offsets).toHaveLength(2);
  expect(Math.max(...offsets)).toBeLessThanOrEqual(0.5);
  await expect.poll(async () => Math.abs((await page.locator(first).boundingBox())!.y - b.y)).toBeLessThan(1);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".sidebarDragGhost, .sidebar [data-reordering]")).toHaveCount(0);
  await expect.poll(async () => Math.abs((await page.locator(first).boundingBox())!.y - a.y)).toBeLessThan(1);
  expect((await control(page)).buttons.map(button => button.id)).toEqual(["s1", "s2", "s3"]);
});

const dropCases = [
  { from: "s3", to: "s1", half: "upper", expected: ["s3", "s1", "s2"] },
  { from: "s3", to: "s1", half: "lower", expected: ["s1", "s3", "s2"] },
  { from: "s1", to: "s3", half: "lower", expected: ["s2", "s3", "s1"] },
  { from: "s1", to: "s3", half: "upper", expected: ["s2", "s1", "s3"] },
] as const;

for (const { from, to, half, expected } of dropCases) {
  test(`R4-9 ${from} dropped on the ${half} half of ${to} goes where the line is drawn`, async ({
    page,
  }) => {
    await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
    await page.setViewportSize({ width: 1000, height: 640 });
    await installTauriMock(page, sidebarFixture(), "main");
    await page.goto("/");
    await waitForBundledFonts(page);
    await page.addStyleTag({
      content: "*,*::before,*::after{animation:none!important;transition:none!important}",
    });
    const fromSelector = `[data-sidebar-button-id="${from}"]`;
    const toSelector = `[data-sidebar-button-id="${to}"]`;
    const source = (await waitForStableRects(page, [fromSelector]))[fromSelector]!;

    await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
    await page.mouse.down();
    await page.mouse.move(source.x + source.width / 2 + 12, source.y + source.height / 2, {
      steps: 2,
    });
    // The lifted button leaves the list, so the target is measured after the drag has started.
    const target = (await waitForStableRects(page, [toSelector]))[toSelector]!;
    const pointY = half === "upper" ? target.y + target.height * 0.25 : target.y + target.height * 0.75;
    await page.mouse.move(target.x + target.width / 2, pointY, { steps: 5 });
    const indicator = page.locator(".sidebarDropIndicator");
    await expect(indicator).toHaveCount(1);
    const lineTop = await indicator.evaluate((element) => Number.parseFloat(element.style.top));
    const expectedTop = half === "upper" ? target.y - 1 : target.y + target.height + 1;
    expect(Math.abs(lineTop - expectedTop)).toBeLessThan(1);
    await page.mouse.up();

    await expect
      .poll(async () =>
        (await control(page)).buttons.filter((button) => button.group === "資料").map((button) => button.id),
      )
      .toEqual(expected);
  });
}
