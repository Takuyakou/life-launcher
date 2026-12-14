import { expect, test, type Locator, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createFullTodayFixture, createPublicFixture, FIXTURE_NOW, type VisualQaFixture } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

async function prepare(page: Page, fixture: VisualQaFixture, width = 1440) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width, height: 1600 });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".nextStepCard").first()).toBeVisible();
}

async function currentConfig(page: Page): Promise<AppConfig> {
  return page.evaluate(() =>
    (
      window as Window & {
        __LIFE_LAUNCHER_VISUAL_QA__: { currentConfig: () => AppConfig };
      }
    ).__LIFE_LAUNCHER_VISUAL_QA__.currentConfig(),
  );
}

async function saveCount(page: Page) {
  return page.evaluate(
    () =>
      (
        window as Window & {
          __LIFE_LAUNCHER_VISUAL_QA__: { invokeCalls: Array<{ command: string }> };
        }
      ).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter((call) => call.command === "save_config")
        .length,
  );
}

async function beginDrag(page: Page, source: Locator) {
  const box = await source.boundingBox();
  expect(box).not.toBeNull();
  const x = box!.x + box!.width * 0.45;
  const y = box!.y + box!.height * 0.5;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 12, y, { steps: 3 });
}

test("NextStep drag guides and adds into Today3 without removing its source", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.today.items = [
    {
      text: "机の上を5分だけ整える",
      done: false,
      sourceKey: "manual:fixture-cleanup",
    },
  ];
  await prepare(page, fixture, 860);

  const before = await saveCount(page);
  const source = page.locator('.nextStepCard[data-project-id="sample-stretch"]');
  const target = page.locator(".todayRow").first();
  await beginDrag(page, source);

  const grid = page.locator(".todayGrid");
  await expect(grid).toHaveClass(/todayGrid--dropGuidance/);
  await expect(page.locator(".todayDropGuidanceOverlay")).toHaveText(
    "今日に追加",
  );
  await expect(page.locator(".projectDragGhost")).toBeVisible();

  const targetBox = await target.boundingBox();
  expect(targetBox).not.toBeNull();
  await page.mouse.move(
    targetBox!.x + targetBox!.width * 0.75,
    targetBox!.y + targetBox!.height * 0.5,
    { steps: 6 },
  );
  await expect(grid).toHaveClass(/todayGrid--dropTarget/);
  await expect(page.locator(".todayDropIndicator")).toBeVisible();
  await expect(page.locator(".projectDragGhost")).toHaveClass(/projectDragGhost--today/);
  await page.mouse.up();

  await expect.poll(() => saveCount(page)).toBe(before + 1);
  const saved = await currentConfig(page);
  expect(saved.today.items).toHaveLength(2);
  expect(saved.today.items[1]).toMatchObject({
    projectId: "sample-stretch",
    sourceKey: "project:sample-stretch",
    text: "5分だけ体を動かす",
  });
  expect(saved.projects.find((project) => project.id === "sample-stretch")?.nextStep?.text).toBe(
    "5分だけ体を動かす",
  );
  await expect(page.locator(".todayDropGuidanceOverlay")).toHaveCount(0);
});

test("NextStep already selected in Today3 does not show yellow adoption guidance", async ({
  page,
}) => {
  const fixture = createPublicFixture();
  await prepare(page, fixture);

  const before = await saveCount(page);
  const source = page.locator('.nextStepCard[data-project-id="sample-learning"]');
  await beginDrag(page, source);
  await expect(page.locator(".todayGrid--dropGuidance")).toHaveCount(0);
  await expect(page.locator(".todayDropGuidanceOverlay")).toHaveCount(0);
  await page.mouse.up();
  expect(await saveCount(page)).toBe(before);
});

test("Date change rejects an already active NextStep adoption drag", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.today.items = [{ text: "日付変更後も残る項目", done: false, sourceKey: "manual:date-guard" }];
  await prepare(page, fixture, 860);
  const before = await saveCount(page);
  await beginDrag(page, page.locator('.nextStepCard[data-project-id="sample-stretch"]'));
  await expect(page.locator(".projectDragGhost")).toBeVisible();
  await expect(page.locator(".todayGrid")).toHaveClass(/todayGrid--dropGuidance/);
  const target = await page.locator(".todayRow").first().boundingBox();
  expect(target).not.toBeNull();
  await page.mouse.move(target!.x + target!.width * 0.75, target!.y + target!.height / 2, { steps: 6 });
  await expect(page.locator(".todayGrid")).toHaveClass(/todayGrid--dropTarget/);
  await expect(page.locator(".todayDropIndicator")).toBeVisible();
  const next = structuredClone(await currentConfig(page));
  next.today.date = "2026-08-14";
  // A visible config change proves the watcher has reached React before pointerup.
  next.projects[1].name = "日付変更を受信済み";
  await page.evaluate((config) => {
    (window as Window & {
      __LIFE_LAUNCHER_VISUAL_QA__: { updateConfig: (config: AppConfig) => void };
    }).__LIFE_LAUNCHER_VISUAL_QA__.updateConfig(config);
  }, next);
  await page.clock.runFor(300);
  await expect(page.locator('.nextStepCard[data-project-id="sample-stretch"]')).toContainText(next.projects[1].name);
  await page.mouse.up();
  await expect(page.locator(".projectDragGhost")).toHaveCount(0);
  expect(await saveCount(page)).toBe(before);
  expect((await currentConfig(page)).today).toEqual(next.today);
  await expect(page.locator(".todayRow")).toHaveCount(1);
});

test("a wide row follows the pointer onto the Today heading and the unused card space", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.today.items = [];
  await prepare(page, fixture, 1366);
  const before = await saveCount(page);
  const card = page.locator(".focusBand");
  for (const [index, project] of ["sample-learning", "sample-stretch"].entries()) {
    const source = page.locator('.nextStepCard[data-project-id="' + project + '"]');
    await beginDrag(page, source);
    const area = (await card.boundingBox())!;
    const header = (await page.locator(".todaySectionBar").boundingBox())!;
    const x = area.x + area.width / 2;
    const y = index === 0 ? header.y + header.height / 2 : area.y + area.height - 6;
    await page.mouse.move(x, y, { steps: 12 });
    await expect(page.locator(".todayGrid")).toHaveClass(/todayGrid--dropTarget/);
    const preview = (await page.locator(".projectDragGhost").boundingBox())!;
    expect(preview.x).toBeLessThan(x);
    expect(preview.x + preview.width).toBeGreaterThan(x);
    expect(preview.y).toBeLessThan(y);
    expect(preview.y + preview.height).toBeGreaterThan(y);
    await page.mouse.up();
    await expect(page.locator(".todayRow")).toHaveCount(index + 1);
    await expect(source).toBeVisible();
  }
  await expect.poll(() => saveCount(page)).toBe(before + 2);
  expect((await currentConfig(page)).today.items.map((item) => item.projectId)).toEqual([
    "sample-learning",
    "sample-stretch",
  ]);
});

test("project drag slides neighbours, previews the project colour and cancels cleanly", async ({ page }) => {
  const fixture = createFullTodayFixture();
  fixture.config.today.items = fixture.config.today.items.slice(0, 2);
  await prepare(page, fixture, 1366);
  await page.setViewportSize({ width: 1366, height: 850 });
  const source = page.locator('.nextStepCard[data-project-id="sample-writing"]');
  const other = page.locator('.nextStepCard[data-project-id="sample-stretch"]');
  const before = await saveCount(page);
  const box = (await other.boundingBox())!;
  await beginDrag(page, source);
  await page.mouse.move(box.x + 200, box.y + 18, {steps: 8});
  await expect.poll(async () => (await other.boundingBox())!.y).toBeGreaterThan(box.y + 32);
  const slot = (await page.locator(".todayPickerEntry").boundingBox())!;
  await page.mouse.move(slot.x + slot.width / 2, slot.y + slot.height / 2, {steps: 12});
  const card = page.locator(".focusBand");
  await expect(card).toHaveAttribute("data-project-color", "violet");
  const color = await page.locator(".projectDragGhost").evaluate(el => getComputedStyle(el).borderTopColor);
  await expect(card).toHaveCSS("border-top-color", color);
  await expect(page.locator(".todayDropIndicator")).toHaveCSS("background-color", color);
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator("[data-reordering],.todayDropGuidanceOverlay,.focusBand[data-project-color]")).toHaveCount(0);
  expect(await saveCount(page)).toBe(before);
});

test("returning a dragged project restores the Today picker without tinting its label", async ({ page }) => {
  const fixture = createFullTodayFixture();
  fixture.config.today.items = fixture.config.today.items.slice(0, 2);
  await prepare(page, fixture, 1366);
  const button = page.locator(".todayPickerEntry");
  const source = page.locator('.nextStepCard[data-project-id="sample-writing"]');
  const slot = (await button.boundingBox())!;
  const start = (await source.boundingBox())!;
  const before = await saveCount(page);
  const normal = await button.evaluate(el => getComputedStyle(el).color);

  await beginDrag(page, source);
  await page.mouse.move(slot.x + slot.width / 2, slot.y + slot.height / 2, { steps: 6 });
  await expect(page.locator(".todayGrid")).toHaveClass(/todayGrid--dropTarget/);
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2, { steps: 6 });
  await expect(page.locator(".todayGrid")).not.toHaveClass(/todayGrid--dropTarget/);

  // Start sampling at the DOM change, before Playwright can miss the first painted frame.
  const frames = await button.evaluateHandle(el => {
    const grid = el.closest(".todayGrid")!;
    const label = el.querySelector(".todayPickerEntryVisual")!;
    const colors: string[] = [];
    const observer = new MutationObserver(() => {
      if (grid.classList.contains("todayGrid--dropGuidance")) return;
      observer.disconnect();
      const capture = () => {
        colors.push(getComputedStyle(label).color);
        if (colors.length < 12) requestAnimationFrame(capture);
      };
      capture();
    });
    observer.observe(grid, { attributes: true, attributeFilter: ["class"] });
    return colors;
  });
  await page.mouse.up();
  await expect.poll(() => frames.evaluate(colors => colors.length)).toBe(12);
  const colors = await frames.jsonValue();
  expect([...new Set(colors)]).toEqual([normal]);
  await expect(button).toHaveAccessibleName("今日やるものを選ぶ");
  expect(await saveCount(page)).toBe(before);
  await button.hover();
  await expect.poll(() => button.evaluate(el => getComputedStyle(el).color)).not.toBe(normal);
});

test("source tabs slide with keyboard navigation and respect reduced motion", async ({ page }) => {
  await installTauriMock(page, createPublicFixture(), "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  const projects = page.locator(".projectsTab");
  const wishes = page.locator(".wishlistTab");
  await projects.focus();
  const slide = await page.evaluateHandle(() => {
    const seen = { moving: false };
    const observer = new MutationObserver(records => {
      if (records.some(record => record.attributeName === "data-moving")) {
        seen.moving = true;
        observer.disconnect();
      }
    });
    observer.observe(document.querySelector(".sourceTabs")!, { subtree: true, attributes: true });
    return seen;
  });
  await page.keyboard.press("ArrowRight");
  await expect(wishes).toBeFocused();
  await expect(wishes.locator(".sourceTabFace")).toHaveCount(1);
  await expect.poll(() => slide.evaluate(state => state.moving)).toBe(true);
  await expect(page.locator(".inboxBand")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.keyboard.press("ArrowLeft");
  await expect(projects).toBeFocused();
  await expect(page.locator("#list")).toHaveCSS("opacity", "1");
  await expect(page.locator(".projectsBand")).toBeVisible();
});
