import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { CLIP_POST_URL, sampleClips } from "../support/clipFixtures";

// v1.8.0 C3: taking an X post link into a collection from the link field.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const NEW_LINK = "https://x.com/neiro_memo_demo/status/201?s=20";
const BIG_VIDEO_LINK = "https://x.com/kenban_demo/status/202";
const LOCKED_LINK = "https://x.com/locked_demo/status/203";

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  };
};

function importFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  const [first, video] = sampleClips();
  fixture.clipCollections = { [READING]: { items: sampleClips().slice(0, 3), modifiedAt: 1 } };
  fixture.clipImports = {
    [NEW_LINK]: {
      status: "added",
      item: {
        ...first,
        id: "x-201",
        favorite: false,
        url: CLIP_POST_URL("neiro_memo_demo", "201"),
        post: { ...first.post!, id: "201", segments: [{ kind: "text", text: "新しく取り込んだポスト" }] },
      },
    },
    [BIG_VIDEO_LINK]: {
      status: "added",
      skippedVideoBytes: 150 * 1024 * 1024,
      item: {
        ...video,
        id: "x-202",
        url: BIG_VIDEO_LINK,
        post: {
          ...video.post!,
          id: "202",
          media: video.post!.media.map((media) => ({ ...media, file: undefined })),
        },
      },
    },
    [LOCKED_LINK]: {
      status: "failed",
      item: {
        id: "x-203",
        kind: "link",
        url: LOCKED_LINK,
        savedAt: "2026-08-13T00:00:00Z",
        favorite: false,
        failure: "取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)",
      },
    },
  };
  return fixture;
}

async function openCollection(page: Page, fixture = importFixture()) {
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCard").first()).toBeVisible();
}

const field = (page: Page) => page.getByRole("textbox", { name: "ポストや記事のリンク" });
// v1.8.0 G3: a result is the app's toast (the newest one); only a running step is in the
// viewer's status line.
const status = (page: Page) => page.locator(".toastStack .toast strong").last();
const cardIds = (page: Page) =>
  page.locator(".clipCard").evaluateAll((cards) =>
    cards.map((element) => element.getAttribute("data-clip-id")),
  );
const invokes = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter((call) => call.command === name)
        .map((call) => call.args),
    command,
  );

async function removeClip(page: Page, id: string) {
  const card = page.locator(`.clipCard[data-clip-id="${id}"]`);
  await card.getByRole("button", { name: /の操作$/ }).click();
  await page.getByRole("menuitem", { name: "このクリップ集から消す" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "消す", exact: true }).click();
  await expect(card).toHaveCount(0);
  await page.mouse.move(0, 0);
}

for (const delay of [0, 5600]) {
  test(`reimport during Undo preserves the original clip and media (delay ${delay}ms)`, async ({ page }) => {
    const fixture = importFixture();
    const item = sampleClips()[1]!;
    const link = item.url + "?s=20";
    fixture.clipImports![link] = { status: "added", item };
    fixture.clipImportDelayMs = delay;
    await openCollection(page, fixture);
    const card = page.locator('.clipCard[data-clip-id="x-102"]');
    await removeClip(page, item.id);
    await field(page).fill(link);
    await field(page).press("Enter");
    await expect.poll(() => invokes(page, "import_clip")).toHaveLength(1);
    await page.clock.runFor(delay + 6000);
    await expect(card).toHaveCount(1);
    await expect(page.locator(".toastAction")).toHaveCount(0);
    expect(await invokes(page, "edit_clip_collection")).toHaveLength(0);
    await page.getByRole("button", { name: "手順書を再読み込み", exact: true }).click();
    await expect.poll(() => cardIds(page)).toEqual(["x-101", "x-102", "x-103"]);
  });
}

test("an automatic paste revives only its own clip, leaving a different Undo available", async ({ page }) => {
  const fixture = importFixture();
  const item = sampleClips()[1]!;
  fixture.clipCollections![READING]!.autoImport = true;
  fixture.clipImports![item.url] = { status: "added", item };
  await openCollection(page, fixture);
  await removeClip(page, "x-103");
  await removeClip(page, item.id);
  await field(page).evaluate((el, url) => {
    const data = new DataTransfer();
    data.setData("text/plain", url);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, item.url);
  await expect.poll(() => cardIds(page)).toEqual(["x-101", "x-102"]);
  await expect(page.locator(".toastAction")).toHaveCount(1);
  await page.locator(".toastAction").click();
  await page.clock.runFor(6000);
  expect(await cardIds(page)).toEqual(["x-101", "x-102", "x-103"]);
  expect(await invokes(page, "edit_clip_collection")).toHaveLength(0);
});

test("a bulk import preserves a clip awaiting removal", async ({ page }) => {
  const fixture = importFixture();
  const item = sampleClips()[1]!;
  fixture.clipImports![item.url] = { status: "added", item };
  await openCollection(page, fixture);
  await removeClip(page, item.id);
  await field(page).fill(NEW_LINK + "\n" + item.url);
  await field(page).press("Enter");
  await page.getByRole("dialog").getByRole("button", { name: "取り込む" }).click();
  await expect(page.locator(".clipBulk")).toContainText("1 / 2");
  await page.clock.runFor(6500);
  await expect.poll(() => cardIds(page)).toEqual(["x-201", "x-101", "x-102", "x-103"]);
  expect(await invokes(page, "edit_clip_collection")).toHaveLength(0);
});

test("an import waits for an already submitted removal", async ({ page }) => {
  const fixture = importFixture();
  const item = sampleClips()[1]!;
  fixture.clipImports![item.url] = { status: "added", item };
  await openCollection(page, fixture);
  await page.evaluate(() => {
    const api = (window as unknown as { __TAURI_INTERNALS__: {
      invoke: (cmd: string, args: Record<string, unknown>) => Promise<unknown>;
    } }).__TAURI_INTERNALS__;
    const invoke = api.invoke;
    api.invoke = async (cmd, args) => {
      if (cmd === "edit_clip_collection") {
        await new Promise(resolve => window.setTimeout(resolve, 3000)); // simulated-latency
      }
      return invoke(cmd, args);
    };
  });
  await removeClip(page, item.id);
  await page.clock.runFor(5700);
  await expect(page.locator(".toastAction")).toHaveCount(0);
  await field(page).fill(item.url);
  await field(page).press("Enter");
  await expect(field(page)).toBeDisabled();
  expect(await invokes(page, "import_clip")).toHaveLength(0);
  await page.clock.runFor(3500);
  await expect.poll(() => cardIds(page)).toEqual(["x-102", "x-101", "x-103"]);
  expect(await invokes(page, "edit_clip_collection")).toHaveLength(1);
  expect(await invokes(page, "import_clip")).toHaveLength(1);
});

test("v1.8.0 C3 a pasted post link is taken in at the top, and the field empties", async ({
  page,
}) => {
  await openCollection(page);
  await field(page).fill(`見て ${NEW_LINK}。`);
  await page.getByRole("button", { name: "取り込む", exact: true }).click();
  await expect(status(page)).toHaveText("取り込みました");
  expect(await cardIds(page)).toEqual(["x-201", "x-101", "x-102", "x-103"]);
  await expect(page.locator('.clipCard[data-clip-id="x-201"]')).toHaveClass(/clipCard--flash/);
  await expect(field(page)).toHaveValue("");
  expect(await invokes(page, "import_clip")).toEqual([
    { path: READING, url: NEW_LINK, replace: false, allowLargeVideo: false },
  ]);
});

test("v1.8.0 C3 Enter takes the link; a saved one is shown instead of taken twice", async ({
  page,
}) => {
  await openCollection(page);
  await field(page).fill(NEW_LINK);
  await field(page).press("Enter");
  await expect(status(page)).toHaveText("取り込みました");
  await page.getByRole("searchbox", { name: "クリップ集の中を検索" }).fill("ボイシング");
  await field(page).fill(NEW_LINK);
  await field(page).press("Enter");
  await expect(status(page)).toHaveText("すでに保存しています");
  await expect(page.getByRole("searchbox", { name: "クリップ集の中を検索" })).toHaveValue("");
  await expect(page.locator(".clipCard")).toHaveCount(4);
  await expect(page.locator('.clipCard[data-clip-id="x-201"]')).toHaveClass(/clipCard--flash/);
});

test("v1.8.0 C3 no link keeps the field and says why", async ({
  page,
}) => {
  await openCollection(page);
  await expect(page.getByRole("button", { name: "取り込む", exact: true })).toHaveClass(/clipImportButton--empty/);
  // Looks unavailable but still answers (Playwright waits for aria-disabled buttons; force it).
  await page.getByRole("button", { name: "取り込む", exact: true }).click({ force: true });
  await expect(status(page)).toHaveText("リンクが見つかりません");
  await field(page).fill("ただの文");
  await field(page).press("Enter");
  await expect(status(page)).toHaveText("リンクが見つかりません");
  await expect(field(page)).toHaveValue("ただの文");
});

test("v1.8.0 C3 a post that cannot be read stays as a link card", async ({ page }) => {
  await openCollection(page);
  await field(page).fill(LOCKED_LINK);
  await field(page).press("Enter");
  await expect(status(page)).toHaveText("取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)");
  await expect(page.locator('.clipCard[data-clip-id="x-203"]')).toContainText("元のリンクを開く");
});

test("v1.8.0 C3 videos over 100MB are asked about, and saved only when chosen", async ({
  page,
}) => {
  await openCollection(page);
  await field(page).fill(BIG_VIDEO_LINK);
  await field(page).press("Enter");
  // v1.8.1 X6: the question is the title; the size and what is kept are in the message.
  const dialog = page.getByRole("dialog", { name: "動画を保存しますか？" });
  await expect(dialog).toContainText(
    "動画は合わせて 150.0 MB あります。保存しない時は、静止画と元のポストへのリンクだけを残します。",
  );
  // v1.8.1 X6 (利用者 2026-12-12「このアプリの色と合ってない」): the app's green for the choice.
  await expect(dialog.getByRole("button", { name: "保存する" })).toHaveClass(/confirmDialogButton--normal/);
  await expect(dialog.getByRole("button", { name: "保存する" })).toHaveCSS("color", "rgb(111, 207, 151)");
  const card = page.locator('.clipCard[data-clip-id="x-202"]');
  await expect(card.getByRole("button", { name: "元のポストで見る" })).toBeVisible();
  await dialog.getByRole("button", { name: "保存する" }).click();
  await expect(status(page)).toHaveText("動画を保存しました");
  expect(await invokes(page, "save_clip_videos")).toEqual([{ path: READING, id: "x-202" }]);
  await expect(card.locator("video")).toHaveAttribute("src", /x-202-saved\.mp4/);
});

test("v1.8.0 C3 「もう一度取り込む」 takes a saved clip again in its place", async ({ page }) => {
  await openCollection(page);
  await field(page).fill(LOCKED_LINK);
  await field(page).press("Enter");
  await expect(page.locator('.clipCard[data-clip-id="x-203"]')).toBeVisible();
  await page.locator('.clipCard[data-clip-id="x-203"]').click({ button: "right" });
  await page.getByRole("menuitem", { name: "もう一度取り込む" }).click();
  await expect(status(page)).toHaveText("取り込み直しました");
  expect((await invokes(page, "import_clip")).at(-1)).toEqual({
    path: READING,
    url: LOCKED_LINK,
    replace: true,
    allowLargeVideo: false,
  });
  expect(await cardIds(page)).toEqual(["x-203", "x-101", "x-102", "x-103"]);
});
