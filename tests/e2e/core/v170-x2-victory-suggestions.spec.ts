import { expect, test, type Page } from "@playwright/test";
import { createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";
import type { AppConfig } from "../../../src/types";

// V170 X2 (owner 2026-12-10): the victory suggestions are the conditions achieved in the last
// three days (not the Next Steps or the first wish), and each one has a × that slides in on hover
// and removes it.

type QaControl = { currentConfig: () => AppConfig };

const savedConfig = (page: Page) =>
  page.evaluate(() =>
    (
      window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );

function fixtureWithHistory(): VisualQaFixture {
  const fixture = createPublicFixture();
  fixture.config.today.victory = { text: "", done: false };
  fixture.config.victoryHistory = [
    { text: "4日前の勝利", date: "2026-08-09" },
    ...fixture.config.victoryHistory,
  ];
  return fixture;
}

async function open(page: Page, fixture: VisualQaFixture) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 760 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".victoryBar")).toBeVisible();
}

const chips = (page: Page) => page.locator(".victorySuggestions .suggestionChip");

test("V170-X2 the suggestions are the conditions achieved in the last three days, newest first", async ({
  page,
}) => {
  const fixture = fixtureWithHistory();
  // A Next Step and a wish are no longer suggested.
  fixture.config.inbox.unshift({ id: "x2-wish", text: "候補に出ないやりたいこと" });
  await open(page, fixture);

  await page.getByRole("button", { name: "今日の勝利条件を編集" }).click();
  await expect(chips(page)).toHaveText([
    "資料を1ページ読む",
    "5分だけ体を動かす",
    "あとで確認するサンプル",
  ]);
});

test("V170-X2 the × slides in on hover and removes the suggestion from the saved history", async ({
  page,
}) => {
  await open(page, fixtureWithHistory());
  await page.getByRole("button", { name: "今日の勝利条件を編集" }).click();
  const input = page.getByRole("textbox", { name: "今日の勝利条件" });
  await expect(input).toBeFocused();

  const pill = page.locator(".victorySuggestion").filter({ hasText: "5分だけ体を動かす" });
  const remove = pill.getByRole("button", { name: "「5分だけ体を動かす」を候補から消す" });
  await expect(remove).toHaveCSS("opacity", "0");
  await pill.hover();
  await expect(remove).toHaveCSS("opacity", "1");

  await remove.click();
  await expect(chips(page)).toHaveText(["資料を1ページ読む", "あとで確認するサンプル"]);
  // Still editing, and the input keeps the focus.
  await expect(input).toBeFocused();
  await expect
    .poll(async () => (await savedConfig(page)).victoryHistory.map((entry) => entry.text))
    .toEqual(["4日前の勝利", "あとで確認するサンプル", "資料を1ページ読む"]);
});

test("V170-X2 Delete on a focused suggestion removes it, and the × stays out of the Tab order", async ({
  page,
}) => {
  await open(page, fixtureWithHistory());
  await page.getByRole("button", { name: "今日の勝利条件を編集" }).click();
  await page.keyboard.press("Tab");
  await expect(chips(page).first()).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(chips(page).nth(1)).toBeFocused();

  await page.keyboard.press("Delete");
  await expect(chips(page)).toHaveText(["資料を1ページ読む", "あとで確認するサンプル"]);
  await expect(page.getByRole("textbox", { name: "今日の勝利条件" })).toBeFocused();
});

test("V170-X2 achieving the victory condition records it, and clearing the check takes it back", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  fixture.config.today.victory = { text: "ミックスを終える", done: false };
  await open(page, fixture);

  const check = page.getByRole("checkbox", { name: "勝利条件を達成" });
  await check.check();
  await expect
    .poll(async () => {
      const history = (await savedConfig(page)).victoryHistory;
      return history[history.length - 1];
    })
    .toEqual({ text: "ミックスを終える", date: "2026-08-13" });

  await check.uncheck();
  await expect
    .poll(async () => (await savedConfig(page)).victoryHistory.map((entry) => entry.text))
    .not.toContain("ミックスを終える");
});
