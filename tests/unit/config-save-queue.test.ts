import { describe, expect, test } from "vitest";
import { ConfigSaveQueue } from "../../src/app/configSaveQueue";
import type { AppConfig } from "../../src/types";
import { createPublicFixture } from "../e2e/support/fixtures";

// V165 PR 2.7: the config save queue. Two quick writes must never finish out of order, a failed
// save falls back to the last committed config (S) and not to an optimistic value, a reset makes
// every queued task stale before it reaches the disk, and the settings compensation refuses to run
// once a newer save is queued behind it.

type PendingSave = {
  config: AppConfig;
  resolve: (response: { config: AppConfig }) => void;
  reject: (error: Error) => void;
};

function configWithVictory(text: string): AppConfig {
  const config = createPublicFixture().config;
  return { ...config, today: { ...config.today, victory: { text, done: false } } };
}

function harness(initial: AppConfig) {
  let current: AppConfig | null = initial;
  let generation = 0;
  let resetInProgress = false;
  let applyFails = false;
  let applySettlement: { resolve: () => void; reject: (error: Error) => void } | null = null;
  const saves: PendingSave[] = [];
  const committed: string[] = [];
  const commit = (config: AppConfig) => {
    current = config;
    committed.push(config.today.victory.text);
  };
  const queue = new ConfigSaveQueue({
    save: (config) =>
      new Promise((resolve, reject) => {
        saves.push({ config, resolve, reject });
      }),
    applySettings: () => {
      if (!applyFails) return Promise.resolve();
      return new Promise<void>((resolve, reject) => {
        applySettlement = { resolve, reject };
      });
    },
    readCurrent: () => current,
    commit,
    generation: () => generation,
    resetInProgress: () => resetInProgress,
    onSaveFailed: () => undefined,
    onApplyFailed: () => undefined,
    onCommitted: () => undefined,
    afterApply: () => undefined,
  });
  queue.noteCommitted(initial);
  return {
    queue,
    saves,
    committed,
    current: () => current,
    bumpGeneration: () => {
      generation += 1;
    },
    setReset: (value: boolean) => {
      resetInProgress = value;
    },
    setApplyFails: (value: boolean) => {
      applyFails = value;
    },
    rejectApply: (error: Error) => {
      applySettlement?.reject(error);
    },
    resolveApply: () => {
      applySettlement?.resolve();
    },
  };
}

/** Let the queue's promise chain run a few microtasks. */
async function flush() {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

describe("ConfigSaveQueue", () => {
  test("a slow first save and a fast second one are serialised and the newer value wins", async () => {
    const initial = configWithVictory("S");
    const a = configWithVictory("A");
    const b = configWithVictory("B");
    const h = harness(initial);

    const first = h.queue.persist(a);
    const second = h.queue.persist(b);
    // The optimistic value is already on screen.
    expect(h.current()?.today.victory.text).toBe("B");
    await flush();
    // Only the first write is in flight: the second waits for it.
    expect(h.saves).toHaveLength(1);
    expect(h.saves[0].config.today.victory.text).toBe("A");

    h.saves[0].resolve({ config: a });
    await flush();
    expect(h.saves).toHaveLength(2);
    expect(h.saves[1].config.today.victory.text).toBe("B");

    h.saves[1].resolve({ config: b });
    await expect(first).resolves.toBe("ok");
    await expect(second).resolves.toBe("ok");
    expect(h.current()?.today.victory.text).toBe("B");
    expect(h.queue.committedConfig?.today.victory.text).toBe("B");
  });

  test("when both saves fail the state returns to the last committed config, not to the first attempt", async () => {
    const s = configWithVictory("S");
    const a = configWithVictory("A");
    const b = configWithVictory("B");
    const h = harness(s);

    const first = h.queue.persist(a);
    const second = h.queue.persist(b);

    // A fails while B is the newer optimistic value: B keeps its place.
    await flush();
    h.saves[0].reject(new Error("disk full"));
    await expect(first).resolves.toBe("save_failed");
    expect(h.current()?.today.victory.text).toBe("B");

    // B fails too: now the last committed config (S) is restored.
    h.saves[1].reject(new Error("disk full"));
    await expect(second).resolves.toBe("save_failed");
    expect(h.current()?.today.victory.text).toBe("S");
    expect(h.queue.committedConfig?.today.victory.text).toBe("S");
  });

  test("A succeeds and B fails: the state returns to the server's A, not to S", async () => {
    const s = configWithVictory("S");
    const a = configWithVictory("A");
    const b = configWithVictory("B");
    const h = harness(s);

    const first = h.queue.persist(a);
    const second = h.queue.persist(b);

    await flush();
    h.saves[0].resolve({ config: a });
    await expect(first).resolves.toBe("ok");
    expect(h.queue.committedConfig?.today.victory.text).toBe("A");

    h.saves[1].reject(new Error("disk full"));
    await expect(second).resolves.toBe("save_failed");
    expect(h.current()?.today.victory.text).toBe("A");
    expect(h.queue.committedConfig?.today.victory.text).toBe("A");
  });

  test("a task still waiting when the reset came never reaches the disk", async () => {
    const s = configWithVictory("S");
    const a = configWithVictory("A");
    const b = configWithVictory("B");
    const h = harness(s);

    const first = h.queue.persist(a);
    const second = h.queue.persist(b);
    await flush();
    // Only A started; B is still waiting behind it.
    expect(h.saves).toHaveLength(1);

    // A software reset bumps the generation while B waits.
    h.bumpGeneration();
    h.saves[0].resolve({ config: a });
    await expect(first).resolves.toBe("stale");
    await expect(second).resolves.toBe("stale");
    // B must not have written anything to disk.
    expect(h.saves).toHaveLength(1);
    expect(h.queue.committedConfig?.today.victory.text).toBe("S");
  });

  test("the settings compensation puts the previous settings back when nothing newer was queued", async () => {
    const s = configWithVictory("S");
    const changed = configWithVictory("changed");
    const h = harness(s);

    h.setApplyFails(true);
    const settings = h.queue.persist(changed, true);
    await flush();
    h.saves[0].resolve({ config: changed });
    await flush();
    h.rejectApply(new Error("shortcut registration failed"));
    await expect(settings).resolves.toBe("apply_failed");
    expect(h.queue.committedConfig?.today.victory.text).toBe("changed");

    const restored = h.queue.rollbackAfterApplyFailure(s);
    await flush();
    h.saves[1].resolve({ config: s });
    await expect(restored).resolves.toBe("ok");
    expect(h.current()?.today.victory.text).toBe("S");
    expect(h.queue.committedConfig?.today.victory.text).toBe("S");
  });

  test("a save queued while the settings apply failed is never overwritten by the compensation", async () => {
    const s = configWithVictory("S");
    const changed = configWithVictory("changed");
    const c = configWithVictory("C");
    const h = harness(s);

    h.setApplyFails(true);
    const settings = h.queue.persist(changed, true);
    await flush();
    h.saves[0].resolve({ config: changed });
    await flush();

    // A newer save is queued while the apply is still pending.
    const later = h.queue.persist(c);
    await flush();

    h.rejectApply(new Error("shortcut registration failed"));
    await expect(settings).resolves.toBe("apply_failed");

    // The compensation must stand down: C owns the state now.
    await expect(h.queue.rollbackAfterApplyFailure(s)).resolves.toBe("stale");
    await flush();
    h.saves[1].resolve({ config: c });
    await expect(later).resolves.toBe("ok");
    expect(h.current()?.today.victory.text).toBe("C");
    expect(h.queue.committedConfig?.today.victory.text).toBe("C");
  });

  test("a compensation started while a reset is in progress writes nothing", async () => {
    const s = configWithVictory("S");
    const h = harness(s);
    h.setReset(true);
    h.bumpGeneration();
    await expect(h.queue.rollbackAfterApplyFailure(s)).resolves.toBe("stale");
    await expect(h.queue.persist(s)).resolves.toBe("stale");
    expect(h.saves).toHaveLength(0);
  });

  test("a reset makes an in-flight save stale: its server answer is never committed", async () => {
    const s = configWithVictory("S");
    const a = configWithVictory("A");
    const h = harness(s);

    const pending = h.queue.persist(a);
    expect(h.current()?.today.victory.text).toBe("A");
    await flush();
    h.setReset(true);
    h.saves[0].resolve({ config: a });
    await expect(pending).resolves.toBe("stale");
    expect(h.queue.committedConfig?.today.victory.text).toBe("S");

    // The same guard covers a generation bump without the reset flag.
    h.setReset(false);
    const second = h.queue.persist(a);
    await flush();
    h.bumpGeneration();
    h.saves[1].resolve({ config: a });
    await expect(second).resolves.toBe("stale");
    expect(h.queue.committedConfig?.today.victory.text).toBe("S");
  });
});
