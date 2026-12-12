import { expect, test, type Page } from "@playwright/test";
import {
  bookPagePng,
  createPublicFixture,
  FIXTURE_NOW,
  type VisualQaFixture,
} from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { sampleClips } from "../support/clipFixtures";

// v1.8.0 C6: 「AI に渡す形でコピー」 (PDFs on the clipboard), the collection's 「…」 menu,
// 「動画を消して静止画だけ残す」, the size in the eyebrow and the icons of the tree's menu.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const PNG = Buffer.from(bookPagePng(48, 27, [70, 90, 120]), "base64");

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  };
  __copied?: string[];
};

async function openCollection(page: Page, change?: (fixture: VisualQaFixture) => void) {
  const fixture = createPublicFixture();
  fixture.instructionExtraEntries = [
    { name: "Reading.clips", path: READING, kind: "file", extension: "clips", modifiedAt: 1, readOnly: false },
  ];
  fixture.clipCollections = { [READING]: { items: sampleClips(), modifiedAt: 1 } };
  change?.(fixture);
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.route("http://asset.localhost/**", (route) =>
    route.request().url().endsWith(".png")
      ? route.fulfill({ status: 200, contentType: "image/png", body: PNG })
      : route.fulfill({ status: 404, body: "" }),
  );
  await page.addInitScript(() => {
    const target = window as unknown as { __copied: string[] };
    target.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void target.__copied.push(text) },
    });
  });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCard").first()).toBeVisible();
}

const card = (page: Page, id: string) => page.locator(`.clipCard[data-clip-id="${id}"]`);
const notice = (page: Page) => page.locator(".clipBulk");
// v1.8.0 G3: a result is the app's toast (the newest one); only a running step is in the
// viewer's status line.
const status = (page: Page) => page.locator(".toastStack .toast strong").last();
const invokes = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter((call) => call.command === name)
        .map((call) => call.args),
    command,
  );
async function cardMenu(page: Page, id: string) {
  await card(page, id).click({ button: "right", position: { x: 40, y: 20 } });
  return page.getByRole("menu");
}
async function moreMenu(page: Page) {
  await page.getByRole("button", { name: "クリップ集の操作" }).click();
  return page.getByRole("menu", { name: "クリップ集の操作" });
}

test("v1.8.0 C6 a card's menu puts the clip on the clipboard as a PDF; the menu opens or removes the copy", async ({
  page,
}) => {
  await openCollection(page);
  let menu = await cardMenu(page, "x-101");
  // v1.8.0 G3: nothing copied yet, so nothing to open or remove.
  await expect(menu.getByRole("menuitem", { name: "コピー先を開く" })).toBeDisabled();
  await expect(menu.getByRole("menuitem", { name: "AI に渡す形でコピーした物を消す" })).toBeDisabled();
  await menu.getByRole("menuitem", { name: "AI に渡す形でコピー", exact: true }).click();
  // v1.8.0 G3: the app's toast tells it; there is no result box.
  await expect(status(page)).toHaveText("AI に渡す形でコピーしました(PDF 1 個)。チャット欄で Ctrl+V");
  await expect(notice(page)).toHaveCount(0);
  expect(await invokes(page, "copy_clips_for_ai")).toEqual([{ path: READING, ids: ["x-101"] }]);
  expect(await invokes(page, "reveal_clip_pdf")).toEqual([]);

  const file = "C:\\PublicDemo\\Temp\\Life Launcher\\clips-pdf\\1\\Reading - 1件.pdf";
  menu = await cardMenu(page, "x-101");
  await menu.getByRole("menuitem", { name: "コピー先を開く" }).click();
  await expect.poll(() => invokes(page, "reveal_clip_pdf")).toEqual([{ path: file }]);
  expect(await invokes(page, "clip_ai_copy_exists")).toContainEqual({ path: file });

  menu = await cardMenu(page, "x-101");
  const remove = menu.getByRole("menuitem", { name: "AI に渡す形でコピーした物を消す" });
  await expect(remove).toHaveClass(/contextMenuDanger/);
  await remove.click();
  await expect.poll(() => invokes(page, "remove_clip_ai_copy")).toEqual([{ path: file }]);
  await expect(status(page)).toHaveText("AI に渡す形のコピーを消しました");
  // The clip itself stays; the copy is forgotten.
  await expect(card(page, "x-101")).toBeVisible();
  menu = await cardMenu(page, "x-101");
  await expect(menu.getByRole("menuitem", { name: "コピー先を開く" })).toBeDisabled();
});

test("v1.8.0 C6 when the clipboard refuses, the PDF's place opens; a failure is said", async ({
  page,
}) => {
  await openCollection(page, (fixture) => {
    fixture.clipPdf = "clipboard";
  });
  await (await cardMenu(page, "x-102")).getByRole("menuitem", { name: "AI に渡す形でコピー", exact: true }).click();
  await expect(status(page)).toContainText("クリップボードに入れられなかったので、PDF の場所を開きました");
  await expect.poll(async () => (await invokes(page, "reveal_clip_pdf")).length).toBe(1);
});

test("v1.8.0 C6 a PDF that cannot be made is said in the status line", async ({ page }) => {
  await openCollection(page, (fixture) => {
    fixture.clipPdf = "error";
  });
  await (await cardMenu(page, "x-101")).getByRole("menuitem", { name: "AI に渡す形でコピー", exact: true }).click();
  await expect(status(page)).toContainText("PDF を作れません");
});

test("v1.8.0 C6 the 「…」 menu copies what is shown, in its order, as PDF or as text", async ({
  page,
}) => {
  await openCollection(page, (fixture) => {
    fixture.clipPdf = "split";
  });
  const all = sampleClips().map((item) => item.id);
  let menu = await moreMenu(page);
  await expect(menu.getByRole("menuitem")).toHaveText([
    `表示中の ${all.length} 件を AI に渡す形でコピー`,
    `表示中の ${all.length} 件を AI に渡す形でコピー(動画も)`,
    `表示中の ${all.length} 件のテキストだけコピー`,
    "保存した場所を開く",
    "返信をまとめて取り込む(ブックマーク)",
    "X の記事・長いポストの全文を取り込む(ブックマーク)",
  ]);
  await menu.getByRole("menuitem", { name: `表示中の ${all.length} 件を AI に渡す形でコピー`, exact: true }).click();
  await expect(status(page)).toHaveText("AI に渡す形でコピーしました(PDF 2 個)。チャット欄で Ctrl+V");
  const [call] = await invokes(page, "copy_clips_for_ai");
  expect(call).toEqual({ path: READING, ids: all });

  await page.getByRole("button", { name: /^お気に入り \d+$/ }).click();
  menu = await moreMenu(page);
  await menu.getByRole("menuitem", { name: "表示中の 1 件のテキストだけコピー" }).click();
  await expect(status(page)).toHaveText("1 件のテキストをコピーしました(Markdown)");
  const copied = await page.evaluate(() => (window as unknown as QaWindow).__copied ?? []);
  expect(copied.at(-1)).toContain("元のポスト: https://x.com/neiro_memo_demo/status/101");

  await page.getByRole("button", { name: /^すべて/ }).click();
  menu = await moreMenu(page);
  await menu.getByRole("menuitem", { name: `表示中の ${all.length} 件のテキストだけコピー` }).click();
  const text = (await page.evaluate(() => (window as unknown as QaWindow).__copied ?? [])).at(-1) ?? "";
  expect(text.split("\n---\n").length).toBe(all.length);

  menu = await moreMenu(page);
  await menu.getByRole("menuitem", { name: "保存した場所を開く" }).click();
  await expect.poll(() => invokes(page, "open_instruction_folder")).toContainEqual({ path: READING });

  menu = await moreMenu(page);
  await menu.getByRole("menuitem", { name: "返信をまとめて取り込む(ブックマーク)" }).click();
  const dialog = page.getByRole("dialog", { name: "返信をまとめて取り込む(ブックマーク)" });
  await dialog.getByRole("button", { name: "ブックマーク用にコピー" }).click();
  await expect(status(page)).toContainText("コピーしました。ブラウザで新しいブックマーク");
  const last = (await page.evaluate(() => (window as unknown as QaWindow).__copied ?? [])).at(-1);
  expect(last?.startsWith("javascript:")).toBe(true);
});

test("v1.8.0 C6 a saved video can be dropped, keeping its first frame", async ({ page }) => {
  await openCollection(page);
  const photoOnly = await cardMenu(page, "x-101");
  await expect(photoOnly.getByRole("menuitem", { name: "動画を消して静止画だけ残す" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  const menu = await cardMenu(page, "x-102");
  await menu.getByRole("menuitem", { name: "動画を消して静止画だけ残す" }).click();
  const dialog = page.getByRole("dialog", { name: "動画を消して静止画だけ残しますか？" });
  await expect(dialog).toContainText("ごみ箱へ移し、静止画と元のポストへのリンクを残します");
  // v1.8.1 X6: files go to the recycle bin, so it is drawn as 「クリップ集から消す」.
  await expect(dialog.getByRole("button", { name: "動画を消す" })).toHaveClass(/confirmDialogButton--danger/);
  await dialog.getByRole("button", { name: "動画を消す" }).click();
  await expect(status(page)).toHaveText("動画を消して、静止画を残しました");
  expect(await invokes(page, "edit_clip_collection")).toEqual([
    { path: READING, edit: { type: "dropVideo", id: "x-102" } },
  ]);
  await expect(card(page, "x-102")).toContainText("動画は保存していません");
  const again = await cardMenu(page, "x-102");
  await expect(again.getByRole("menuitem", { name: "動画を消して静止画だけ残す" })).toHaveCount(0);
  await page.keyboard.press("Escape");

  // A GIF in a quoted post counts too.
  const quoted = await cardMenu(page, "x-103");
  await expect(quoted.getByRole("menuitem", { name: "動画を消して静止画だけ残す" })).toHaveCount(1);
});

test("v1.8.0 C6 the eyebrow shows how many clips and how much they take", async ({ page }) => {
  await openCollection(page);
  const eyebrow = page.locator(".instructionHeaderEyebrow");
  await expect(eyebrow).toHaveText(new RegExp(`^クリップ集 · ${sampleClips().length} 件 · \\d+ KB$`));
  const before = (await eyebrow.textContent()) ?? "";
  const menu = await cardMenu(page, "x-102");
  await menu.getByRole("menuitem", { name: "このクリップ集から消す" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "消す" }).click();
  await expect(eyebrow).toContainText(`${sampleClips().length - 1} 件`);
  expect(await eyebrow.textContent()).not.toBe(before);
});

test("v1.8.0 C6 every item of the tree's menu has an icon in its color", async ({ page }) => {
  await openCollection(page);
  const root = page.locator(".instructionTreeRow").first();
  if ((await root.getAttribute("aria-expanded")) !== "true") await root.click();
  await root.click({ button: "right" });
  const menu = page.getByRole("menu", { name: "手順書操作" });
  const items = menu.getByRole("menuitem");
  const count = await items.count();
  expect(count).toBeGreaterThan(3);
  for (let index = 0; index < count; index += 1) {
    await expect(items.nth(index).locator(".instructionContextMenuIcon")).toHaveCount(1);
  }
  await expect(
    menu.getByRole("menuitem", { name: "新しいクリップ集" }).locator("svg"),
  ).toHaveCSS("color", "rgb(111, 207, 143)");
  await expect(menu.getByRole("menuitem", { name: "新しい手順書" }).locator("svg")).toHaveCSS(
    "color",
    "rgb(155, 140, 245)",
  );
  const unregister = menu.getByRole("menuitem", { name: "登録を解除" });
  await expect(unregister.locator("svg")).toHaveCSS("color", "rgb(255, 170, 164)");
  await page.keyboard.press("Escape");

  await page
    .locator(".instructionTreeRow", { has: page.locator(".instructionTreeName", { hasText: /^Reading\.clips$/ }) })
    .click({ button: "right" });
  const fileItems = page.getByRole("menu", { name: "手順書操作" }).getByRole("menuitem");
  const fileCount = await fileItems.count();
  for (let index = 0; index < fileCount; index += 1) {
    await expect(fileItems.nth(index).locator(".instructionContextMenuIcon")).toHaveCount(1);
  }
});
