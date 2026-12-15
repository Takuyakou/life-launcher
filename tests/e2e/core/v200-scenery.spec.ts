import { test, expect, type Page } from "@playwright/test";
import { createFullTodayFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";

async function open(page: Page) {
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await page.setViewportSize({ width: 1366, height: 768 });
  await installTauriMock(page, createFullTodayFixture(), "main");
  await page.goto("/");
  await expect(page.locator(".sceneChip")).toBeVisible();
}
test("the city replaces space, blends over the old picture and releases covered frames", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => localStorage.setItem("life-launcher-v2-display-v1",
    JSON.stringify({ scene: 2, randomScene: false, period: 5 })));
  await open(page);
  // Slow the compositor timeline while asserting mid-fade frames so software-rendered CI
  // runners cannot finish the 750ms Web Animation before Playwright inspects opacity.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  const setRate = (playbackRate: number) =>
    cdp.send("Animation.setPlaybackRate", { playbackRate });
  try {
    await expect(page.locator(".sceneChip")).toContainText("街");
    await page.locator(".sceneChip").click();
    const choices = page.locator(".sceneChoices button");
    await expect(choices).toHaveText(["山", "海", "街", "無地"]);
    const frames = page.locator(".launchDeck .landscapeFrame");
    await expect(frames).toHaveCount(1);
    await setRate(0.1);
    await choices.nth(0).click();
    await expect.poll(() => frames.evaluateAll(nodes => {
      const opacity = nodes.map(node => Number(getComputedStyle(node).opacity));
      return opacity.length === 2 && opacity[0] === 1 && opacity[1]! > 0 && opacity[1]! < 1;
    })).toBe(true);
    await choices.nth(1).click();
    await choices.nth(2).click();
    await setRate(10);
    await expect(frames).toHaveCount(1);
    await expect(page.locator(".launchDeck .landscape")).toHaveAttribute("data-scene", "2");
    await setRate(0.1);
    await page.locator(".timeChoices button").nth(1).click();
    await expect(frames).toHaveCount(2);
    await setRate(10);
    await expect(frames).toHaveCount(1);
    await setRate(0.1);
    await choices.nth(1).click();
    const preview = page.locator(".sceneChip .landscapeFrame");
    await expect.poll(() => page.evaluate(() =>
      [".launchDeck", ".sceneChip"].every(selector => {
        const layers = document.querySelectorAll(selector + " .landscapeFrame");
        if (layers.length !== 2) return false;
        const opacity = Number(getComputedStyle(layers[1]!).opacity);
        return opacity > 0 && opacity < 1 && getComputedStyle(layers[0]!).opacity === "1";
      })
    )).toBe(true);
    await setRate(10);
    await expect(frames).toHaveCount(1);
    await expect(preview).toHaveCount(1);
    await setRate(0.1);
    await page.locator(".timeChoices button").nth(4).click();
    await expect(choices.first().locator("canvas")).toHaveCount(2);
    await setRate(10);
    await expect(frames).toHaveCount(1);
    await expect(choices.first().locator("canvas")).toHaveCount(1);
    await setRate(0.1);
    await choices.nth(0).click();
    await expect(frames).toHaveCount(2);
    await page.getByRole("switch", { name: "背景の動き" }).click();
    await expect(page.locator(".launchDeck .landscape")).toHaveAttribute("data-moving", "false");
    expect(await frames.count()).toBe(1);
    expect(await preview.count()).toBe(1);
    await setRate(1);
    await choices.nth(1).click();
    expect(await frames.count()).toBe(1);
    expect(await preview.count()).toBe(1);
    await expect(page.locator(".launchDeck .glint")).toHaveCSS("animation-name", "none");
    await page.locator(".timeChoices button").nth(2).click();
    expect(await frames.count()).toBe(1);
    expect(await preview.count()).toBe(1);
    expect(await choices.first().locator("canvas").count()).toBe(1);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await choices.nth(2).click();
    expect(await frames.count()).toBe(1);
    expect(await preview.count()).toBe(1);
    await page.getByRole("switch", { name: "背景の動き" }).click();
    await choices.nth(0).click();
    expect(await frames.count()).toBe(1);
  } finally {
    await setRate(1).catch(() => undefined);
    await cdp.detach().catch(() => undefined);
  }
});

test("all scenery/time combinations, restoration, independent timer and dimming", async ({
  page,
}) => {
  await open(page);
  const button = page.locator(".sceneChip");
  await button.click();
  const art = page.locator(".launchDeck .landscape");
  for (let scene = 0; scene < 4; scene++) {
    await page.locator(".sceneChoices button").nth(scene).click();
    for (let time = 0; time < 7; time++) {
      await page.locator(".timeChoices button").nth(time).click();
      if (process.env.SCENERY_SHOTS) {
        await page.keyboard.press("Escape");
        await page.locator(".launchDeck").screenshot({
          path: `${process.env.SCENERY_SHOTS}/${time}-${scene}.png`,
          animations: "disabled",
        });
        await button.click();
      }
      if (scene === 3) await expect(art).toHaveCount(0);
      else {
        await expect(art).toHaveAttribute("data-sky", String(time));
        await expect(art).toHaveAttribute("data-scene", String(scene));
      }
    }
  }
  await page.locator(".sceneChoices button").first().click();
  await page.getByRole("button", { name: "夕方", exact: true }).click();
  await page.getByRole("switch", { name: "背景の動き" }).click();
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  await page.reload();
  await expect(button).toContainText("夕方");
  await expect(art).toHaveAttribute("data-moving", "false");
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".appShell")).toHaveAttribute("data-focusing", "true");
  await expect(page.locator(".sidebar")).toHaveCSS("opacity", "0.64");
  await page.locator(".sidebar").hover();
  await expect(page.locator(".sidebar")).toHaveCSS("opacity", "1");
  await page.locator(".timerControls button").first().click();
  await expect(page.locator(".appShell")).toHaveAttribute("data-focusing", "false");
  await page.getByRole("button", { name: "タイマーを大きく表示" }).click();
  await expect(page.locator(".expandedTimer .landscape")).toHaveAttribute("data-sky", "4");
});
test("automatic daylight changes without a timer, switching off focus survives reopening", async ({
  page,
}) => {
  await open(page);
  await page.locator(".focusSwitch").click();
  await page.reload();
  await expect(page.locator(".focusSwitch")).toHaveAttribute("aria-checked", "false");
  await page.clock.fastForward(5 * 3600 * 1000);
  await expect(page.locator(".sceneChip")).toContainText("午後");
  await page.setViewportSize({ width: 860, height: 560 });
  await page.locator(".sceneChip").click();
  await expect(page.getByRole("switch", { name: "背景の動き" })).toBeInViewport();
});

test("random scenery changes at launch and time boundaries, never when opening a timer", async ({ page }) => {
  await open(page);
  const scene = page.locator(".launchDeck .landscape");
  const menu = page.locator(".sceneChip");
  const shuffle = page.getByRole("switch", { name: "景色をランダムにする" });
  const current = async () => {
    await expect(scene).toHaveAttribute("data-scene", /^[012]$/);
    return scene.getAttribute("data-scene");
  };
  const initial = await current();
  await menu.click();
  await expect(shuffle).toBeChecked();
  await page.getByRole("switch", { name: "背景の動き" }).click();
  expect(await current()).toBe(initial);
  await page.reload();
  const next = await current();
  expect(next).not.toBe(initial);
  await expect(scene).toHaveAttribute("data-moving", "false");
  await page.clock.fastForward(5 * 3600 * 1000);
  await expect(scene).toHaveAttribute("data-sky", "3");
  const afternoon = await current();
  expect(afternoon).not.toBe(next);
  await page.locator(".cardTools button").last().click();
  await expect(page.locator(".expandedTimer .landscape")).toHaveAttribute("data-scene", afternoon!);
  await page.keyboard.press("Escape");
  await expect(page.locator(".expandedTimer")).toHaveCount(0);
  await menu.click();
  await page.getByRole("button", { name: "夕方", exact: true }).click();
  const fixed = await current();
  expect(fixed).not.toBe(afternoon);
  await page.clock.fastForward(7 * 3600 * 1000);
  expect(await current()).toBe(fixed);
  await shuffle.click();
  await expect(shuffle).not.toBeChecked();
  await page.reload();
  expect(await current()).toBe(fixed);
  await menu.click();
  await page.getByRole("button", { name: "無地", exact: true }).click();
  await shuffle.click();
  await expect(shuffle).toBeChecked();
  await current();
  await page.getByRole("button", { name: "海", exact: true }).click();
  await expect(shuffle).not.toBeChecked();
  await page.reload();
  await expect(scene).toHaveAttribute("data-scene", "1");
});

test("opening the mini window keeps the same draw and follows manual scene changes", async ({ page, context }) => {
  await open(page);
  const main = page.locator(".launchDeck .landscape");
  const scene = await main.getAttribute("data-scene");
  const mini = await context.newPage();
  await installTauriMock(mini, createFullTodayFixture(), "life-launcher-mini");
  await mini.goto("/?view=mini");
  const small = mini.locator(".miniShell .landscape");
  await expect(small).toHaveAttribute("data-scene", scene!);
  await expect(main).toHaveAttribute("data-scene", scene!);
  await page.locator(".sceneChip").click();
  await page.getByRole("button", { name: "無地", exact: true }).click();
  await expect(small).toHaveCount(0);
  await page.getByRole("switch", { name: "景色をランダムにする" }).click();
  await expect(small).toHaveAttribute("data-scene", (await main.getAttribute("data-scene"))!);
});
