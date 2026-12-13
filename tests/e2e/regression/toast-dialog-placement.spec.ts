import { expect, test, type Locator, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// ダイアログを開いている間の通知は上端の中央に出し、ダイアログのボタンに重ならない
// (右下のままだと、幅 1050px 以下で保存の失敗の通知が「キャンセル」を約8秒ふさいでいた)。

type Control = {
  emit: (event: string, payload: unknown) => void;
  setSaveConfigFailure: (value: boolean) => void;
};

const SIZES = [
  { width: 860, height: 560 },
] as const;

async function open(page: Page, size: { width: number; height: number }) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(size);
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.getByRole("button", { name: /辞書を開く/ }).waitFor();
}

async function failSaves(page: Page) {
  await page.evaluate(() =>
    (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__?: Control }).__LIFE_LAUNCHER_VISUAL_QA__!.setSaveConfigFailure(true),
  );
}

/** The element under the centre of the button is the button itself (nothing covers it). */
async function expectClickable(button: Locator, label: string) {
  await expect(button, label).toBeVisible();
  const covered = await button.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return element.contains(hit) ? null : (hit?.closest(".toast")?.className ?? hit?.className ?? "nothing");
  });
  expect(covered, `${label} is covered`).toBeNull();
}

async function expectToastsAtTopCentre(page: Page, label: string) {
  const stack = await page.locator(".toastStack").boundingBox();
  const viewport = page.viewportSize()!;
  expect(stack, label).not.toBeNull();
  expect(Math.abs(stack!.x + stack!.width / 2 - viewport.width / 2), `${label} centred`).toBeLessThanOrEqual(1);
  expect(stack!.y, `${label} at the top`).toBeLessThanOrEqual(13);
}

for (const size of SIZES) {
  const label = `${size.width}x${size.height}`;

  test(`a failed save in Button Registration keeps Add and Cancel clickable (${label})`, async ({ page }) => {
    await open(page, size);
    await page.evaluate(() =>
      (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__?: Control }).__LIFE_LAUNCHER_VISUAL_QA__!.emit(
        "main-shell-drop-result",
        { windowLabel: "main", stage: "drop", paths: ["C:\\PublicDemo\\Samples\\"], url: null, label: null, shellSpecial: null },
      ),
    );
    const dialog = page.getByRole("dialog", { name: "ボタン登録" });
    await dialog.getByRole("textbox", { name: "ラベル" }).fill("保持する項目");
    await failSaves(page);
    await dialog.getByRole("button", { name: "追加" }).click();
    await expect(page.locator(".toast--error")).toBeVisible();
    await expectToastsAtTopCentre(page, label);
    await expectClickable(dialog.getByRole("button", { name: "追加" }), "追加");
    await expectClickable(dialog.getByRole("button", { name: "キャンセル" }), "キャンセル");
  });

  test(`a failed save in Settings keeps Save, Cancel and the close button clickable (${label})`, async ({ page }) => {
    await open(page, size);
    await page.getByRole("button", { name: "設定を開く" }).click();
    const settings = page.getByRole("dialog", { name: "設定" });
    await settings.getByRole("checkbox").first().click();
    await failSaves(page);
    await settings.getByRole("button", { name: "保存" }).click();
    await expect(page.locator(".toast--error").first()).toBeVisible();
    await expectToastsAtTopCentre(page, label);
    await expectClickable(settings.getByRole("button", { name: "保存" }), "保存");
    await expectClickable(settings.getByRole("button", { name: "キャンセル" }), "キャンセル");
    await expectClickable(settings.getByRole("button", { name: "設定を閉じる" }), "設定を閉じる");
  });
}

type ToastSample = { x: number; y: number; width: number; height: number; clientWidth: number };

/**
 * Records where the toast is on every animation frame, from now (a dialog is open) until the dialog
 * has been gone for 30 frames (the close motion ends on animationend, in real time). No fixed sleeps: the page tells
 * when it has seen enough.
 */
async function startToastSampling(page: Page, toastSelector: string) {
  await page.evaluate(
    (selector) => {
      const state = { samples: [] as ToastSample[], done: false };
      (window as Window & { __toastSampling?: typeof state }).__toastSampling = state;
      let framesAfterClose = 0;
      let sawDialog = false;
      const tick = () => {
        const toast = document.querySelector(selector);
        if (toast) {
          const rect = toast.getBoundingClientRect();
          state.samples.push({
            x: rect.x,
            y: rect.y,
            width: rect.width,
            height: rect.height,
            clientWidth: document.documentElement.clientWidth,
          });
        }
        // The dialog counts until it is gone from the page (also during its close motion).
        if (document.querySelector('[role="dialog"]')) sawDialog = true;
        else if (sawDialog) framesAfterClose += 1;
        if (framesAfterClose >= 30) {
          state.done = true;
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    },
    toastSelector,
  );
}

async function toastSamples(page: Page): Promise<ToastSample[]> {
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as Window & { __toastSampling?: { done: boolean } }).__toastSampling?.done,
      ),
    )
    .toBe(true);
  return page.evaluate(
    () =>
      (window as Window & { __toastSampling?: { samples: ToastSample[] } }).__toastSampling!.samples,
  );
}

// V165 PR 4b.1: a notification keeps the place where it first appeared. One that appeared while the
// dialog stayed open stays at the top centre after the dialog closes (it used to jump to the
// bottom right).
test("a toast shown while the dialog stays open does not move when the dialog closes", async ({ page }) => {
  await open(page, SIZES[0]);
  await page.evaluate(() =>
    (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__?: Control }).__LIFE_LAUNCHER_VISUAL_QA__!.emit(
      "main-shell-drop-result",
      { windowLabel: "main", stage: "drop", paths: ["C:\\PublicDemo\\Samples\\"], url: null, label: null, shellSpecial: null },
    ),
  );
  const dialog = page.getByRole("dialog", { name: "ボタン登録" });
  await dialog.getByRole("textbox", { name: "ラベル" }).fill("保持する項目");
  await failSaves(page);
  await dialog.getByRole("button", { name: "追加" }).click();
  const toast = page.locator(".toast--error");
  await expect(toast).toBeVisible();
  await expectToastsAtTopCentre(page, "while open");
  // The toast slides in from 28px to the right. Measure the dialog close
  // from its settled position, including every frame after Cancel.
  await toast.evaluate(async (node) => {
    await Promise.all(node.getAnimations()
      .filter((animation) => animation instanceof CSSAnimation && animation.animationName === "toast-enter")
      .map((animation) => animation.finished));
  });
  const before = (await toast.boundingBox())!;
  await startToastSampling(page, ".toast--error");
  await dialog.getByRole("button", { name: "キャンセル" }).click();
  await expect(dialog).toHaveCount(0);
  // Every frame through the close motion and after it: at the top, centred (the page's scrollbar
  // can come back when the dialog closes, which moves the centre by half its width).
  const samples = await toastSamples(page);
  expect(samples.length).toBeGreaterThan(30);
  for (const sample of samples) {
    expect(Math.abs(sample.y - before.y), "y").toBeLessThanOrEqual(1);
    // Within half a scrollbar of the centre on every frame (it used to jump to the bottom right).
    expect(Math.abs(sample.x + sample.width / 2 - sample.clientWidth / 2), "near the centre").toBeLessThanOrEqual(12);
  }
  await expect(toast).toBeVisible();
  // And it settles exactly in the centre.
  await expect
    .poll(async () => {
      const now = (await toast.boundingBox())!;
      const width = await page.evaluate(() => document.documentElement.clientWidth);
      return Math.abs(now.x + now.width / 2 - width / 2) <= 1 && Math.abs(now.y - before.y) <= 1;
    })
    .toBe(true);
  await expect(page.locator(".toastStack--top .toast--error")).toHaveCount(1);
});

// V165 PR 4b.1 (owner, 2026-12-07): saving closes the dialog in the same moment, so 「…を保存しました」
// appears at the bottom right from the start and stays there (it used to appear at the top centre
// and then jump to the bottom right).
test("a save that closes its dialog shows the toast at the bottom right without moving", async ({ page }) => {
  await open(page, SIZES[0]);
  await page.evaluate(() =>
    (window as Window & { __LIFE_LAUNCHER_VISUAL_QA__?: Control }).__LIFE_LAUNCHER_VISUAL_QA__!.emit(
      "main-shell-drop-result",
      { windowLabel: "main", stage: "drop", paths: ["C:\\PublicDemo\\Samples\\"], url: null, label: null, shellSpecial: null },
    ),
  );
  const dialog = page.getByRole("dialog", { name: "ボタン登録" });
  await dialog.getByRole("textbox", { name: "ラベル" }).fill("新しい項目");
  // Watch from before the click, so the very first frame of the toast counts too.
  await startToastSampling(page, ".toastStack .toast");
  await dialog.getByRole("button", { name: "追加" }).click();
  const toast = page.locator(".toast").first();
  await expect(toast).toBeVisible();
  await expect(page.locator(".toastStack--top")).toHaveCount(0);
  const at = async () => {
    const stack = (await page.locator(".toastStack").boundingBox())!;
    return [Math.round(SIZES[0].width - (stack.x + stack.width)), Math.round(SIZES[0].height - (stack.y + stack.height))];
  };
  expect(await at()).toEqual([18, 18]);
  await expect(dialog).toHaveCount(0);
  const samples = await toastSamples(page);
  expect(samples.length).toBeGreaterThan(0);
  for (const sample of samples) {
    // From its first frame it is in the bottom-right quarter (it used to show at the top centre and
    // then jump). The toast's own entrance motion moves it a little, so not to the pixel here.
    expect(sample.x, "right half").toBeGreaterThan(SIZES[0].width / 2);
    expect(sample.y, "bottom half").toBeGreaterThan(SIZES[0].height / 2);
  }
  expect(await at()).toEqual([18, 18]);
});
