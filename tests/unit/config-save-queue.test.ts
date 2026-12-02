import { describe, expect, test } from "vitest";
import { ConfigSaveQueue } from "../../src/app/configSaveQueue";
import type { AppConfig } from "../../src/types";
import { createPublicFixture } from "../visual/fixtures";

// V165 PR 2.7: the config save queue. Two quick writes must never finish out of order, a failed
// save falls back to the last committed config (S) and not to an optimistic value, and a reset
// (write generation) makes every in-flight task stale.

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
    applySettings: async () => {
      if (applyFails) throw new Error("shortcut registration failed");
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

  test("the settings compensation write cannot overwrite a newer save", async () => {
    const s = configWithVictory("S");
    const changed = configWithVictory("changed");
    const c = configWithVictory("C");
    const h = harness(s);

    h.setApplyFails(true);
    const settings = h.queue.persist(changed, true);
    await flush();
    h.saves[0].resolve({ config: changed });
    await expect(settings).resolves.toBe("apply_failed");
    expect(h.queue.committedConfig?.today.victory.text).toBe("changed");

    // The settings screen puts the previous settings back, and a newer save is queued right after.
    h.setApplyFails(false);
    const compensation = h.queue.persist(s);
    const later = h.queue.persist(c);
    await flush();
    h.saves[1].resolve({ config: s });
    await expect(compensation).resolves.toBe("ok");
    await flush();
    h.saves[2].resolve({ config: c });
    await expect(later).resolves.toBe("ok");
    expect(h.current()?.today.victory.text).toBe("C");

    // A compensation started while a reset is in progress is stale at once: it writes nothing.
    h.setReset(true);
    h.bumpGeneration();
    await expect(h.queue.persist(s)).resolves.toBe("stale");
    expect(h.current()?.today.victory.text).toBe("C");
    expect(h.queue.committedConfig?.today.victory.text).toBe("C");
    h.setReset(false);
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
