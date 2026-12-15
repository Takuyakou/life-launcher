import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

type InvokeCall = { command: string; args: Record<string, unknown> };

type VisualQaControl = {
  invokeCalls: InvokeCall[];
  currentConfig: () => AppConfig;
  emit: (event: string, payload?: unknown) => void;
  setSaveConfigFailure: (failed: boolean) => void;
  setReapplyDashboardSettingsFailure: (failed: boolean) => void;
  updateConfig: (config: AppConfig) => void;
  releasePendingConfigSave?: () => void;
  setLoadSaveBlocked?: (blocked: boolean) => void;
};

type TauriRuntime = {
  invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
};

async function prepare(
  page: Page,
  fixture: VisualQaFixture = createPublicFixture(),
  route = "/",
  windowLabel = "main",
) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1440, height: 900 });
  await installTauriMock(page, fixture, windowLabel);
  await page.goto(route);
  await expect(page.locator("main, [role=main]").first()).toBeVisible();
}

async function currentConfig(page: Page): Promise<AppConfig> {
  return page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );
}

async function saveConfigCount(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      (
        window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
      ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter((call) => call.command === "save_config")
        .length,
  );
}

async function setSaveFailure(page: Page, failed: boolean) {
  await page.evaluate(
    (value) =>
      (
        window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
      ).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(value),
    failed,
  );
}

async function delayNextConfigSave(page: Page) {
  await page.evaluate(() => {
    const runtime = (window as Window & { __TAURI_INTERNALS__: TauriRuntime }).__TAURI_INTERNALS__;
    const control = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    const originalInvoke = runtime.invoke.bind(runtime);
    let release: (() => void) | null = null;
    runtime.invoke = async (command, args = {}) => {
      if (command === "save_config") {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return originalInvoke(command, args);
    };
    control.releasePendingConfigSave = () => {
      const pending = release;
      release = null;
      pending?.();
    };
  });
}

async function openProjectEditor(page: Page, projectId: string) {
  await page
    .locator(`[data-project-id="${projectId}"] .nextStepProjectRegion`)
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "プロジェクトを編集" }).click();
  return page.getByRole("dialog", { name: "プロジェクトを編集" });
}

async function openNextStepSetter(page: Page, projectId: string) {
  await page
    .locator(`[data-project-id="${projectId}"]`)
    .getByRole("button", { name: "次の一手を設定" })
    .click();
  return page.getByRole("dialog", { name: "次の一手を設定" });
}

async function openWishlistSection(page: Page) {
  const disclosure = page.locator(".wishlistTab");
  if ((await disclosure.getAttribute("aria-selected")) !== "true") {
    await disclosure.click();
  }
  await expect(page.locator(".inboxBody")).toBeVisible();
}

test("Phase 8.1 creates metadata-only Projects once and keeps a pending save modal open", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  const initialCount = fixture.config.projects.length;
  await prepare(page, fixture);
  await page.getByRole("button", { name: "プロジェクトを追加", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "プロジェクトを追加" });
  await expect(dialog.getByRole("textbox", { name: "プロジェクト名" })).toBeFocused();
  await expect(dialog.getByRole("textbox", { name: "行動" })).toHaveCount(0);
  await dialog.getByRole("textbox", { name: "プロジェクト名" }).fill("契約確認プロジェクト");
  await dialog.getByRole("textbox", { name: "目標（任意）" }).fill("入口を分離する");
  await delayNextConfigSave(page);

  const beforeSaves = await saveConfigCount(page);
  await dialog
    .getByRole("button", { name: "プロジェクトを追加", exact: true })
    .evaluate((button) => {
      button.click();
      button.click();
    });
  await expect(dialog.getByRole("button", { name: "保存しています…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page
    .locator(".modalBackdrop")
    .filter({ has: dialog })
    .click({ position: { x: 2, y: 2 } });
  await expect(dialog).toBeVisible();

  await page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.releasePendingConfigSave?.(),
  );
  await expect(dialog).toHaveCount(0);
  expect(await saveConfigCount(page)).toBe(beforeSaves + 1);
  const projects = (await currentConfig(page)).projects;
  expect(projects).toHaveLength(initialCount + 1);
  expect(projects.at(-1)).toMatchObject({
    name: "契約確認プロジェクト",
    northStar: "入口を分離する",
  });
  expect(projects.at(-1)?.nextStep).toBeUndefined();
});

test("Phase 8.1 Project save failure rolls back and leaves the draft available", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  const initialProjects = structuredClone(fixture.config.projects);
  await prepare(page, fixture);
  await page.getByRole("button", { name: "プロジェクトを追加", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "プロジェクトを追加" });
  await dialog.getByRole("textbox", { name: "プロジェクト名" }).fill("保存失敗プロジェクト");
  await setSaveFailure(page, true);
  await dialog.getByRole("button", { name: "プロジェクトを追加", exact: true }).click();

  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox", { name: "プロジェクト名" })).toHaveValue(
    "保存失敗プロジェクト",
  );
  expect((await currentConfig(page)).projects).toEqual(initialProjects);
  await setSaveFailure(page, false);
});

test("Phase 8.1 Project metadata edit clears optional values without touching NextStep", async ({
  page,
}) => {
  await prepare(page);
  const before = (await currentConfig(page)).projects.find(
    (project) => project.id === "sample-learning",
  );
  const dialog = await openProjectEditor(page, "sample-learning");
  await dialog.getByRole("textbox", { name: "目標（任意）" }).fill("");
  await dialog.getByRole("checkbox", { name: "今週の重点にする" }).uncheck();
  await dialog.getByRole("radio", { name: "ローズ" }).click();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();

  const after = (await currentConfig(page)).projects.find(
    (project) => project.id === "sample-learning",
  );
  expect(after?.northStar).toBeUndefined();
  expect(after?.weeklyFocus).toBeUndefined();
  expect(after?.colorId).toBe("rose");
  expect(after?.nextStep).toEqual(before?.nextStep);
});

test("Phase 8.1 resolves pending legacy execution settings only after a successful choice", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.projects.push(
    {
      id: "legacy-inherit",
      name: "旧設定を引き継ぐ",
      colorId: "violet",
      legacyNextStepSettings: {
        buttonIds: ["sample-editor"],
        defaultTimerMinutes: 41,
        shortTimerMinutes: 8,
        startNoteTemplate: "旧テンプレート",
        instructionPath: "C:\\PublicDemo\\Instructions\\notes.txt",
        instructionOpenOnStart: false,
      },
    },
    {
      id: "legacy-discard",
      name: "旧設定を破棄する",
      colorId: "cyan",
      legacyNextStepSettings: {
        buttonIds: ["sample-documents"],
        defaultTimerMinutes: 55,
        shortTimerMinutes: 9,
        startNoteTemplate: "破棄対象",
      },
    },
  );
  await prepare(page, fixture);

  let dialog = await openNextStepSetter(page, "legacy-inherit");
  await dialog.getByRole("tab", { name: "＋ 新しく入力" }).click();
  await dialog.getByRole("button", { name: "引き継ぐ" }).click();
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await page.getByRole("button", { name: "破棄して閉じる" }).click();
  const pendingAfterCancel = (await currentConfig(page)).projects.find(
    (project) => project.id === "legacy-inherit",
  );
  expect(pendingAfterCancel?.nextStep).toBeUndefined();
  expect(pendingAfterCancel?.legacyNextStepSettings).toMatchObject({
    defaultTimerMinutes: 41,
  });

  dialog = await openNextStepSetter(page, "legacy-inherit");
  await dialog.getByRole("tab", { name: "＋ 新しく入力" }).click();
  await dialog.getByRole("button", { name: "引き継ぐ" }).click();
  await expect(dialog.locator(".nextStepOpenChip", { hasText: "サンプルエディター" })).toHaveCount(1);
  await expect(dialog.getByRole("spinbutton", { name: "通常タイマー分数" })).toHaveValue("41");
  await expect(dialog.getByRole("spinbutton", { name: "短時間タイマー分数" })).toHaveValue("8");
  await dialog.getByRole("textbox", { name: "行動" }).fill("旧設定から始める");
  await setSaveFailure(page, true);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  await expect(dialog).toBeVisible();
  expect(
    (await currentConfig(page)).projects.find((project) => project.id === "legacy-inherit")
      ?.nextStep,
  ).toBeUndefined();
  await setSaveFailure(page, false);
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  expect(
    (await currentConfig(page)).projects.find((project) => project.id === "legacy-inherit"),
  ).toMatchObject({
    legacyNextStepSettings: undefined,
    nextStep: {
      text: "旧設定から始める",
      buttonIds: ["sample-editor"],
      defaultTimerMinutes: 41,
      shortTimerMinutes: 8,
      startNoteTemplate: "旧テンプレート",
      instructionPath: "C:\\PublicDemo\\Instructions\\notes.txt",
      instructionOpenOnStart: false,
    },
  });

  dialog = await openNextStepSetter(page, "legacy-discard");
  await dialog.getByRole("tab", { name: "＋ 新しく入力" }).click();
  await dialog.getByRole("button", { name: "破棄して全体設定を使う" }).click();
  await dialog.getByRole("textbox", { name: "行動" }).fill("全体設定から始める");
  await dialog.getByRole("button", { name: "保存", exact: true }).click();
  const discarded = (await currentConfig(page)).projects.find(
    (project) => project.id === "legacy-discard",
  );
  expect(discarded?.legacyNextStepSettings).toBeUndefined();
  expect(discarded?.nextStep).toMatchObject({ text: "全体設定から始める", buttonIds: [] });
  expect(discarded?.nextStep?.defaultTimerMinutes).toBeUndefined();
  expect(discarded?.nextStep?.shortTimerMinutes).toBeUndefined();
  expect(discarded?.nextStep?.startNoteTemplate).toBeUndefined();
});

test("Phase 8.1 Wishlist promotion starts from a reset execution package", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.today.items = [];
  const todayBefore = structuredClone(fixture.config.today);
  await prepare(page, fixture);
  await openWishlistSection(page);
  await page.locator('[data-inbox-id="sample-weekend"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手にする" }).click();
  const dialog = page.getByRole("dialog", { name: "次の一手を入れ替える" });

  await expect(dialog.getByRole("textbox", { name: "行動" })).toHaveCount(0);
  await expect(dialog.getByRole("radio", { name: "週末に試すアイデア" })).toHaveAttribute(
    "aria-checked",
    "true",
  );
  await expect(dialog.locator(".nextStepOpenChip")).toHaveCount(0);
  await expect(dialog.getByRole("spinbutton", { name: "通常タイマー分数" })).toHaveValue("");
  await expect(dialog.getByRole("spinbutton", { name: "短時間タイマー分数" })).toHaveValue("");
  await expect(dialog.getByRole("checkbox", { name: "開始時に手順書を開く" })).toBeDisabled();
  await dialog.getByRole("button", { name: "やりたいことへ戻す" }).click();
  await dialog.getByRole("button", { name: "保存", exact: true }).click();

  const config = await currentConfig(page);
  const promoted = config.projects.find((project) => project.id === "sample-learning")?.nextStep;
  expect(promoted).toMatchObject({
    text: "週末に試すアイデア",
    buttonIds: [],
    sourceWishlistId: "sample-weekend",
  });
  expect(promoted?.trigger).toBeUndefined();
  expect(promoted?.instructionPath).toBeUndefined();
  expect(promoted?.defaultTimerMinutes).toBeUndefined();
  expect(promoted?.shortTimerMinutes).toBeUndefined();
  expect(config.inbox.map((item) => item.id)).toEqual([
    "sample-later",
    "sample-weekend",
    expect.any(String),
  ]);
  expect(config.inbox.at(-1)).toMatchObject({
    text: "資料を1ページ読む",
    projectId: "sample-learning",
  });
  expect(config.sourceCompletions).toEqual([]);
  expect(config.today).toEqual(todayBefore);
  const nativeCalls = await page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter((call) =>
      ["execute_actions", "record_session"].includes(call.command),
    ),
  );
  expect(nativeCalls).toEqual([]);
  await expect(page.locator('[data-inbox-id="sample-weekend"] .wishlistNextStepStatus')).toHaveText("✓ 次の一手に設定済み");
  await page.reload();
  await expect(page.locator('.nextStepCard[data-project-id="sample-learning"]')).toContainText("週末に試すアイデア");
  const reloaded = await currentConfig(page);
  expect(reloaded.projects[0].nextStep).toEqual(promoted);
  expect(reloaded.inbox.at(-1)).toEqual(config.inbox.at(-1));
});

test("Phase 8.1 instruction linking persists, excludes empty Projects, and rejects a stale NextStep", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.projects.push({
    id: "metadata-only",
    name: "次の一手なし",
    colorId: "slate",
  });
  fixture.config.today.items = [];
  await prepare(page, fixture, "/?view=instruction", "life-launcher-instruction");
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  await root.getByRole("button", { name: "Instructionsを展開する" }).click();
  let notes = page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: "notes.txt" });
  await notes.click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手に紐づける" }).click();
  let dialog = page.getByRole("dialog", { name: "次の一手に手順書を紐づける" });
  const select = dialog.getByRole("combobox", { name: "紐づけ先" });
  await expect(dialog.locator(".instructionProjectLinkSourceCard")).toContainText("notes.txt");
  await expect(select.locator("option")).toHaveText([
    "サンプル学習 — 資料を1ページ読む",
    "ストレッチ — 5分だけ体を動かす",
  ]);
  await expect(select.locator('option[value="metadata-only"]')).toHaveCount(0);
  await expect(dialog.locator(".instructionProjectLinkPreview")).toHaveAttribute(
    "data-project-color",
    "blue",
  );
  const beforeSelection = await saveConfigCount(page);
  await select.selectOption("sample-stretch");
  await expect(dialog.locator(".instructionProjectLinkPreview")).toHaveAttribute(
    "data-project-color",
    "green",
  );
  expect(await saveConfigCount(page)).toBe(beforeSelection);
  await select.selectOption("sample-learning");
  await expect(dialog.locator(".instructionProjectLinkFooter").getByRole("button")).toHaveText([
    "紐づける",
    "キャンセル",
  ]);
  await dialog.getByRole("button", { name: "紐づける" }).click();
  expect(
    (await currentConfig(page)).projects.find((project) => project.id === "sample-learning")
      ?.nextStep,
  ).toMatchObject({
    instructionPath: "C:\\PublicDemo\\Instructions\\notes.txt",
    instructionOpenOnStart: true,
  });

  await page.reload();
  const reloadedRoot = page.locator('.instructionTreeRow[aria-level="1"]').first();
  if ((await reloadedRoot.getAttribute("aria-expanded")) !== "true") {
    await reloadedRoot.getByRole("button", { name: "Instructionsを展開する" }).click();
  }
  notes = page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: "notes.txt" });
  await notes.click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手に紐づける" }).click();
  dialog = page.getByRole("dialog", { name: "次の一手に手順書を紐づける" });
  await expect(dialog.getByRole("combobox", { name: "紐づけ先" })).toHaveValue("sample-learning");
  await dialog.getByRole("combobox", { name: "紐づけ先" }).selectOption("sample-stretch");
  const beforeStaleSave = await saveConfigCount(page);
  await page.evaluate(() => {
    const control = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    const config = control.currentConfig();
    control.updateConfig({
      ...config,
      projects: config.projects.map((project) =>
        project.id === "sample-stretch" ? { ...project, nextStep: undefined } : project,
      ),
    });
  });
  await dialog.getByRole("button", { name: "紐づける" }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("alert")).toContainText("選択した次の一手が見つかりません");
  expect(await saveConfigCount(page)).toBe(beforeStaleSave);
});

test("Phase 8.1 instruction linking explains when Source Lock leaves no candidates", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.today.items.push({
    text: "5分だけ体を動かす",
    done: false,
    sourceKey: "project:sample-stretch",
    projectId: "sample-stretch",
  });
  await prepare(page, fixture, "/?view=instruction", "life-launcher-instruction");
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  await root.getByRole("button", { name: "Instructionsを展開する" }).click();
  const notes = page
    .locator('.instructionTreeRow[aria-level="2"]')
    .filter({ hasText: "notes.txt" });
  await notes.click({ button: "right" });
  await page.getByRole("menuitem", { name: "次の一手に紐づける" }).click();

  const dialog = page.getByRole("dialog", { name: "次の一手に手順書を紐づける" });
  await expect(dialog.getByText("紐づけられる「次の一手」がありません。")).toBeVisible();
  await expect(
    dialog.getByText("先にプロジェクトの「次の一手」を設定してください。"),
  ).toBeVisible();
  await expect(dialog.getByRole("combobox", { name: "紐づけ先" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "紐づける" })).toBeDisabled();
});

test("Phase 8.1 reload and restore both clear a recovered saveBlocked state", async ({ page }) => {
  await prepare(page);
  await page.evaluate(() => {
    const runtime = (window as Window & { __TAURI_INTERNALS__: TauriRuntime }).__TAURI_INTERNALS__;
    const control = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    const originalInvoke = runtime.invoke.bind(runtime);
    let blocked = false;
    runtime.invoke = async (command, args = {}) => {
      if (command === "select_backup_zip") return "C:\\PublicDemo\\Backups\\restore.zip";
      if (command === "restore_backup") {
        blocked = false;
        const response = (await originalInvoke("load_config", {})) as Record<string, unknown>;
        return { ...response, saveBlocked: false, error: null };
      }
      const response = await originalInvoke(command, args);
      if (command !== "load_config") return response;
      return {
        ...(response as Record<string, unknown>),
        saveBlocked: blocked,
        error: blocked ? "設定ファイルを読み込めません" : null,
      };
    };
    control.setLoadSaveBlocked = (value) => {
      blocked = value;
      control.emit("config-changed");
    };
  });

  await page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.setLoadSaveBlocked?.(true),
  );
  await expect(page.locator(".banner")).toContainText("設定ファイルを読み込めません");
  await page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.setLoadSaveBlocked?.(false),
  );
  await expect(page.locator(".banner")).toHaveCount(0);
  await page.getByRole("button", { name: "プロジェクトを追加", exact: true }).click();
  let dialog = page.getByRole("dialog", { name: "プロジェクトを追加" });
  await dialog.getByRole("textbox", { name: "プロジェクト名" }).fill("再読込後に保存");
  await dialog.getByRole("button", { name: "プロジェクトを追加", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.setLoadSaveBlocked?.(true),
  );
  await expect(page.locator(".banner")).toBeVisible();
  await page.getByRole("button", { name: "設定を開く" }).click();
  const settings = page.getByRole("dialog", { name: "設定" });
  await settings.getByRole("tab", { name: "バックアップ" }).click();
  await settings.getByRole("button", { name: "バックアップから復元", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "バックアップから復元しますか？" });
  await confirm.getByRole("button", { name: "復元する" }).click();
  await expect(settings).toHaveCount(0);

  await page.getByRole("button", { name: "プロジェクトを追加", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "プロジェクトを追加" });
  await dialog.getByRole("textbox", { name: "プロジェクト名" }).fill("復元後に保存");
  await dialog.getByRole("button", { name: "プロジェクトを追加", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect((await currentConfig(page)).projects.map((project) => project.name)).toEqual(
    expect.arrayContaining(["再読込後に保存", "復元後に保存"]),
  );
});

for (const changeFolder of [false, true]) {
  test(`restore reports its own daily backup failure once (change folder: ${changeFolder})`, async ({ page }) => {
    await prepare(page);
    const backupCalls = () => page.evaluate(() =>
      (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl })
        .__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(c => c.command === "run_daily_backup").length,
    );
    await expect.poll(backupCalls).toBe(1);
    await page.evaluate((changeFolder) => {
      const runtime = (window as Window & { __TAURI_INTERNALS__: TauriRuntime }).__TAURI_INTERNALS__;
      const invoke = runtime.invoke.bind(runtime);
      runtime.invoke = async (command, args = {}) => {
        if (command === "select_backup_zip") return "C:\\PublicDemo\\Backups\\restore.zip";
        if (command === "restore_backup") {
          const loaded = structuredClone(await invoke("load_config", {})) as { config: AppConfig };
          if (changeFolder) loaded.config.settings.backupFolder = "C:\\PublicDemo\\Offline";
          return { ...loaded, backupError: "保存先が見つかりません" };
        }
        return invoke(command, args);
      };
    }, changeFolder);
    await page.getByRole("button", { name: "設定を開く" }).click();
    const settings = page.getByRole("dialog", { name: "設定" });
    await settings.getByRole("tab", { name: "バックアップ" }).click();
    await settings.getByRole("button", { name: "バックアップから復元", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "バックアップから復元しますか？" });
    await confirm.getByRole("button", { name: "復元する" }).click();
    await expect(settings).toHaveCount(0);
    await expect(page.locator(".toast--warn")).toHaveText(
      "バックアップから復元しましたが、復元後の自動バックアップに失敗しました（保存先が見つかりません）",
    );
    await expect(page.locator(".toast--error")).toHaveCount(0);
    await page.clock.runFor(2000);
    expect(await backupCalls()).toBe(1);
  });
}

test("backup restore completes and remains retryable when shortcut registration fails", async ({
  page,
}) => {
  await prepare(page);
  await page.evaluate(() => {
    const runtime = (window as Window & { __TAURI_INTERNALS__: TauriRuntime }).__TAURI_INTERNALS__;
    const control = (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl })
      .__LIFE_LAUNCHER_VISUAL_QA__;
    const originalInvoke = runtime.invoke.bind(runtime);
    runtime.invoke = async (command, args = {}) => {
      if (command === "select_backup_zip") return "C:\\PublicDemo\\Backups\\restore.zip";
      if (command === "restore_backup") {
        control.invokeCalls.push({ command, args });
        return originalInvoke("load_config", {});
      }
      return originalInvoke(command, args);
    };
    control.setReapplyDashboardSettingsFailure(true);
  });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    await page.getByRole("button", { name: "設定を開く" }).click();
    const settings = page.getByRole("dialog", { name: "設定" });
    await settings.getByRole("tab", { name: "バックアップ" }).click();
    await settings.getByRole("button", { name: "バックアップから復元", exact: true }).click();
    const confirm = page.getByRole("dialog", { name: "バックアップから復元しますか？" });
    await confirm.getByRole("button", { name: "復元する" }).click();
    await expect(confirm).toHaveCount(0);
    await expect(settings).toHaveCount(0);
    await expect(page.locator(".toast--warn").last()).toContainText(
      "バックアップから復元しましたが、ショートカットを登録できません",
    );
    await expect(page.locator(".toast--error")).toHaveCount(0);
  }

  const commands = await page.evaluate(() =>
    (
      window as Window & { __LIFE_LAUNCHER_VISUAL_QA__: VisualQaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.map(({ command }) => command),
  );
  expect(commands.filter((command) => command === "restore_backup")).toHaveLength(2);
  expect(commands.filter((command) => command === "suspend_dashboard_shortcuts")).toHaveLength(2);
  expect(commands.filter((command) => command === "reapply_dashboard_settings")).toHaveLength(2);
});
