import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { CLIP_POST_URL, sampleClips } from "../support/clipFixtures";

// v1.8.0 T1 (利用者 2026-12-12「手順書の枠の通知をトーストで統一」「秒数はデフォよりマイナス 1 で
// 3 秒統一」): every notice of the instruction viewer is the app's toast. It goes after 3 seconds;
// a failure stays until its × is pressed; a running step stays until its result replaces it.
// What is seen on the screen is not told.

const ROOT = "C:\\PublicDemo\\Instructions";
const GUIDE = `${ROOT}\\guide.md`;
const READING = `${ROOT}\\Reading.clips`;
const NEW_POST = CLIP_POST_URL("kakiko_demo", "207");

function fixture(): VisualQaFixture {
  const value = createPublicFixture();
  value.instructionExtraEntries = [
    { name: "Reading.clips", path: READING, kind: "file", extension: "clips", modifiedAt: 1, readOnly: false },
  ];
  value.clipCollections = { [READING]: { items: sampleClips(), modifiedAt: 1 } };
  const first = sampleClips()[0]!;
  value.clipImports = {
    [NEW_POST]: { status: "added", item: { ...first, id: "x-207", url: NEW_POST, favorite: false } },
  };
  value.clipImportDelayMs = 2_000;
  value.instructionWriteFailure = "書けない";
  return value;
}

async function open(page: Page, path: string) {
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async () => undefined },
    });
  });
  await page.route("http://asset.localhost/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: Buffer.alloc(0) }),
  );
  await installTauriMock(page, fixture(), "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(path)}`);
  await waitForBundledFonts(page);
}

const toasts = (page: Page) => page.locator(".toastStack .toast:not(.toast--leaving)");

test("v1.8.0 T1 saving a document is a toast that goes after 3 seconds; discarding is not told", async ({
  page,
}) => {
  await open(page, GUIDE);
  await page.getByRole("button", { name: "手順書を編集" }).click();
  const editor = page.getByRole("textbox", { name: "guide.mdを編集" });
  await editor.fill("# 書き直した手順");
  await page.locator(".instructionEditorToolbar").getByRole("button", { name: "保存", exact: true }).click();
  await expect(toasts(page)).toHaveText(["手順書を保存しました"]);
  // The status line under the document is gone.
  await expect(page.locator(".instructionContentPane [role='status']")).toHaveCount(0);
  await page.clock.runFor(2_700);
  await expect(toasts(page)).toHaveCount(1);
  await page.clock.runFor(600);
  await expect(toasts(page)).toHaveCount(0);

  // Discarding closes the editor (seen), so nothing is told.
  await page.getByRole("button", { name: "手順書を編集" }).click();
  await editor.fill("消す下書き");
  await page.locator(".instructionEditorToolbar").getByRole("button", { name: "破棄" }).click();
  await expect(page.getByRole("button", { name: "手順書を編集" })).toBeVisible();
  await expect(toasts(page)).toHaveCount(0);
});

test("v1.8.0 T1 a failure is a red toast that stays until its × is pressed", async ({ page }) => {
  await open(page, GUIDE);
  await page.getByRole("button", { name: "手順書を編集" }).click();
  await page.getByRole("textbox", { name: "guide.mdを編集" }).fill("書けない文");
  await page.locator(".instructionEditorToolbar").getByRole("button", { name: "保存", exact: true }).click();
  const failure = page.locator(".toastStack .toast--error");
  await expect(failure).toContainText("手順書を保存できません: 書き込めませんでした");
  await page.clock.runFor(20_000);
  await expect(failure).toHaveCount(1);
  await failure.getByRole("button", { name: "通知を閉じる" }).click();
  await expect(failure).toHaveCount(0);
});

test("v1.8.0 T1 a clip collection's running step becomes its result in one toast", async ({ page }) => {
  await open(page, READING);
  await expect(page.locator(".clipCollection")).toBeVisible();
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).fill(NEW_POST);
  await page.getByRole("textbox", { name: "ポストや記事のリンク" }).press("Enter");
  await expect(toasts(page)).toHaveText(["取り込んでいます…"]);
  // A running step does not go by itself.
  await page.clock.runFor(1_500);
  await expect(toasts(page)).toHaveText(["取り込んでいます…"]);
  await page.clock.runFor(600);
  // The same toast turns into the result (no second toast), and goes after 3 seconds.
  await expect(toasts(page)).toHaveText(["取り込みました"]);
  await page.clock.runFor(2_700);
  await expect(toasts(page)).toHaveCount(1);
  await page.clock.runFor(600);
  await expect(toasts(page)).toHaveCount(0);
});

test("v1.8.0 T1 the tree's notices are toasts too (no box at the bottom of the tree)", async ({
  page,
}) => {
  await open(page, READING);
  await page.getByRole("button", { name: "クリップ集の操作" }).click();
  await page.getByRole("menuitem", { name: "返信をまとめて取り込む(ブックマーク)" }).click();
  await page.getByRole("button", { name: "ブックマーク用にコピー" }).click();
  await expect(toasts(page)).toHaveCount(1);
  await expect(page.locator(".instructionTreeStatus")).toHaveCount(0);
  await page.clock.runFor(3_300);
  await expect(toasts(page)).toHaveCount(0);
});
