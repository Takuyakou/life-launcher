import { expect, test, type Page } from "@playwright/test";
import { createFullTodayFixture, createPublicFixture, FIXTURE_NOW } from "../support/fixtures";
import { installTauriMock } from "../support/tauriMock";
import { waitForBundledFonts } from "../support/bundledFonts";

// v1.8.0 D4 (利用者 2026-12-11 00:00): the shortcut key shows the dictionary at once and hides it
// at once. Before showing or hiding, the main window tells Rust whether Windows' own fade of the
// window plays (`set_dictionary_window_motion`): off for the shortcut key, on for every other way.
// For a shortcut-key show the page is told first, so it does not fade in either.

type Call = { command: string; args: Record<string, unknown> };
type QaControl = {
  emit: (event: string, payload?: unknown) => void;
  setDictionaryWindowExists: (exists: boolean) => void;
  invokeCalls: Call[];
};

const qa = (page: Page) =>
  page.evaluate(
    () =>
      (window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }).__LIFE_LAUNCHER_VISUAL_QA__
        .invokeCalls,
  );

const emit = (page: Page, event: string, payload: unknown = null) =>
  page.evaluate(
    ([name, value]) =>
      (
        window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }
      ).__LIFE_LAUNCHER_VISUAL_QA__.emit(name as string, value),
    [event, payload] as const,
  );

const isDictionary = (call: Call) => call.args.label === "dictionary";
const motion = (call: Call) => call.command === "set_dictionary_window_motion";
const instantShowEvent = (call: Call) =>
  call.command === "plugin:event|emit_to" && call.args.event === "dictionary-instant-show";

async function openMain(page: Page) {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 1280, height: 800 });
  await installTauriMock(page, createFullTodayFixture(), "main", null, {
    dictionaryStartsHidden: true,
  });
  await page.goto("/");
  await waitForBundledFonts(page);
  await expect(page.locator(".victoryBar")).toBeVisible();
  await page.evaluate(() =>
    (
      window as unknown as { __LIFE_LAUNCHER_VISUAL_QA__: QaControl }
    ).__LIFE_LAUNCHER_VISUAL_QA__.setDictionaryWindowExists(true),
  );
}

test("v1.8.0 D4 the shortcut key shows and hides the dictionary without Windows' fade", async ({
  page,
}) => {
  await openMain(page);
  const shows = async () =>
    (await qa(page)).filter((call) => call.command === "plugin:window|show" && isDictionary(call))
      .length;
  const hides = async () =>
    (await qa(page)).filter((call) => call.command === "plugin:window|hide" && isDictionary(call))
      .length;

  // Shown by the key: the fade is off and the page is told, both before the show.
  await emit(page, "launcher-shortcut-toggle");
  await expect.poll(shows).toBe(1);
  let calls = await qa(page);
  let shown = calls.findIndex(
    (call) => call.command === "plugin:window|show" && isDictionary(call),
  );
  let motions = calls.map((call, index) => ({ call, index })).filter(({ call }) => motion(call));
  expect(motions).toHaveLength(1);
  expect(motions[0].call.args.instant).toBe(true);
  expect(motions[0].index).toBeLessThan(shown);
  const told = calls.findIndex(instantShowEvent);
  expect(told).toBeGreaterThan(-1);
  expect(told).toBeLessThan(shown);

  // Hidden by the key: the fade is off before the hide.
  await page.clock.runFor(1_000);
  await emit(page, "launcher-shortcut-toggle");
  await expect.poll(hides).toBe(1);
  calls = await qa(page);
  const hidden = calls.findIndex(
    (call) => call.command === "plugin:window|hide" && isDictionary(call),
  );
  motions = calls.map((call, index) => ({ call, index })).filter(({ call }) => motion(call));
  expect(motions).toHaveLength(2);
  expect(motions[1].call.args.instant).toBe(true);
  expect(motions[1].index).toBeLessThan(hidden);

  // Opened another way (the dictionary's own start): Windows' fade is back, the page is not told.
  await page.clock.runFor(1_000);
  await emit(page, "launch-request", "dictionary");
  await expect.poll(shows).toBe(2);
  calls = await qa(page);
  shown = calls
    .map((call, index) => ({ call, index }))
    .filter(({ call }) => call.command === "plugin:window|show" && isDictionary(call))[1].index;
  motions = calls.map((call, index) => ({ call, index })).filter(({ call }) => motion(call));
  expect(motions).toHaveLength(3);
  expect(motions[2].call.args.instant).toBe(false);
  expect(motions[2].index).toBeLessThan(shown);
  expect(calls.filter(instantShowEvent)).toHaveLength(1);
});

test("v1.8.0 D4 the dictionary page comes out at once when the shortcut key shows it", async ({
  page,
}) => {
  await page.clock.install({ time: new Date(FIXTURE_NOW).getTime() });
  await page.setViewportSize({ width: 760, height: 520 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await installTauriMock(page, createPublicFixture(), "dictionary");
  await page.goto("/?view=dictionary");
  await waitForBundledFonts(page);
  const shell = page.locator("main.dictionaryWindowShell");
  await expect(shell).toHaveAttribute("data-presence", "shown");

  // Hidden: the page waits faded.
  await emit(page, "dictionary-hidden");
  await expect(shell).toHaveAttribute("data-presence", "resting");
  // Shown by the key: there at once, with no fade-in (and the show that follows keeps it so).
  await emit(page, "dictionary-instant-show");
  await expect(shell).toHaveAttribute("data-presence", "shown");
  await emit(page, "dictionary-shown");
  await expect(shell).toHaveAttribute("data-presence", "shown");
  expect(await shell.evaluate((element) => getComputedStyle(element).opacity)).toBe("1");

  // Shown another way: the fade-in as before.
  await emit(page, "dictionary-hidden");
  await expect(shell).toHaveAttribute("data-presence", "resting");
  await emit(page, "dictionary-shown");
  await expect(shell).toHaveAttribute("data-presence", "entering");
});
