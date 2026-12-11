import { describe, expect, test } from "vitest";
import { ConfigSaveQueue } from "../../src/app/configSaveQueue";
import { matchesHotkey } from "../../src/app/helpers";
import { mergeSavedNotesDate } from "../../src/notesHistoryMerge";
import { timerMetrics, type TimerTimingState } from "../../src/timerRuntime";
import type { AppConfig, NotesHistoryResponse } from "../../src/types";
import { createPublicFixture } from "../e2e/support/fixtures";

// v1.8.0 E3: the screen-side fixes from the adversarial review (2026-12-11).

function key(init: Partial<KeyboardEvent> & { key: string }): KeyboardEvent {
  return {
    ctrlKey: false,
    altKey: false,
    shiftKey: false,
    metaKey: false,
    ...init,
  } as KeyboardEvent;
}

describe("matchesHotkey (H-18)", () => {
  test("a cleared shortcut matches nothing", () => {
    expect(matchesHotkey(key({ key: "k", ctrlKey: true }), null)).toBe(false);
    expect(matchesHotkey(key({ key: "k", ctrlKey: true }), "  ")).toBe(false);
    expect(matchesHotkey(key({ key: "k", ctrlKey: true }), "Ctrl+K")).toBe(true);
  });

  test("Super is the Windows key and Space is the space bar", () => {
    expect(matchesHotkey(key({ key: "k", metaKey: true }), "Super+K")).toBe(true);
    expect(matchesHotkey(key({ key: "k", metaKey: true }), "Ctrl+K")).toBe(false);
    expect(matchesHotkey(key({ key: " ", ctrlKey: true }), "Ctrl+Space")).toBe(true);
  });
});

describe("mergeSavedNotesDate (H-17)", () => {
  const response = (text: string): NotesHistoryResponse =>
    ({ entries: [{ date: "2026-12-11", items: [text] }] }) as unknown as NotesHistoryResponse;

  test("an older answer does not put back a date typed in again", () => {
    const current = response("abc");
    expect(mergeSavedNotesDate(current, response("ab"), "2026-12-11", false).entries[0]).toEqual(
      current.entries[0],
    );
    expect(mergeSavedNotesDate(current, response("abc"), "2026-12-11").entries[0]).toEqual(
      response("abc").entries[0],
    );
  });
});

describe("timerMetrics (M-9)", () => {
  test("a clock set back during a pause adds no time", () => {
    const metrics = timerMetrics(
      {
        startedAtMs: 10_000,
        pausedTotalMs: 0,
        paused: true,
        pausedStartedAtMs: 70_000,
        expiredAtMs: null,
        mode: "measure",
        targetMinutes: null,
      } satisfies TimerTimingState,
      40_000,
    );
    expect(metrics.elapsedSeconds).toBe(30);
  });
});

describe("ConfigSaveQueue.reload (H-17)", () => {
  test("a reload waits for the saves queued before it", async () => {
    const config = createPublicFixture().config;
    let release: (value: { config: AppConfig }) => void = () => undefined;
    const order: string[] = [];
    const queue = new ConfigSaveQueue({
      save: (next) =>
        new Promise((resolve) => {
          release = (value) => {
            order.push("saved");
            resolve(value);
          };
          void next;
        }),
      applySettings: () => Promise.resolve(),
      readCurrent: () => config,
      commit: () => undefined,
      generation: () => 0,
      resetInProgress: () => false,
      onSaveFailed: () => undefined,
      onApplyFailed: () => undefined,
      onCommitted: () => undefined,
      afterApply: () => undefined,
    });
    const saved = queue.persist(config);
    const reloaded = queue.reload(async () => {
      order.push("read");
      return "file";
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual([]);
    release({ config });
    await saved;
    expect(await reloaded).toBe("file");
    expect(order).toEqual(["saved", "read"]);
  });
});
