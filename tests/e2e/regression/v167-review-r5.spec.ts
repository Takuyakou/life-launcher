import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// V167 R5: the instruction viewer keeps a refresh <meta> out, lets the newest document win,
// moves inside a Markdown document for #links, shows .zip when renaming a book, and puts a
// dotted name back whole when the rename has to be undone.

const ROOT = "C:\\PublicDemo\\Instructions";
const GUIDE = `${ROOT}\\guide.md`;
const REFERENCE = `${ROOT}\\reference.html`;

async function openViewer(page: Page, fixture: VisualQaFixture, path?: string) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1100, height: 700 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto(
    path ? `/?view=instruction&path=${encodeURIComponent(path)}` : "/?view=instruction",
  );
  await waitForBundledFonts(page);
  await expect(page.locator(".instructionTreeRow").first()).toBeVisible();
}

async function expandRoot(page: Page) {
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  await root.getByRole("button", { name: /を展開する/ }).click();
  await expect(page.locator(".instructionTreeRow", { hasText: "guide.md" })).toBeVisible();
}

test("R5-1 a charset <meta> keeps only charset, so a refresh written with it does not move the preview", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.instructionDocuments = {
    [REFERENCE]:
      '<!doctype html><html><head><meta charset="utf-8" http-equiv="refresh" content="0;url=https://example.invalid/away">' +
      '<meta name="viewport" content="width=device-width" http-equiv="refresh">' +
      "</head><body><h1>残る手順書</h1></body></html>",
  };
  await openViewer(page, fixture, REFERENCE);
  const frame = page.locator(".instructionHtmlFrame");
  await expect(frame).toBeVisible();
  await expect(page.frameLocator(".instructionHtmlFrame").locator("h1")).toHaveText("残る手順書");
  const metas = await frame.evaluate((element) =>
    Array.from((element as HTMLIFrameElement).contentDocument?.querySelectorAll("meta") ?? []).map(
      (meta) => ({
        charset: meta.getAttribute("charset"),
        name: meta.getAttribute("name"),
        content: meta.getAttribute("content"),
        httpEquiv: meta.getAttribute("http-equiv"),
      }),
    ),
  );
  expect(metas.find((meta) => meta.charset !== null)).toEqual({
    charset: "utf-8",
    name: null,
    content: null,
    httpEquiv: null,
  });
  expect(metas.find((meta) => meta.name === "viewport")).toEqual({
    charset: null,
    name: "viewport",
    content: "width=device-width",
    httpEquiv: null,
  });
  expect(metas.some((meta) => meta.httpEquiv?.toLowerCase() === "refresh")).toBe(false);
  await expect(page.frameLocator(".instructionHtmlFrame").locator("h1")).toHaveText("残る手順書");
});

test("R5-2 a document that finishes loading late does not replace the one opened after it", async ({
  page,
}) => {
  await openViewer(page, createPublicFixture());
  await expandRoot(page);
  await page.evaluate((guide) => {
    const target = window as typeof window & {
      __TAURI_INTERNALS__: {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
      __releaseGuide?: () => void;
    };
    const original = target.__TAURI_INTERNALS__.invoke;
    target.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === "read_instruction" && args.path === guide) {
        await new Promise<void>((resolve) => {
          target.__releaseGuide = resolve;
        });
      }
      return original(command, args);
    };
  }, GUIDE);

  await page.locator(".instructionTreeRow", { hasText: "guide.md" }).click();
  await expect
    .poll(() => page.evaluate(() => typeof (window as { __releaseGuide?: unknown }).__releaseGuide))
    .toBe("function");
  await page.locator(".instructionTreeRow", { hasText: "notes.txt" }).click();
  await expect(page.locator(".instructionPlainText")).toHaveText("テキスト手順書");

  await page.evaluate(() => (window as { __releaseGuide?: () => void }).__releaseGuide?.());
  // Wait for the late read to come back, then make sure it changed nothing.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as Window & {
              __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: Array<{ command: string }> };
            }
          ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
            (call) => call.command === "read_instruction",
          ).length,
      ),
    )
    .toBeGreaterThanOrEqual(2);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(null))));
  await expect(page.locator(".instructionPlainText")).toHaveText("テキスト手順書");
  await expect(page.locator(".instructionMarkdown")).toHaveCount(0);
  await expect(page.locator(".instructionTreeRow", { hasText: "notes.txt" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.locator(".instructionTreeRow", { hasText: "guide.md" })).toHaveAttribute(
    "aria-selected",
    "false",
  );
  await expect(page).toHaveTitle(/notes\.txt/);
});

test("R5-3 a #link in a Markdown document moves inside it without an error", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.instructionDocuments = {
    [GUIDE]: [
      "# 長い手順書",
      "[下へ](#later)",
      "[無い](#nothing)",
      ...Array.from({ length: 80 }, (_, index) => `- ${index + 1}行目の手順です。`),
      '<a id="later"></a>',
      "## ここが下",
    ].join("\n\n"),
  };
  await openViewer(page, fixture, GUIDE);
  const body = page.locator(".instructionDocument");
  await expect(body.locator(".instructionMarkdown")).toBeVisible();
  const later = body.locator("#later");
  await expect(later).toHaveCount(1);
  await expect(later).not.toBeInViewport();

  await body.getByRole("link", { name: "無い" }).click();
  await expect(page.locator(".instructionStatus--error")).toHaveCount(0);

  await body.getByRole("link", { name: "下へ" }).click();
  await expect(body.getByRole("heading", { name: "ここが下" })).toBeInViewport();
  await expect(page.locator(".instructionStatus--error")).toHaveCount(0);
});

test("R5-4 renaming a book shows the .zip extension", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.instructionExtraEntries = [
    {
      name: "drill.zip",
      path: `${ROOT}\\drill.zip`,
      kind: "file",
      extension: "zip",
      size: 1024,
      modifiedAt: 5,
      readOnly: false,
    },
  ];
  await openViewer(page, fixture);
  await expandRoot(page);
  await page.locator(".instructionTreeRow", { hasText: "drill.zip" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "名前を変更" }).click();
  const dialog = page.getByRole("dialog", { name: "手順書操作" });
  await expect(dialog.locator(".instructionOperationExtension")).toHaveText("拡張子: .zip");
});

test("R5-5 a failed rename puts a dotted name back whole", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.instructionExtraEntries = [
    {
      name: "a.b.md",
      path: `${ROOT}\\a.b.md`,
      kind: "file",
      extension: "md",
      size: 32,
      modifiedAt: 5,
      readOnly: false,
    },
  ];
  await openViewer(page, fixture);
  await expandRoot(page);
  await page.evaluate(() => {
    const target = window as typeof window & {
      __TAURI_INTERNALS__: {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
      __renames: Array<{ path: string; newName: string }>;
    };
    target.__renames = [];
    const original = target.__TAURI_INTERNALS__.invoke;
    target.__TAURI_INTERNALS__.invoke = async (command, args = {}) => {
      if (command === "rename_instruction_file") {
        const path = String(args.path);
        const newName = String(args.newName);
        target.__renames.push({ path, newName });
        const folder = path.slice(0, path.lastIndexOf("\\"));
        const extension = path.slice(path.lastIndexOf("."));
        return { oldPath: path, newPath: `${folder}\\${newName}${extension}` };
      }
      if (command === "update_instruction_references") throw new Error("config を保存できません");
      return original(command, args);
    };
  });
  await page.locator(".instructionTreeRow", { hasText: "a.b.md" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "名前を変更" }).click();
  const dialog = page.getByRole("dialog", { name: "手順書操作" });
  await dialog.getByRole("textbox").fill("c.d");
  await dialog.getByRole("button", { name: "変更", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => (window as { __renames?: unknown[] }).__renames?.length))
    .toBe(2);
  const renames = await page.evaluate(
    () => (window as unknown as { __renames: Array<{ path: string; newName: string }> }).__renames,
  );
  expect(renames).toEqual([
    { path: `${ROOT}\\a.b.md`, newName: "c.d" },
    { path: `${ROOT}\\c.d.md`, newName: "a.b" },
  ]);
});
