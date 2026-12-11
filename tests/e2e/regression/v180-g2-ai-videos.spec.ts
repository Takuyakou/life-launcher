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

// v1.8.0 G2 (利用者 2026-12-11): 「AI に渡す形でコピー」 takes each clip's replies in the
// collection with it, and 「(動画も)」 puts the saved videos on the clipboard too.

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
/** x-104 answers x-102 (which has a saved video), so it hangs under it. */
function withReply(fixture: VisualQaFixture) {
  const items = sampleClips();
  const reply = items.find((item) => item.id === "x-104")!;
  reply.post!.replyTo = { id: "102", screenName: "kenban_demo" };
  fixture.clipCollections = { [READING]: { items, modifiedAt: 1 } };
}

test("v1.8.0 G2 a clip goes to the AI with its replies under it", async ({ page }) => {
  await openCollection(page, withReply);
  const menu = await cardMenu(page, "x-102");
  await expect(menu.getByRole("menuitem", { name: "AI に渡す形でコピー(動画も)" })).toBeVisible();
  await menu.getByRole("menuitem", { name: "AI に渡す形でコピー", exact: true }).click();
  await expect(notice(page)).toContainText("PDF を 1 個コピーしました");
  await expect(notice(page)).toContainText("(返信 1 件も入れました)");
  await expect(notice(page)).not.toContainText("動画を");
  expect(await invokes(page, "copy_clips_for_ai")).toEqual([
    { path: READING, ids: ["x-102", "x-104"] },
  ]);
});

test("v1.8.0 G2 「(動画も)」 hands the saved videos over too, and is only there when there are some", async ({
  page,
}) => {
  await openCollection(page, withReply);
  const menu = await cardMenu(page, "x-102");
  const withVideos = menu.getByRole("menuitem", { name: "AI に渡す形でコピー(動画も)" });
  await expect(withVideos).toHaveAttribute("data-tooltip", /動画を受け取れる AI/);
  await withVideos.click();
  await expect(notice(page)).toContainText("PDF を 1 個と動画を 1 本(6.5 MB)コピーしました");
  expect(await invokes(page, "copy_clips_for_ai")).toEqual([
    { path: READING, ids: ["x-102", "x-104"], withVideos: true },
  ]);
  await notice(page).getByRole("button", { name: "結果を閉じる" }).click();

  // A clip without a saved video (or replies with one) has no 「(動画も)」.
  const plain = await cardMenu(page, "x-105");
  await expect(plain.getByRole("menuitem", { name: "AI に渡す形でコピー", exact: true })).toBeVisible();
  await expect(plain.getByRole("menuitem", { name: "AI に渡す形でコピー(動画も)" })).toHaveCount(0);
});
