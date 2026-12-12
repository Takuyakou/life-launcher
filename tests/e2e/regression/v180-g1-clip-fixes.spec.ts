import { expect, test, type Page } from "@playwright/test";
import { bookPagePng, createFullTodayFixture, createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { waitForBundledFonts } from "../support/bundledFonts";
import { installTauriMock } from "../support/tauriMock";
import { sampleClips } from "../support/clipFixtures";

// v1.8.0 G1: the owner's fixes to the clip collection (2026-12-11): the switch of the app, the like
// order, the words, the rail at the right edge, the lock and the window buttons of the viewer, and
// the viewer's own taskbar button.

const ROOT = "C:\\PublicDemo\\Instructions";
const READING = `${ROOT}\\Reading.clips`;
const PNG = Buffer.from(bookPagePng(48, 27, [70, 90, 120]), "base64");

type QaWindow = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    invokeCalls: Array<{ command: string; args: Record<string, unknown> }>;
  };
  __copied?: string[];
};

async function openCollection(page: Page, size = { width: 1180, height: 780 }) {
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
  fixture.clipCollections = { [READING]: { items: sampleClips(), modifiedAt: 1 } };
  await page.setViewportSize(size);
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
      value: {
        writeText: async (text: string) => {
          target.__copied.push(text);
        },
      },
    });
  });
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(READING)}`);
  await waitForBundledFonts(page);
  await expect(page.locator(".clipCard").first()).toBeVisible();
}

const cardIds = (page: Page) =>
  page.locator(".clipCard").evaluateAll((cards) =>
    cards.map((element) => element.getAttribute("data-clip-id")),
  );
test("v1.8.0 G1 すべて / お気に入り is the app's switch and the order menu has いいねの多い順", async ({
  page,
}) => {
  await openCollection(page);
  const filter = page.getByRole("group", { name: "表示する範囲" });
  await expect(filter).toHaveClass(/segmentRow/);
  const all = filter.getByRole("button", { name: "すべて 7" });
  const favorites = filter.getByRole("button", { name: "お気に入り 1" });
  await expect(all).toHaveAttribute("aria-pressed", "true");
  await expect(all.locator(".segmentFace")).toHaveCount(1);
  await favorites.click();
  await expect(favorites).toHaveAttribute("aria-pressed", "true");
  await expect(favorites.locator(".segmentFace")).toHaveCount(1);
  await expect(all.locator(".segmentFace")).toHaveCount(0);
  await expect(page.locator(".clipList > .clipCard")).toHaveCount(1);
  await all.click();

  await page.getByRole("button", { name: "並び: 自分の並び" }).click();
  await expect(page.getByRole("menuitem")).toContainText(["お気に入り順", "いいねの多い順"]);
  await page.getByRole("menuitem", { name: "いいねの多い順" }).click();
  // The most liked first; the ones without a count keep their own order after them.
  expect(await cardIds(page)).toEqual(["x-102", "x-101", "x-103", "x-104", "web-a1", "x-105", "x-106"]);
  // Not 自分の並び, so no card can be dragged.
  await expect(page.locator(".clipCardGrip")).toHaveCount(0);
});

test("v1.8.0 G1 only the words 続きは元のポストで are the link of a cut long post", async ({ page }) => {
  await openCollection(page);
  const more = page.locator(".clipCard").getByRole("button", { name: "続きは元のポストで" });
  await expect(more).toHaveText("続きは元のポストで");
  const text = await more.evaluate((button) => button.parentElement?.textContent ?? "");
  expect(text).toContain("… 続きは元のポストで");
});

test("v1.8.0 G1 the rail at the right edge: one mark a card, its words, and a press goes there", async ({
  page,
}) => {
  await openCollection(page, { width: 1180, height: 640 });
  const rail = page.getByRole("navigation", { name: "クリップの位置" });
  await expect(rail).toBeVisible();
  const marks = rail.getByRole("button");
  await expect(marks).toHaveCount(7);
  // The marks go down the rail in the cards' order.
  const tops = await marks.evaluateAll((all) => all.map((mark) => mark.getBoundingClientRect().top));
  expect([...tops].sort((a, b) => a - b)).toEqual(tops);
  // At the right edge of the window, left of the scroll bar.
  const box = (await rail.boundingBox())!;
  expect(box.x).toBeGreaterThan(1180 - 40);
  expect(box.x + box.width).toBeLessThanOrEqual(1180);
  // The first card is on the screen, the last is not.
  await expect(marks.first()).toHaveClass(/clipRailMark--seen/);
  await expect(marks.last()).not.toHaveClass(/clipRailMark--seen/);
  // Whose post it is and how it begins.
  await expect(marks.nth(1)).toHaveAttribute("data-tooltip", /^鍵盤れんしゅう帳: /);
  await expect(marks.last()).toHaveAttribute("data-tooltip", /x\.com/);

  await marks.nth(5).click();
  const target = page.locator('.clipCard[data-clip-id="x-105"]');
  await expect(target).toHaveClass(/clipCard--flash/);
  await expect(target).toBeInViewport();
  await expect(target).toBeFocused();
  await expect(marks.nth(5)).toHaveClass(/clipRailMark--seen/);
  await expect(marks.first()).not.toHaveClass(/clipRailMark--seen/);
});

test("v1.8.0 G1 a short collection has no rail", async ({ page }) => {
  const fixture = createPublicFixture();
  const path = `${ROOT}\\Short.clips`;
  fixture.instructionExtraEntries = [
    { name: "Short.clips", path, kind: "file", extension: "clips", modifiedAt: 1, readOnly: false },
  ];
  fixture.clipCollections = { [path]: { items: sampleClips().slice(0, 2), modifiedAt: 1 } };
  await page.setViewportSize({ width: 1180, height: 780 });
  await page.route("http://asset.localhost/**", (route) =>
    route.fulfill({ status: 200, contentType: "image/png", body: PNG }),
  );
  await installTauriMock(page, fixture, "life-launcher-instruction");
  await page.goto(`/?view=instruction&path=${encodeURIComponent(path)}`);
  await expect(page.locator(".clipCard").first()).toBeVisible();
  await expect(page.getByRole("navigation", { name: "クリップの位置" })).toHaveCount(0);
});

test("v1.8.0 G1 the lock is gold while locked and the window buttons are not dimmed", async ({
  page,
}) => {
  await openCollection(page);
  const lock = page.locator(".instructionLockButton");
  await lock.click();
  await expect(lock).toHaveAttribute("aria-pressed", "true");
  const colors = await lock.evaluate((button) => {
    const style = getComputedStyle(button);
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    const probe = document.createElement("span");
    probe.style.color = accent;
    document.body.append(probe);
    const gold = getComputedStyle(probe).color;
    probe.remove();
    return { color: style.color, border: style.borderTopColor, gold };
  });
  expect(colors.color).toBe(colors.gold);
  expect(colors.border).toBe(colors.gold);
  // The viewer is made without focus (so opening it does not take the focus), so its − □ × are
  // drawn as in a focused window, not faded.
  await expect(page.locator(".windowControls")).not.toHaveClass(/windowControls--unfocused/);
});

test("v1.8.0 G1 a --instructions start and a running app's request open the instruction viewer", async ({
  page,
}) => {
  const viewerCreated = () =>
    page.evaluate(() =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.some(
        (call) =>
          call.command === "plugin:webview|create_webview_window" &&
          JSON.stringify(call.args).includes("life-launcher-instruction"),
      ),
    );
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main", null, {
    launchRequest: "instructions",
  });
  await page.goto("/");
  await expect(page.locator(".victoryBar")).toBeVisible();
  await expect.poll(viewerCreated).toBe(true);
  // The dictionary is not opened for it.
  expect(
    await page.evaluate(() =>
      (window as unknown as QaWindow).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.some(
        (call) =>
          call.command === "plugin:webview|create_webview_window" &&
          JSON.stringify(call.args).includes('"dictionary"'),
      ),
    ),
  ).toBe(false);
});

test("v1.8.0 G1 a wide window gives the cards a wider column and a larger text", async ({ page }) => {
  await openCollection(page, { width: 1100, height: 780 });
  const card = page.locator(".clipList > .clipCard").first();
  const text = card.locator(".clipText").first();
  const row = page.locator(".clipToolbarRow").first();
  expect((await card.boundingBox())!.width).toBeCloseTo(600, 0);
  await expect(text).toHaveCSS("font-size", "14px");

  await page.setViewportSize({ width: 1920, height: 1040 });
  await expect.poll(async () => Math.round((await card.boundingBox())!.width)).toBe(760);
  await expect(text).toHaveCSS("font-size", "16px");
  // The rows above the cards keep the same width as the cards.
  expect(Math.round((await row.boundingBox())!.width)).toBe(760);
});

test("v1.8.0 G1 a new clip collection is not told again, and only errors stay", async ({ page }) => {
  await openCollection(page);
  // v1.8.0 T1: the tree's box is gone; nothing is told.
  await expect(page.locator(".toastStack .toast")).toHaveCount(0);
});
