import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { sampleClips } from "../support/clipFixtures";

// v1.8.0 C1: a clip collection (`名前.clips`) lives in the instruction tree as one green item,
// opens in the viewer and is made from the tree's menu.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
    setClipCollection: (path: string, patch: { modifiedAt?: number; items?: unknown[] }) => void;
  };
};

function clipsFixture(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.instructionExtraEntries = [
    {
      name: "Reading.clips",
      path: READING,
      kind: "file",
      extension: "clips",
      modifiedAt: 1,
      readOnly: false,
    },
  ];
  fixture.clipCollections = { [READING]: { items: [], modifiedAt: 1 } };
  return fixture;
}

async function openViewer(page: Page, path = `${ROOT}\\guide.md`) {
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, clipsFixture(), "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(path)}`);
  await waitForBundledFonts(page);
  const root = page.locator(".instructionTreeRow").first();
  await expect(root).toBeVisible();
  if ((await root.getAttribute("aria-expanded")) !== "true") await root.click();
  await expect(treeRow(page, "guide.md")).toBeVisible();
}

const treeRow = (page: Page, name: string) =>
  page.locator(".instructionTreeRow", {
    has: page.locator(".instructionTreeName", { hasText: new RegExp(`^${name.replace(/\./g, "\\.")}$`) }),
  });

const invokes = (page: Page, command: string) =>
  page.evaluate(
    (name) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls
        .filter((call) => call.command === name)
        .map((call) => call.args),
    command,
  );

test("v1.8.0 C1 a collection is one green item that opens as a collection, not as a folder", async ({
  page,
}) => {
  await openViewer(page);
  const row = treeRow(page, "Reading.clips");
  await expect(row).toBeVisible();
  await expect(row).not.toHaveAttribute("aria-expanded", /.*/);
  const icon = row.locator(".instructionTreeKind");
  await expect(icon).toHaveClass(/instructionFileIcon--clips/);
  await expect(icon).toHaveCSS("color", "rgb(111, 207, 143)");

  await row.click();
  await expect(page.locator(".instructionHeaderEyebrow")).toHaveText("クリップ集 · 0 件 · 0 MB");
  await expect(page.locator(".instructionHeaderTitle strong")).toHaveText("Reading.clips");
  await expect(page.locator(".clipCollection")).toContainText("クリップはまだありません");
  await expect(page.getByRole("button", { name: "手順書を編集" })).toHaveCount(0);
  expect(await invokes(page, "list_instruction_directory")).not.toContainEqual({ path: READING });

  await page.getByRole("button", { name: "保存した場所を開く" }).click();
  await expect
    .poll(() => invokes(page, "open_instruction_folder"))
    .toContainEqual({ path: READING });
  expect(await invokes(page, "open_instruction_in_default_editor")).toEqual([]);
});

test("v1.8.0 C1 the tree makes a collection from a folder's menu and opens it at once", async ({
  page,
}) => {
  await openViewer(page);
  await treeRow(page, "Instructions").click({ button: "right" });
  await page.getByRole("menuitem", { name: "新しいクリップ集" }).click();
  const dialog = page.getByRole("dialog", { name: "手順書操作" });
  await expect(dialog.getByRole("heading", { name: "新しいクリップ集" })).toBeVisible();
  await expect(dialog.getByText("形式")).toHaveCount(0);
  await dialog.getByLabel("名前").fill("Notes");
  await dialog.getByRole("button", { name: "作成" }).click();

  await expect(dialog).toHaveCount(0);
  expect(await invokes(page, "create_clip_collection")).toEqual([{ parent: ROOT, name: "Notes" }]);
  await expect(page.locator(".instructionHeaderTitle strong")).toHaveText("Notes.clips");
  await expect(page.locator(".clipCollection")).toContainText("クリップはまだありません");
  await expect(treeRow(page, "Notes.clips")).toHaveClass(/instructionTreeRow--selected/);
  // v1.8.0 G1: what is seen on the screen is not told again (v1.8.0 T1: no toast either).
  await expect(page.locator(".toastStack .toast")).toHaveCount(0);
});

test("v1.8.0 C1 a collection's menu opens Explorer instead of a default app, and folders cannot end with .clips", async ({
  page,
}) => {
  await openViewer(page);
  await treeRow(page, "Reading.clips").click({ button: "right" });
  const menu = page.getByRole("menu", { name: "手順書操作" });
  await expect(menu.getByRole("menuitem")).toHaveText([
    "開く",
    "次の一手に紐づける",
    "名前を変更",
    "エクスプローラーで開く",
    "返信をまとめて取り込む(ブックマーク)",
    "X の記事・長いポストの全文を取り込む(ブックマーク)",
    "登録を解除",
  ]);
  await menu.getByRole("menuitem", { name: "エクスプローラーで開く" }).click();
  await expect
    .poll(() => invokes(page, "open_instruction_folder"))
    .toContainEqual({ path: READING });
  expect(await invokes(page, "reveal_instruction_in_explorer")).toEqual([]);

  await treeRow(page, "Instructions").click({ button: "right" });
  await page.getByRole("menuitem", { name: "新しいフォルダ" }).click();
  const dialog = page.getByRole("dialog", { name: "手順書操作" });
  await dialog.getByLabel("名前").fill("Saved.clips");
  await dialog.getByRole("button", { name: "作成" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    "フォルダの名前は .clips で終われません(クリップ集の印です)",
  );
  expect(await invokes(page, "create_instruction_folder")).toEqual([]);
});

test("v1.8.0 C1 a collection changed outside is offered again, like the other read-only instructions", async ({
  page,
}) => {
  await openViewer(page, READING);
  await expect(page.locator(".clipCollection")).toContainText("クリップはまだありません");
  await page.evaluate(
    ([path, items]) =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.setClipCollection(path, {
        modifiedAt: 2,
        items,
      }),
    [READING, sampleClips().slice(0, 3)] as const,
  );
  await page.clock.runFor(3_000);
  const banner = page.locator(".instructionExternalBanner");
  await expect(banner).toContainText("外部で更新されています");
  await banner.getByRole("button", { name: "再読み込み" }).click();
  await expect(banner).toHaveCount(0);
  await expect(page.locator(".clipCard")).toHaveCount(3);
});
