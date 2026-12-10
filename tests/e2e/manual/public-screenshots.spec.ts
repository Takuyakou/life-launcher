import { expect, test, type Page } from "@playwright/test";
import { mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createPublicFixture, FIXTURE_NOW, syntheticPhotoPng } from "../support/fixtures";
import { sampleClips } from "../support/clipFixtures";
import { installTauriMock } from "../support/tauriMock";

// V165 PR 3 (§3-2): PR 3 verification must not overwrite the published screenshots, so the output
// directory can be pointed somewhere else. The real release run uses docs/screenshots.
const SCREENSHOT_DIR = resolve(process.env.PUBLIC_SCREENSHOT_DIR ?? "docs/screenshots");
mkdirSync(SCREENSHOT_DIR, { recursive: true });

test.describe.configure({ mode: "serial" });

async function prepare(
  page: Page,
  route: string,
  windowLabel: string,
  viewport: { width: number; height: number },
  setup?: (fixture: ReturnType<typeof createPublicFixture>) => void,
) {
  const fixture = createPublicFixture();
  setup?.(fixture);
  const errors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize(viewport);
  // v1.8.0: the JS-driven motions (the tree rows, the tabs) follow the reduced-motion setting; the
  // style below only stops the CSS ones. Without this a capture could catch a row half faded in.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, fixture, windowLabel);
  await page.goto(route);
  await expect(page.locator("main, [role=main]").first()).toBeVisible();
  await page.evaluate(async () => document.fonts.ready);
  await page.addStyleTag({
    content: "*,*::before,*::after{animation:none!important;transition:none!important;caret-color:transparent!important;cursor:none!important}",
  });
  return errors;
}

/** v1.8.0: waits until nothing on the page is still moving (CSS or Web Animations), then two
    frames more, so a capture never catches a motion half-way. */
async function settle(page: Page) {
  await page.evaluate(async () => document.fonts.ready);
  await page.waitForFunction(
    () => document.getAnimations().every((animation) => animation.playState !== "running"),
    undefined,
    { polling: 100 },
  );
  await page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );
}

test("@manual capture public main dashboard", async ({ page }) => {
  const errors = await prepare(page, "/", "main", { width: 1366, height: 768 });
  await expect(page.getByText("最優先の一手を始める", { exact: true })).toBeVisible();
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "main-dashboard.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public dictionary", async ({ page }) => {
  const errors = await prepare(page, "/?view=dictionary", "dictionary", {
    width: 1000,
    height: 640,
  });
  await expect(page.locator(".dictionaryWindowShell")).toBeVisible();
  await expect(page.getByText("サンプルエディター", { exact: true })).toBeVisible();
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "dictionary.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public instruction viewer", async ({ page }) => {
  const errors = await prepare(page, "/?view=instruction", "life-launcher-instruction", {
    width: 1080,
    height: 680,
  });
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  await root.getByRole("button", { name: "Instructionsを展開する" }).click();
  const guide = page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: "guide.md" });
  await guide.click();
  await expect(page.getByText("Markdown手順書", { exact: true })).toBeVisible();
  // Every row of the opened folder is drawn (one capture missed the last one and faded two).
  for (const name of ["guide.md", "notes.txt", "reference.html"]) {
    await expect(
      page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: name }),
    ).toBeVisible();
  }
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "instruction-viewer.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public weekly planning", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const errors = await prepare(
    page,
    "/",
    "main",
    { width: 1366, height: 768 },
    (fixture) => {
      fixture.config.sourceCompletions = [
        {
          id: "done-1",
          sourceType: "nextStep",
          sourceIdentity: "project:sample-learning:1",
          textSnapshot: "資料を1ページ読む",
          projectId: "sample-learning",
          completedAt: "2026-08-04T10:00:00+09:00",
        },
        {
          id: "done-2",
          sourceType: "wishlist",
          sourceIdentity: "wishlist:sample-weekend",
          textSnapshot: "週末に試すアイデア",
          projectId: "sample-learning",
          completedAt: "2026-08-06T10:00:00+09:00",
        },
        {
          id: "done-3",
          sourceType: "nextStep",
          sourceIdentity: "project:sample-stretch:1",
          textSnapshot: "5分だけ体を動かす",
          projectId: "sample-stretch",
          completedAt: "2026-08-08T10:00:00+09:00",
        },
      ];
    },
  );
  await page.getByRole("button", { name: "記録ビューを開く" }).click();
  // The record view first settles on its own tab; choosing the week before that could be undone
  // (one capture showed ふりかえり selected).
  await expect(page.getByRole("tab", { name: "ふりかえり" })).toHaveAttribute("aria-selected", "true");
  await settle(page);
  const weekTab = page.getByRole("tab", { name: "今週を決める" });
  await weekTab.click();
  await expect(weekTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".weeklyPlanning")).toBeVisible();
  await settle(page);
  await expect(weekTab).toHaveAttribute("aria-selected", "true");
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "weekly-planning.png") });
  expect(errors).toEqual([]);
});

test("@manual capture public clip collection", async ({ page }) => {
  // v1.8.0 DOCS: a clip collection with made-up posts and an article (no real person or post);
  // the saved pictures are drawn here (syntheticPhotoPng), never fetched.
  const path = "C:\\PublicDemo\\Instructions\\音作りのメモ.clips";
  const pictures = new Map<string, Buffer>();
  const missing: string[] = [];
  page.on("response", (response) => {
    if (response.status() === 404) missing.push(response.url());
  });
  await page.route("http://asset.localhost/**", (route) => {
    const name = decodeURIComponent(new URL(route.request().url()).pathname).split(/[\\/]/).at(-1) ?? "";
    if (!pictures.has(name)) {
      const seed = [...name].reduce((sum, character) => sum + character.charCodeAt(0), 0);
      const avatar = name.includes("avatar");
      pictures.set(name, avatar ? syntheticPhotoPng(96, 96, seed) : syntheticPhotoPng(640, 360, seed));
    }
    return name.endsWith(".png")
      ? route.fulfill({ status: 200, contentType: "image/png", body: pictures.get(name) })
      : route.fulfill({ status: 404, body: "" });
  });
  const errors = await prepare(
    page,
    `/?view=instruction&path=${encodeURIComponent(path)}`,
    "life-launcher-instruction",
    { width: 1080, height: 800 },
    (fixture) => {
      fixture.instructionExtraEntries = [
        { name: "音作りのメモ.clips", path, kind: "file", extension: "clips", modifiedAt: 1, readOnly: false },
      ];
      // Sizes like real saved pictures and videos (the eyebrow shows their total).
      const items = sampleClips().map((item) => {
        const resize = (post: NonNullable<typeof item.post>) => {
          for (const media of post.media) media.bytes = media.kind === "photo" ? 420_000 : 6_800_000;
          if (post.quoted) resize(post.quoted);
        };
        if (item.post) resize(item.post);
        return item;
      });
      // The first post's link card without its picture, so the next card shows too.
      if (items[0].post?.card) items[0].post.card.image = undefined;
      fixture.clipCollections = { [path]: { items, modifiedAt: 1 } };
    },
  );
  const root = page.locator('.instructionTreeRow[aria-level="1"]').first();
  await root.getByRole("button", { name: "Instructionsを展開する" }).click();
  await expect(
    page.locator('.instructionTreeRow[aria-level="2"]').filter({ hasText: "音作りのメモ.clips" }),
  ).toBeVisible();
  await expect(page.locator(".clipCard").first()).toBeVisible();
  await page.mouse.move(1070, 790);
  // Every picture on the screen is drawn before the capture.
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLImageElement>(".clipCollection img")].every(
      (image) => image.complete && image.naturalWidth > 0,
    ),
  );
  await settle(page);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "clips.png") });
  // The saved videos are not served (their first frames are), so only their 404 is allowed.
  expect(missing.filter((url) => !url.endsWith(".mp4"))).toEqual([]);
  expect(errors.filter((error) => !error.includes("status of 404"))).toEqual([]);
});

test("@manual create public screenshot contact sheet", async ({ page }) => {
  const items = [
    ["Main dashboard", "main-dashboard.png"],
    ["Dictionary", "dictionary.png"],
    ["Instruction viewer", "instruction-viewer.png"],
    ["Clip collection", "clips.png"],
  ].map(([label, file]) => ({
    label,
    source: `data:image/png;base64,${readFileSync(resolve(SCREENSHOT_DIR, file)).toString("base64")}`,
  }));
  await page.setViewportSize({ width: 1280, height: 920 });
  await page.setContent(`<!doctype html><html><head><style>
    *{box-sizing:border-box}body{margin:0;padding:24px;background:#11110f;color:#f4f1e8;font:16px Arial,sans-serif}
    h1{font-size:24px;margin:0 0 20px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}
    figure{margin:0;padding:12px;background:#1c1b17;border:1px solid #403d32;border-radius:6px}
    figure:first-child,figure:last-child{grid-column:1/-1}img{display:block;width:100%;height:auto;border:1px solid #302e27}
    figcaption{margin-top:10px;font-weight:600}
  </style></head><body><h1>Life Launcher public screenshots</h1><div class="grid">
    ${items.map((item) => `<figure><img src="${item.source}" alt=""><figcaption>${item.label}</figcaption></figure>`).join("")}
  </div></body></html>`);
  await page.screenshot({ path: resolve(SCREENSHOT_DIR, "contact-sheet.png"), fullPage: true });
});
