import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { CLIP_POST_URL, sampleClips } from "../support/clipFixtures";

// v1.8.0 C5: many links at once (paste, file, drop), the 「自動」 switch, picking up after a
// closed viewer, replies hanging under their post, and the replies bookmarklet.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const A = CLIP_POST_URL("neiro_memo_demo", "301");
const B = CLIP_POST_URL("kenban_demo", "302");
const LOCKED = CLIP_POST_URL("locked_demo", "303");
const REPLY = CLIP_POST_URL("kenban_demo", "304");

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
    emit: (event: string, payload?: unknown) => void;
  };
  __copied?: string[];
};

function bulkFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.instructionExtraEntries = [
    { name: "Reading.clips", path: READING, kind: "file", extension: "clips", modifiedAt: 1, readOnly: false },
  ];
  const [first, video] = sampleClips();
  fixture.clipCollections = { [READING]: { items: [first], modifiedAt: 1 } };
  const post = (id: string, url: string, text: string) => ({
    ...first,
    id: `x-${id}`,
    url,
    favorite: false,
    post: { ...first.post!, id, replyTo: undefined, media: [], segments: [{ kind: "text" as const, text }] },
  });
  fixture.clipImports = {
    [A]: { status: "added", item: post("301", A, "まとめて 1") },
    [B]: {
      status: "added",
      skippedVideoBytes: 120 * 1024 * 1024,
      item: {
        ...video,
        id: "x-302",
        url: B,
        post: {
          ...video.post!,
          id: "302",
          media: video.post!.media.map((media) => ({ ...media, file: undefined })),
        },
      },
    },
    [LOCKED]: {
      status: "failed",
      item: {
        id: "x-303",
        kind: "link",
        url: LOCKED,
        savedAt: "2026-08-13T00:00:00Z",
        favorite: false,
        failure: "取り込めませんでした(鍵付き・削除済み・年齢制限などの可能性)",
      },
    },
    [REPLY]: {
      status: "added",
      item: {
        ...post("304", REPLY, "その曲線、試してみます"),
        post: {
          ...post("304", REPLY, "その曲線、試してみます").post,
          author: { name: "鍵盤れんしゅう帳", screenName: "kenban_demo", verified: false },
          createdAt: "2026-08-12T13:00:00Z",
          replyTo: { id: "101", screenName: "neiro_memo_demo" },
        },
      },
    },
  };
  fixture.linkFiles = { "C:\\PublicDemo\\links.txt": `${A}\n${B}\n` };
  return fixture;
}

async function openCollection(page: Page, queue?: string[]) {
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.addInitScript(() => {
    const target = window as unknown as { __copied: string[] };
    target.__copied = [];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text: string) => void target.__copied.push(text) },
    });
  });
  if (queue) {
    await page.addInitScript(
      ([key, links]) => window.localStorage.setItem(key, JSON.stringify(links)),
      [`life-launcher-clip-queue:${READING.toLocaleLowerCase()}`, queue] as const,
    );
  }
  await installTauriMock(page, bulkFixture(), "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCollection")).toBeVisible();
}

const field = (page: Page) => page.getByRole("textbox", { name: "ポストや記事のリンク" });
// v1.8.0 G3: a result is the app's toast (the newest one); only a running step is in the
// viewer's status line.
const status = (page: Page) => page.locator(".toastStack .toast strong").last();
const cardIds = (page: Page) =>
  page.locator(".clipList > .clipCard").evaluateAll((cards) =>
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
async function paste(page: Page, text: string) {
  await field(page).focus();
  await page.evaluate((value) => {
    const target = document.querySelector("textarea.clipLinkField");
    const data = new DataTransfer();
    data.setData("text/plain", value);
    target?.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test("v1.8.0 C5 several links are counted first, then taken one a second, with the result after", async ({
  page,
}) => {
  await openCollection(page);
  await field(page).fill(`${A}\n${LOCKED}\n${B}`);
  await field(page).press("Enter");
  const ask = page.getByRole("dialog", { name: "3 件のリンクを取り込みますか？" });
  await ask.getByRole("button", { name: "取り込む" }).click();
  await expect(page.locator(".clipBulk")).toContainText("取り込んでいます 1 / 3");
  await page.clock.runFor(1_000);
  await expect(page.locator(".clipBulk")).toContainText("取り込んでいます 2 / 3");
  await page.clock.runFor(1_000);
  const result = page.locator(".clipBulkResult");
  await expect(result).toContainText("終わりました:2 件を取り込みました ・取り込めなかったリンク 1 件");
  await expect(result).toContainText(LOCKED);
  await expect(result).toContainText("動画を保存しなかったポスト");
  expect((await invokes(page, "import_clip")).map((call) => call.url)).toEqual([A, LOCKED, B]);
  await result.getByRole("button", { name: "保存する" }).click();
  await expect(result).toContainText("保存しました");
  expect(await invokes(page, "save_clip_videos")).toEqual([{ path: READING, id: "x-302" }]);
  await result.getByRole("button", { name: "結果を閉じる" }).click();
  await expect(page.locator(".clipBulk")).toHaveCount(0);
});

test("v1.8.0 C5 「止める」 ends a bulk import between links", async ({ page }) => {
  await openCollection(page);
  await field(page).fill(`${A} ${B} ${LOCKED}`);
  await field(page).press("Enter");
  await page.getByRole("dialog", { name: "3 件のリンクを取り込みますか？" }).getByRole("button", { name: "取り込む" }).click();
  await expect(page.locator(".clipBulk")).toContainText("1 / 3");
  await page.getByRole("button", { name: "止める" }).click();
  await page.clock.runFor(1_000);
  await expect(page.locator(".clipBulkResult")).toContainText("止めました:1 件を取り込みました");
  expect((await invokes(page, "import_clip")).length).toBe(1);
  expect(await invokes(page, "cancel_clip_import")).toHaveLength(1);
});

test("v1.8.0 C5 「自動」 takes a pasted link at once and is kept in the collection", async ({
  page,
}) => {
  await openCollection(page);
  const auto = page.getByRole("button", { name: "自動" });
  await expect(auto).toHaveAttribute("aria-pressed", "false");
  await auto.click();
  await expect(auto).toHaveAttribute("aria-pressed", "true");
  expect(await invokes(page, "edit_clip_collection")).toEqual([
    { path: READING, edit: { type: "autoImport", value: true } },
  ]);
  await expect(field(page)).toHaveAttribute("placeholder", "リンクを貼るとすぐ取り込みます");
  await paste(page, `見て ${A}`);
  await expect(status(page)).toHaveText("取り込みました");
  expect(await cardIds(page)).toEqual(["x-301", "x-101"]);
  await paste(page, "リンクの無い文");
  await expect(status(page)).toHaveText("リンクが見つかりません");
  await paste(page, `${B}\n${LOCKED}`);
  await expect(page.getByRole("dialog", { name: "2 件のリンクを取り込みますか？" })).toBeVisible();
});

test("v1.8.0 C5 a dropped text file is read for its links", async ({ page }) => {
  await openCollection(page);
  await page.evaluate(() => {
    const qa = (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__;
    qa.emit("tauri://drag-enter", { paths: ["C:\\PublicDemo\\links.txt"], position: { x: 600, y: 400 } });
  });
  await expect(page.locator(".clipCollection")).toHaveClass(/clipCollection--drop/);
  await page.evaluate(() => {
    const qa = (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__;
    qa.emit("tauri://drag-drop", { paths: ["C:\\PublicDemo\\links.txt"], position: { x: 600, y: 400 } });
  });
  await expect(page.getByRole("dialog", { name: "2 件のリンクを取り込みますか？" })).toBeVisible();
  await expect(page.locator(".clipCollection")).not.toHaveClass(/clipCollection--drop/);
  expect(await invokes(page, "read_link_file")).toEqual([{ path: "C:\\PublicDemo\\links.txt" }]);
});

test("v1.8.0 C5 a bulk import left when the viewer closed is offered again", async ({ page }) => {
  await openCollection(page, [A, LOCKED]);
  const ask = page.getByRole("dialog", { name: "取り込みが 2 件残っています。続けますか？" });
  await ask.getByRole("button", { name: "続ける" }).click();
  await page.clock.runFor(1_000);
  await expect(page.locator(".clipBulkResult")).toContainText("1 件を取り込みました");
  const left = await page.evaluate(
    (key) => window.localStorage.getItem(key),
    `life-launcher-clip-queue:${READING.toLocaleLowerCase()}`,
  );
  expect(left).toBeNull();
});

test("v1.8.0 C5 a reply hangs under its post, folded, and stands alone while searching", async ({
  page,
}) => {
  await openCollection(page);
  await field(page).fill(REPLY);
  await field(page).press("Enter");
  await expect(status(page)).toHaveText("取り込みました");
  expect(await cardIds(page)).toEqual(["x-101"]);
  const parent = page.locator('.clipCard[data-clip-id="x-101"]');
  const toggle = parent.getByRole("button", { name: "返信 1 件" });
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(parent.locator('.clipRepliesList .clipCard[data-clip-id="x-304"]')).toContainText(
    "その曲線、試してみます",
  );
  await toggle.click();
  await expect(parent.locator(".clipRepliesList")).toHaveCount(0);
  await page.getByRole("searchbox", { name: "クリップ集の中を検索" }).fill("曲線");
  expect(await cardIds(page)).toEqual(["x-304"]);
});

test("v1.8.0 C5 the tree's menu copies the replies bookmarklet", async ({ page }) => {
  await openCollection(page);
  const root = page.locator(".instructionTreeRow").first();
  if ((await root.getAttribute("aria-expanded")) !== "true") await root.click();
  await page
    .locator(".instructionTreeRow", { has: page.locator(".instructionTreeName", { hasText: /^Reading\.clips$/ }) })
    .click({ button: "right" });
  await page.getByRole("menuitem", { name: "返信をまとめて取り込む(ブックマーク)" }).click();
  const dialog = page.getByRole("dialog", { name: "返信をまとめて取り込む(ブックマーク)" });
  await expect(dialog).toContainText("Life Launcher はブラウザやログインには触れません");
  await dialog.getByRole("button", { name: "ブックマーク用にコピー" }).click();
  const copied = await page.evaluate(() => (window as unknown as QaWindow).__copied ?? []);
  expect(copied[0]?.startsWith("javascript:")).toBe(true);
  expect(decodeURIComponent(copied[0] ?? "")).toContain('[data-testid="primaryColumn"]');
  // v1.8.0 G3: told as the app's toast (it goes away by itself), not in the tree.
  await expect(status(page)).toContainText("コピーしました。ブラウザで新しいブックマーク");
  await expect(page.locator(".instructionTreeStatus")).toHaveCount(0);
});
