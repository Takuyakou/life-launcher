import { expect, test, type Page } from "@playwright/test";
import type { AppConfig } from "../../../src/types";
import { createFullTodayFixture, createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

type Controls = Window & {
  __LIFE_LAUNCHER_VISUAL_QA__: {
    currentConfig: () => AppConfig;
    updateConfig: (config: AppConfig) => void;
    setSaveConfigDelay: (ms: number) => void;
    setSaveConfigFailure: (fail: boolean) => void;
    invokeCalls: { command: string }[];
  };
};

test("sending the last visible project to Today keeps keyboard focus in the list", async ({ page }) => {
  const fixture = createPublicFixture();
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await page.locator(".hideToday").click();
  await expect(page.locator(".nextStepCard")).toHaveCount(1);
  await page.locator(".nextStepTodayAdd").press("Enter");
  await expect(page.locator(".todayRow")).toHaveCount(3);
  await expect(page.locator("#list .showHidden")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator(".hideToday")).toBeFocused();
  await expect(page.locator(".nextStepCard")).toHaveCount(2);
});

async function prepare(page: Page, individual = true, count = 5) {
  const fixture = createFullTodayFixture();
  const step = fixture.config.projects[0]!.nextStep!;
  if (individual) step.defaultTimerMinutes = 20;
  else delete step.defaultTimerMinutes;
  fixture.config.today.items[0]!.defaultTimerMinutes = 12;
  for (let i = fixture.config.projects.length; i < count; i++) {
    fixture.config.projects.push({
      ...fixture.config.projects[1]!,
      weeklyFocus: false,
      id: "long-" + i,
      name: "企画" + i,
    });
  }
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  const value = page.locator(".minuteAdjust");
  await expect(value).toBeVisible();
  const current = () =>
    page.evaluate(() => {
      const qa = (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__;
      const config = qa.currentConfig();
      return {
        writes: qa.invokeCalls.filter((c) => c.command === "save_config").length,
        global: config.settings.defaultTimerMinutes,
        step: config.projects[0]!.nextStep!.defaultTimerMinutes ?? null,
        today: config.today.items[0]!.defaultTimerMinutes,
      };
    });
  return { value, current, start: page.locator(".doNowStartSecondary") };
}

test("Shift+arrows stay on minutes during a save without another edit", async ({ page }) => {
  const { value, current } = await prepare(page);
  await page.evaluate(() =>
    (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigDelay(1000),
  );
  await value.press("Enter");
  const input = page.locator(".minuteValue input");
  await input.fill("35");
  await input.press("Enter");
  await expect(value).toHaveAttribute("aria-disabled", "true");
  for (const key of ["Shift+ArrowDown", "Shift+ArrowUp"]) {
    await page.keyboard.press(key);
    await expect(value).toBeFocused();
  }
  await page.clock.runFor(1500);
  await expect(value).toHaveAttribute("aria-disabled", "false");
  await expect(value).toHaveText("35分");
  await expect.poll(current).toMatchObject({ writes: 1, step: 35 });
});

for (const individual of [true, false]) {
  test(
    "normal timer saves the displayed owner and starts after commit, individual=" + individual,
    async ({ page }) => {
      const { value, start, current } = await prepare(page, individual);
      const original = individual ? 20 : 25;
      await expect(value).toHaveAttribute(
        "aria-description",
        individual ? /この一手だけ/ : /全体の既定値/,
      );
      await value.hover();
      await page.mouse.wheel(0, -90);
      await expect(value).toHaveText(original + 5 + "分");
      await start.click();
      await expect(page.locator(".timerDock .timerClock")).toHaveText(
        new RegExp("^(" + (original + 5) + ":00|" + (original + 4) + ":59)$"),
      );
      await expect.poll(current).toEqual({
        writes: 1,
        global: individual ? 25 : 30,
        step: individual ? 25 : null,
        today: individual ? 25 : 12,
      });
      await expect(page.locator(".timerControls button").first()).toBeFocused();
    },
  );

  test("editing never starts the timer, individual=" + individual, async ({ page }) => {
    const { value, current } = await prepare(page, individual);
    const original = await current();
    await value.click();
    const input = page.locator(".minuteValue input");
    await input.fill("88");
    await input.press("Escape");
    expect(await current()).toEqual(original);
    await value.click();
    await input.fill("32.7");
    await input.press("Enter");
    await expect(value).toHaveText("33分");
    await expect(value).toBeFocused();
    await expect(value).toHaveAttribute("aria-disabled", "false");
    await value.press("Enter");
    await input.press("ArrowUp");
    await input.press("ArrowUp");
    await input.press("Enter");
    await expect(value).toBeFocused();
    await expect.poll(current).toMatchObject({ writes: 2 });
    await expect(value).toHaveText("35分");
    const box = (await value.boundingBox())!;
    await page.mouse.move(box.x + 10, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(box.x + 10, box.y + 4, { steps: 3 });
    await page.mouse.up();
    await expect(value).toHaveText("37分");
    await expect.poll(current).toEqual({
      writes: 3,
      global: individual ? 25 : 37,
      step: individual ? 37 : null,
      today: individual ? 37 : 12,
    });
    await expect(page.locator(".timerDock")).toHaveCount(0);
  });
  test(
    "plain arrows traverse minutes without saving, individual=" + individual,
    async ({ page }) => {
      const { value, current, start } = await prepare(page, individual);
      const original = await current();
      const short = page.locator(".doNowStartPrimary");
      await short.focus();
      for (const [forward, back] of [
        ["ArrowDown", "ArrowUp"],
        ["ArrowRight", "ArrowLeft"],
      ] as const) {
        await page.keyboard.press(forward);
        await expect(value).toBeFocused();
        await page.keyboard.press(forward);
        await expect(start).toBeFocused();
        await page.keyboard.press(back);
        await expect(value).toBeFocused();
        await page.keyboard.press(back);
        await expect(short).toBeFocused();
      }
      await page.clock.runFor(400);
      expect(await current()).toEqual(original);
      const input = page.locator(".minuteValue input");
      await value.press("Enter");
      await expect(input).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Shift+ArrowUp");
      await page.clock.runFor(500);
      await expect(input).toHaveValue(individual ? "24" : "29");
      expect(await current()).toEqual(original);
      await page.keyboard.press("Escape");
      await expect(value).toBeFocused();
      await expect(value).toHaveText(individual ? "20分" : "25分");
      expect(await current()).toEqual(original);
      await page.keyboard.press("ArrowDown");
      await expect(start).toBeFocused();
    },
  );
}

test("the running timer stays in the main arrow route, including pause and resume", async ({
  page,
}) => {
  const { current } = await prepare(page);
  const before = await current();
  await page.locator(".doNowStartPrimary").press("Enter");
  const controls = page.locator(".timerDock .timerControls button");
  const tools = page.locator(".timerDock .cardTools button");
  await expect(controls.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(controls.first()).toContainText("再開");
  for (const [key, target] of [
    ["ArrowUp", tools.last()],
    ["ArrowLeft", tools.first()],
    ["ArrowRight", tools.last()],
    ["ArrowDown", controls.first()],
    ["ArrowRight", controls.last()],
    ["ArrowDown", page.locator(".todaySectionDisclosure")],
    ["ArrowUp", controls.last()],
    ["ArrowLeft", controls.first()],
  ] as const) {
    await page.keyboard.press(key);
    await expect(target).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(controls.first()).toContainText("一時停止");
  await page.keyboard.press("ArrowDown");
  await expect(controls.last()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".todaySectionDisclosure")).toBeFocused();
  expect(await current()).toEqual(before);
});

test("the list toolbar keeps one vertical tab stop and its own left/right commands", async ({
  page,
}) => {
  const { current } = await prepare(page);
  const before = await current();
  await page.locator("#listToggle").press("ArrowDown");
  await expect(page.locator(".projectsTab")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".sectionGhostButton")).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(".wishlistTab")).toBeFocused();
  await expect(page.locator(".wishlistTab")).toHaveAttribute("aria-selected", "true");
  await page.keyboard.press("ArrowUp");
  await expect(page.locator("#listToggle")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.locator(".wishlistTab")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".projectsTab")).toBeFocused();
  await expect(page.locator(".projectsTab")).toHaveAttribute("aria-selected", "true");
  expect(await current()).toEqual(before);
});

test("a failed save cancels the linked start and restores the value", async ({ page }) => {
  const { value, start } = await prepare(page);
  await page.evaluate(() =>
    (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigFailure(true),
  );
  await value.click();
  await page.locator(".minuteValue input").fill("45");
  await start.click();
  await expect(value).toHaveText("20分");
  await expect(page.locator(".timerDock")).toHaveCount(0);
});

test("expanded timer can start the shown step from idle and return without stopping", async ({
  page,
}) => {
  await prepare(page);
  await page.locator(".cardTools button").last().click();
  const clock = page.locator(".expandedTimerClock");
  await expect(clock).toHaveText("20:00");
  const dialog = page.locator(".expandedTimer");
  await dialog.evaluate(async (el) => {
    await Promise.all(el.getAnimations({ subtree: true })
      .filter((a) => a instanceof CSSAnimation && a.animationName.endsWith("-enter"))
      .map((a) => a.finished));
  });
  const initialClock = await clock.boundingBox();
  const originalDialog = await dialog.elementHandle();
  await dialog.getByRole("button", { name: "20分で開始" }).click();
  await expect(page.locator(".expandedTimerActions button")).toHaveCount(2);
  expect(await originalDialog.evaluate((el) => el === document.querySelector(".expandedTimer"))).toBe(true);
  expect(await clock.boundingBox()).toEqual(initialClock);
  await expect(dialog.getByRole("button", { name: "一時停止" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator(".expandedTimer")).toHaveCount(0);
  await expect(page.locator(".timerStateBadge")).toHaveText("実行中");
});

test("20 projects keep selection, reach the last row, and restore keyboard focus", async ({
  page,
}) => {
  await page.setViewportSize({ width: 860, height: 560 });
  const { current } = await prepare(page, true, 20);
  const bar = page.locator("#rangeButton");
  const list = page.locator("#list");
  const rows = list.locator(".nextStepCard");
  await expect(rows).toHaveCount(6);
  await expect(bar).toContainText("残り14件を表示");
  await bar.click();
  await expect(rows).toHaveCount(20);
  await page.locator(".hideToday").click();
  await expect(rows).toHaveCount(19);
  await page.locator(".hideToday").click();
  await page.locator(".wishlistTab").click();
  await page.locator(".projectsTab").click();
  await expect(rows).toHaveCount(20);
  // Wait for the existing section-open spring before jumping to its last row.
  await expect(list.locator(".projectsBand > div").last()).toHaveCSS("overflow", "visible");
  await list.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await expect(page.locator(".nextStepCardControls")).toContainText("20 / 20件");
  await expect(rows.last()).toBeInViewport({ ratio: 1 });
  await page.locator(".doNowStartPrimary").click();
  await expect(page.locator(".timerControls button").first()).toBeFocused();
  await expect(page.locator(".cardTools button").last()).toBeInViewport();
  await expect(rows.last()).toBeInViewport({ ratio: 1 });
  await expect(rows.last().getByRole("button", { name: "今日へ" })).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".nextStepCardControls")).toContainText("17–20 / 20件");
  await bar.press("ArrowUp");
  await expect(rows.last().locator(":focus")).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("ArrowDown");
  await expect(bar).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("button", { name: "先頭に戻る" })).toBeFocused();
  await page.getByRole("button", { name: "先頭に戻る" }).press("Enter");
  await expect(page.locator(".projectsTab")).toBeFocused();
  await expect(rows).toHaveCount(20);
  await bar.press("Space");
  await expect(bar).toBeFocused();
  await expect(rows).toHaveCount(6);
  expect((await current()).writes).toBe(0);
});

test("auto-start ignores a second press while the first change is being saved", async ({
  page,
}) => {
  const { current } = await prepare(page);
  const button = page.getByRole("button", { name: "Windows自動起動" });
  await page.evaluate(() =>
    (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__.setSaveConfigDelay(650),
  );
  await button.evaluate((target: HTMLButtonElement) => {
    target.click();
    target.click();
  });
  await expect(button).toBeDisabled();
  await expect(button).toHaveAttribute("aria-busy", "true");
  await expect(button).toBeEnabled();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  expect((await current()).writes).toBe(1);
  expect(
    await page.evaluate(
      () =>
        (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__.invokeCalls.filter(
          (call) => call.command === "set_autostart",
        ).length,
    ),
  ).toBe(1);
});

test("the 9 to 6 filter boundary preserves the user's choice to expand", async ({ page }) => {
  const { current } = await prepare(page, true, 9);
  const toggle = page.locator(".hideToday");
  const bar = page.locator("#rangeButton");
  const rows = page.locator("#list .nextStepCard");
  await page.evaluate(() => {
    const qa = (window as Controls).__LIFE_LAUNCHER_VISUAL_QA__;
    const config = structuredClone(qa.currentConfig());
    config.today.items = config.projects.slice(0, 3).map((project) => ({
      text: project.nextStep!.text,
      done: false,
      projectId: project.id,
      sourceKey: "project:" + project.id,
      sourceGenerationId: project.nextStep!.generationId,
    }));
    qa.updateConfig(config);
  });
  await expect(page.locator(".todayRow").nth(2)).toContainText("見出しを3つ書き出す");
  for (const expanded of [false, true]) {
    if (expanded) await bar.click();
    await toggle.click();
    await expect(page.locator(".projectsTab")).toHaveAccessibleName("次の一手 6件");
    await expect(bar).toHaveCount(0);
    await expect(rows).toHaveCount(6);
    await toggle.click();
    await expect(bar).toHaveAttribute("aria-expanded", String(expanded));
    await expect(rows).toHaveCount(expanded ? 9 : 6);
  }
  expect((await current()).writes).toBe(0);
});

test("bulk import follows toolbar hover or keyboard focus, not pointer focus left on the switch", async ({ page }) => {
  await prepare(page);
  const toggle = page.locator(".hideToday");
  const bulk = page.locator(".listToolbar .sectionGhostButton");
  for (const width of [1200, 860]) {
    await page.setViewportSize({ width, height: 680 });
    await toggle.hover();
    await expect(bulk).toHaveCSS("opacity", "1");
    await toggle.click();
    await page.mouse.move(0, 0);
    await expect(toggle).toBeFocused();
    await expect(bulk).toHaveCSS("opacity", "0");
    await page.keyboard.press("Shift+Tab");
    await expect(bulk).toBeFocused();
    await expect(bulk).toHaveCSS("opacity", "1");
  }
});

test("filter exit preserves the complete visible row and never flashes it back at the end", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await prepare(page);
  const frame = await page.locator(".hideToday").evaluate(async (toggle: HTMLButtonElement) => {
    const first = document.querySelector<HTMLElement>(".projectGrid .nextStepCard")!;
    const sample = (row: Element) => {
      const base = row.getBoundingClientRect();
      return [".projectAppearanceButton", ".nextStepTextRegion p", ".nextStepTodayStatus", ".nextStepRegionMenu"].map((selector) => {
        const part = row.querySelector(selector)!;
        const box = part.getBoundingClientRect();
        return [part.textContent, box.x - base.x, box.y - base.y, box.width, box.height];
      });
    };
    const before = sample(first);
    toggle.click();
    await Promise.resolve();
    const ghost = document.querySelector<HTMLElement>("[data-leaving]")!;
    const exit = ghost.getAnimations()[0]!;
    exit.pause();
    exit.currentTime = 0;
    const start = sample(ghost);
    const inert = ghost.inert && !ghost.querySelector("[data-project-id],[tabindex],[id]");
    exit.currentTime = 100;
    const midway = Number(getComputedStyle(ghost).opacity);
    exit.currentTime = Number(exit.effect!.getTiming().duration);
    const end = Number(getComputedStyle(ghost).opacity);
    exit.play();
    return { before, start, inert, midway, end };
  });
  expect(frame.start).toEqual(frame.before);
  expect(frame.inert).toBe(true);
  expect(frame.midway).toBeGreaterThan(0);
  expect(frame.midway).toBeLessThan(1);
  expect(frame.end).toBe(0);
  await expect(page.locator("[data-leaving]")).toHaveCount(0);
});

test("filter movement reverses from the current position and removes hit targets immediately", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await prepare(page, true, 20);
  const toggle = page.locator(".hideToday");
  const positions = await toggle.evaluate((button: HTMLButtonElement) => {
    const rows = document.querySelectorAll<HTMLElement>(".projectGrid .nextStepCard");
    const first = rows[0]!;
    const second = rows[1]!;
    const initial = second.getBoundingClientRect().top;
    button.click();
    return new Promise<number[]>((resolve) =>
      requestAnimationFrame(() => {
        const midway = second.getAnimations().find((a) => a.effect?.getTiming().duration === 240);
        if (midway) {
          midway.pause();
          midway.currentTime = 80;
        }
        const y = second.getBoundingClientRect().top;
        const removed =
          !first.isConnected && document.querySelector("[data-leaving]")?.hasAttribute("inert");
        button.click();
        queueMicrotask(() =>
          resolve([initial, y, second.getBoundingClientRect().top, Number(removed)]),
        );
      }),
    );
  });
  expect(positions[1]).toBeLessThan(positions[0]!);
  expect(Math.abs(positions[1]! - positions[2]!)).toBeLessThan(3);
  expect(positions[3]).toBe(1);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await toggle.click();
  await expect(page.locator("[data-leaving]")).toHaveCount(0);
  await expect(page.locator(".nextStepCard")).toHaveCount(6);
});

test("Today switch slides and changes both fills together, including when reversed", async ({ page }) => {
  await prepare(page);
  const toggle = page.locator(".hideToday");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const result = await toggle.evaluate(async (button) => {
    const track = button.querySelector("i")!;
    const sample = () => [
      getComputedStyle(track).backgroundColor,
      getComputedStyle(track, "::after").backgroundColor,
      getComputedStyle(track, "::after").transform,
    ];
    const off = sample();
    button.click();
    // React commits the external store update at the microtask boundary.
    await Promise.resolve();
    if (button.getAttribute("aria-checked") !== "true") throw new Error("Switch did not turn on");
    const animations = track.getAnimations({ subtree: true });
    for (const a of animations) {
      a.pause();
      a.currentTime = Number(a.effect!.getTiming().duration) / 2;
    }
    const midway = sample();
    for (const a of animations) a.finish();
    const on = sample();
    return { off, midway, on };
  });
  for (const [i, value] of result.midway.entries()) {
    expect(value).not.toBe(result.off[i]);
    expect(value).not.toBe(result.on[i]);
  }
  await toggle.click();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  await expect(toggle.locator("i")).toHaveCSS("background-color", result.on[0]);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await toggle.click();
  await expect(toggle.locator("i")).toHaveCSS("background-color", result.off[0]);
  await expect(toggle.locator("i")).toHaveCSS("transition-duration", "0s");
});

test("hiding every source leaves no redundant status on either tab", async ({ page }) => {
  const fixture = createPublicFixture();
  fixture.config.projects = fixture.config.projects.slice(0, 1);
  fixture.config.inbox = fixture.config.inbox.slice(0, 1);
  fixture.config.today.items = [
    { ...fixture.config.today.items[0]!, sourceGenerationId: fixture.config.projects[0]!.nextStep?.generationId },
    { text: fixture.config.inbox[0]!.text, sourceKey: "wishlist:sample-later", done: false },
  ];
  await page.clock.install({ time: new Date(FIXTURE_NOW) });
  await installTauriMock(page, fixture, "main");
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".nextStepCard")).toHaveCount(1);
  const toggle = page.locator(".hideToday");
  await toggle.click();
  await expect(page.locator(".nextStepCard")).toHaveCount(0);
  const list = page.locator("#list");
  const reveal = list.getByRole("button", { name: "すべて今日の3件に入っています。", exact: true });
  await expect(reveal).toBeVisible();
  await expect(reveal.locator(".uiIcon")).toBeVisible();
  await expect(page.locator(".nextStepCardControls")).toHaveCount(0);
  const area = (await list.boundingBox())!;
  const button = (await reveal.boundingBox())!;
  expect(Math.abs(button.x + button.width / 2 - (area.x + area.width / 2))).toBeLessThan(1);
  expect(button.y - area.y).toBeCloseTo(16, 0);
  const idleColor = await reveal.evaluate((el) => getComputedStyle(el).color);
  await expect(reveal).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await reveal.hover();
  await expect(reveal).toHaveCSS("color", "rgb(255, 206, 91)");
  await page.mouse.move(0, 0);
  await expect(reveal).toHaveCSS("color", idleColor);
  await reveal.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(reveal).toBeFocused();
  await expect(reveal).toHaveCSS("color", "rgb(255, 206, 91)");
  await reveal.click();
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(reveal).toHaveCount(0);
  await expect(page.locator(".nextStepCard")).toHaveCount(1);
  await toggle.click();
  await expect(reveal).toBeVisible();
  await expect(page.getByText("今日の3件を隠しています")).toHaveCount(0);
  await page.locator(".wishlistTab").click();
  await expect(page.locator(".inboxBody")).toBeAttached();
  await expect(reveal).toHaveCount(0);
  await expect(page.locator(".inboxRow")).toHaveCount(0);
  await expect(page.getByText("今日の3件を隠しています")).toHaveCount(0);
  await toggle.click();
  await expect(page.locator(".inboxRow")).toHaveCount(1);
  await page.locator(".projectsTab").click();
  await expect(page.locator(".nextStepCard")).toHaveCount(1);
});

test("Today keeps text and the complete menu border clear of all hover controls", async ({ page }) => {
  await prepare(page, true, 20);
  const rows = page.locator(".todayRow");
  const row = rows.first();
  const menu = row.locator(".todayRowMenu");
  const title = row.locator(".todayTextButton");
  for (const viewport of [{ width: 1200, height: 680 }, { width: 860, height: 560 }]) {
    await page.setViewportSize(viewport);
    await page.mouse.move(0, 0);
    const before = await title.boundingBox();
    const resting = await menu.boundingBox();
    await menu.hover();
    await expect(row.locator(".todayItemMeta")).toHaveCSS("opacity", "0");
    await expect(row.locator(".todayCardFooter")).toHaveCSS("opacity", "1");
    await expect(menu).toHaveCSS("border-top-style", "solid");
    expect(await menu.boundingBox()).toEqual(resting);
    expect(await title.boundingBox()).toEqual(before);
    const check = await menu.evaluate((el) => {
      const card = el.closest(".todayRow")!;
      const box = card.getBoundingClientRect();
      const btn = el.getBoundingClientRect();
      const tools = card.querySelector(".todayCardFooter")!.getBoundingClientRect();
      const s = getComputedStyle(el);
      return {
        clearance: Math.min(box.right - btn.right, box.bottom - btn.bottom, btn.top - tools.bottom),
        width: btn.width,
        height: btn.height,
        colors: [s.borderTopColor, s.borderBottomColor, s.borderLeftColor, s.borderRightColor],
      };
    });
    expect(check.clearance).toBeGreaterThanOrEqual(4);
    expect(check).toMatchObject({ width: 30, height: 28 });
    expect(new Set(check.colors).size).toBe(1);
    expect(check.colors[0]).not.toBe("rgba(0, 0, 0, 0)");
    const remove = row.locator(".todayRemoveButton");
    const danger = "rgb(240, 111, 104)";
    await expect(remove).not.toHaveCSS("color", danger);
    await remove.hover();
    await expect(remove).toHaveCSS("color", danger);
    await expect(remove).toHaveCSS("background-color", "rgb(74, 48, 42)");
    await menu.hover();
    await expect(remove).not.toHaveCSS("color", danger);
    await page.mouse.move(0, 0);
    await expect(row.locator(".todayItemMeta")).toHaveCSS("opacity", "1");
    await expect(row.locator(".todayCardFooter")).toHaveCSS("opacity", "0");
  }
  await page.locator("#rangeButton").click();
  await expect(page.locator(".dashboardList")).toHaveAttribute("data-compact", "true");
  for (const index of [2, 1, 0]) {
    const button = rows.nth(index).locator(".todayRowMenu");
    await button.hover();
    await expect(rows.nth(index).locator(".todayCardFooter")).toHaveCSS("opacity", "1");
    await expect(button).toBeInViewport({ ratio: 1 });
  }
  await page.mouse.move(0, 0);
  await row.focus();
  await page.keyboard.press("Tab");
  await expect(menu).toBeFocused();
  await expect(menu).toHaveCSS("border-color", await menu.evaluate((el) => {
    const probe = document.createElement("span");
    probe.style.color = "var(--accent-strong)";
    el.append(probe);
    const accent = getComputedStyle(probe).color;
    probe.remove();
    return accent;
  }));
});

test("idle expansion travels to and from the card without starting a timer", async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 560 });
  await prepare(page, false);
  const expand = page.locator(".cardTools button").last();
  await expand.click();
  const dialog = page.locator(".expandedTimer");
  await expect(dialog).toHaveCSS("animation-name", "ui-expanded-timer-enter");
  const origin = await dialog.evaluate((el) => el.style.getPropertyValue("--timer-origin"));
  expect(origin).toMatch(/^inset\(.+round 16px\)$/);
  await expect(dialog.locator(".expandedTimerClock")).toHaveText("25:00");
  await expect(dialog.getByRole("button", { name: "25分で開始" })).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 680 });
  await page.locator(".expandedTimerClose").click();
  await expect(dialog).toHaveCSS("animation-name", "ui-expanded-timer-exit");
  expect(await dialog.evaluate((el) => el.style.getPropertyValue("--timer-origin"))).not.toBe(origin);
  await expect(dialog).toHaveCount(0);
  await expect(expand).toBeFocused();
  await expect(page.locator(".timerDock")).toHaveCount(0);
});

test("Escape cancels a minute drag even before movement starts", async ({ page }) => {
  const { value, current } = await prepare(page);
  const initial = await current();
  const box = (await value.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.keyboard.press("Escape");
  await page.mouse.move(x, y - 40, { steps: 5 });
  await page.mouse.up();
  await page.clock.runFor(600);
  await expect(value).toHaveText("20分");
  expect(await current()).toEqual(initial);
});
